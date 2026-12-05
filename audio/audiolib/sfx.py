# -*- coding: utf-8 -*-
"""点状音效（拟音）：脚步、衣料、纸、呼气/叹气、口哨/远处汽笛、搓手、笑、拍手、啜饮、
闷响、轻敲、提起、挥动、吱呀……全部用噪声/正弦程序合成。
每个生成器返回单声道数组，峰值归一到 1；实际电平由 GAINS 表决定（都很轻，只是托住画面）。"""
import math
import numpy as np
from . import dsp
from .dsp import SR

# 各音效的峰值电平 (dBFS，母带归一之前)。台词峰值大约在 -8 dBFS。
GAINS = {
    'step': -19, 'cloth': -24, 'paper': -23, 'breath': -23, 'sigh': -20, 'whistle': -19, 'rub': -25,
    'laugh': -20, 'clap': -15, 'sip': -24, 'thud': -13, 'tap': -20, 'lift': -19, 'whoosh': -21,
    'creak': -22, 'stomp': -13, 'click': -24, 'door': -17, 'thunder': -11, 'sneeze': -16,
}


def _n(t):
    return dsp.secs(t)


def _norm(x):
    return x / (np.max(np.abs(x)) + 1e-9)


def _t(n):
    return np.arange(n) / SR


def _bell(n, centre=0.4, width=0.25):
    u = np.linspace(0, 1, n)
    return np.exp(-0.5 * ((u - centre) / width) ** 2)


# ---------- 脚步 ----------
def step(rng, surface='hard', k=1.0, heavy=0.5):
    """一步。surface: snow(踩雪咯吱) / wet(湿地) / wood(木地板) / hard(硬地)。heavy 0..1 越大越沉。"""
    if surface == 'snow':
        n = _n(rng.uniform(0.17, 0.23))
        t = _t(n)
        # 两段受力：脚跟压实 + 前掌碾过；颗粒感来自稀疏随机脉冲调幅
        e = np.exp(-0.5 * ((t - 0.035) / 0.022) ** 2) + 0.65 * np.exp(-0.5 * ((t - 0.105) / 0.035) ** 2)
        g = np.abs(rng.standard_normal(n)) * (rng.random(n) < 0.03)
        g = dsp.lp(g, 420, 1)
        g = g / (np.max(g) + 1e-9)
        crunch = dsp.bp(dsp.noise(n, rng), 650 - 150 * heavy, 4600 - 900 * heavy, 2) * e * (0.3 + 1.2 * g)
        squeak = dsp.reson(dsp.noise(n, rng), rng.uniform(1300, 2100), 7) * e * g * 0.5
        f = np.linspace(72, 48, n) * (1 - 0.15 * heavy)
        thump = np.sin(2 * math.pi * np.cumsum(f) / SR) * np.exp(-t / 0.035) * (0.35 + 0.35 * heavy)
        x = crunch + squeak + thump
        x = dsp.lp(x, 6500, 1)
    else:
        n = _n(0.22)
        t = _t(n)
        if surface == 'wood':
            fc, ft, dt, dc = 950, 135, 0.055, 0.012
        elif surface == 'wet':
            fc, ft, dt, dc = 1500, 105, 0.04, 0.008
        else:
            fc, ft, dt, dc = 1900, 110, 0.04, 0.007
        fc *= rng.uniform(0.85, 1.15) * (1 - 0.2 * heavy)
        click = dsp.reson(dsp.noise(n, rng) * np.exp(-t / 0.002), fc, 4) * 2.0
        click += dsp.bp(dsp.noise(n, rng), 400, 3000, 1) * np.exp(-t / dc) * 0.5
        thump = np.sin(2 * math.pi * ft * (1 - 0.1 * heavy) * t) * np.exp(-t / dt) * (0.6 + 0.5 * heavy)
        x = click + thump
        if surface == 'wet':
            sp = dsp.bp(dsp.noise(n, rng), 1600, 7500, 1) * env_delay(t, 0.012, 0.055) * 0.7
            x = x + sp
    return dsp.fade(_norm(x), 0.001, 0.02) * float(np.clip(k, 0.3, 1.6))


def env_delay(t, start, decay):
    e = np.where(t >= start, np.exp(-(t - start) / decay), 0.0)
    return e


# ---------- 衣料 / 纸 ----------
def cloth(rng, ev):
    d = float(ev.get('dur') or rng.uniform(0.38, 0.52))
    n = _n(d)
    e = np.zeros(n)
    for _ in range(int(rng.integers(2, 4))):
        e += rng.uniform(0.5, 1.0) * _bell(n, rng.uniform(0.2, 0.8), rng.uniform(0.07, 0.16))
    fc = np.interp(np.linspace(0, 1, n), [0, 0.4, 1], [rng.uniform(700, 1000), rng.uniform(1500, 2100), rng.uniform(800, 1100)])
    x = dsp.sweep_bp(dsp.noise(n, rng, 'pink'), fc, width_oct=1.6, bands=6, fmin=400, fmax=3600)
    x *= e * (0.7 + 0.3 * dsp.smooth_random(n, 35, rng))
    return dsp.fade(_norm(x), 0.01, 0.03)


def paper(rng, ev):
    d = float(ev.get('dur') or rng.uniform(0.28, 0.4))
    n = _n(d)
    t = _t(n)
    e = np.zeros(n)
    for _ in range(int(rng.integers(2, 4))):
        c = rng.uniform(0.02, d * 0.75)
        e += rng.uniform(0.4, 1.0) * np.where(t >= c, np.exp(-(t - c) / rng.uniform(0.015, 0.04)), 0)
    spikes = (rng.random(n) < 0.004) * rng.random(n)
    crack = dsp.reson(spikes, rng.uniform(3200, 5200), 3) * 6
    x = dsp.bp(dsp.noise(n, rng), 1900, 9000, 2) * e + crack * _bell(n, 0.4, 0.3)
    return dsp.fade(_norm(x), 0.002, 0.03)


# ---------- 呼气 / 叹气 / 啜饮 / 笑 ----------
def _formants(x, fs, qs, gs):
    y = np.zeros(len(x))
    for f, q, g in zip(fs, qs, gs):
        y += dsp.reson(x, f, q) * g
    return y


def breath(rng, ev, voice=None):
    """往手上呵气：带一点 “哈” 共振峰的气声。"""
    s = _vt(voice)
    d = float(ev.get('dur') or 0.75)
    n = _n(d)
    src = dsp.noise(n, rng, 'pink')
    x = _formants(src, [850 * s, 1500 * s, 2700 * s], [3, 4, 4], [1.0, 0.7, 0.35]) + dsp.hp(src, 3000, 1) * 0.12
    e = dsp.env_ahd(n, 0.14, d * 0.25, d * 0.22)
    return dsp.fade(_norm(dsp.hp(x * e, 250, 1)), 0.01, 0.05)


def sigh(rng, ev, voice=None):
    """叹气：较长的呼气，共振峰缓缓下滑（噪声为主，不加嗓音）。"""
    s = _vt(voice)
    d = float(ev.get('dur') or 1.15)
    n = _n(d)
    src = dsp.noise(n, rng, 'pink')
    f1 = np.geomspace(1000 * s, 620 * s, n)
    x = dsp.sweep_bp(src, f1, width_oct=1.0, bands=6) + 0.45 * dsp.sweep_bp(src, f1 * 2.1, width_oct=0.9, bands=6)
    x += dsp.bp(src, 2500, 5000, 1) * 0.08
    e = dsp.env_ahd(n, 0.16, 0.12, d * 0.3) * (0.9 + 0.1 * dsp.smooth_random(n, 12, rng))
    return dsp.fade(_norm(dsp.hp(x * e, 200, 1)), 0.01, 0.08)


def sip(rng, ev, voice=None):
    d = float(ev.get('dur') or 0.36)
    n = _n(d)
    fc = np.geomspace(900, 3000, n)
    x = dsp.sweep_bp(dsp.noise(n, rng), fc, width_oct=0.8, bands=6)
    trem = 0.6 + 0.4 * np.sin(2 * math.pi * 38 * _t(n) + rng.uniform(0, 6))
    return dsp.fade(_norm(x * trem * _bell(n, 0.45, 0.25)), 0.01, 0.03)


def _vt(voice):
    """声道缩放：女声共振峰略高、男声略低。"""
    g = (voice or {}).get('gender')
    return 1.13 if g == 'female' else (0.9 if g == 'male' else 1.0)


def laugh(rng, ev, voice=None):
    """轻笑：几下 “哈”——气声为主，叠一点带共振峰的嗓音脉冲。合成的笑声很难自然，所以电平压得很低。"""
    s = _vt(voice)
    f0 = 235.0 if (voice or {}).get('gender') == 'female' else 128.0
    d = float(ev.get('dur') or 0.6)
    k = max(2, int(round(d / 0.2)))
    n = _n(k * 0.2 + 0.1)
    out = np.zeros(n)
    for i in range(k):
        m = _n(0.15)
        t = _t(m)
        e = dsp.env_ahd(m, 0.012, 0.03, 0.05)
        f = f0 * (1.12 - 0.07 * i) * (1 - 0.25 * t / 0.15)
        ph = 2 * math.pi * np.cumsum(f) / SR
        glot = sum(np.sin(h * ph) / h ** 1.3 for h in range(1, 14))
        v = _formants(glot, [800 * s, 1250 * s, 2600 * s], [5, 6, 6], [1, 0.6, 0.25])
        a = _formants(dsp.noise(m, rng, 'pink'), [900 * s, 1500 * s], [3, 3], [1, 0.6])
        seg = (_norm(v) * 0.45 + _norm(a) * 0.8) * e * (1.0 - 0.12 * i)
        i0 = _n(i * 0.2)
        out[i0:i0 + m] += seg
    return dsp.fade(_norm(out), 0.005, 0.03)


# ---------- 口哨 / 汽笛 ----------
def whistle(rng, ev, voice=None, ctx=None):
    """无人物(who)且布景有列车时：远处的列车汽笛（三音和弦，低通+长混响，像隔着山谷）；
    否则是人吹的口哨。汽笛的音高取自配乐的调（主和弦），不会和音乐打架。"""
    ctx = ctx or {}
    if ev.get('who') is None and ctx.get('whistle', 'train') == 'train':
        d = float(ev.get('dur') or 1.9)
        n = _n(d)
        t = _t(n)
        tonic = ctx.get('tonic_midi', 62)
        minor = ctx.get('minor', True)
        notes = [tonic - 5, tonic, tonic + (3 if minor else 4)]      # 5,-1-,3
        x = np.zeros(n)
        for j, m in enumerate(notes):
            f0 = 440 * 2 ** ((m - 69) / 12)
            f = f0 * (1 - 0.03 * np.exp(-t / 0.12)) * (1 + 0.002 * np.sin(2 * math.pi * 4.3 * t + j))
            ph = 2 * math.pi * np.cumsum(f) / SR
            x += sum(np.sin(h * ph + j) / h ** 1.25 for h in range(1, 9)) * (1.0 if j else 0.8)
        e = dsp.env_ahd(n, 0.22, d - 0.9, 0.3) * (0.92 + 0.08 * dsp.smooth_random(n, 6, rng))
        x = dsp.lp(x * e, 1500, 2)
        # 一次较长的回声
        y = np.concatenate([x, np.zeros(_n(0.9))])
        dly = _n(0.41)
        y[dly:dly + n] += dsp.lp(x, 900, 1) * 0.28
        return dsp.fade(_norm(y), 0.02, 0.2)
    d = float(ev.get('dur') or 0.7)
    n = _n(d)
    t = _t(n)
    f = np.interp(t, [0, d * 0.35, d], [1250, 1750, 1500]) * (1 + 0.006 * np.sin(2 * math.pi * 5.5 * t))
    x = np.sin(2 * math.pi * np.cumsum(f) / SR) + dsp.sweep_bp(dsp.noise(n, rng), f, 0.3, 5) * 0.5
    return dsp.fade(_norm(x * _bell(n, 0.45, 0.3)), 0.03, 0.08)


# ---------- 其它 ----------
def rub(rng, ev):
    d = float(ev.get('dur') or 1.0)
    k = max(2, int(d / 0.19))
    n = _n(k * 0.19 + 0.05)
    out = np.zeros(n)
    for i in range(k):
        m = _n(0.17)
        seg = dsp.bp(dsp.noise(m, rng), 1300 + 500 * (i % 2), 5200, 1) * _bell(m, 0.5, 0.22) * rng.uniform(0.7, 1.0)
        i0 = _n(i * 0.19)
        out[i0:i0 + m] += seg
    return dsp.fade(_norm(out), 0.01, 0.03)


def clap(rng, ev):
    n = _n(0.25)
    t = _t(n)
    x = dsp.bp(dsp.noise(n, rng), 900, 3600, 2) * np.exp(-t / 0.018)
    for dl, g in ((0.011, 0.35), (0.023, 0.2), (0.037, 0.12)):
        i = _n(dl)
        x[i:] += dsp.bp(dsp.noise(n - i, rng), 800, 2800, 1) * np.exp(-t[:n - i] / 0.02) * g
    return dsp.fade(_norm(x), 0.0005, 0.03)


def thud(rng, ev):
    n = _n(0.4)
    t = _t(n)
    f = 52 + 38 * np.exp(-t / 0.03)
    x = np.sin(2 * math.pi * np.cumsum(f) / SR) * np.exp(-t / 0.085)
    x += dsp.lp(dsp.noise(n, rng), 420, 2) * np.exp(-t / 0.03) * 0.8
    x += dsp.bp(dsp.noise(n, rng), 500, 1800, 1) * np.exp(-t / 0.012) * 0.25
    return dsp.fade(_norm(x), 0.001, 0.05)


def tap(rng, ev):
    n = _n(0.16)
    t = _t(n)
    src = dsp.noise(n, rng) * np.exp(-t / 0.0015)
    x = dsp.reson(src, rng.uniform(950, 1250), 6) + 0.5 * dsp.reson(src, rng.uniform(2100, 2600), 8)
    x += np.sin(2 * math.pi * 185 * t) * np.exp(-t / 0.02) * 0.02
    return dsp.fade(_norm(x), 0.0005, 0.03)


def lift(rng, ev):
    """提起箱子：一下衣料摩擦 + 提手轻响 + 很轻的一声离地。"""
    n = _n(0.7)
    x = np.zeros(n)
    c = cloth(rng, {'dur': 0.34})
    x[:len(c)] += c * 0.7
    for at in (0.12, 0.2):
        k = tap(rng, {})
        i = _n(at)
        x[i:i + len(k)] += dsp.hp(k, 1500, 1) * 0.35
    th = thud(rng, {})
    i = _n(0.26)
    m = min(len(th), n - i)
    x[i:i + m] += th[:m] * 0.45
    return dsp.fade(_norm(x), 0.005, 0.05)


def whoosh(rng, ev):
    d = float(ev.get('dur') or 0.42)
    n = _n(d)
    fc = np.interp(np.linspace(0, 1, n), [0, 0.5, 1], [350, 2400, 800])
    x = dsp.sweep_bp(dsp.noise(n, rng, 'pink'), fc, width_oct=1.2, bands=7) * _bell(n, 0.48, 0.2)
    return dsp.fade(_norm(x), 0.02, 0.05)


def creak(rng, ev):
    """门/盖子吱呀：粘滑摩擦——脉冲率缓慢变化的脉冲串激励几个木质共振。"""
    d = float(ev.get('dur') or 0.5)
    n = _n(d)
    rate = np.interp(np.linspace(0, 1, n), [0, 0.5, 1], [38, 62, 45]) * (1 + 0.08 * dsp.smooth_random(n, 9, rng))
    ph = np.cumsum(rate) / SR
    pulses = np.diff(np.floor(ph), prepend=0.0)
    src = dsp.lp(pulses, 5000, 1)
    x = _formants(src, [620, 1480, 2650], [12, 14, 14], [1.0, 0.7, 0.4])
    return dsp.fade(_norm(x * _bell(n, 0.5, 0.3)), 0.02, 0.08)


def stomp(rng, ev, ctx=None):
    a = thud(rng, ev)
    b = step(rng, (ctx or {}).get('surface', 'hard'), 1.2, 0.8)
    n = max(len(a), len(b))
    x = np.zeros(n)
    x[:len(a)] += a
    x[:len(b)] += b * 0.6
    return _norm(x)


def click(rng, ev):
    """开关“嗒”一声：两下极短的塑料共振。"""
    n = _n(0.09)
    t = _t(n)
    x = np.zeros(n)
    for at, f, g in ((0.0, 2600, 1.0), (0.018, 3900, 0.6)):
        i = _n(at)
        m = n - i
        src = dsp.noise(m, rng) * np.exp(-t[:m] / 0.0008)
        x[i:] += dsp.reson(src, f * rng.uniform(0.9, 1.1), 7) * g
    return dsp.fade(_norm(x), 0.0003, 0.02)


def door(rng, ev):
    """开门：门把手“咔哒” + 合页轻轻吱呀 + 门扇带动的低频。"""
    n = _n(0.95)
    x = np.zeros(n)
    k = click(rng, {})
    x[:len(k)] += dsp.lp(k, 2500, 1) * 0.8
    c = creak(rng, {'dur': 0.45})
    i = _n(0.14)
    x[i:i + len(c)] += c * 0.45
    th = thud(rng, {})
    i = _n(0.1)
    m = min(len(th), n - i)
    x[i:i + m] += th[:m] * 0.35
    return dsp.fade(_norm(x), 0.001, 0.06)


def thunder(rng, ev):
    """窗外的雷：一声闷裂 + 4 秒左右滚动的低频隆隆（整体低通，像隔着窗）。"""
    d = float(ev.get('dur') or 4.6)
    n = _n(d)
    t = _t(n)
    crack = dsp.lp(dsp.noise(n, rng), 2200, 2) * np.exp(-t / 0.12) * 1.2
    roll_env = np.exp(-t / (d * 0.33)) * (0.35 + 0.65 * dsp.smooth_random(n, 5.0, rng) ** 1.5) * np.clip(t / 0.08, 0, 1)
    rumble = dsp.lp(dsp.noise(n, rng, 'brown'), 180, 2) * 3.0 * roll_env
    mid = dsp.bp(dsp.noise(n, rng, 'pink'), 150, 700, 1) * roll_env * 0.6
    return dsp.fade(_norm(dsp.lp(crack + rumble + mid, 1400, 1)), 0.004, 0.8)


def sneeze(rng, ev, voice=None):
    """阿——嚏：一口短吸气，然后一下爆发的气流（共振峰迅速下滑）。纯噪声合成。"""
    s = _vt(voice)
    n1, n2 = _n(0.26), _n(0.34)
    a = dsp.sweep_bp(dsp.noise(n1, rng, 'pink'), np.geomspace(900 * s, 2200 * s, n1), 0.9, 5) * np.linspace(0.1, 1, n1) ** 2
    src = dsp.noise(n2, rng)
    b = dsp.sweep_bp(src, np.geomspace(3600 * s, 1300 * s, n2), 1.3, 7) + dsp.hp(src, 4500, 1) * 0.25 * np.exp(-_t(n2) / 0.05)
    b *= dsp.env_ahd(n2, 0.006, 0.03, 0.09)
    x = np.concatenate([_norm(a) * 0.22, np.zeros(_n(0.05)), _norm(b)])
    return dsp.fade(_norm(x), 0.01, 0.04)


SIMPLE = {'click': click, 'door': door, 'thunder': thunder, 'cloth': cloth, 'paper': paper, 'rub': rub, 'clap': clap, 'thud': thud, 'tap': tap, 'lift': lift,
          'whoosh': whoosh, 'creak': creak}
VOCAL = {'breath': breath, 'sigh': sigh, 'sip': sip, 'laugh': laugh, 'sneeze': sneeze}


def build(ev, profile, chars, ctx, warn):
    """生成整场的点状音效 + 脚步两条干声轨（未加混响）。返回 (sfx缓冲, steps缓冲, 报告)。"""
    n = dsp.secs(ev['dur'])
    out = np.zeros((n, 2))
    steps = np.zeros((n, 2))
    surface = profile.get('floor', 'hard')
    ctx = dict(ctx or {}, surface=surface, whistle=profile.get('whistle', 'human'))
    made, skipped = {}, {}
    gain_adj = profile.get('sfxGain', 0.0)
    for i, e in enumerate(list(ev.get('sfx', [])) + list(ctx.get('extra_sfx', []))):
        name = e.get('name')
        rng = dsp.rng_of(ev['id'], 'sfx', i, name)
        voice = chars.get(e.get('who')) if e.get('who') else None
        if name in SIMPLE:
            x = SIMPLE[name](rng, e)
        elif name in VOCAL:
            x = VOCAL[name](rng, e, voice)
        elif name == 'whistle':
            x = whistle(rng, e, voice, ctx)
        elif name == 'step':
            x = step(rng, surface, e.get('k', 1.0), 0.7 if (voice or {}).get('gender') == 'male' else 0.35)
        elif name == 'stomp':
            x = stomp(rng, e, ctx)
        else:
            skipped[name] = skipped.get(name, 0) + 1
            continue
        k = float(e.get('k', 1.0)) if name != 'step' else 1.0
        g = dsp.db(GAINS.get(name, -30) + gain_adj + float(e.get('gain', 0.0))) * float(np.clip(k, 0.3, 1.8))
        t = float(e['t'])  # 注意：编译器给出的 t 已经含 delay
        p = dsp.x_to_pan(float(e.get('x') or 0.0))
        if name == 'whistle' and e.get('who') is None:
            p = 0.35 if ctx.get('whistle') == 'train' else p
        dsp.place(out, dsp.pan(x * g, p), t)
        made[name] = made.get(name, 0) + 1
    for name, c in skipped.items():
        warn(f'未知音效 {name!r} ×{c}，已跳过（可在 audio/audiolib/sfx.py 里补一个生成器）')
    # 脚步：时刻来自演员脚掌真正落地的测量值
    cnt = 0
    for i, s in enumerate(ev.get('steps', [])):
        rng = dsp.rng_of(ev['id'], 'step', i)
        voice = chars.get(s.get('who')) or {}
        heavy = 0.75 if voice.get('gender') == 'male' else 0.35
        x = step(rng, surface, float(s.get('k', 1.0)) * rng.uniform(0.8, 1.0), heavy)
        # z 越靠后（负）越远，稍微轻一点
        dist = dsp.db(float(np.clip(s.get('z', 0.0), -3, 1)) * 1.2)
        g = dsp.db(GAINS['step'] + gain_adj) * dist * (1.0 if heavy > 0.5 else 0.8)
        dsp.place(steps, dsp.pan(x * g, dsp.x_to_pan(float(s.get('x', 0.0)), width=0.6)), float(s['t']) - 0.012)
        cnt += 1
    return out, steps, {'sfx': made, 'skipped': skipped, 'steps': cnt, 'surface': surface}
