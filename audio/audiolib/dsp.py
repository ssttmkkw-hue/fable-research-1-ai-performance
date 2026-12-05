# -*- coding: utf-8 -*-
"""基础 DSP 工具：噪声、滤波、包络、声像、FDN 混响、响度(BS.1770)、限幅、wav 读写。
全部只依赖 numpy + scipy；采样率统一 48 kHz，立体声缓冲形状为 (n, 2) 的 float64。"""
import hashlib
import math
import numpy as np
from scipy import signal
from scipy import fft as sfft
from scipy.io import wavfile
from scipy.ndimage import minimum_filter1d, uniform_filter1d

SR = 48000


def db(x):
    return 10.0 ** (x / 20.0)


def to_db(x):
    return 20.0 * math.log10(max(float(x), 1e-12))


def seed_of(*parts):
    """由任意字符串/数字得到确定的随机种子（同一场演出每次构建结果一致）。"""
    h = hashlib.sha1('|'.join(str(p) for p in parts).encode('utf8')).digest()
    return int.from_bytes(h[:8], 'little')


def rng_of(*parts):
    return np.random.default_rng(seed_of(*parts))


def secs(t):
    return int(round(t * SR))


# ---------- 噪声 ----------
def noise(n, rng, color='white'):
    """white / pink(1/f) / brown(1/f^2) 噪声，归一到 RMS≈0.25。"""
    n = int(n)
    if n <= 0:
        return np.zeros(0)
    x = rng.standard_normal(n)
    if color != 'white':
        m = sfft.next_fast_len(n, real=True)      # 任意长度的 FFT 可能极慢，补到“好算”的长度
        X = sfft.rfft(rng.standard_normal(m))
        f = sfft.rfftfreq(m, 1 / SR)
        fc = np.maximum(f, 20.0)
        X *= (1 / np.sqrt(fc)) if color == 'pink' else (1 / fc)
        X[0] = 0
        x = sfft.irfft(X, m)[:n]
    return x / (np.sqrt(np.mean(x * x)) + 1e-12) * 0.25


# ---------- 滤波 ----------
def lp(x, f, order=2):
    sos = signal.butter(order, min(f, SR * 0.49), 'low', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def hp(x, f, order=2):
    sos = signal.butter(order, f, 'high', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def bp(x, lo, hi, order=2):
    sos = signal.butter(order, [max(lo, 5.0), min(hi, SR * 0.49)], 'band', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def reson(x, f, q):
    """二阶谐振带通（恒定峰值增益）。"""
    b, a = signal.iirpeak(min(f, SR * 0.45), q, fs=SR)
    return signal.lfilter(b, a, x, axis=0)


def shelf(x, f, gain_db, kind='high'):
    """RBJ 搁架滤波。"""
    A = 10 ** (gain_db / 40.0)
    w0 = 2 * math.pi * f / SR
    cw, sw = math.cos(w0), math.sin(w0)
    al = sw / 2 * math.sqrt(2.0)
    s = 2 * math.sqrt(A) * al
    if kind == 'high':
        b = [A * ((A + 1) + (A - 1) * cw + s), -2 * A * ((A - 1) + (A + 1) * cw), A * ((A + 1) + (A - 1) * cw - s)]
        a = [(A + 1) - (A - 1) * cw + s, 2 * ((A - 1) - (A + 1) * cw), (A + 1) - (A - 1) * cw - s]
    else:
        b = [A * ((A + 1) - (A - 1) * cw + s), 2 * A * ((A - 1) - (A + 1) * cw), A * ((A + 1) - (A - 1) * cw - s)]
        a = [(A + 1) + (A - 1) * cw + s, -2 * ((A - 1) + (A + 1) * cw), (A + 1) + (A - 1) * cw - s]
    return signal.lfilter(np.array(b) / a[0], np.array(a) / a[0], x, axis=0)


def sweep_bp(x, f_curve, width_oct=1.0, bands=10, fmin=None, fmax=None):
    """时变带通：用一组固定带通滤波器按高斯权重交叉淡化来近似（全向量化，无逐样本循环）。
    f_curve 为逐样本的中心频率曲线。"""
    f_curve = np.asarray(f_curve, dtype=float)
    lo = fmin or max(30.0, f_curve.min() / 1.5)
    hi = fmax or min(SR * 0.45, f_curve.max() * 1.5)
    cs = np.geomspace(lo, hi, bands)
    step = math.log2(cs[1] / cs[0]) if bands > 1 else 1.0
    q = max(0.7, 1.2 / max(step, 0.2))
    out = np.zeros(len(x))
    lf = np.log2(f_curve)
    sig = max(width_oct * 0.5, step * 0.6)
    wsum = np.zeros(len(x))
    ws = []
    for c in cs:
        w = np.exp(-0.5 * ((lf - math.log2(c)) / sig) ** 2)
        ws.append(w)
        wsum += w
    for c, w in zip(cs, ws):
        out += reson(x, c, q) * (w / (wsum + 1e-9))
    return out


# ---------- 包络 / 调制 ----------
def fade(x, t_in=0.005, t_out=0.005):
    x = np.array(x, dtype=float, copy=True)
    n = len(x)
    a = min(secs(t_in), n // 2)
    b = min(secs(t_out), n // 2)
    if a > 0:
        r = 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, a))
        x[:a] = (x[:a].T * r).T
    if b > 0:
        r = 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, b))
        x[-b:] = (x[-b:].T * r).T
    return x


def env_ahd(n, attack, hold, decay, curve=4.0):
    """起音(余弦)-保持-指数衰减包络，长度 n 个采样。"""
    t = np.arange(n) / SR
    e = np.ones(n)
    if attack > 0:
        m = t < attack
        e[m] = 0.5 - 0.5 * np.cos(math.pi * t[m] / attack)
    m = t > attack + hold
    e[m] = np.exp(-(t[m] - attack - hold) / max(decay, 1e-4) * curve / 4.0 * 4.0)
    return e


def smooth_random(n, rate_hz, rng, lo=0.0, hi=1.0):
    """缓慢变化的随机曲线（每 1/rate 秒一个随机点，三次样条式平滑插值）。"""
    n = int(n)
    k = max(4, int(n / SR * rate_hz) + 4)
    pts = rng.random(k)
    pos = np.linspace(0, k - 3, n)
    i = np.floor(pos).astype(int)
    u = pos - i
    u = u * u * (3 - 2 * u)
    y = pts[i] * (1 - u) + pts[i + 1] * u
    # 再平滑一次，去掉折角
    return lo + (hi - lo) * y


def interp_curve(n, points):
    """points=[(t秒, 值), ...] → 逐样本线性插值曲线。"""
    ts = np.array([p[0] for p in points], dtype=float)
    vs = np.array([p[1] for p in points], dtype=float)
    return np.interp(np.arange(n) / SR, ts, vs)


# ---------- 立体声 ----------
def pan(mono, p):
    """等功率声像：p∈[-1,1]，-1 最左。"""
    p = float(np.clip(p, -1, 1))
    th = (p + 1) * math.pi / 4
    return np.stack([mono * math.cos(th), mono * math.sin(th)], axis=1)


def pan_curve(mono, p):
    th = (np.clip(p, -1, 1) + 1) * math.pi / 4
    return np.stack([mono * np.cos(th), mono * np.sin(th)], axis=1)


def x_to_pan(x, width=0.5, xmin=-3.5, xmax=3.0):
    """舞台 x（约 -3.5..3）→ 声像 ±width。"""
    c = (xmin + xmax) / 2
    h = (xmax - xmin) / 2
    return float(np.clip((x - c) / h, -1.3, 1.3)) * width


def place(buf, sig, t, gain=1.0):
    """把 sig（单声道或立体声）叠加到 buf 的 t 秒处；越界部分自动裁掉。"""
    if sig is None or len(sig) == 0:
        return
    i = secs(t)
    j = i + len(sig)
    s0 = 0
    if i < 0:
        s0 = -i
        i = 0
    if j > len(buf):
        j = len(buf)
    if j <= i:
        return
    seg = sig[s0:s0 + (j - i)]
    if seg.ndim == 1:
        seg = np.stack([seg, seg], axis=1) * 0.7071
    buf[i:j] += seg * gain


def stereo(n_or_t, by_time=False):
    n = secs(n_or_t) if by_time else int(n_or_t)
    return np.zeros((n, 2))


# ---------- 混响：FDN 生成脉冲响应，再做 FFT 卷积 ----------
_IR_CACHE = {}


def _allpass(x, d, g):
    b = np.zeros(d + 1)
    a = np.zeros(d + 1)
    b[0] = -g
    b[d] = 1.0
    a[0] = 1.0
    a[d] = -g
    return signal.lfilter(b, a, x)


def fdn_ir(rt60=2.0, size=1.0, damp=0.35, predelay=0.012, seed=1, bright=6000.0):
    """8 路 FDN（Householder 反馈矩阵 + 每路一阶低通阻尼），输入/输出各串几级 Schroeder 全通做扩散。
    因为 FDN 是线性时不变系统，这里只对单位脉冲跑一次得到立体声脉冲响应，之后用卷积施加，等价且快得多。"""
    key = (rt60, size, damp, predelay, seed, bright)
    if key in _IR_CACHE:
        return _IR_CACHE[key]
    rng = np.random.default_rng(seed)
    base = np.array([1031, 1327, 1523, 1787, 2011, 2243, 2539, 2797], dtype=float)
    L = np.maximum(64, (base * size * (1 + 0.01 * rng.standard_normal(8))).astype(int))
    L = np.array([int(v) | 1 for v in L])
    N = 8
    n = secs(rt60 * 1.25 + 0.3)
    B = int(L.min())
    g = 10 ** (-3.0 * L / (rt60 * SR))
    H = np.eye(N) - 2.0 / N * np.ones((N, N))
    x = np.zeros(n)
    x[0] = 1.0
    # 输入扩散
    for d, gg in ((142, 0.7), (379, 0.65), (107, 0.7), (277, 0.6)):
        x = _allpass(x, int(d * max(size, 0.4)), gg)
    bufs = [np.zeros(n + int(l) + B) for l in L]
    zi = [np.zeros(1) for _ in range(N)]
    outs = np.zeros((N, n))
    in_gain = np.array([1, -1, 1, -1, 1, -1, 1, -1], dtype=float) / math.sqrt(N)
    bd, ad = [1 - damp], [1, -damp]
    for s in range(0, n, B):
        e = min(n, s + B)
        m = e - s
        blk = np.zeros((N, m))
        for i in range(N):
            # bufs[i][k] 存的是“将在 k 时刻从第 i 路延迟线读出”的样本（写入时已整体后移 L[i]）；
            # 因为块长 B ≤ 所有延迟长度，本块要读的样本一定已在之前的块里写好，可整块向量化。
            rd = bufs[i][s:s + m]
            y, zi[i] = signal.lfilter(bd, ad, rd, zi=zi[i])
            blk[i] = y * g[i]
        outs[:, s:e] = blk
        fb = H @ blk
        for i in range(N):
            li = int(L[i])
            bufs[i][s + li:s + li + m] += fb[i] + in_gain[i] * x[s:e]
    sl = np.array([1, 1, -1, 1, -1, -1, 1, -1], dtype=float)
    sr_ = np.array([1, -1, 1, 1, -1, 1, -1, -1], dtype=float)
    left = sl @ outs
    right = sr_ @ outs
    left = _allpass(_allpass(left, 223, 0.5), 83, 0.5)
    right = _allpass(_allpass(right, 197, 0.5), 97, 0.5)
    ir = np.stack([left, right], axis=1)
    ir = lp(ir, bright, 1)
    ir = hp(ir, 120.0, 1)
    pd = secs(predelay)
    ir = np.concatenate([np.zeros((pd, 2)), ir])
    # 归一：让脉冲响应能量为 1（wet 增益因此与 rt60 基本无关）
    ir /= math.sqrt(np.sum(ir ** 2) / 2 + 1e-12)
    _IR_CACHE[key] = ir
    return ir


def reverb(x, ir, wet=0.25, dry=1.0, tail=True):
    """x: (n,2) 或 (n,)。返回立体声 (n(+尾巴), 2)。"""
    if x.ndim == 1:
        x = np.stack([x, x], axis=1) * 0.7071
    mono = x.mean(axis=1)
    wl = signal.fftconvolve(mono + 0.3 * (x[:, 0] - mono), ir[:, 0])
    wr = signal.fftconvolve(mono + 0.3 * (x[:, 1] - mono), ir[:, 1])
    n = len(wl) if tail else len(x)
    out = np.zeros((n, 2))
    out[:len(x)] += x * dry
    out[:, 0] += wl[:n] * wet
    out[:, 1] += wr[:n] * wet
    return out


# ---------- 响度 / 峰值 ----------
_K1 = ([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585])
_K2 = ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])


def lufs(x):
    """ITU-R BS.1770-4 积分响度（含 -70 绝对门限与 -10 LU 相对门限）。静音返回 -inf。"""
    if x.ndim == 1:
        x = x[:, None]
    y = signal.lfilter(*_K1, x, axis=0)
    y = signal.lfilter(*_K2, y, axis=0)
    blk, hop = secs(0.4), secs(0.1)
    if len(y) < blk:
        ms = np.array([np.sum(np.mean(y ** 2, axis=0))])
    else:
        cs = np.concatenate([np.zeros((1, y.shape[1])), np.cumsum(y ** 2, axis=0)])
        idx = np.arange(0, len(y) - blk + 1, hop)
        ms = ((cs[idx + blk] - cs[idx]) / blk).sum(axis=1)
    l = -0.691 + 10 * np.log10(ms + 1e-20)
    keep = l > -70
    if not keep.any():
        return float('-inf')
    rel = -0.691 + 10 * np.log10(np.mean(ms[keep])) - 10
    keep &= l > rel
    if not keep.any():
        return float('-inf')
    return float(-0.691 + 10 * np.log10(np.mean(ms[keep])))


def short_lufs(x, win=3.0, hop=0.5):
    """短时响度曲线（默认 3 s 窗），返回 (时间, LUFS)。"""
    if x.ndim == 1:
        x = x[:, None]
    y = signal.lfilter(*_K1, x, axis=0)
    y = signal.lfilter(*_K2, y, axis=0)
    blk, hp_ = secs(win), secs(hop)
    cs = np.concatenate([np.zeros((1, y.shape[1])), np.cumsum(y ** 2, axis=0)])
    idx = np.arange(0, max(1, len(y) - blk + 1), hp_)
    ms = ((cs[np.minimum(idx + blk, len(y))] - cs[idx]) / blk).sum(axis=1)
    return idx / SR + win / 2, -0.691 + 10 * np.log10(ms + 1e-20)


def true_peak_db(x):
    """4 倍过采样估计真峰值 (dBTP)。"""
    if len(x) == 0:
        return -120.0
    y = signal.resample_poly(x, 4, 1, axis=0)
    return to_db(np.max(np.abs(y)))


def limiter(x, ceiling_db=-1.5, lookahead=0.005, release=0.12):
    """前视峰值限幅：先求每个采样所需增益，向后取最小(释放)再做滑动平均(起音)，保证不过冲。"""
    c = db(ceiling_db)
    pk = np.max(np.abs(x), axis=1) if x.ndim > 1 else np.abs(x)
    need = np.minimum(1.0, c / np.maximum(pk, 1e-9))
    if need.min() >= 1.0:
        return x, 0.0
    la = max(2, secs(lookahead))
    rl = max(2, secs(release))
    # 最小值滤波窗口：向前看 la，向后保持 rl
    g = minimum_filter1d(need, size=la + rl, origin=(rl - la) // 2, mode='nearest')
    g = minimum_filter1d(g, size=la, mode='nearest')
    g = uniform_filter1d(g, size=la, mode='nearest')
    g = np.minimum(g, need)
    y = x * (g[:, None] if x.ndim > 1 else g)
    return y, to_db(g.min())


def soft_clip_guard(x, ceiling_db=-1.0):
    c = db(ceiling_db)
    return np.clip(x, -c, c)


# ---------- wav ----------
def write_wav(path, x, sr=SR):
    wavfile.write(path, sr, np.asarray(x, dtype=np.float32))


def read_wav(path):
    sr, x = wavfile.read(path)
    if x.dtype == np.int16:
        x = x.astype(np.float64) / 32768.0
    elif x.dtype == np.int32:
        x = x.astype(np.float64) / 2147483648.0
    else:
        x = x.astype(np.float64)
    return sr, x


def resample(x, sr_from, sr_to=SR):
    if sr_from == sr_to:
        return x
    g = math.gcd(int(sr_from), int(sr_to))
    return signal.resample_poly(x, sr_to // g, sr_from // g, axis=0)


def envelope_follow(x, attack=0.01, release=0.2):
    """|x| 的包络跟随（用于闪避）：滑动最大值近似起音，再一阶低通近似释放。"""
    a = np.abs(x) if x.ndim == 1 else np.max(np.abs(x), axis=1)
    w = max(2, secs(attack))
    from scipy.ndimage import maximum_filter1d
    m = maximum_filter1d(a, size=w, mode='nearest')
    k = math.exp(-1.0 / (release * SR))
    # 双向各一次，得到平滑的对称包络
    e = signal.lfilter([1 - k], [1, -k], m)
    e = signal.lfilter([1 - k], [1, -k], e[::-1])[::-1]
    return e
