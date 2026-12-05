# -*- coding: utf-8 -*-
"""人声：本地开源 TTS（sherpa-onnx 运行 Kokoro / MeloTTS）→ 按“短语”对齐到口型时间 → ASR 回听自检。

要点（都是踩坑后定下来的）：
  * 省略号、顿号不能直接喂给 Kokoro（会被念成含糊的杂音），所以只传干净的短语文字 + ，。？！。
  * 单独合成 1~2 个字的短语（“爸？”“没、”）质量很不稳定；放进上下文里就好得多。
    因此每个短语都生成几种候选：整句合成后按停顿切开(line) / 自身重复作载体再切(carrier) / 单独合成(solo)，
    用两个 ASR 模型回听打分（拼音级 CER + 时长是否合适 + 是否多出尾音），取最优。
  * 时长：先调 TTS 的 speed，再用 rubberband/atempo 做小幅伸缩；实在塞不进口型时段就如实记到清单里，不硬挤。
  * 所有 TTS 结果按 (引擎,音色,语速,文本) 的哈希缓存到缓存目录。"""
import hashlib
import json
import math
import os
import re
import subprocess
import numpy as np
from scipy import signal
from . import dsp
from .dsp import SR

HAN = re.compile(r'[一-鿿]')
ASR_SR = 16000

TONES = {
    # 语气 → 增益(dB) / 时长倍率（>1 稍慢）/ 高频搁架(dB)
    'normal': (0.0, 1.0, 0.0), 'soft': (-3.0, 1.05, -1.0), 'whisper': (-7.0, 1.08, 2.0), 'loud': (2.5, 1.0, 1.0),
    'shout': (4.0, 0.98, 2.0), 'hesitant': (-1.5, 1.08, 0.0), 'shaky': (-2.0, 1.08, 0.0), 'cold': (-1.5, 1.02, -1.0),
    'quick': (0.0, 0.95, 0.0), 'warm': (-1.0, 1.03, -0.5),
}
SEP = {'、': '，', '…': '，', '，': '，', ',': '，', '。': '。', '？': '？', '?': '？', '！': '！', '!': '！', '；': '，', '：': '，', '—': '，', '': '，'}


def han(s):
    return ''.join(HAN.findall(s or ''))


def speakable(s):
    """送给 TTS 的干净文字：汉字 + 英文字母/数字/空格。标点一律去掉（由调用方按短语结尾补 ，。？！）。"""
    return re.sub(r'[^\u4e00-\u9fffA-Za-z0-9 ]', '', s or '').strip()


def edit_distance(a, b):
    d = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, cb in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (ca != cb))
    return d[-1]


class Models:
    """模型的惰性加载。目录结构见 audio/setup.sh。任何一步缺模型都会抛 RuntimeError，由调用方降级。"""

    def __init__(self, root, threads=4):
        self.root = root
        self.threads = threads
        self.asr_threads = 1
        self._tts = {}
        self._asr = None
        self._lex = None
        try:
            import sherpa_onnx  # noqa
            self.so = sherpa_onnx
        except Exception as e:  # pragma: no cover
            raise RuntimeError(f'没有安装 sherpa-onnx（{e}）')

    def path(self, *p):
        return os.path.join(self.root, *p)

    def tts(self, engine):
        if engine in self._tts:
            return self._tts[engine]
        so = self.so
        if engine.startswith('kokoro'):
            d = self.path('kokoro-multi-lang-' + engine.split('-', 1)[1])
            if not os.path.exists(os.path.join(d, 'model.onnx')):
                raise RuntimeError(f'缺少 TTS 模型目录 {d}')
            cfg = so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(
                kokoro=so.OfflineTtsKokoroModelConfig(
                    model=f'{d}/model.onnx', voices=f'{d}/voices.bin', tokens=f'{d}/tokens.txt', data_dir=f'{d}/espeak-ng-data',
                    dict_dir=f'{d}/dict', lexicon=f'{d}/lexicon-us-en.txt,{d}/lexicon-zh.txt'),
                num_threads=self.threads, provider='cpu'),
                rule_fsts=','.join(f'{d}/{f}' for f in ('date-zh.fst', 'number-zh.fst', 'phone-zh.fst')), max_num_sentences=1)
            names = self._kokoro_names(engine)
        elif engine == 'melo':
            d = self.path('vits-melo-tts-zh_en')
            if not os.path.exists(os.path.join(d, 'model.onnx')):
                raise RuntimeError(f'缺少 TTS 模型目录 {d}')
            cfg = so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(
                vits=so.OfflineTtsVitsModelConfig(model=f'{d}/model.onnx', lexicon=f'{d}/lexicon.txt', tokens=f'{d}/tokens.txt', dict_dir=f'{d}/dict'),
                num_threads=self.threads, provider='cpu'),
                rule_fsts=','.join(f'{d}/{f}' for f in ('date.fst', 'number.fst', 'phone.fst')), max_num_sentences=8)
            names = {'melo': 0}
        else:
            raise RuntimeError(f'未知 TTS 引擎 {engine}')
        self._tts[engine] = (so.OfflineTts(cfg), names)
        return self._tts[engine]

    @staticmethod
    def _kokoro_names(engine):
        if engine.endswith('v1_0'):
            return {'zf_xiaobei': 45, 'zf_xiaoni': 46, 'zf_xiaoxiao': 47, 'zf_xiaoyi': 48, 'zm_yunjian': 49, 'zm_yunxi': 50, 'zm_yunxia': 51, 'zm_yunyang': 52}
        zf = [1, 2, 3, 4, 5, 6, 7, 8, 17, 18, 19, 21, 22, 23, 24, 26, 27, 28, 32, 36, 38, 39, 40, 42, 43, 44, 46, 47, 48, 49, 51, 59, 60, 67, 70, 71, 72,
              73, 74, 75, 76, 77, 78, 79, 83, 84, 85, 86, 87, 88, 90, 92, 93, 94, 99]
        zm = [9, 10, 11, 12, 13, 14, 15, 16, 20, 25, 29, 30, 31, 33, 34, 35, 37, 41, 45, 50, 52, 53, 54, 55, 56, 57, 58, 61, 62, 63, 64, 65, 66, 68,
              69, 80, 81, 82, 89, 91, 95, 96, 97, 98, 100]
        names = {'af_maple': 0, 'af_sol': 1, 'bf_vale': 2}
        for i, k in enumerate(zf):
            names[f'zf_{k:03d}'] = 3 + i
        for i, k in enumerate(zm):
            names[f'zm_{k:03d}'] = 3 + len(zf) + i
        return names

    def asr(self):
        if self._asr is None:
            so = self.so
            recs = []
            d = self.path('sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17')
            if os.path.exists(f'{d}/model.int8.onnx'):
                recs.append(('sensevoice', so.OfflineRecognizer.from_sense_voice(
                    model=f'{d}/model.int8.onnx', tokens=f'{d}/tokens.txt', num_threads=self.asr_threads, use_itn=False, language='zh')))
            d = self.path('sherpa-onnx-paraformer-zh-small-2024-03-09')
            if os.path.exists(f'{d}/model.int8.onnx'):
                recs.append(('paraformer', so.OfflineRecognizer.from_paraformer(
                    paraformer=f'{d}/model.int8.onnx', tokens=f'{d}/tokens.txt', num_threads=self.asr_threads)))
            self._asr = recs
        return self._asr

    def lexicon(self):
        """汉字 → 无声调注音（取 Kokoro 词典里的单字读音），用来做“同音字不算错”的比较。"""
        if self._lex is None:
            lex = {}
            for ver in ('v1_1', 'v1_0'):
                p = self.path(f'kokoro-multi-lang-{ver}', 'lexicon-zh.txt')
                if os.path.exists(p):
                    with open(p, encoding='utf8') as f:
                        for line in f:
                            parts = line.split()
                            if len(parts) >= 2 and len(parts[0]) == 1 and parts[0] not in lex:
                                lex[parts[0]] = ''.join(x for x in parts[1:] if not x.isdigit())
                    break
            self._lex = lex
        return self._lex


class Voice:
    def __init__(self, models, cache_dir, warn):
        self.m = models
        self.cache = os.path.join(cache_dir, 'tts')
        os.makedirs(self.cache, exist_ok=True)
        self.asr_cache = os.path.join(cache_dir, 'asr')
        os.makedirs(self.asr_cache, exist_ok=True)
        self.warn = warn
        self.have_rubberband = None
        self.synth_calls = 0
        self.cache_hits = 0

    # ---------- TTS ----------
    def synth(self, engine, voice, text, speed=1.0):
        """返回 48 kHz 单声道 float64。"""
        key = hashlib.sha1(f'{engine}|{voice}|{speed:.3f}|{text}'.encode('utf8')).hexdigest()[:20]
        path = os.path.join(self.cache, key + '.npy')
        if os.path.exists(path):
            self.cache_hits += 1
            return np.load(path)
        tts, names = self.m.tts(engine)
        if voice not in names:
            raise RuntimeError(f'引擎 {engine} 里没有音色 {voice}')
        a = tts.generate(text, sid=names[voice], speed=float(speed))
        x = np.asarray(a.samples, dtype=np.float64)
        x = dsp.resample(x, a.sample_rate, SR)
        np.save(path, x.astype(np.float32))
        self.synth_calls += 1
        return x

    # ---------- ASR ----------
    def listen(self, x):
        """两个 ASR 各听一遍，返回 {模型名: 纯汉字文本}。"""
        y = dsp.resample(x, SR, ASR_SR).astype(np.float32)
        # ASR 结果按音频内容哈希缓存（重建时大部分候选没变，不必重听）
        ck = os.path.join(self.asr_cache, hashlib.sha1(y.tobytes()).hexdigest()[:24] + '.json')
        if os.path.exists(ck):
            try:
                with open(ck, encoding='utf8') as f:
                    return json.load(f)
            except Exception:
                pass
        pad = np.zeros(int(0.3 * ASR_SR), dtype=np.float32)
        y = np.concatenate([pad, y, pad])
        pk = np.max(np.abs(y)) + 1e-9
        y = y / pk * 0.5
        out = {}
        for name, rec in self.m.asr():
            s = rec.create_stream()
            s.accept_waveform(ASR_SR, y)
            rec.decode_stream(s)
            out[name] = han(s.result.text)
        if out:
            with open(ck, 'w', encoding='utf8') as f:
                json.dump(out, f, ensure_ascii=False)
        return out

    def cer(self, heard, ref):
        """返回 (字级 CER, 拼音级 CER)。拼音级不计声调，同音字不算错。"""
        ref = han(ref)
        if not ref:
            return 0.0, 0.0
        lex = self.m.lexicon()
        c = edit_distance(heard, ref) / len(ref)
        p = edit_distance([lex.get(ch, ch) for ch in heard], [lex.get(ch, ch) for ch in ref]) / len(ref)
        return c, p

    def judge(self, x, ref):
        """→ dict(heard={..}, cer=最好的字级, pcer=最好的拼音级)。任一 ASR 听对即认为可懂。"""
        heard = self.listen(x)
        if not han(ref):
            return {'heard': heard, 'cer': None, 'pcer': None}
        best = (9.0, 9.0)
        for h in heard.values():
            c, p = self.cer(h, ref)
            if (p, c) < (best[1], best[0]):
                best = (c, p)
        return {'heard': heard, 'cer': round(best[0], 3), 'pcer': round(best[1], 3)}

    # ---------- 切分 / 修剪 ----------
    @staticmethod
    def _env(x, win=0.010, hop=0.005):
        w, h = int(win * SR), int(hop * SR)
        if len(x) < w:
            return np.zeros(1), h
        cs = np.concatenate([[0.0], np.cumsum(x * x)])
        idx = np.arange(0, len(x) - w, h)
        return np.sqrt((cs[idx + w] - cs[idx]) / w), h

    @classmethod
    def active(cls, x, rel_db=-32.0):
        """逐帧“有声”标记。"""
        e, h = cls._env(x)
        thr = max(e.max() * dsp.db(rel_db), 2e-4)
        return e > thr, h

    @classmethod
    def trim(cls, x, pre=0.004, post=0.03):
        act, h = cls.active(x)
        idx = np.nonzero(act)[0]
        if len(idx) == 0:
            return x[:0]
        a = max(0, idx[0] * h - int(pre * SR))
        b = min(len(x), idx[-1] * h + int(0.01 * SR) + int(post * SR))
        y = x[a:b].copy()
        return dsp.fade(y, min(pre, 0.004), min(post, 0.03))

    @classmethod
    def split(cls, x, n, min_gap=0.045):
        """在最长的 n-1 个停顿处把一句切成 n 段；停顿不够则返回 None。"""
        act, h = cls.active(x)
        idx = np.nonzero(act)[0]
        if len(idx) == 0:
            return None
        gaps = []
        start = idx[0]
        runs = []
        prev = idx[0]
        for k in idx[1:]:
            if (k - prev) * h / SR >= min_gap:
                runs.append((start, prev))
                gaps.append((k - prev) * h / SR)
                start = k
            prev = k
        runs.append((start, prev))
        if len(runs) < n:
            return None
        if n == 1:
            return [cls.trim(x)], []
        order = sorted(range(len(gaps)), key=lambda i: -gaps[i])[: n - 1]
        cuts = sorted(order)
        segs, used = [], []
        s = 0
        for c in cuts + [len(runs) - 1]:
            a = runs[s][0] * h
            b = runs[c][1] * h + int(0.012 * SR)
            segs.append(cls.trim(x[max(0, a - int(0.02 * SR)):min(len(x), b + int(0.06 * SR))]))
            s = c + 1
        used = [round(gaps[c], 3) for c in cuts]
        return segs, used

    # ---------- 伸缩 / 变调 ----------
    def stretch(self, x, tempo=1.0, semitones=0.0):
        """tempo>1 变快。优先用 ffmpeg 的 rubberband（保音高伸缩 + 变调），没有则退回 atempo（不变调）。"""
        if abs(tempo - 1) < 0.004 and abs(semitones) < 0.01:
            return x
        if len(x) < int(0.05 * SR):
            return x
        if self.have_rubberband is None:
            r = subprocess.run(['ffmpeg', '-hide_banner', '-filters'], capture_output=True, text=True)
            self.have_rubberband = ' rubberband ' in r.stdout
            if not self.have_rubberband:
                self.warn('ffmpeg 没有 rubberband 滤镜：改用 atempo，角色的变调设置被忽略')
        pad = np.zeros(int(0.15 * SR))
        src = np.concatenate([pad, x, pad]).astype(np.float32)
        if self.have_rubberband:
            flt = f'rubberband=tempo={tempo:.5f}:pitch={2 ** (semitones / 12):.5f}:transients=smooth:detector=soft:window=short'
        else:
            flt = f'atempo={tempo:.5f}'
        p = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0',
                            '-af', flt, '-f', 'f32le', '-ar', str(SR), '-ac', '1', 'pipe:1'], input=src.tobytes(), capture_output=True)
        if p.returncode != 0 or len(p.stdout) < 16:
            self.warn('时间伸缩失败，保持原样：' + p.stderr.decode('utf8', 'ignore')[:200])
            return x
        y = np.frombuffer(p.stdout, dtype=np.float32).astype(np.float64)
        return self.trim(y)

    @staticmethod
    def speech_len(x):
        act, h = Voice.active(x)
        idx = np.nonzero(act)[0]
        return 0.0 if len(idx) == 0 else (idx[-1] - idx[0] + 2) * h / SR

    # ---------- 纯元音的喊声 ----------
    @staticmethod
    def vowel_ah(char, d, key, shout=True):
        """“啊——！”这种纯元音的惊叫，TTS 基本念不对（实测会念成“嗯”甚至“不要”）。
        这里用 声门脉冲 + /a/ 共振峰 直接合成一声“啊”作为候选；两个 ASR 都能把它听成“啊”。
        它不是 TTS 的那个嗓子，质感偏合成——只在 TTS 候选回听不对时才会被选中，并在清单里标明 strategy=vowel-synth。"""
        from . import sfx
        rng = dsp.rng_of('ah', key, char.get('voice'))
        female = char.get('gender') != 'male'
        child = char.get('age') == 'child'
        f0 = (420.0 if child else 330.0) if female else (300.0 if child else 190.0)
        sc = (1.2 if child else 1.12) if female else (1.1 if child else 0.95)
        n = int(d * SR)
        t = np.arange(n) / SR
        u = t / d
        f = f0 * ((0.82 + 0.3 * np.minimum(1, u / 0.18) - 0.22 * u ** 2) if shout else (1.05 - 0.25 * u))
        f = f * (1 + 0.012 * np.sin(2 * math.pi * 6.1 * t) * np.minimum(1, t / 0.2)) * (1 + 0.004 * dsp.smooth_random(n, 25, rng))
        ph = 2 * math.pi * np.cumsum(f) / SR
        glot = sum(np.sin(h * ph + 0.3 * h) / h ** 1.15 for h in range(1, int(9000 / f0)))
        x = sfx._formants(glot, [880 * sc, 1250 * sc, 2750 * sc, 3600 * sc], [7, 8, 9, 9], [1, 0.7, 0.3, 0.15])
        br = sfx._formants(dsp.noise(n, rng, 'pink'), [900 * sc, 1400 * sc, 2700 * sc], [3, 3, 3], [1, 0.6, 0.3])
        x = x / (np.max(np.abs(x)) + 1e-9) + 0.12 * br / (np.max(np.abs(br)) + 1e-9)
        x = dsp.lp(x, 6000, 2)                         # 和 TTS 的带宽接近一点，免得比旁边的台词亮太多
        return dsp.fade(x * dsp.env_ahd(n, 0.025, d * 0.45, d * 0.5), 0.004, 0.05) * 0.3

    # ---------- 一句台词 ----------
    def candidates(self, char, phrases, speed):
        """为一句台词的每个短语生成候选音频：{短语序号: [(策略名, 音频)]}"""
        eng, vo = char['engine'], char['voice']
        n = len(phrases)
        out = {i: [] for i in range(n)}
        texts = [speakable(p['text']) for p in phrases]
        ends = [SEP.get((p.get('end') or '')[:1], '，') for p in phrases]
        # line：整句合成（短语间用逗号/句号隔开），按停顿切
        if n > 1:
            line = ''.join(t + (e if i < n - 1 else (e if e != '，' else '。')) for i, (t, e) in enumerate(zip(texts, ends)))
            for variant, txt in (('line', line), ('line-comma', '，'.join(texts) + ('？' if ends[-1] == '？' else '。'))):
                try:
                    r = self.split(self.synth(eng, vo, txt, speed), n)
                except RuntimeError:
                    raise
                if r:
                    for i, seg in enumerate(r[0]):
                        out[i].append((variant, seg))
                if r:
                    break
        for i, (t, e) in enumerate(zip(texts, ends)):
            final = e if e != '，' else ('，' if i < n - 1 or (phrases[i].get('end') or '') in ('…', '、', '，') else '。')
            # solo：单独合成
            out[i].append(('solo', self.trim(self.synth(eng, vo, t + final, speed))))
            # carrier：自己重复一遍当上下文，再切开；句末短语取后半（句末语调），句中短语取前半
            if len(han(t)) == len(t) and len(t) <= 3:
                r = self.split(self.synth(eng, vo, t + '，' + t + (final if final != '，' else '。'), speed), 2)
                if r:
                    out[i].append(('carrier', r[0][1] if final != '，' else r[0][0]))
                if final == '？':
                    r = self.split(self.synth(eng, vo, t + '？' + t + '？', speed), 2)
                    if r:
                        out[i].append(('carrier-q', r[0][1]))
            if t and set(t) <= set('啊'):
                slot = phrases[i]['t1'] - phrases[i]['t0']
                d = float(np.clip(slot * 1.25, 0.42, 0.58)) * min(len(t), 2)
                out[i].append(('vowel-synth', self.vowel_ah(char, d, f"{phrases[i].get('t0')}", shout=True)))
                out[i].append(('vowel-synth-fall', self.vowel_ah(char, d, f"{phrases[i].get('t0')}", shout=False)))
        return out

    def render_line(self, char, say, next_t0, opts):
        """合成一句台词。返回 (短语结果列表, 报告)。短语结果: dict(t0, audio(48k mono), report)"""
        phrases = say.get('phrases') or [{'t0': say['t0'], 't1': say['t1'], 'text': say['text'], 'end': ''}]
        phrases = [p for p in phrases if speakable(p['text'])]
        if not phrases:
            return [], {'who': say['who'], 'text': say['text'], 'skipped': '没有可读的文字', 'phrases': []}
        tone = say.get('tone') or 'normal'
        t_gain, t_slow, t_shelf = TONES.get(tone, TONES['normal'])
        if tone not in TONES:
            self.warn(f'未知语气 {tone!r}，按 normal 处理')
        slots = [p['t1'] - p['t0'] for p in phrases]
        pace = float(char.get('pace', 1.0))
        pitch = float(char.get('pitch', 0.0))
        max_fast, max_slow = opts.get('maxFast', 1.3), opts.get('maxSlow', 0.92)

        def pick(speed):
            cands = self.candidates(char, phrases, speed)
            chosen = []
            for i, p in enumerate(phrases):
                best = None
                for bias, (name, seg) in enumerate(cands[i]):
                    if len(seg) < int(0.04 * SR):
                        continue
                    j = self.judge(seg, p['text'])
                    d = self.speech_len(seg)
                    nsyl = max(1, len(han(p['text'])) + len(re.findall(r'[A-Za-z]+|[0-9]', p['text'])))
                    per = d / nsyl
                    # 时长离谱（每字 <0.09s 或 >0.6s）多半是切错了或带了尾音
                    odd = 1.0 if (per < 0.09 or per > 0.6) else 0.0
                    cost = (j['pcer'] or 0.0) * 10 + (j['cer'] or 0.0) * 2 + odd * 5 + abs(math.log(max(d, 0.05) / max(slots[i], 0.05))) * 0.6 + bias * 0.05
                    if best is None or cost < best[0]:
                        best = (cost, name, seg, j, d)
                chosen.append(best)
            return chosen

        # 第一遍：自然语速，量出各短语的自然时长，决定 TTS 语速
        first = pick(1.0 * pace)
        if any(c is None for c in first):
            return [], {'who': say['who'], 'text': say['text'], 'error': 'TTS 没有产出可用音频', 'phrases': []}
        nat = [c[4] for c in first]
        want = [s * t_slow for s in slots]
        f_line = sum(nat) / max(sum(want), 0.05)
        speed = float(np.clip(f_line, 0.95, 1.25)) * pace
        speed = round(speed * 20) / 20.0            # 量化到 0.05，提高缓存命中
        chosen = first
        if abs(speed - pace) > 0.03:
            second = pick(speed)
            # 换语速后如果可懂度变差，就退回自然语速
            if all(c is not None for c in second) and sum(c[3]['pcer'] or 0 for c in second) <= sum(c[3]['pcer'] or 0 for c in first) + 1e-6:
                chosen = second
                if speed > pace:
                    # 单字短语调快语速参数常常并不变短（有时反而更长）：这种短语保留自然语速的那一版
                    # 反过来，短语对语速参数反应过头（实际快了不止 maxFast 倍）时，也退回自然语速那一版，交给后面的伸缩（有上限）
                    chosen = [f if ((s2[4] >= f[4] * 0.97 or f[4] / max(s2[4], 0.05) > max_fast + 0.02) and (f[3]['pcer'] or 0) <= (s2[3]['pcer'] or 0)) else s2
                              for f, s2 in zip(first, second)]
            else:
                speed = pace
        results, reps = [], []
        for i, (p, c) in enumerate(zip(phrases, chosen)):
            cost, strat, seg, j, d = c
            slot = slots[i]
            nxt = phrases[i + 1]['t0'] if i + 1 < len(phrases) else next_t0
            # room：到下一个短语开口之前最多能占多长（留 60ms 换气）
            room = max(slot, (nxt - p['t0'] - 0.06) if nxt is not None else slot * 1.6)
            target = min(want[i], room, slot + 0.05)      # 语气带来的放慢不能把声音拖出口型太多
            # TTS 自身实际加快/放慢了多少：按“自然时长 ÷ 这次合成的时长”实测，而不是相信语速参数
            # （单字短语调语速参数几乎不变短，按参数记账会少压、还会把加速倍数报错）
            sp_ratio = float(np.clip(nat[i] / max(d, 0.05), 1.0, 1.4) if speed >= pace else np.clip(nat[i] / max(d, 0.05), 0.75, 1.0))
            r = d / max(target, 0.05)
            # 总加速（TTS 语速 × 伸缩）不超过 maxFast；塞不进口型时段时，宁可让尾音拖到嘴闭上之后（只要不撞上下一句）
            r_c = float(np.clip(r, max_slow / min(sp_ratio, 1.0), max(1.0, max_fast / sp_ratio)))
            if d / r_c > room + 0.01:                      # 真的会撞上下一个短语：破例再快一点，并标记
                r_c = float(min(d / room, 1.5 / sp_ratio))
            if strat.startswith('vowel-synth'):
                r_c = 1.0                                  # 合成的“啊”已经按需要的长度生成，不再伸缩
                seg2 = seg
            else:
                seg2 = self.stretch(seg, r_c, pitch)
            d2 = self.speech_len(seg2)
            total_fast = sp_ratio * r_c
            j2 = self.judge(seg2, p['text'])
            need = nat[i] / max_fast                       # 不超过 1.3 倍速所需的最短口型时段
            rep = {
                'text': p['text'], 't0': round(p['t0'], 3), 'slot': round(slot, 3), 'natural': round(nat[i], 3),
                'strategy': strat, 'tts_speed': round(speed, 2), 'stretch': round(r_c, 3), 'final': round(d2, 3),
                'overrun': round(d2 - slot, 3), 'speedup_total': round(total_fast, 2),
                'heard': j2['heard'], 'cer': j2['cer'], 'pcer': j2['pcer'],
            }
            if total_fast > max_fast + 0.02:
                rep['fit'] = 'rushed'                      # 为了不撞下一句被迫超速
            elif d2 > slot + 0.09:
                rep['fit'] = 'overrun'                     # 语速正常，但声音比口型长出一截
            else:
                rep['fit'] = 'ok'
            if rep['fit'] != 'ok':
                rep['need_slot'] = round(need, 3)
                rep['comfortable_slot'] = round(nat[i] / 1.1, 3)
            results.append({'t0': p['t0'], 'audio': seg2, 'tone': (t_gain, t_shelf)})
            reps.append(rep)
        return results, {'who': say['who'], 'text': say['text'], 'tone': tone, 'voice': f"{char['engine']}/{char['voice']}", 'phrases': reps}


def assign_voices(ev, conf, warn):
    """角色 → 音色配置。优先 voices.json 的 characters；否则按 cast 的 voice（性别/年龄）从 casting 里取本场还没用过的音色。"""
    chars = {}
    order = []
    hints = {}
    for s in ev.get('says', []):
        if s['who'] not in order:
            order.append(s['who'])
        hints.setdefault(s['who'], s.get('voice'))
    for s in ev.get('sfx', []):
        if s.get('who') and s['who'] not in order:
            order.append(s['who'])
    for who, h in (ev.get('castVoices') or {}).items():      # build.mjs 额外给的：没有台词的角色也有性别
        hints.setdefault(who, h)
        if hints.get(who) is None:
            hints[who] = h
    casting = conf.get('casting') or {}
    taken = set()
    G = {'f': 'female', 'female': 'female', 'm': 'male', 'male': 'male'}
    for k, who in enumerate(order):
        c = (conf.get('characters') or {}).get(who)
        hint = hints.get(who)
        gender = age = None
        if isinstance(hint, dict):
            gender, age = G.get(str(hint.get('gender', '')).lower()), hint.get('age')
        elif isinstance(hint, str):
            gender = 'female' if re.search(r'female|woman|girl|女', hint) else ('male' if re.search(r'male|man|boy|男', hint) else None)
            age = next((x for x in ('child', 'young', 'adult', 'old') if x in hint), None)
        if c and (gender is None or c.get('gender') in (None, gender)):
            chars[who] = dict(c)
            taken.add((c.get('engine'), c.get('voice')))
            continue
        if gender is None:
            gender = 'female' if k % 2 == 0 else 'male'
            warn(f'角色 {who!r} 没有音色配置，也看不出性别：暂按 {gender} 处理（请在 audio/voices.json 的 characters 里补上）')
        age = age if age in ('child', 'young', 'adult', 'old') else 'adult'
        pool = casting.get(f'{gender}_{age}') or casting.get(f'{gender}_adult') or []
        if not pool:
            warn(f'voices.json 的 casting 里没有 {gender}_{age}，角色 {who!r} 无法配音')
            continue
        pick = next((x for x in pool if (x.get('engine'), x.get('voice')) not in taken), pool[0])
        taken.add((pick.get('engine'), pick.get('voice')))
        chars[who] = dict(pick, gender=gender, age=age)
    return chars


def build(ev, chars, models_dir, cache_dir, opts, warn):
    """合成全部台词。返回 (干声立体声缓冲[已按 x 定位], 报告)。失败时抛 RuntimeError。"""
    models = Models(models_dir, threads=opts.get('threads', 4))
    v = Voice(models, cache_dir, warn)
    if not models.asr():
        warn('没有找到 ASR 模型：无法做回听自检，候选只能按时长挑选')
    n = dsp.secs(ev['dur'])
    out = np.zeros((n, 2))
    says = sorted(ev.get('says', []), key=lambda s: s['t0'])
    lines = []
    placed = []
    for k, s in enumerate(says):
        char = chars.get(s['who'])
        if not char:
            warn(f"角色 {s['who']!r} 没有可用音色，台词「{s['text']}」未合成")
            continue
        # 这句话最多能拖到什么时候：同一角色的下一句是硬限制；别的角色的下一句允许叠 0.2 s；
        # 剧本本来就让两人同时开口（对方在这句话的口型结束前就开口）时，不拿对方当限制。
        end = s.get('t1', s['t0'])
        first_t0 = lambda q: (q['phrases'][0]['t0'] if q.get('phrases') else q['t0'])
        same = [first_t0(q) for q in says[k + 1:] if q['who'] == s['who']]
        other = [first_t0(q) + 0.2 for q in says[k + 1:] if q['who'] != s['who'] and first_t0(q) >= end - 0.01]
        lim = [t for t in (same[:1] + other[:1])]
        nxt = min(lim) if lim else None
        res, rep = v.render_line(char, s, nxt, opts)
        # 每句台词统一归一到同一有声 RMS，再加语气增益
        if res:
            cat = np.concatenate([r['audio'] for r in res])
            act, h = v.active(cat, -25)
            e, _ = v._env(cat)
            rms = math.sqrt(float(np.mean(e[act] ** 2))) if act.any() else 1e-3
            g = dsp.db(opts.get('rms', -21.0)) / max(rms, 1e-5)
            pn = dsp.x_to_pan(float(s.get('x') or 0.0))
            f_hp = 75.0 if char.get('gender') == 'male' else 110.0
            line_buf_t0 = res[0]['t0']
            for r in res:
                a = dsp.hp(r['audio'] * g * dsp.db(r['tone'][0]), f_hp, 2)
                if abs(r['tone'][1]) > 0.1:
                    a = dsp.shelf(a, 5000, r['tone'][1], 'high')
                a = dsp.fade(a, 0.003, 0.02)
                # 让“有声起点”对准 t0：trim 留了 4ms 的前导
                dsp.place(out, dsp.pan(a, pn), r['t0'] - 0.004)
                placed.append((r['t0'], a))
            # 整句回听（带上下文，比逐短语更可靠）
            L = dsp.secs(res[-1]['t0'] - line_buf_t0) + len(res[-1]['audio']) + 100
            lb = np.zeros(L)
            for r in res:
                i = dsp.secs(r['t0'] - line_buf_t0)
                lb[i:i + len(r['audio'])] += r['audio']
            j = v.judge(lb, s['text'])
            rep['line_heard'] = j['heard']
            rep['line_cer'] = j['cer']
            rep['line_pcer'] = j['pcer']
        lines.append(rep)
    return out, {'lines': lines, 'tts_calls': v.synth_calls, 'cache_hits': v.cache_hits,
                 'asr_models': [n_ for n_, _ in models.asr()], 'rubberband': v.have_rubberband}
