# -*- coding: utf-8 -*-
"""环境声（全程铺底）：风、雨、过路车、室内底噪、钟表。全部程序合成，没有采样。
每个生成器返回 (n,2) 立体声；增益以 dBFS(RMS 或峰值) 给出，是“母带归一之前”的相对电平。"""
import math
import numpy as np
from scipy import signal
from . import dsp
from .dsp import SR


def _norm_rms(x, gain_db):
    r = math.sqrt(np.mean(x ** 2)) + 1e-12
    return x * (dsp.db(gain_db) / r)


def _stereo_noise(n, rng, color, corr=0.35):
    """左右声道部分相关的噪声（太不相关会显得空，太相关则发闷居中）。"""
    a = dsp.noise(n, rng, color)
    b = dsp.noise(n, rng, color)
    c = dsp.noise(n, rng, color)
    return np.stack([a * (1 - corr) + c * corr, b * (1 - corr) + c * corr], axis=1)


def wind(n, rng, p):
    """冷风：粉噪经缓慢游移的带通，阵风式起伏；sparse 越大，无风的间隙越多。"""
    gain = p.get('gain', -34)
    sparse = p.get('sparse', 0.5)
    f_lo, f_hi = p.get('band', [170, 620])
    src = _stereo_noise(n, rng, 'pink')
    centre = f_lo * (f_hi / f_lo) ** dsp.smooth_random(n, 0.11, rng)
    r = dsp.smooth_random(n, 0.09, rng)
    gust = np.clip((r - sparse * 0.55) / (1 - sparse * 0.55), 0, 1) ** 1.6
    flutter = 0.85 + 0.15 * dsp.smooth_random(n, 0.7, rng)
    amp = (p.get('floor', 0.16) + (1 - p.get('floor', 0.16)) * gust) * flutter
    out = np.zeros((n, 2))
    for ch in range(2):
        body = dsp.sweep_bp(src[:, ch], centre * (1.0 if ch == 0 else 1.06), width_oct=1.3, bands=7, fmin=90, fmax=1500)
        out[:, ch] = body * amp
    air = dsp.bp(_stereo_noise(n, rng, 'white'), 2200, 7000, 1) * (0.05 * (0.3 + gust))[:, None]
    low = dsp.lp(_stereo_noise(n, rng, 'brown', 0.6), 110, 2) * 0.5
    out = out + air + low * (0.4 + 0.6 * amp)[:, None]
    out = dsp.hp(out, 45, 2)
    return _norm_rms(out, gain), {'type': 'wind', 'gain_db': gain}


def _drops(n, rng, rate, f_range, decay_range, amp_pow=2.5):
    """稀疏雨滴：把随机脉冲序列分别与几种“水滴核”卷积。"""
    out = np.zeros((n, 2))
    kinds = 6
    for k in range(kinds):
        cnt = rng.poisson(rate * n / SR / kinds)
        if cnt == 0:
            continue
        imp = np.zeros((n, 2))
        pos = rng.integers(0, n, cnt)
        a = rng.random(cnt) ** amp_pow
        pn = rng.uniform(-0.9, 0.9, cnt)
        th = (pn + 1) * math.pi / 4
        np.add.at(imp[:, 0], pos, a * np.cos(th))
        np.add.at(imp[:, 1], pos, a * np.sin(th))
        f = rng.uniform(*f_range)
        d = rng.uniform(*decay_range)
        m = dsp.secs(d * 6)
        t = np.arange(m) / SR
        ker = np.sin(2 * math.pi * f * t * (1 + 0.2 * t / (d * 6))) * np.exp(-t / d)
        ker[: min(24, m)] *= np.linspace(0, 1, min(24, m))
        for ch in range(2):
            out[:, ch] += signal.fftconvolve(imp[:, ch], ker)[:n]
    return out


def rain(n, rng, p):
    """雨：高频嘶嘶底 + 中频“体” + 稀疏雨滴/棚顶滴答。muffle>0 时像隔着窗户（低通）。"""
    gain = p.get('gain', -31)
    hiss = dsp.bp(_stereo_noise(n, rng, 'white', 0.2), 1800, 9500, 2)
    body = dsp.bp(_stereo_noise(n, rng, 'pink', 0.3), 350, 1800, 1) * 0.55
    mod = 0.86 + 0.14 * dsp.smooth_random(n, 0.25, rng)
    out = (hiss + body) * mod[:, None]
    out += _drops(n, rng, p.get('drops', 55), (2200, 6500), (0.004, 0.012)) * 0.18
    out += _drops(n, rng, p.get('patter', 9), (500, 1400), (0.012, 0.03)) * 0.25
    if p.get('muffle'):
        out = dsp.lp(out, p['muffle'], 2)
    return _norm_rms(out, gain), {'type': 'rain', 'gain_db': gain}


def cars(n, rng, p, busy=None):
    """偶尔驶过的汽车（湿路面的轮胎嘶声 + 低沉引擎），从一侧扫到另一侧。尽量挑没有台词的空档。"""
    gain = p.get('gain', -27)
    lo, hi = p.get('every', [20, 34])
    out = np.zeros((n, 2))
    times = []
    t = rng.uniform(lo * 0.3, lo)
    dur = n / SR
    while t < dur - 4:
        tp = t
        if busy:  # 避开台词：在 ±4 s 内找离台词最远的时刻
            cands = np.linspace(max(3, t - 4), min(dur - 3, t + 4), 17)
            def clear(c):
                return min([abs(c - (a + b) / 2) - (b - a) / 2 for a, b in busy] or [99])
            tp = float(max(cands, key=clear))
        times.append(tp)
        t = tp + rng.uniform(lo, hi)
    for tp in times:
        w = rng.uniform(1.0, 1.5)
        L = dsp.secs(9.0)
        tt = np.arange(L) / SR - 4.5
        prox = 1.0 / (1.0 + (tt / w) ** 2)
        d = 1 if rng.random() < 0.5 else -1
        pn = np.tanh(tt / w * 0.8) * 0.85 * d
        nz = dsp.noise(L, rng, 'pink')
        dull = dsp.bp(nz, 250, 1200, 1)
        bright = dsp.bp(dsp.noise(L, rng, 'white'), 1200, 6000, 1) * 0.6
        tire = dull * prox ** 0.8 + bright * prox ** 1.8
        f0 = rng.uniform(78, 96) * (1 - 0.035 * np.tanh(tt / 0.5))
        ph = 2 * math.pi * np.cumsum(f0) / SR
        eng = (np.sin(ph) + 0.5 * np.sin(2 * ph + 1.0) + 0.25 * np.sin(3 * ph + 2.0)) * prox ** 1.2 * 0.12
        m = dsp.fade((tire + eng), 1.0, 1.0)
        m = m / (np.max(np.abs(m)) + 1e-9) * dsp.db(gain) * rng.uniform(0.7, 1.0)
        dsp.place(out, dsp.pan_curve(m, pn), tp - 4.5)
    return out, {'type': 'cars', 'times': [round(x, 2) for x in times], 'gain_db': gain}


def room(n, rng, p):
    """室内底噪：极轻的低频“房间空气”，加一点点高频空气感。"""
    gain = p.get('gain', -52)
    low = dsp.lp(_stereo_noise(n, rng, 'brown', 0.5), 260, 2)
    air = dsp.bp(_stereo_noise(n, rng, 'pink', 0.2), 1500, 6000, 1) * 0.06
    return _norm_rms(dsp.hp(low + air, 40, 2), gain), {'type': 'room', 'gain_db': gain}


def air(n, rng, p):
    """室外的安静空气声（通用默认）。"""
    gain = p.get('gain', -46)
    x = dsp.bp(_stereo_noise(n, rng, 'pink', 0.3), 120, 3500, 1)
    x *= (0.8 + 0.2 * dsp.smooth_random(n, 0.15, rng))[:, None]
    return _norm_rms(x, gain), {'type': 'air', 'gain_db': gain}


def clock(n, rng, p):
    """钟表滴答：每秒一下，tick/tock 两种音色交替；峰值电平由 gain 决定，很轻。"""
    gain = p.get('gain', -44)
    period = p.get('period', 1.0)
    pn = p.get('pan', 0.45)
    out = np.zeros((n, 2))

    def tick(f1, f2):
        m = dsp.secs(0.06)
        t = np.arange(m) / SR
        x = dsp.noise(m, rng, 'white') * np.exp(-t / 0.0012)
        y = dsp.reson(x, f1, 9) + 0.6 * dsp.reson(x, f2, 12)
        y += 0.4 * np.sin(2 * math.pi * f1 * t) * np.exp(-t / 0.006)
        return y / (np.max(np.abs(y)) + 1e-9)
    a, b = tick(3100, 5200), tick(2500, 4400)
    k = 0
    t = 0.37
    while t < n / SR:
        dsp.place(out, dsp.pan((a if k % 2 == 0 else b) * dsp.db(gain) * (1.0 if k % 2 == 0 else 0.8), pn), t)
        t += period
        k += 1
    return out, {'type': 'clock', 'gain_db': gain}


LAYERS = {'wind': wind, 'rain': rain, 'cars': cars, 'room': room, 'air': air, 'clock': clock}


def build(ev, profile, warn):
    """按布景配置生成整场的环境声。返回 (立体声缓冲, 说明列表)。"""
    n = dsp.secs(ev['dur'])
    out = np.zeros((n, 2))
    info = []
    busy = [(s['t0'], s['t1']) for s in ev.get('says', [])]
    for i, layer in enumerate(profile.get('ambience', [])):
        fn = LAYERS.get(layer.get('type'))
        if not fn:
            warn(f"未知的环境声类型 {layer.get('type')!r}，已跳过")
            continue
        rng = dsp.rng_of(ev['id'], 'amb', i, layer.get('type'))
        if layer['type'] == 'cars':
            x, meta = fn(n, rng, layer, busy)
        else:
            x, meta = fn(n, rng, layer)
        # 舞台提示触发的渐变（例如 rain_stop：雨在几秒内渐停，之后只剩檐口滴水）
        for cname, c in (profile.get('cues') or {}).items():
            tc = (ev.get('cues') or {}).get(cname)
            if tc is None or c.get('type') != 'fade' or layer['type'] not in c.get('layers', []):
                continue
            d = float(c.get('dur', 6.0))
            u = np.clip((np.arange(n) / SR - tc) / d, 0, 1)
            u = u * u * (3 - 2 * u)
            x = x * (1 - (1 - float(c.get('floor', 0.0))) * u)[:, None]
            meta = dict(meta, faded_by=cname, at=round(float(tc), 2))
            if c.get('drips') and layer['type'] == 'rain':
                drip = _drops(n, rng, c.get('dripRate', 1.6), (700, 1900), (0.012, 0.03), 1.2) * u[:, None]
                x = x + drip * dsp.db(layer.get('gain', -31) + 6) * 0.5
        out += x
        info.append(meta)
    # 开头淡入一点，避免第一帧就“啪”地出现底噪
    out = dsp.fade(out, 0.6, 0.05)
    return out, info
