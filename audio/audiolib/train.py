# -*- coding: utf-8 -*-
"""舞台提示(cue)对应的大型音效：列车进站 / 开走（也可配置成公交车）。
做法：先按布景里的运动公式（与 sets/platform.js 的 trainState 一致）数值求出列车位置/速度曲线，
再让各层声音跟着这条曲线走——滚动轰鸣(响度∝速度、随距离变暗)、车轮过轨缝的“哐当”(每根车轴过缝的时刻
由位置曲线反解，所以会自然地越来越慢)、刹车尖啸、停稳放气、开门提示音+滑门、怠速、关门、起步驶离。"""
import math
import numpy as np
from . import dsp
from .dsp import SR

DEFAULTS = {
    'arrive': 9.0,       # 进站用时（秒）
    'dist': 46.0,        # cue 时刻车头离停车位的距离（米，舞台单位）
    'power': 3.0,        # 位置曲线 x = dist·(1-u)^power（列车 3，公交 2.2）
    'from': 'right',     # 从哪一侧来
    'doorDelay': 0.7, 'doorDur': 1.1, 'doorX': -1.25,
    'leaveDoor': 0.9, 'leaveDelay': 1.3, 'leaveAccel': 2.0,      # 驶离：x = -0.5·accel·s²
    'frontStop': -16.2, 'cars': 7, 'carLen': 6.9,
    'clatter': True, 'squeal': True, 'chime': True, 'horn': True, 'engine': False, 'wet': False, 'hum': True,
    'gain': 0.0, 'leaveGain': -9.0,
}


def kinematics(n, t0, t1, p):
    """返回逐 2ms 的 (时间, 偏移off, 速度v)。off: 车辆相对停车位置的位移（来向为正）。"""
    dt = 0.002
    t = np.arange(0, n / SR + dt, dt)
    A, D, P = p['arrive'], p['dist'], p['power']
    v0 = P * D / A
    tau = t - t0
    u = np.clip(tau / A, 0, 1)
    off = np.where(tau < 0, D + v0 * (-tau), D * (1 - u) ** P)
    v = np.where(tau < 0, v0, np.where(tau < A, v0 * (1 - u) ** (P - 1), 0.0))
    if t1 is not None:
        g = np.maximum(0, t - t1 - p['leaveDelay'])
        a = p['leaveAccel']
        off = np.where(t >= t1, -0.5 * a * g * g, off)
        v = np.where(t >= t1, a * g, v)
    return t, off, v


def _clack(rng, bright=1.0):
    m = dsp.secs(0.14)
    t = np.arange(m) / SR
    x = np.sin(2 * math.pi * (92 + 30 * np.exp(-t / 0.01)) * t) * np.exp(-t / 0.04) * 0.9
    x += dsp.bp(dsp.noise(m, rng), 280, 1300, 1) * np.exp(-t / 0.028) * 1.2
    src = dsp.noise(m, rng) * np.exp(-t / 0.002)
    x += (dsp.reson(src, rng.uniform(1700, 2000), 10) + 0.6 * dsp.reson(src, rng.uniform(2900, 3300), 12)) * 0.5 * bright
    return x / (np.max(np.abs(x)) + 1e-9)


def _tone(n, f, harm=6, roll=1.3):
    ph = 2 * math.pi * np.cumsum(np.full(n, f) if np.isscalar(f) else f) / SR
    return sum(np.sin(h * ph) / h ** roll for h in range(1, harm + 1))


def _chime(notes, gap=0.42, decay=0.7):
    """提示音“叮—咚”：两三个钟琴式的音（基音 + 很弱的非谐泛音）。"""
    n = dsp.secs(gap * len(notes) + decay * 3)
    x = np.zeros(n)
    for i, m in enumerate(notes):
        f = 440 * 2 ** ((m - 69) / 12)
        k = n - dsp.secs(i * gap)
        t = np.arange(k) / SR
        y = np.sin(2 * math.pi * f * t) * np.exp(-t / decay) + 0.18 * np.sin(2 * math.pi * f * 2.0 * t) * np.exp(-t / (decay * 0.5))
        y += 0.06 * np.sin(2 * math.pi * f * 2.76 * t) * np.exp(-t / (decay * 0.25))
        y[: dsp.secs(0.004)] *= np.linspace(0, 1, dsp.secs(0.004))
        x[dsp.secs(i * gap):] += y
    return x / (np.max(np.abs(x)) + 1e-9)


def _door(rng, dur, closing=False):
    n = dsp.secs(dur + 0.3)
    t = np.arange(n) / SR
    fc = np.interp(t, [0, dur], [500, 900] if not closing else [900, 500])
    e = np.interp(t, [0, 0.08, dur - 0.08, dur, dur + 0.3], [0, 1, 0.8, 0, 0])
    x = dsp.sweep_bp(dsp.noise(n, rng, 'pink'), fc, width_oct=1.4, bands=5) * e
    hiss = dsp.hp(dsp.noise(n, rng), 3500, 1) * np.exp(-t / 0.18) * 0.25      # 气动
    th = np.zeros(n)
    i = dsp.secs(dur)
    m = n - i
    tt = np.arange(m) / SR
    th[i:] = np.sin(2 * math.pi * 75 * tt) * np.exp(-tt / 0.05) * 1.4 + dsp.bp(dsp.noise(m, rng), 300, 1500, 1) * np.exp(-tt / 0.015)
    x = x / (np.max(np.abs(x)) + 1e-9) * 0.6 + hiss + th * 0.7
    return x / (np.max(np.abs(x)) + 1e-9)


def vehicle(ev, t0, t1, p, ctx, rng_key='train'):
    """生成整场长度的立体声轨。t0: 进站 cue 时刻；t1: 开走 cue 时刻（可无）。"""
    p = dict(DEFAULTS, **(p or {}))
    n = dsp.secs(ev['dur'])
    if t1 is not None:
        t1 = max(float(t1), t0 + p['arrive'] + 0.3)      # 没停稳之前不会走（与布景逻辑一致）
        if t1 > ev['dur']:
            t1 = None
    rng = dsp.rng_of(ev['id'], rng_key)
    side = 1.0 if p['from'] == 'right' else -1.0
    tk, off_k, v_k = kinematics(n, t0, t1, p)
    ts = np.arange(n) / SR
    off = np.interp(ts, tk, off_k)
    v = np.interp(ts, tk, v_k)
    A = p['arrive']
    length = p['cars'] * p['carLen']
    front = p['frontStop'] + off            # 以“来向为正”的坐标里车头的位置
    tail = front + length
    lat = np.where(front > 0, front, np.where(tail < 0, -tail, 0.0))
    d = np.sqrt(lat ** 2 + 36.0)
    near = 6.0 / d                           # 1=就在面前
    v0 = p['power'] * p['dist'] / A
    sp = np.clip(v / v0, 0, 2.0)
    out = np.zeros((n, 2))
    pre = 7.0                                # cue 之前就能隐约听到
    gate = np.clip((ts - (t0 - pre)) / pre, 0, 1) ** 1.5
    # --- 滚动轰鸣 ---
    # 开走时整体压低一些（戏剧上“进站”才是事件，“离开”应当渐渐远去）
    leaving = np.ones(n)
    if t1 is not None:
        leaving = np.where(ts >= t1, dsp.db(p['leaveGain']), 1.0)
    amp = sp ** 1.25 * near ** 1.1 * gate * leaving
    dull = dsp.lp(dsp.noise(n, rng, 'brown'), 160, 2) * 2.2
    mid = dsp.bp(dsp.noise(n, rng, 'pink'), 150, 900, 1)
    hi = dsp.bp(dsp.noise(n, rng, 'pink'), 700, 3200, 1) * 0.6
    wob = 0.8 + 0.2 * dsp.smooth_random(n, 3.0, rng)
    roll = (dull + mid * (0.5 + 0.9 * near) + hi * 1.6 * near ** 2) * amp * wob
    pn = np.clip(lat / 30.0, 0, 0.75) * np.where(front > 0, side, -side)
    roll2 = (dsp.bp(dsp.noise(n, rng, 'pink'), 120, 1200, 1) * amp * near) * 0.5   # 另一份不相关的，拉开宽度
    L = roll * np.cos((pn + 1) * math.pi / 4) + roll2 * 0.6
    R = roll * np.sin((pn + 1) * math.pi / 4) - roll2 * 0.6
    out += np.stack([L, R], axis=1) * dsp.db(-5)
    # --- 车带起的风 ---
    gust = dsp.bp(dsp.noise(n, rng, 'pink'), 500, 4000, 1) * sp ** 2 * near ** 2 * gate * leaving
    out += dsp.pan_curve(gust, pn * 0.6) * dsp.db(-15)
    # --- 柴油引擎（公交车）：转速随车速变化的低频谐波，停站时怠速 ---
    if p['engine']:
        present = gate * np.clip(1.2 * near, 0, 1)
        if t1 is not None:
            present = present * np.where(ts >= t1, 1.0, 1.0)
        f0 = (41.0 + 46.0 * np.clip(sp, 0, 1.3) ** 0.7) * (1 + 0.012 * (dsp.smooth_random(n, 6.0, rng) - 0.5))
        ph = 2 * math.pi * np.cumsum(f0) / SR
        eng = sum(np.sin(h * ph + 0.7 * h) / h ** 1.1 for h in range(1, 10))
        eng = dsp.lp(eng, 520, 2) * (0.45 + 0.55 * np.clip(sp, 0, 1)) * present * (0.85 + 0.15 * np.sin(2 * math.pi * 13.5 * ts))
        eng_gain = np.where(ts >= (t1 if t1 is not None else 1e9), dsp.db(p['leaveGain'] * 0.5), 1.0)
        out += dsp.pan_curve(eng * eng_gain, pn * 0.8) * dsp.db(-23)
    if p['wet']:
        spray = dsp.bp(dsp.noise(n, rng, 'white'), 1500, 7000, 1) * sp ** 1.3 * near ** 1.6 * gate * leaving
        out += dsp.pan_curve(spray, pn * 0.7) * dsp.db(-17)
    # --- 过轨缝 ---
    if p['clatter']:
        axles = [c * p['carLen'] + o for c in range(p['cars']) for o in (1.0, 1.9, p['carLen'] - 1.9, p['carLen'] - 1.0)]
        cl = np.zeros((n, 2))
        cnt = 0
        mono_dec = off_k[::-1]                # 递增，便于 searchsorted
        for xj in (-7.0, 4.0, 15.0):
            for ax in axles:
                target = xj - p['frontStop'] - ax      # 这根轴过缝时的 off
                if target == 0 or target > off_k[0] or target < off_k[-1]:
                    continue
                # off_k 单调不增：找第一次 off<=target 的时刻
                i = len(off_k) - np.searchsorted(mono_dec, target, side='right')
                i = int(np.clip(i, 0, len(tk) - 1))
                tc, vc = tk[i], v_k[i]
                if vc < 0.35 or tc < t0 - pre:
                    continue
                a = min(1.0, vc / 9.0) ** 0.7 / math.sqrt(1 + (xj / 9.0) ** 2) * float(np.interp(tc, ts[::4800], (gate * leaving)[::4800]))
                dsp.place(cl, dsp.pan(_clack(rng, 0.5 + 0.5 * min(1, vc / 8)) * a, np.clip(xj * side / 22.0, -0.6, 0.6)), tc)
                cnt += 1
        out += cl * dsp.db(-9)
    # --- 刹车尖啸（进站后半程） ---
    if p['squeal']:
        tau = ts - t0
        e = np.clip((tau - 0.42 * A) / (0.3 * A), 0, 1) * np.clip((A - 0.05 - tau) / (0.12 * A), 0, 1)
        e = e ** 1.5 * (0.6 + 0.4 * dsp.smooth_random(n, 14, rng))
        i0, i1 = dsp.secs(max(0, t0 + 0.4 * A)), min(n, dsp.secs(t0 + A + 0.1))
        if i1 > i0:
            m = i1 - i0
            sq = np.zeros(m)
            drift = 0.95 + 0.05 * sp[i0:i1] / max(sp[i0], 1e-3)
            for f0, g in ((2140, 1.0), (2890, 0.55), (3670, 0.22)):
                f = f0 * drift * (1 + 0.004 * (dsp.smooth_random(m, 23, rng) - 0.5))
                sq += np.sin(2 * math.pi * np.cumsum(f) / SR + rng.uniform(0, 6)) * g
            sq = sq * e[i0:i1]
            dsp.place(out, dsp.pan(sq * dsp.db(-36), -0.15 * side), i0 / SR)
    # --- 停稳：放气 ---
    m = dsp.secs(1.6)
    t = np.arange(m) / SR
    hiss = dsp.hp(dsp.noise(m, rng), 2800, 2) * dsp.env_ahd(m, 0.03, 0.15, 0.45) + dsp.bp(dsp.noise(m, rng), 500, 2000, 1) * np.exp(-t / 0.15) * 0.5
    dsp.place(out, dsp.pan(hiss / np.max(np.abs(hiss)) * dsp.db(-21), -0.1), t0 + A + 0.12)
    # --- 怠速（停站期间） ---
    idle_end = (t1 + p['leaveDelay'] + 3.0) if t1 is not None else n / SR + 1
    ie = np.clip((ts - (t0 + A - 1.0)) / 2.0, 0, 1) * np.clip((idle_end - ts) / 3.0, 0, 1)
    hum = (np.sin(2 * math.pi * 49.0 * ts) + 0.5 * np.sin(2 * math.pi * 98.3 * ts) + 0.2 * np.sin(2 * math.pi * 147.1 * ts)) * (0.85 + 0.15 * np.sin(2 * math.pi * 0.7 * ts))
    vent = dsp.bp(dsp.noise(n, rng, 'pink'), 180, 1100, 1)
    idle = (hum * (0.3 if p['hum'] else 0.0) + vent) * ie
    out += np.stack([idle, idle * 0.9 + 0.1 * np.roll(idle, 37)], axis=1) * dsp.db(-33)
    # --- 车门 ---
    tonic = ctx.get('tonic_end', ctx.get('tonic_midi', 62))
    door_pan = dsp.x_to_pan(p['doorX'])
    td = t0 + A + p['doorDelay']
    if p['chime']:
        dsp.place(out, dsp.pan(_chime([tonic + 19, tonic + 14]) * dsp.db(-24), door_pan), td - 0.05)   # 5 → 2（下行四度），在调内各和弦上都不刺耳
    dsp.place(out, dsp.pan(_door(rng, p['doorDur']) * dsp.db(-20), door_pan), td)
    info = {'type': 'vehicle', 't0': round(t0, 3), 'stop': round(t0 + A, 3), 'door_open': round(td, 3)}
    if p['clatter']:
        info['clacks'] = cnt
    if t1 is not None:
        if p['chime']:
            dsp.place(out, dsp.pan(_chime([tonic + 19, tonic + 19, tonic + 19], gap=0.26, decay=0.12) * dsp.db(-26), door_pan), t1 - 0.05)
        dsp.place(out, dsp.pan(_door(rng, p['leaveDoor'], True) * dsp.db(-20), door_pan), t1)
        if p['horn']:
            # 起步前一声短笛：只用属音（八度叠加），在大多数和弦上都协和
            m = dsp.secs(0.75)
            f = 440 * 2 ** ((tonic - 5 - 69) / 12)
            h = (_tone(m, f, 8, 1.2) + 0.5 * _tone(m, f * 2, 5, 1.4)) * dsp.env_ahd(m, 0.06, 0.4, 0.12)
            h = dsp.lp(h, 2200, 2)
            dsp.place(out, dsp.pan(h / np.max(np.abs(h)) * dsp.db(-23), -0.3 * side), t1 + p['leaveDoor'] + 0.15)
        info.update({'leave': round(t1, 3), 'moving': round(t1 + p['leaveDelay'], 3)})
    out = dsp.hp(out, 32, 2)
    return out * dsp.db(p['gain']), info


def clock_chime(ev, t0, p, ctx):
    """挂钟报时：几下“当——”（基音 + 非谐泛音的小钟），音高取配乐主音，避免和音乐打架。"""
    n = dsp.secs(ev['dur'])
    out = np.zeros((n, 2))
    tonic = ctx.get('tonic_midi', 62)
    f = 440 * 2 ** ((tonic + 7 - 69) / 12)
    strikes = p.get('strikes', [0, 1.5, 3.0])
    m = dsp.secs(2.6)
    t = np.arange(m) / SR
    for k, st in enumerate(strikes):
        y = np.sin(2 * math.pi * f * t) * np.exp(-t / 0.9) + 0.45 * np.sin(2 * math.pi * f * 2.0 * t) * np.exp(-t / 0.5)
        y += 0.3 * np.sin(2 * math.pi * f * 2.92 * t) * np.exp(-t / 0.3) + 0.15 * np.sin(2 * math.pi * f * 5.4 * t) * np.exp(-t / 0.12)
        y[: dsp.secs(0.003)] *= np.linspace(0, 1, dsp.secs(0.003))
        dsp.place(out, dsp.pan(y / np.max(np.abs(y)) * dsp.db(p.get('gain', -22)), dsp.x_to_pan(p.get('x', 0.0))), t0 + st)
    return out, {'type': 'chime', 't0': round(t0, 3), 'strikes': len(strikes)}


def build(ev, profile, ctx, warn):
    """按布景配置处理所有 cue。未配置的 cue 给出警告后跳过。"""
    n = dsp.secs(ev['dur'])
    out = np.zeros((n, 2))
    infos = []
    cues = ev.get('cues') or {}
    conf = profile.get('cues') or {}
    done = set()
    for name, t in cues.items():
        if name in done:
            continue
        c = conf.get(name)
        if not c:
            warn(f'舞台提示 {name!r} 在 audio/sets.json 里没有对应的声音配置，已跳过')
            continue
        if c.get('type') == 'vehicle':
            if c.get('role') == 'leave':
                continue        # 由对应的进站 cue 一并处理
            leave = c.get('leaveCue')
            t1 = cues.get(leave) if leave else None
            x, info = vehicle(ev, float(t), t1, c, ctx, name)
            out += x
            infos.append(dict(info, cue=name))
            done.add(name)
        elif c.get('type') == 'chime':
            x, info = clock_chime(ev, float(t), c, ctx)
            out += x
            infos.append(dict(info, cue=name))
        elif c.get('type') in ('sfx', 'fade', 'none'):
            infos.append({'type': c['type'], 'cue': name, 't0': round(float(t), 3)})   # 在 sfx / ambience 里处理
        else:
            warn(f'舞台提示 {name!r} 的声音类型 {c.get("type")!r} 未实现，已跳过')
    return out, infos
