#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""离线声音管线的主程序（由 audio/build.mjs 调用；也可直接用）：
    python3 audio/build.py --events <events.json> --out audio/out --work <缓存目录>/work/<id> [--novoice] [--nomusic]
输入是 tools/events.mjs 导出的事件 JSON，输出：
    audio/out/<id>.m4a   成品混音（AAC 立体声 48 kHz，时长 = 演出时长）
    audio/out/<id>.json  清单：生成了什么、每个角色的音色、逐句时长适配、ASR 回听结果、响度、警告
    <work>/*.wav / *.png 各分轨与频谱图（不进仓库）"""
import argparse
import json
import math
import os
import subprocess
import sys
import time

import numpy as np
from scipy.ndimage import uniform_filter1d
from scipy.signal import fftconvolve

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from audiolib import dsp, ambience, sfx, train, music  # noqa: E402
from audiolib.dsp import SR  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CACHE = os.path.expanduser('~/.cache/ai-theatre-audio')


def load_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding='utf8') as f:
        return json.load(f)


def merged_profile(set_id, hints, warn):
    sets = load_json(os.path.join(HERE, 'sets.json'), {})
    base = dict(sets.get('_default', {}))
    if set_id in sets:
        base.update(sets[set_id])
    else:
        warn(f'布景 {set_id!r} 在 audio/sets.json 里没有配置，使用通用默认（安静的空气声 + 硬地面）')
    base['space'] = dict(sets.get('_default', {}).get('space', {}), **base.get('space', {}))
    # 用从布景源码里读到的数值校正 cue 参数（以源码为准）
    for cue, vals in (hints or {}).items():
        c = (base.get('cues') or {}).get(cue)
        if not c:
            continue
        for k, v in vals.items():
            if k in c and abs(float(c[k]) - float(v)) > 1e-6:
                warn(f'cue {cue}.{k}: sets.json 写的是 {c[k]}，布景源码里是 {v}，以源码为准')
            c[k] = v
    return base


def duck_curve(n, spans, depth_db, pre=0.18, post=0.35, smooth=0.22):
    """按台词时段生成闪避增益曲线（线性倍率）。"""
    m = np.zeros(n)
    for a, b in spans:
        i, j = max(0, dsp.secs(a - pre)), min(n, dsp.secs(b + post))
        m[i:j] = 1.0
    w = max(3, dsp.secs(smooth))
    k = np.hanning(w)
    m = np.clip(fftconvolve(m, k / k.sum(), 'same'), 0, 1)
    return dsp.db(depth_db * m)


def ffmpeg_loudness(path):
    """用 ffmpeg ebur128 测量：返回 dict(I, LRA, TP)。"""
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'],
                       capture_output=True, text=True)
    out = {}
    tail = r.stderr[r.stderr.rfind('Summary:'):] if 'Summary:' in r.stderr else r.stderr
    for line in tail.splitlines():
        s = line.strip()
        if s.startswith('I:'):
            out['I'] = float(s.split()[1])
        elif s.startswith('LRA:'):
            out['LRA'] = float(s.split()[1])
        elif s.startswith('Peak:'):
            out['TP'] = float(s.split()[1])
    return out


def spectrogram(wav, png, size='1600x520', top=8000):
    """频谱图（ffmpeg showspectrumpic，线性频率轴 0~top Hz）。
    注意：showspectrumpic 的 start/stop 缩放在 ffmpeg 6.1 上刻度与图像对不上（用 1 kHz 正弦校准时发现），
    所以这里改为先重采样到 2*top 再画全频段，刻度才是准的。"""
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-lavfi',
                    f'aformat=channel_layouts=mono,aresample={2 * top},showspectrumpic=s={size}:legend=1:scale=log:fscale=lin:drange=80:color=magma:win_func=hann', png],
                   capture_output=True)


def stats(x):
    if not np.any(x):
        return {'silent': True}
    return {'lufs': round(dsp.lufs(x), 2), 'peak_db': round(dsp.to_db(np.max(np.abs(x))), 2),
            'rms_db': round(dsp.to_db(math.sqrt(float(np.mean(x ** 2)))), 2), 'dc': round(float(np.max(np.abs(np.mean(x, axis=0)))), 6)}


def onset_check(voice_dry, lines, tol=0.06):
    """在人声干声轨上，用能量检测找每个短语的实际起点，与计划 t0 比较。"""
    mono = np.abs(voice_dry).max(axis=1)
    w = dsp.secs(0.005)
    cs = np.concatenate([[0.0], np.cumsum(mono ** 2)])
    res = []
    spans = [(q['t0'], q['t0'] + q.get('final', 0.0)) for ln in lines for q in ln.get('phrases', [])]
    overlapped = 0
    for ln in lines:
        for p in ln.get('phrases', []):
            t0 = p['t0']
            # 另一句台词此刻正在响（剧本让两人同时开口）：干声轨上分不开，无法单独测量
            if any(a0 < t0 - 0.02 and b0 > t0 + 0.01 for a0, b0 in spans):
                p['onset_err'] = None
                p['onset_note'] = '与另一句台词重叠，无法单独测量'
                overlapped += 1
                continue
            a, b = max(0, dsp.secs(t0 - 0.25)), min(len(mono) - w, dsp.secs(t0 + 0.35))
            if b <= a:
                continue
            idx = np.arange(a, b, w // 2)
            e = np.sqrt((cs[idx + w] - cs[idx]) / w)
            # 阈值：短语内峰值能量的 -30 dB
            c0, c1 = dsp.secs(t0), min(len(mono) - w, dsp.secs(t0 + max(p['final'], 0.1)))
            ii = np.arange(c0, max(c0 + 1, c1), w // 2)
            pk = float(np.max(np.sqrt((cs[ii + w] - cs[ii]) / w))) if len(ii) else 0.0
            thr = max(pk * dsp.db(-30), 1e-4)
            # 从 t0 往前找最近的“静音→有声”跳变
            above = e > thr
            on = None
            for k in range(1, len(above)):
                if above[k] and not above[k - 1]:
                    cand = idx[k] / SR
                    if on is None or abs(cand - t0) < abs(on - t0):
                        on = cand
            if on is None and above[0]:
                on = idx[0] / SR
            err = None if on is None else round(on - t0, 4)
            p['onset_err'] = err
            res.append(err)
    ok = [e for e in res if e is not None]
    return {'checked': len(res), 'overlapped_not_measured': overlapped, 'missing': len(res) - len(ok), 'max_abs_ms': round(max([abs(e) for e in ok] or [0]) * 1000, 1),
            'within_tol': sum(1 for e in ok if abs(e) <= tol), 'tol_ms': tol * 1000}


def silence_gaps(x, thr_db=-70.0, min_len=0.5):
    """混音里低于阈值的“死寂”段（正常应当没有：环境声一直在）。"""
    e = np.abs(x).max(axis=1) > dsp.db(thr_db)
    w = dsp.secs(0.05)
    act = uniform_filter1d(e.astype(float), size=w, mode='nearest') > 1e-9
    gaps, start = [], None
    for i in range(0, len(act), w):
        if not act[i] and start is None:
            start = i
        elif act[i] and start is not None:
            if (i - start) / SR >= min_len:
                gaps.append([round(start / SR, 2), round(i / SR, 2)])
            start = None
    return gaps


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--events', required=True)
    ap.add_argument('--out', default=os.path.join(HERE, 'out'))
    ap.add_argument('--work', default=None)
    ap.add_argument('--cache', default=os.environ.get('AUDIO_CACHE', DEFAULT_CACHE))
    ap.add_argument('--novoice', action='store_true', help='不做 TTS，只出 环境+音效+音乐')
    ap.add_argument('--nomusic', action='store_true')
    ap.add_argument('--voice', action='append', default=[], help='临时换音色：角色=音色名，例如 xiaoman=zf_003')
    ap.add_argument('--target', type=float, default=-16.0, help='成品积分响度 (LUFS)')
    ap.add_argument('--tag', default='', help='输出文件名后缀（试音用），例如 --tag .alt')
    ap.add_argument('--no-spectrograms', action='store_true')
    a = ap.parse_args()

    t_start = time.time()
    ev = load_json(a.events)
    sid = ev['id']
    work = a.work or os.path.join(a.cache, 'work', sid)
    os.makedirs(work, exist_ok=True)
    os.makedirs(a.out, exist_ok=True)
    warnings = []

    def warn(msg):
        if msg not in warnings:
            warnings.append(msg)
            print('  [警告] ' + msg, file=sys.stderr)

    def log(msg):
        print(f'[{time.time() - t_start:6.1f}s] {msg}', file=sys.stderr)

    dur = float(ev['dur'])
    n = dsp.secs(dur)
    profile = merged_profile(ev.get('set'), ev.get('setHints'), warn)
    vconf = load_json(os.path.join(HERE, 'voices.json'), {})
    from audiolib import voice as voice_mod
    chars = voice_mod.assign_voices(ev, vconf, warn)
    for ov in a.voice:
        who, _, name = ov.partition('=')
        if who in chars:
            chars[who]['voice'] = name
        else:
            warn(f'--voice {ov}: 这场演出里没有角色 {who!r}')
    manifest = {'id': sid, 'title': ev.get('title'), 'dur': dur, 'set': ev.get('set'), 'sample_rate': SR,
                'generated_at': time.strftime('%Y-%m-%d %H:%M:%S'), 'events_hash': ev.get('eventsHash'), 'stems': {}}

    # ---------- 配乐 ----------
    score_path = os.path.join(HERE, 'scores', f'{sid}.json')
    score = load_json(score_path)
    if score is None:
        score = music.auto_score(ev, profile)
        manifest['score'] = 'auto（没有 audio/scores/%s.json，按节拍说明自动编配）' % sid
    else:
        manifest['score'] = os.path.relpath(score_path, os.path.dirname(HERE))
    key_at = music.context(score, ev)
    if a.nomusic:
        mus, mus_info = np.zeros((n, 2)), {'disabled': True}
    else:
        log('配乐…')
        mus, mus_info = music.render(score, ev, warn)
    manifest['music'] = mus_info

    # ---------- 环境 / 音效 / 舞台提示 ----------
    log('环境声…')
    amb, amb_info = ambience.build(ev, profile, warn)
    log('音效与脚步…')
    whistle_t = next((s['t'] for s in ev.get('sfx', []) if s.get('name') == 'whistle'), 0.0)
    tn, mn = key_at(whistle_t)
    # “sfx 型”舞台提示：cue 本身对应一个点状音效；如果剧本已经在附近手动放了同名音效，就不重复
    extra = []
    for cname, c in (profile.get('cues') or {}).items():
        tc = (ev.get('cues') or {}).get(cname)
        if tc is None or c.get('type') != 'sfx':
            continue
        t_fx = float(tc) + float(c.get('delay', 0.0))
        win = float(c.get('unlessWithin', 1.5))
        if any(e.get('name') == c.get('unless', c['name']) and -0.3 <= e['t'] - float(tc) <= win for e in ev.get('sfx', [])):
            continue
        extra.append({'t': t_fx, 'name': c['name'], 'x': c.get('x', 0.0), 'gain': c.get('gain', 0.0), 'from_cue': cname})
    fx, steps, fx_info = sfx.build(ev, profile, chars, {'tonic_midi': tn, 'minor': mn, 'extra_sfx': extra}, warn)
    fx_info['from_cues'] = [{'cue': e['from_cue'], 'sfx': e['name'], 't': round(e['t'], 2)} for e in extra]
    log('舞台提示（列车等）…')
    cue_ctx = {'tonic_midi': tn}
    cues = ev.get('cues') or {}
    if cues:
        t_last = max(cues.values())
        cue_ctx['tonic_end'] = key_at(t_last + 10)[0]
    cue, cue_info = train.build(ev, profile, cue_ctx, warn)
    manifest['ambience'] = amb_info
    manifest['sfx'] = fx_info
    manifest['cues'] = cue_info

    # ---------- 人声 ----------
    voice = np.zeros((n, 2))
    vrep = None
    says = ev.get('says', [])
    if a.novoice:
        manifest['voice'] = {'enabled': False, 'reason': '--novoice'}
    elif not says:
        manifest['voice'] = {'enabled': False, 'reason': '这场演出没有台词'}
    else:
        log('人声（TTS + ASR 自检）…')
        try:
            opts = dict(vconf.get('options', {}))
            voice, vrep = voice_mod.build(ev, chars, os.path.join(a.cache, 'models'), a.cache, opts, warn)
            manifest['voice'] = {'enabled': True, 'characters': chars, **vrep}
        except Exception as e:  # 模型缺失等：降级为无人声
            msg = f'!!! 人声未生成：{e}。成品里没有台词声音（只有环境/音效/音乐）。运行 audio/setup.sh 下载模型后重建。'
            warn(msg)
            manifest['voice'] = {'enabled': False, 'reason': str(e), 'WARNING': msg}
            voice = np.zeros((n, 2))
            vrep = None
    has_voice = vrep is not None and np.any(voice)

    # ---------- 空间感 ----------
    sp = profile['space']
    ir = dsp.fdn_ir(rt60=sp.get('rt60', 0.5), size=sp.get('size', 0.5), damp=0.5, predelay=0.006, seed=3, bright=5000.0)
    fx_w = dsp.reverb(fx + steps, ir, wet=sp.get('sfxWet', 0.1) * 1.5, tail=False)
    cue_w = dsp.reverb(cue, ir, wet=sp.get('sfxWet', 0.1) * 2.0, tail=False)
    voice_dry = voice
    if has_voice:
        # 台词总线：先把整条干声归一到目标响度，再加一点房间感
        target_v = float(vconf.get('options', {}).get('lufs', -17.5))
        lv = dsp.lufs(voice)
        voice = voice * dsp.db(target_v - lv)
        # 台词峰值削到“响度 + 11 dB”以内（合成语音的峰均比偏大），免得母带限幅器替它干活
        voice, v_gr = dsp.limiter(voice, ceiling_db=target_v + 11.0, lookahead=0.004, release=0.08)
        voice = voice * dsp.db(target_v - dsp.lufs(voice))
        manifest['voice']['bus_limiter_db'] = round(v_gr, 2)
        voice_dry = voice
        voice = dsp.reverb(voice, ir, wet=sp.get('voiceWet', 0.06) * 1.5, tail=False)

    # ---------- 闪避与混音 ----------
    spans = [(s['t0'], s['t1']) for s in says] if has_voice else []
    mus_d = mus * duck_curve(n, spans, -7.5)[:, None]
    amb_d = amb * duck_curve(n, spans, -2.5)[:, None]
    cue_d = cue_w * duck_curve(n, spans, -4.0)[:, None]
    fx_d = fx_w * duck_curve(n, spans, -1.5)[:, None]
    mix = mus_d + amb_d + cue_d + fx_d + voice
    mix = dsp.hp(mix, 28, 2)
    stems = {'ambience': amb_d, 'sfx': fx_d, 'cues': cue_d, 'music': mus_d, 'voice': voice}
    # 结尾淡出（与画面收黑同步），开头极短淡入
    fo = float(vconf.get('options', {}).get('fadeOut', 2.2))
    env = np.ones(n)
    k = min(n, dsp.secs(fo))
    env[-k:] = (0.5 + 0.5 * np.cos(np.linspace(0, math.pi, k))) ** 1.3
    env[: dsp.secs(0.05)] *= np.linspace(0, 1, dsp.secs(0.05))
    mix *= env[:, None]

    # ---------- 母带：响度归一 + 限幅 ----------
    # 台词是锚点（干声已归一到 options.lufs）。整片积分响度向 --target 靠拢，但母带增益最多 +maxMasterGain dB：
    # 台词很稀疏的戏，如果硬把整片推到 -16，台词会被顶到 -10 LUFS 以上再被限幅器压扁，得不偿失。
    pre_lufs = dsp.lufs(mix)
    max_gain = float(vconf.get('options', {}).get('maxMasterGain', 1.5))
    gain = float(np.clip(a.target - pre_lufs, -12.0, max_gain))
    master, gr = dsp.limiter(mix * dsp.db(gain), ceiling_db=-2.0)
    wav = os.path.join(work, f'{sid}{a.tag}.mix.wav')
    dsp.write_wav(wav, master)
    for name, x in stems.items():
        dsp.write_wav(os.path.join(work, f'{sid}{a.tag}.{name}.wav'), x * env[:, None] * dsp.db(gain))
        manifest['stems'][name] = stats(x * dsp.db(gain))

    # ---------- 编码 + 复测（AAC 可能让峰值上冲，超了就降一点重编） ----------
    m4a = os.path.join(a.out, f'{sid}{a.tag}.m4a')
    trim_db = 0.0
    for attempt in range(4):
        dsp.write_wav(wav, master * dsp.db(trim_db))
        r = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '160k', '-ar', str(SR), '-ac', '2',
                            '-movflags', '+faststart', '-t', f'{dur:.3f}', m4a], capture_output=True, text=True)
        if r.returncode != 0:
            raise SystemExit('ffmpeg 编码失败：' + r.stderr)
        meas = ffmpeg_loudness(m4a)
        if meas.get('TP', -99) <= -1.0:
            break
        trim_db -= (meas['TP'] + 1.0) + 0.2
    probe = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration,bit_rate:stream=codec_name,sample_rate,channels', '-of', 'json', m4a],
                           capture_output=True, text=True)
    pj = json.loads(probe.stdout or '{}')
    wav_meas = ffmpeg_loudness(wav)
    final = master * dsp.db(trim_db)
    clip = int(np.sum(np.abs(final) >= 0.999))
    manifest['loudness'] = {
        'premaster_lufs': round(pre_lufs, 2),
        'target_lufs': a.target, 'master_gain_db': round(gain + trim_db, 2), 'limiter_max_reduction_db': round(gr, 2),
        'm4a': {'integrated_lufs': meas.get('I'), 'lra': meas.get('LRA'), 'true_peak_dbfs': meas.get('TP')},
        'wav': {'integrated_lufs': wav_meas.get('I'), 'true_peak_dbfs': wav_meas.get('TP'), 'python_lufs': round(dsp.lufs(final), 2)},
        'dialogue_lufs': round(dsp.lufs(voice * env[:, None] * dsp.db(gain + trim_db)), 2) if has_voice else None,
        'clipped_samples': clip, 'dc_offset': round(float(np.max(np.abs(np.mean(final, axis=0)))), 6),
        'dead_silence_gaps': silence_gaps(final),
    }
    t_, st_ = dsp.short_lufs(final, 3.0, 1.0)
    manifest['loudness']['short_term'] = {'max': round(float(st_.max()), 1), 'at': round(float(t_[int(np.argmax(st_))]), 1),
                                          'curve_every_5s': [round(float(v), 1) for v in st_[::5]]}
    manifest['file'] = {'path': os.path.relpath(m4a, os.path.dirname(HERE)), 'bytes': os.path.getsize(m4a),
                        'duration': float(pj.get('format', {}).get('duration', 0)), 'bit_rate': int(pj.get('format', {}).get('bit_rate', 0)),
                        'codec': (pj.get('streams') or [{}])[0].get('codec_name'), 'sample_rate': int((pj.get('streams') or [{}])[0].get('sample_rate', 0)),
                        'channels': (pj.get('streams') or [{}])[0].get('channels')}
    if has_voice:
        manifest['voice']['onsets'] = onset_check(voice_dry, vrep['lines'])
        ph = [p for ln in vrep['lines'] for p in ln.get('phrases', [])]
        checked = [ln for ln in vrep['lines'] if ln.get('line_pcer') is not None]
        nsyl = lambda p: max(1, len(voice_mod.han(p['text'])))  # noqa: E731
        by_len = {}
        for p in ph:
            if len(voice_mod.han(p['text'])) != len(voice_mod.speakable(p['text'])):
                continue
            k = '1字' if nsyl(p) == 1 else ('2-3字' if nsyl(p) <= 3 else '4字以上')
            by_len.setdefault(k, []).append(p['natural'] / nsyl(p))
        manifest['voice']['summary'] = {
            'lines': len(vrep['lines']), 'phrases': len(ph),
            'line_cer_mean': round(float(np.mean([ln['line_cer'] for ln in checked])), 3) if checked else None,
            'line_pcer_mean': round(float(np.mean([ln['line_pcer'] for ln in checked])), 3) if checked else None,
            'lines_failed': [ln['text'] for ln in checked if ln['line_pcer'] > 0.0],
            'lines_unverified': [ln['text'] for ln in vrep['lines'] if ln.get('line_pcer') is None],
            'phrases_failed': [p['text'] for p in ph if (p['pcer'] or 0.0) > 0.0],
            'phrases_at_speed_limit': [{'text': p['text'], 'slot': p['slot'], 'natural': p['natural'], 'speedup_total': p['speedup_total'], 'overrun': p['overrun']}
                                       for p in ph if p['speedup_total'] >= 1.25],
            'natural_sec_per_syllable_by_length': {k: round(float(np.mean(v)), 3) for k, v in by_len.items()},
            'phrases_not_fitting': [{'text': p['text'], 'fit': p['fit'], 'slot': p['slot'], 'natural': p['natural'], 'final': p['final'],
                                     'need_slot': p.get('need_slot'), 'comfortable_slot': p.get('comfortable_slot')} for p in ph if p.get('fit') != 'ok'],
            'natural_sec_per_syllable': round(float(np.sum([p['natural'] for p in ph]) / max(1, sum(len(voice_mod.han(p['text'])) for p in ph))), 3),
            'slot_sec_per_syllable': round(float(np.sum([p['slot'] for p in ph]) / max(1, sum(len(voice_mod.han(p['text'])) for p in ph))), 3),
        }
    if not a.no_spectrograms:
        log('频谱图…')
        spectrogram(wav, os.path.join(work, f'{sid}{a.tag}.mix.png'))
        spectrogram(wav, os.path.join(work, f'{sid}{a.tag}.mix.full.png'), top=24000)
        for name in stems:
            spectrogram(os.path.join(work, f'{sid}{a.tag}.{name}.wav'), os.path.join(work, f'{sid}{a.tag}.{name}.png'), '1600x360',
                        top=4000 if name == 'music' else 8000)
        manifest['spectrograms'] = '$AUDIO_CACHE/work/' + os.path.basename(work)
    manifest['warnings'] = warnings
    manifest['build_seconds'] = round(time.time() - t_start, 1)
    with open(os.path.join(a.out, f'{sid}{a.tag}.json'), 'w', encoding='utf8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    log(f"完成：{m4a}  I={meas.get('I')} LUFS  TP={meas.get('TP')} dBFS  用时 {manifest['build_seconds']}s")
    if warnings:
        print(f'共 {len(warnings)} 条警告，详见清单 {sid}{a.tag}.json', file=sys.stderr)


if __name__ == '__main__':
    main()
