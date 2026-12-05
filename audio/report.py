#!/usr/bin/env python3
"""从 audio/out/*.json（构建清单）生成 README 里的实测表格。
   python3 audio/report.py            打印 Markdown
   python3 audio/report.py --write    把 audio/README.md 里两个标记之间的内容替换成最新结果
表里的每个数字都来自清单，不是手填的。"""
import json, os, sys, re
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
order = [s['id'] for s in json.load(open(os.path.join(ROOT, 'shows/index.json'), encoding='utf8'))]
M = {i: json.load(open(os.path.join(HERE, 'out', i + '.json'), encoding='utf8')) for i in order if os.path.exists(os.path.join(HERE, 'out', i + '.json'))}
out = []; P = out.append
def heard(h): return h.get('sensevoice', ''), h.get('paraformer', '')

d = M.get('two-tickets')
if d:
    v = d['voice']; s = v['summary']; L = d['loudness']; f = d['file']; st = d['stems']; o = v['onsets']
    P(f"## 《两张票》实测（当前时间轴，{d['dur']:.1f} 秒）\n")
    P('| 项目 | 实测 | 目标 |\n|---|---|---|')
    P(f"| 成品文件 | AAC {f['sample_rate'] // 1000} kHz 立体声，{f['bit_rate'] // 1000} kbps，{f['duration']} s，{f['bytes'] / 1e6:.2f} MB | 时长 = 演出时长 |")
    P(f"| 积分响度（成品 m4a，ffmpeg ebur128） | {L['m4a']['integrated_lufs']} LUFS（LRA {L['m4a']['lra']}） | 约 −16；按设计偏低，见“响度策略” |")
    P(f"| 对白响度（人声分轨） | {L['dialogue_lufs']} LUFS | −18 … −16 |")
    P(f"| 真峰值（编码后） | {L['m4a']['true_peak_dbfs']} dBTP | < −1 |")
    P(f"| 母带增益 / 限幅器最大压缩 | +{L['master_gain_db']} dB / {L['limiter_max_reduction_db']} dB | — |")
    P(f"| 削波样本 / 直流偏移 / 静音空洞 | {L['clipped_samples']} / {L['dc_offset']} / {len(L['dead_silence_gaps'])} 处 | 0 / ≈0 / 0 |")
    P('| 分轨响度（LUFS） | ' + '，'.join(f"{k} {st[k]['lufs']:.1f}" for k in ('voice', 'music', 'cues', 'ambience', 'sfx') if k in st) + ' | — |')
    P(f"| 台词起音对齐 | {o['within_tol']}/{o['checked']} 个短语在 ±{o['tol_ms']:.0f} ms 内，最大偏差 {o['max_abs_ms']} ms | ±60 ms |")
    P(f"| 台词回听 | {s['lines']} 句，拼音级 CER 平均 {s['line_pcer_mean']}，未通过 {len(s['lines_failed'])} 句 | 0 |")
    P(f"| 语速 | 自然语速 {s['natural_sec_per_syllable']} 秒/字；时间轴给的口型时段 {s['slot_sec_per_syllable']} 秒/字 | — |")
    P('\n逐句回听（“听成了”一栏是两个语音识别模型各自听到的文字；CER = 汉字错误率，pCER = 不带声调的拼音错误率，取两个模型中较好的一个）：\n')
    P('| 角色 | 音色 | 台词 | SenseVoice 听成 | Paraformer 听成 | CER | pCER |\n|---|---|---|---|---|---|---|')
    for l in v['lines']:
        a, b = heard(l.get('line_heard', {})); P(f"| {l['who']} | {l['voice'].split('/')[-1]} | {l['text']} | {a} | {b} | {l.get('line_cer')} | {l.get('line_pcer')} |")
    lim = s['phrases_at_speed_limit']
    P('\n被压到加速上限（1.3×）的短语：' + ('无。\n' if not lim else '\n'))
    if lim:
        P('| 短语 | 口型时段 (s) | 自然时长 (s) | 拖出口型 (s) |\n|---|---|---|---|')
        for x in lim: P(f"| {x['text']} | {x['slot']} | {x['natural']} | {x['overrun']:+} |")
        P('')

P('## 全部演出一览（同一条命令 `node audio/build.mjs --all` 的结果）\n')
P('| 演出 | 时长 (s) | 布景 | 配乐 | 积分响度 (LUFS) | 对白 (LUFS) | 真峰值 (dBTP) | 台词句数 | 回听未通过的句子 | 起音在 ±60 ms 内 | 压到 1.3× 上限的短语 | 塞不进口型的短语 |\n|---|---|---|---|---|---|---|---|---|---|---|---|')
tot = fail = 0
for i, d in M.items():
    v = d['voice']; s = v['summary']; L = d['loudness']; o = v['onsets']; tot += s['lines']; fail += len(s['lines_failed'])
    nf = '；'.join(f"{x.get('text')}（{x.get('fit', '')}）" for x in s['phrases_not_fitting']) or '—'
    P(f"| {i} | {d['dur']:.1f} | {d['set']} | {'手写谱' if str(d['score']).startswith('audio/scores') else '自动'} | {L['m4a']['integrated_lufs']} | {L['dialogue_lufs']} | {L['m4a']['true_peak_dbfs']} | {s['lines']} | {'；'.join(s['lines_failed']) or '—'} | {o['within_tol']}/{o['checked']}"
      + (f"（另有 {o['overlapped_not_measured']} 个重叠无法测）" if o.get('overlapped_not_measured') else '') + f" | {len(s['phrases_at_speed_limit'])} | {nf} |")
P(f"\n合计 {tot} 句台词，{fail} 句回听未通过。它们被听成了什么：\n")
P('| 演出 | 角色（音色） | 台词 | 出问题的短语 | SenseVoice 听成 | Paraformer 听成 |\n|---|---|---|---|---|---|')
for i, d in M.items():
    for l in d['voice']['lines']:
        if l['text'] not in d['voice']['summary']['lines_failed']: continue
        bad = [p for p in l['phrases'] if (p.get('pcer') or 0) > 0] or l['phrases']
        for p in bad:
            a, b = heard(p['heard']); P(f"| {i} | {l['who']}（{l['voice'].split('/')[-1]}） | {l['text']} | {p['text']} | {a} | {b} |")
P('\n各场的派音：\n')
P('| 演出 | 角色 → 音色（移调，半音） |\n|---|---|')
for i, d in M.items():
    P(f"| {i} | " + '；'.join(f"{k}（{c.get('gender')}/{c.get('age')}）→ {c['voice']} {c.get('pitch', 0):+.1f}" for k, c in d['voice']['characters'].items()) + ' |')
text = '\n'.join(out) + '\n'
if '--write' in sys.argv:
    p = os.path.join(HERE, 'README.md'); s = open(p, encoding='utf8').read(); a, b = '<!-- report:begin -->', '<!-- report:end -->'
    if a not in s or b not in s: sys.exit('README 里没有找到 report 标记')
    s = s[:s.index(a) + len(a)] + '\n' + text + s[s.index(b):]; open(p, 'w', encoding='utf8').write(s); print('已更新 audio/README.md')
else: print(text)
