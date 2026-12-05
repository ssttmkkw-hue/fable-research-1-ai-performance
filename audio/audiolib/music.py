# -*- coding: utf-8 -*-
"""原创配乐：把一份很小的“乐谱描述”(JSON) 程序合成为立体声音轨。没有采样，没有任何现成旋律。

乐谱由若干【段落 section】组成，每段用锚点(anchor)挂在演出事件上（节拍 beat、台词 say、舞台提示 cue、片尾 end…），
所以演出时间轴怎么改，音乐都会跟着走。段内的音符用“音级记谱”书写（1..7 相对调式主音），
同一句旋律换个调式（小调→大调）就自然变了色——《两张票》的主题就是这么从冷变暖的。

记谱（每个 token 以空白分隔，| 是小节线）：
    5/1        第 5 级，时值 1 拍            1'  高八度   1,  低八度   b3 / #4  升降号
    1,+5,+3/3  和弦（同时发声）               r/2  休止 2 拍
    5/*        一直延续到本段结束             5/1:0.7  该音力度 ×0.7
乐器：piano(毡感钢琴，加法合成+非谐泛音) / celesta(钟琴) / pad(弦乐感长音) / bass(柔和低音)。"""
import math
import re
import numpy as np
from scipy import signal
from . import dsp

MSR = 24000           # 配乐在 24 kHz 下合成（所有分音都在 10 kHz 以下），最后升采样到 48 kHz
NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
MODES = {
    'major': [0, 2, 4, 5, 7, 9, 11], 'minor': [0, 2, 3, 5, 7, 8, 10], 'dorian': [0, 2, 3, 5, 7, 9, 10],
    'harmonic': [0, 2, 3, 5, 7, 8, 11], 'lydian': [0, 2, 4, 6, 7, 9, 11], 'mixolydian': [0, 2, 4, 5, 7, 9, 10],
    'phrygian': [0, 1, 3, 5, 7, 8, 10], 'pentatonic': [0, 2, 4, 7, 9, 12, 14],
}
MINORISH = {'minor', 'dorian', 'harmonic', 'phrygian'}


def tonic_midi(key):
    """'D' / 'Bb' / 'F#' → 第 4 八度的主音 MIDI 号（C4=60）。"""
    m = re.match(r'^([A-G])([b#]?)$', key.strip())
    if not m:
        raise ValueError(f'无法识别的调: {key}')
    return 60 + NOTE[m.group(1)] + {'': 0, 'b': -1, '#': 1}[m.group(2)]


def degree_to_midi(tok, tonic, scale):
    m = re.match(r"^([b#]?)([1-7])([',]*)$", tok)
    if not m:
        raise ValueError(f'无法识别的音级: {tok!r}')
    acc, deg, octs = m.groups()
    v = tonic + scale[int(deg) - 1] + {'': 0, 'b': -1, '#': 1}[acc]
    return v + 12 * octs.count("'") - 12 * octs.count(',')


def parse_bars(text, bpb):
    """把记谱串拆成小节；每小节是 [(拍位, 时值|'*', [音级...], 力度倍率)]。没有小节线时按拍数自动分。"""
    bars = []
    cur, pos = [], 0.0
    for tok in text.split():
        if tok == '|':
            bars.append((cur, pos))
            cur, pos = [], 0.0
            continue
        vel = 1.0
        if ':' in tok:
            tok, v = tok.rsplit(':', 1)
            vel = float(v)
        body, _, d = tok.partition('/')
        dur = '*' if d == '*' else float(d or 1)
        if body != 'r':
            cur.append((pos, dur, body.split('+'), vel))
        pos += bpb if dur == '*' else dur
    if cur or pos:
        bars.append((cur, pos))
    return bars


# ------------------------------------------------------------------ 乐器
def _t(n):
    return np.arange(n) / MSR


def piano(midi, dur, vel, rng, ring=2.0):
    """毡感钢琴：非谐分音(f_n = n f0 √(1+B n²))，高次分音衰减更快，双弦微失谐产生缓慢拍音，软起音。"""
    f0 = 440.0 * 2 ** ((midi - 69) / 12)
    tau1 = 3.4 * 2 ** (-(midi - 60) / 20.0)
    hold = dur + ring
    total = min(hold + 1.2, tau1 * 4.5 + 0.5)
    n = int(total * MSR)
    t = _t(n)
    B = 0.00016 * 2 ** ((midi - 60) / 14.0)
    nmax = int(min(22, 9000 / f0))
    x = np.zeros(n)
    p = 2.25 - 0.75 * vel                          # 力度越小越暗（毡的感觉）
    det = 0.00035
    for k in range(1, nmax + 1):
        fk = k * f0 * math.sqrt(1 + B * k * k)
        if fk > 10500:
            break
        a = k ** (-p) * (0.25 + abs(math.sin(math.pi * k * 0.118)))      # 击弦点造成的梳状
        tk = tau1 / (1 + 0.32 * (k - 1))
        env = 0.72 * np.exp(-t / tk) + 0.28 * np.exp(-t / (tk * 3.2))
        ph = rng.uniform(0, 2 * math.pi)
        x += a * env * (np.sin(2 * math.pi * fk * (1 + det) * t + ph) + np.sin(2 * math.pi * fk * (1 - det) * t + ph * 1.7)) * 0.5
    att = int((0.016 - 0.008 * vel) * MSR)
    x[:att] *= 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, att))
    # 一点点琴槌“噗”声
    m = int(0.03 * MSR)
    thump = signal.lfilter(*signal.butter(2, [f0 * 0.8 / (MSR / 2), min(0.95, f0 * 3.5 / (MSR / 2))], 'band'), rng.standard_normal(m))
    x[:m] += thump * np.exp(-_t(m) / 0.006) * 0.012 * vel
    # 抬止音器
    r0 = int(hold * MSR)
    if r0 < n:
        x[r0:] *= np.exp(-_t(n - r0) / 0.3)
    x[-64:] *= np.linspace(1, 0, 64)
    return x * vel * 0.5


def celesta(midi, dur, vel, rng, ring=1.0):
    f0 = 440.0 * 2 ** ((midi - 69) / 12)
    tau = 1.3 * 2 ** (-(midi - 72) / 30.0)
    n = int(min(dur + ring + 1.5, tau * 5) * MSR)
    t = _t(n)
    x = np.sin(2 * math.pi * f0 * t) * np.exp(-t / tau)
    x += 0.32 * np.sin(2 * math.pi * 2 * f0 * t + 0.5) * np.exp(-t / (tau * 0.55))
    x += 0.10 * np.sin(2 * math.pi * 3 * f0 * t + 1.1) * np.exp(-t / (tau * 0.3))
    if 4.07 * f0 < 10000:
        x += 0.10 * np.sin(2 * math.pi * 4.07 * f0 * t) * np.exp(-t / (tau * 0.12))
    a = int(0.004 * MSR)
    x[:a] *= np.linspace(0, 1, a)
    x[-64:] *= np.linspace(1, 0, 64)
    return x * vel * 0.4


def pad(midi, dur, vel, rng, ring=0.0):
    """弦乐感长音：5 个微失谐声部的加法“软锯齿”，慢起慢收，返回立体声。"""
    f0 = 440.0 * 2 ** ((midi - 69) / 12)
    attack, release = min(1.1, max(0.35, dur * 0.4)), 1.7
    n = int((dur + release) * MSR)
    t = _t(n)
    out = np.zeros((n, 2))
    hmax = int(min(14, 3200 / f0))
    cents = [-9, -4, 0, 5, 10]
    pans = [-0.7, 0.4, 0.0, -0.3, 0.7]
    bright = 1.75 - 0.25 * vel
    for c, pn in zip(cents, pans):
        f = f0 * 2 ** (c / 1200) * (1 + 0.0016 * np.sin(2 * math.pi * rng.uniform(4.2, 5.4) * t + rng.uniform(0, 6)))
        ph = 2 * math.pi * np.cumsum(f) / MSR + rng.uniform(0, 6)
        v = np.zeros(n)
        for h in range(1, hmax + 1):
            v += np.sin(h * ph + rng.uniform(0, 6)) / h ** bright
        th = (pn + 1) * math.pi / 4
        out[:, 0] += v * math.cos(th)
        out[:, 1] += v * math.sin(th)
    env = np.ones(n)
    a = int(attack * MSR)
    env[:a] = (0.5 - 0.5 * np.cos(np.linspace(0, math.pi, a))) ** 1.2
    r0 = int(dur * MSR)
    env[r0:] = 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, n - r0))
    env *= 0.9 + 0.1 * np.sin(2 * math.pi * 0.13 * t + rng.uniform(0, 6))
    return out * env[:, None] * vel * 0.085


def bass(midi, dur, vel, rng, ring=0.0):
    f0 = 440.0 * 2 ** ((midi - 69) / 12)
    n = int((dur + 0.5) * MSR)
    t = _t(n)
    x = np.sin(2 * math.pi * f0 * t) + 0.28 * np.sin(2 * math.pi * 2 * f0 * t) + 0.08 * np.sin(2 * math.pi * 3 * f0 * t)
    env = np.exp(-t / max(2.5, dur * 1.5))
    a = int(0.05 * MSR)
    env[:a] *= 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, a))
    r0 = int(dur * MSR)
    env[r0:] *= 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, n - r0))
    return x * env * vel * 0.3


INSTR = {'piano': piano, 'celesta': celesta, 'pad': pad, 'bass': bass}
# 干声电平 / 混响送出量 / 声像
INSTR_MIX = {'piano': (1.0, 0.30, 0.0), 'celesta': (0.8, 0.45, 0.2), 'pad': (1.0, 0.40, 0.0), 'bass': (1.0, 0.08, 0.0)}


# ------------------------------------------------------------------ 锚点
def resolve_anchor(a, ev):
    """'beat:twist+0.5' / 'beat:twist.end' / 'say:两张.end+0.15' / 'cue:train' / 'sfx:whistle' / 'mood:warm' /
    'end-6' / 'start+1' / 'frac:0.5' / 数字 → 秒；解析不了返回 None。"""
    if a is None:
        return None
    if isinstance(a, (int, float)):
        return float(a)
    if isinstance(a, list):                 # 备选锚点：取第一个解析得出来的
        for x in a:
            v = resolve_anchor(x, ev)
            if v is not None:
                return v
        return None
    m = re.match(r'^(.*?)([+-]\d+(?:\.\d+)?)?$', a.strip())
    base, off = m.group(1), float(m.group(2) or 0)
    end = False
    if base.endswith('.end'):
        base, end = base[:-4], True
    kind, _, arg = base.partition(':')
    t = None
    if kind == 'start':
        t = 0.0
    elif kind == 'end':
        t = float(ev['dur'])
    elif kind == 'frac':
        t = float(arg) * float(ev['dur'])
    elif kind == 'beat':
        for b in ev.get('beats', []):
            if b['id'] == arg:
                t = b['t1'] if end else b['t0']
                break
    elif kind == 'say':
        for s in ev.get('says', []):
            if arg in s['text']:
                ph = s.get('phrases') or []
                t = (ph[-1]['t1'] if ph else s['t1']) if end else (ph[0]['t0'] if ph else s['t0'])
                break
    elif kind == 'cue':
        t = (ev.get('cues') or {}).get(arg)
    elif kind == 'sfx':
        for s in ev.get('sfx', []):
            if s.get('name') == arg:
                t = s['t']
                break
    elif kind == 'mood':
        for s in ev.get('music', []):
            if s.get('mood') == arg:
                t = s['t']
                break
    else:
        try:
            t = float(base)
        except ValueError:
            t = None
    return None if t is None else float(t) + off


# ------------------------------------------------------------------ 渲染
def _plan_section(sec, score, ev, warn):
    """解析一个段落 → (音符事件列表, 说明)。音符事件: (t, dur秒, midi, vel, inst, ring)"""
    t0 = resolve_anchor(sec.get('from'), ev)
    t1 = resolve_anchor(sec.get('to'), ev)
    if t0 is None or (sec.get('to') is not None and t1 is None):
        warn(f"配乐段落 {sec.get('id')!r} 的锚点 {sec.get('from')!r}→{sec.get('to')!r} 在这场演出里找不到，已跳过")
        return [], None
    dur_show = float(ev['dur'])
    if t1 is None:
        t1 = dur_show
    if t1 - t0 < 0.3:
        return [], None
    key = sec.get('key', score.get('key', 'D'))
    mode = sec.get('mode', score.get('mode', 'minor'))
    tonic = tonic_midi(key)
    scale = MODES[mode]
    bpb = float(sec.get('beatsPerBar', score.get('beatsPerBar', 3)))
    tempo = float(sec.get('tempo', score.get('tempo', 60)))
    tracks = [(tr, parse_bars(tr['notes'], bpb)) for tr in sec.get('tracks', [])]
    nbars = max((len(b) for _, b in tracks), default=0)
    order = list(range(nbars))
    fit = sec.get('fit', 'free')
    if fit == 'stretch' and nbars:
        # 备选结构：原样 / 去掉可省小节 / 重复可重复小节；取最接近标称速度的那个
        cands = [order]
        for a, b in sec.get('dropBars', []):
            cands.append([i for i in order if not a <= i < b])
        for a, b in sec.get('repeatBars', []):
            cands.append(order[:b] + order[a:b] + order[b:])
            for a2, b2 in sec.get('dropBars', []):
                pass
        span = t1 - t0
        order = min(cands, key=lambda o: abs(math.log((len(o) * bpb * 60.0 / span) / tempo)))
        tempo = len(order) * bpb * 60.0 / span
    spb = 60.0 / tempo
    notes = []
    rng = dsp.rng_of(ev['id'], 'music', sec.get('id'))
    dyn = sec.get('dyn')
    span_beats = len(order) * bpb if order else 1
    for tr, bars in tracks:
        inst = tr.get('inst', 'piano')
        vel0 = float(tr.get('vel', 0.5))
        ring = float(tr.get('ring', 2.0))
        roll = float(tr.get('roll', 0.0))
        beat0 = float(tr.get('at', 0.0))
        for slot, bi in enumerate(order):
            if bi >= len(bars):
                continue
            for pos, d, degs, v in bars[bi][0]:
                b = beat0 + slot * bpb + pos
                t = t0 + b * spb
                if fit == 'free' and t >= t1 - 0.05:
                    continue
                dsec = max(0.2, t1 - t) if d == '*' else d * spb
                if fit == 'free' and inst in ('pad', 'bass'):
                    dsec = min(dsec, max(0.3, t1 - t))
                k = 1.0
                if dyn:
                    k = float(np.interp(b / span_beats, [p[0] for p in dyn], [p[1] for p in dyn]))
                for j, dg in enumerate(degs):
                    midi = degree_to_midi(dg, tonic, scale) + int(tr.get('transpose', 0))
                    hum_t = rng.normal(0, 0.006) if inst in ('piano', 'celesta') else 0.0
                    hum_v = 1 + rng.normal(0, 0.04)
                    notes.append((t + j * roll + hum_t, dsec, midi, float(np.clip(vel0 * v * k * hum_v, 0.02, 1.0)), inst, ring))
    info = {'id': sec.get('id'), 't0': round(t0, 2), 't1': round(t1, 2), 'key': key, 'mode': mode, 'tempo': round(tempo, 1),
            'bars': len(order), 'notes': len(notes), 'tonic': tonic}
    return notes, info


def render(score, ev, warn):
    """返回 (48k 立体声, 报告)。"""
    dur = float(ev['dur'])
    n = int((dur + 6.0) * MSR)
    buses = {k: np.zeros((n, 2)) for k in INSTR}
    infos = []
    count = 0
    for sec in score.get('sections', []):
        notes, info = _plan_section(sec, score, ev, warn)
        if info is None:
            continue
        g = dsp.db(float(sec.get('gain', 0.0)))
        rng = dsp.rng_of(ev['id'], 'synth', sec.get('id'))
        for t, d, midi, vel, inst, ring in notes:
            if inst not in INSTR:
                warn(f'未知乐器 {inst!r}，已跳过')
                continue
            x = INSTR[inst](midi, d, vel, rng, ring) * g
            if x.ndim == 1:
                # 钢琴按音高轻微左右展开（低音偏左），其余居中
                pn = float(np.clip((midi - 64) / 40.0, -0.35, 0.35)) if inst == 'piano' else INSTR_MIX[inst][2]
                th = (pn + 1) * math.pi / 4
                x = np.stack([x * math.cos(th), x * math.sin(th)], axis=1)
            i = int(max(0.0, t) * MSR)
            j = min(n, i + len(x))
            if j > i:
                buses[inst][i:j] += x[:j - i]
            count += 1
        infos.append(info)
    if count == 0:
        return np.zeros((dsp.secs(dur), 2)), {'sections': [], 'notes': 0}
    rv = score.get('reverb', {})
    ir = dsp.fdn_ir(rt60=float(rv.get('rt60', 2.4)), size=float(rv.get('size', 1.25)), damp=float(rv.get('damp', 0.42)),
                    predelay=0.022, seed=7, bright=4800.0)
    dry = np.zeros((n, 2))
    send = np.zeros((n, 2))
    for k, b in buses.items():
        lvl, snd, _ = INSTR_MIX[k]
        dry += b * lvl
        send += b * lvl * snd
    dry48 = signal.resample_poly(dry, 2, 1, axis=0)
    send48 = signal.resample_poly(send, 2, 1, axis=0)
    wet = dsp.reverb(send48, ir, wet=float(rv.get('wet', 1.0)) * 1.15, dry=0.0, tail=False)
    out = (dry48 + wet)[: dsp.secs(dur)]
    out = dsp.hp(out, 38, 2)
    # 电平：让最响的 3 秒落在 score.level（短时响度，LUFS）
    target = float(score.get('level', -22.0))
    _, st = dsp.short_lufs(out, 3.0, 0.5)
    peak_st = float(np.max(st))
    out *= dsp.db(target - peak_st)
    return out, {'sections': infos, 'notes': count, 'level_target_lufs': target,
                 'reverb': {'rt60': rv.get('rt60', 2.4)}}


def context(score, ev):
    """给音效用：返回 f(t) → (主音 MIDI, 是否小调)。汽笛、开门提示音据此定音高，避免与配乐相冲。"""
    spans = []
    for sec in score.get('sections', []):
        t0 = resolve_anchor(sec.get('from'), ev)
        if t0 is None:
            continue
        mode = sec.get('mode', score.get('mode', 'minor'))
        spans.append((t0, tonic_midi(sec.get('key', score.get('key', 'D'))), mode in MINORISH))
    spans.sort()

    def at(t):
        cur = (tonic_midi(score.get('key', 'D')), score.get('mode', 'minor') in MINORISH)
        for t0, tn, mn in spans:
            if t0 <= t + 1.0:
                cur = (tn, mn)
        return cur
    return at


# ------------------------------------------------------------------ 没有乐谱文件时的兜底：按节拍说明自动编配
TEMPLATES = {
    # 每个模板：调式 + 若干轨。都很稀疏，随时可以被截断而不难听。
    'lonely': {'mode': 'minor', 'tracks': [
        {'inst': 'piano', 'vel': 0.46, 'ring': 3.0, 'notes': "5/1 1'/1 3'/1 | 2'/3"},
        {'inst': 'piano', 'vel': 0.34, 'ring': 5.0, 'notes': '1,,+5,,/6'}]},
    'lonely2': {'mode': 'minor', 'tracks': [
        {'inst': 'piano', 'vel': 0.44, 'ring': 3.0, 'notes': "5/1 1'/1 4'/1 | 3'/3"},
        {'inst': 'piano', 'vel': 0.32, 'ring': 5.0, 'notes': '6,,+3,/6'}]},
    'tense': {'mode': 'minor', 'tracks': [
        {'inst': 'piano', 'vel': 0.34, 'ring': 3.0, 'notes': "2'/2 3'/1 | 2'/3"},
        {'inst': 'pad', 'vel': 0.3, 'notes': '5,,+2,/6'}]},
    'mystery': {'mode': 'phrygian', 'tracks': [
        {'inst': 'celesta', 'vel': 0.3, 'notes': "r/1 5'/1 b2''/1 | 1''/3"},
        {'inst': 'pad', 'vel': 0.32, 'notes': '1,,+5,,/6'}]},
    'tender': {'mode': 'major', 'tracks': [
        {'inst': 'piano', 'vel': 0.44, 'ring': 3.0, 'notes': "3/1 5/1 7/1 | 2'/2 1'/1"},
        {'inst': 'pad', 'vel': 0.3, 'notes': '1,+5,+3/3 | 6,,+3,+1/3'}]},
    'light': {'mode': 'major', 'tracks': [
        {'inst': 'piano', 'vel': 0.45, 'ring': 0.4, 'notes': "1'/0.5 3'/0.5 5'/1 3'/1 | 2'/0.5 4'/0.5 6'/1 5'/1"},
        {'inst': 'piano', 'vel': 0.32, 'ring': 0.6, 'notes': '1,/1 5,/1 5,/1 | 5,,/1 5,/1 5,/1'}]},
    'warm': {'mode': 'major', 'tracks': [
        {'inst': 'piano', 'vel': 0.5, 'ring': 2.5, 'notes': "5/1 1'/1 3'/1 | 2'/2 1'/1 | 6/1 1'/1 4'/1 | 3'/3"},
        {'inst': 'pad', 'vel': 0.45, 'notes': '5,+1+3/3 | 5,+7,+2/3 | 6,+1+4/3 | 5,+1+3/3'},
        {'inst': 'piano', 'vel': 0.36, 'ring': 2.5, 'notes': '1,/3 | 7,,/3 | 6,,/3 | 5,,/3'}]},
    'tender2': {'mode': 'major', 'tracks': [
        {'inst': 'piano', 'vel': 0.42, 'ring': 3.0, 'notes': "5/1 6/1 1'/1 | 7/2 5/1"},
        {'inst': 'pad', 'vel': 0.28, 'notes': '4,+6,+1/3 | 5,+7,+2/3'}]},
    'light2': {'mode': 'major', 'tracks': [
        {'inst': 'piano', 'vel': 0.43, 'ring': 0.4, 'notes': "5/0.5 6/0.5 1'/1 6/1 | 5/0.5 3/0.5 2/1 1/1"},
        {'inst': 'piano', 'vel': 0.30, 'ring': 0.6, 'notes': '4,,/1 1,/1 1,/1 | 5,,/1 7,,/1 1,/1'}]},
    'mystery2': {'mode': 'phrygian', 'tracks': [
        {'inst': 'piano', 'vel': 0.30, 'ring': 4.0, 'notes': "r/1 1/1 b2/1 | 5,/3"},
        {'inst': 'pad', 'vel': 0.30, 'notes': '1,,+5,,/6'}]},
    'still': None,
}
KEYWORDS = [
    ('still', ['沉默', '不说话', '安静', '寂静', '无言', '屏住']),
    ('tense', ['发现', '怀疑', '紧张', '躲', '挡', '偷', '争', '吵', '质问', '突然', '惊', '吓', '门外', '黑影']),
    ('warm', ['一起', '拥抱', '和好', '笑了', '牵', '握住', '原谅', '暖', '伞下', '靠近']),
    ('light', ['误会', '尴尬', '手忙脚乱', '打翻', '装作', '假装', '滑稽']),
    ('mystery', ['脚步声', '影子', '停电', '信', '秘密', '抽屉', '谁']),
]


def auto_score(ev, profile):
    """没有 audio/scores/<id>.json 时：根据布景默认情绪 + 每个节拍的说明/情绪关键词，自动拼一份稀疏的配乐。"""
    mconf = dict(profile.get('music', {}))
    # 剧目类型（shows/index.json 的 genre）优先于布景默认：悬疑/冲突 → 神秘小调；喜剧 → 轻快；温馨/亲情/爱情 → 温柔大调
    genre = str(ev.get('genre') or '')
    warm_genre = False
    if re.search(r'悬疑|冲突|惊悚|恐怖|suspense|thriller', genre):
        mconf.update(base='mystery', end='minor', tempo=min(mconf.get('tempo', 56), 58))
    elif re.search(r'喜剧|comedy|闹剧', genre):
        mconf.update(base='light', end='major', tempo=max(mconf.get('tempo', 90), 88))
    elif re.search(r'温馨|亲情|爱情|治愈|romance', genre):
        mconf.update(base='tender' if mconf.get('base') != 'lonely' else 'lonely', end='major')
        warm_genre = True
    base = mconf.get('base', 'lonely')
    # 关键词只在合适的剧种里生效：温馨戏里“躲/发现”不该触发紧张音乐，喜剧里也不该冒出悬疑色彩
    if base == 'mystery':
        allowed = {'still', 'tense', 'mystery', 'warm'}
    elif base == 'light':
        allowed = {'still', 'light', 'warm'}
    elif warm_genre or base == 'tender':
        allowed = {'still', 'warm'}
    else:
        allowed = {'still', 'tense', 'warm'}
    key = mconf.get('key', 'D')
    end_major = mconf.get('end', 'minor') == 'major'
    sections = []
    says = ev.get('says', [])
    beats = ev.get('beats', [])
    last_feel = None
    for i, b in enumerate(beats):
        L = b['t1'] - b['t0']
        talk = sum(max(0, min(s['t1'], b['t1']) - max(s['t0'], b['t0'])) for s in says)
        feel = None
        text = (b.get('note') or '') + ' ' + str(b.get('mood') or '')
        for m in ev.get('music', []):
            if b['t0'] <= m['t'] < b['t1'] and m.get('mood') in TEMPLATES:
                feel = m['mood']
        if feel is None and b.get('mood') in TEMPLATES:
            feel = b['mood']
        if feel is None:
            for f, words in KEYWORDS:
                if f not in allowed:
                    continue
                if any(w in text for w in words):
                    feel = f
                    break
        if feel is None:
            feel = 'still' if talk / max(L, 0.1) > 0.4 else (base if last_feel != base else base + '2' if base + '2' in TEMPLATES else 'still')
        if warm_genre and i >= len(beats) - 3 and feel in (base, base + '2', 'still') and talk / max(L, 0.1) <= 0.4:
            feel = 'warm'                       # 温馨类：最后几拍换成暖色主题
        if i == len(beats) - 1 and b['t1'] > ev['dur'] - 9:
            feel = 'still'                      # 留给终止式
        last_feel = feel
        tpl = TEMPLATES.get(feel)
        if not tpl or L < 3.0:
            continue
        if feel in ('warm', 'tender', 'tender2') and i >= len(beats) - 3:
            end_major = True
        sections.append(dict(tpl, id=f"auto-{b['id']}-{feel}", **{'from': f"beat:{b['id']}+{0.8 if i else 1.8}", 'to': f"beat:{b['id']}.end+0.3"}))
    # 终止式：挂在片尾
    sections.append({'id': 'auto-coda', 'from': 'end-7.0', 'to': None, 'mode': 'major' if end_major else 'minor', 'tracks': [
        {'inst': 'piano', 'vel': 0.45, 'ring': 6.0, 'roll': 0.05, 'notes': "1,,+5,,+1,+5,+3+1'/6"},
        {'inst': 'pad', 'vel': 0.4, 'notes': '5,+1+3/4.5'}]})
    return {'key': key, 'tempo': mconf.get('tempo', 58), 'beatsPerBar': 3, 'level': mconf.get('level', -22.0), 'auto': True, 'sections': sections}
