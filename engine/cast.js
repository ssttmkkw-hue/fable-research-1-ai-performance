// 角色造型（数据）。同一副骨架，换体型、发型、服装、五官参数。
import { makeBody } from './puppet.js';

const baseLook = {
  sclera: '#fbf7ef', iris: '#5b3a26', pupil: '#1d1210', lash: '#2a1c1a', lineCol: '#5a3a30',
  mouthCol: '#7a3b34', mouthIn: '#5a2422', tongue: '#d9776c', blushCol: '#e8776a', blush: 0.28,
  ears: true,
};

export const CAST = {
  xiaoman: {
    name: '小满', desc: '二十岁上下的女孩：米色大衣、红围巾、短发', persona: 'earnest', voice: { gender: 'f', age: 'young', pace: 1.02 },
    body: makeBody({ scale: 0.96, dims: { shW: 0.135, hipW: 0.08, chestD: 0.1, bellyD: 0.105, waistW: 0.125, hemW: 0.2, hemD: 0.16, hemLen: 0.27 } }),
    look: {
      ...baseLook, ears: false,
      skin: '#f3cfb1', skinShade: '#e3b294', lid: '#eec3a4',
      coat: '#e6d7bb', coatDark: '#b9a888', sleeve: '#e6d7bb', cuff: '#c9b792', pants: '#39445a', shoe: '#6a4433',
      placket: true, buttons: true, button: '#8a6a4a',
      scarf: { color: '#c9463a', dark: '#9c3028', tail: 0.3 },
      hair: {
        color: '#3b2a27', faceLat: -0.26, faceA: 1.02,
        back: [{ f: -0.2, u: -0.02, rx: 1.02, ry: 1.06 }, { f: -0.3, u: -0.42, rx: 0.9, ry: 0.72, lag: 0.25 }],
        fringe: [{ lon: -0.45, lat: 0.78, a: 0.52 }, { lon: 0.3, lat: 0.86, a: 0.56 }, { lon: 0.9, lat: 0.6, a: 0.4 }, { lon: -1.0, lat: 0.55, a: 0.42 }],
        locks: [{ lon: -1.12, lat: -0.05, w: 0.13, h: 0.42 }, { lon: 1.12, lat: -0.05, w: 0.13, h: 0.42 }],
      },
      eye: { lon: 0.4, lat: -0.06, rx: 0.165, ry: 0.215, pupil: 0.125, lashW: 0.05, wing: true },
      brow: { y: 0.36, w: 0.3, t: 0.042, arch: 0.02, droop: 0.01 }, browCol: '#3b2a27',
      nose: { lat: -0.3, out: 0.04, rx: 0.05, ry: 0.04 },
      mouth: { lat: -0.6, w: 0.13, h: 0.17, t: 0.034 }, chin: { lat: -1.0, rx: 0.4, ry: 0.36 },
      torso: { shK: 0.95, chestK: 1.0, waistK: 0.98, hipK: 1.05, hemK: 1.0 },
    },
  },
  laozhou: {
    name: '老周', desc: '六十岁上下的父亲：橄榄绿棉衣、鸭舌帽、灰胡子', persona: 'steady', gaitStyle: 'old', speedK: 0.85, voice: { gender: 'm', age: 'old', pace: 0.92 },
    body: makeBody({ scale: 1.04, dims: { shW: 0.185, hipW: 0.095, chestD: 0.135, bellyD: 0.155, waistW: 0.185, hemW: 0.2, hemD: 0.165, hemLen: 0.14 } }),
    look: {
      ...baseLook, blush: 0.2, blushCol: '#d9705c',
      skin: '#e2b08c', skinShade: '#c98f6c', lid: '#d9a27d',
      coat: '#6f7355', coatDark: '#4d5139', sleeve: '#6f7355', cuff: '#4d5139', pants: '#3a3b44', shoe: '#2c2622',
      placket: true, buttons: true, button: '#3c3f2c', collar: '#8a8468',
      hair: { color: '#b9b4ab', scalp: '#b9b4ab', faceLat: -0.25, faceA: 1.3, back: [] },
      cap: { color: '#4a5560', brim: '#3a434c', lat: 1.05, a: 0.98, brimLat: 0.6, brimOut: 0.1, brimW: 0.52, brimH: 0.24, button: true },
      eye: { lon: 0.4, lat: -0.1, rx: 0.13, ry: 0.15, pupil: 0.095, lashW: 0.036, bag: true },
      brow: { y: 0.27, w: 0.3, t: 0.075, arch: 0.012, droop: 0.035 }, browCol: '#a9a49a',
      nose: { lat: -0.3, out: 0.09, rx: 0.115, ry: 0.1, color: '#d59a78', hi: true },
      mustache: { lat: -0.52, w: 0.25, h: 0.12, color: '#c2bdb3' },
      mouth: { lat: -0.72, w: 0.12, h: 0.14, t: 0.03 }, chin: { lat: -1.02, rx: 0.52, ry: 0.36 },
      wrinkle: true,
      torso: { shK: 1.0, chestK: 1.02, waistK: 1.05, hipK: 1.08 },
    },
  },

  // ——— 以下角色用到的可选造型字段见本文件末尾的说明 ———
  ashu: {
    name: '阿树', desc: '二十二岁的腼腆男生：高高瘦瘦、圆框眼镜、乱蓬蓬的短发、藏青连帽外套配卡其裤', persona: 'shy', voice: { gender: 'm', age: 'young', pace: 0.98 },
    gait: { armSwing: 0.1 },
    body: makeBody({ scale: 1.1, dims: { headR: 0.242, shW: 0.152, hipW: 0.085, chestD: 0.105, bellyD: 0.1, waistW: 0.132, hemW: 0.165, hemD: 0.13, hemLen: 0.1, armK: 0.92, legK: 0.92 } }),
    look: {
      ...baseLook, blush: 0.22,
      skin: '#f2d3b8', skinShade: '#e0b596', lid: '#ecc7a9',
      coat: '#42568c', coatDark: '#2c3b66', sleeve: '#42568c', cuff: '#2c3b66', pants: '#b5a37e', shoe: '#ece8de',
      placket: true,
      inner: { color: '#ecebe6', depth: 0.22, top: 0.05 },
      hood: { color: '#4f66a0', dark: '#2c3b66', strings: '#e6e4dc' },
      hair: {
        color: '#23222c', faceLat: -0.35, faceA: 1.45,
        back: [{ f: -0.16, u: 0.1, rx: 1.0, ry: 1.0 }],
        fringe: [{ lon: 0, lat: 1.45, a: 0.82 }, { lon: -0.3, lat: 0.86, a: 0.6 }, { lon: 0.5, lat: 0.9, a: 0.56 }, { lon: 1.8, lat: 0.5, a: 0.55 }, { lon: -1.8, lat: 0.5, a: 0.55 }],
        spikes: [{ lon: 0.5, lat: 1.2, len: 0.2, w: 0.26, bend: 0.1 }, { lon: -0.5, lat: 1.25, len: 0.24, w: 0.26, bend: -0.06 }, { lon: 1.35, lat: 0.95, len: 0.2, w: 0.24, bend: 0.1 }, { lon: -1.4, lat: 0.85, len: 0.18, w: 0.24, bend: -0.1 }, { lon: 2.5, lat: 0.9, len: 0.2, w: 0.26, bend: 0.08 }, { lon: -2.5, lat: 0.8, len: 0.2, w: 0.26 }, { lon: 3.1, lat: 0.25, len: 0.14, w: 0.26, bend: -0.08 }],
        locks: [{ lon: -0.3, lat: 0.6, w: 0.085, h: 0.17, rot: 0.35 }, { lon: 0.12, lat: 0.66, w: 0.08, h: 0.15, rot: -0.3 }],
      },
      glasses: { color: '#2b2f3d', rx: 0.2, ry: 0.19, lw: 0.03, lens: 'rgba(255,255,255,0.16)' },
      eye: { lon: 0.4, lat: -0.08, rx: 0.135, ry: 0.165, pupil: 0.1, lashW: 0.036 },
      brow: { y: 0.33, w: 0.27, t: 0.05, arch: 0.012, droop: 0.02 }, browCol: '#23222c',
      nose: { lat: -0.3, out: 0.05, rx: 0.05, ry: 0.045 },
      mouth: { lat: -0.63, w: 0.11, h: 0.15, t: 0.03 }, chin: { lat: -1.02, rx: 0.38, ry: 0.37 },
      torso: { shK: 0.98, chestK: 1.0, waistK: 1.0, hipK: 0.95 },
    },
  },
  xiaohe: {
    name: '小禾', desc: '二十二岁的女孩：栗色长发披肩、薄荷绿开衫配粉色长裙，温柔爱笑', persona: 'bright', voice: { gender: 'f', age: 'young', pace: 1.04 },
    body: makeBody({ scale: 0.94, dims: { shW: 0.13, hipW: 0.08, chestD: 0.095, bellyD: 0.1, waistW: 0.12, hemW: 0.15, hemD: 0.125, hemLen: 0.07 } }),
    look: {
      ...baseLook, ears: false, blush: 0.32, iris: '#6b4a2e', mouthCol: '#b0524a',
      skin: '#f5d4b8', skinShade: '#e6b79b', lid: '#f0c8ab',
      coat: '#b5dcc6', coatDark: '#8cbfa4', sleeve: '#b5dcc6', cuff: '#8cbfa4', pants: '#dc9a94', shoe: '#8a5a44',
      placket: true, buttons: true, button: '#f6f1e2',
      inner: { color: '#fbf6ec', depth: 0.6, top: 0.06, lapel: '#8cbfa4', lapelW: 0.02 },
      skirt: { color: '#dd9c96', dark: '#c58480', len: 0.36, w: 0.2, d: 0.165, pleats: 5 },
      pantLen: 0, sock: { color: '#f6f2ea', len: 0.34 },
      hair: {
        color: '#7a4a33', faceLat: -0.26, faceA: 1.02,
        back: [{ f: -0.18, u: 0.0, rx: 1.02, ry: 1.05 }],
        long: [{ f: -0.25, u: 0.0, rx: 0.98, ry: 0.9 }, { f: -0.3, u: -0.2, d: 1.3, rx: 0.8, ry: 0.5, lag: 0.6 }],
        fringe: [{ lon: -0.25, lat: 0.95, a: 0.62 }, { lon: 0.75, lat: 0.72, a: 0.5 }, { lon: -1.0, lat: 0.6, a: 0.45 }],
        locks: [{ lon: -1.08, lat: -0.1, w: 0.1, h: 0.5 }, { lon: 1.08, lat: -0.1, w: 0.1, h: 0.5 }],
        buns: [{ f: 0.62, u: 0.5, s: -0.62, r: 0.1, ry: 0.06, color: '#f2c14e' }],
      },
      eye: { lon: 0.4, lat: -0.07, rx: 0.16, ry: 0.2, pupil: 0.12, lashW: 0.048, wing: true },
      brow: { y: 0.36, w: 0.28, t: 0.036, arch: 0.03, droop: 0.0 }, browCol: '#6a3f2c',
      nose: { lat: -0.3, out: 0.04, rx: 0.045, ry: 0.038 },
      mouth: { lat: -0.6, w: 0.12, h: 0.17, t: 0.032 }, chin: { lat: -1.0, rx: 0.4, ry: 0.36 },
      torso: { shK: 0.95, chestK: 1.0, waistK: 0.98, hipK: 1.0 },
    },
  },
  daliu: {
    name: '大刘', desc: '四十岁的胖大叔：圆肚子、发际线靠后、蓝白条纹家居服配拖鞋，乐呵呵的', persona: 'jolly', gaitStyle: 'heavy', speedK: 0.92, voice: { gender: 'm', age: 'adult', pace: 1.0 },
    body: makeBody({ scale: 1.02, dims: { headR: 0.25, shW: 0.18, hipW: 0.1, chestD: 0.15, bellyD: 0.235, waistW: 0.24, hemW: 0.225, hemD: 0.2, hemLen: 0.07, armK: 1.15, legK: 1.18 } }),
    look: {
      ...baseLook, blush: 0.32, blushCol: '#e27a62',
      skin: '#ecbb97', skinShade: '#d69a76', lid: '#e4ae89',
      coat: '#a9c7e6', coatDark: '#86a8cc', sleeve: '#a9c7e6', cuff: '#eef3f8', pants: '#a9c7e6', shoe: '#7a4d3a',
      stripes: { dir: 'v', color: '#eef3f8', gap: 0.058, w: 0.014 }, limbStripe: { color: '#eef3f8', w: 0.011, off: [-0.02, 0.02] },
      inner: { color: '#f6f2ea', depth: 0.42, top: 0.065, lapel: '#eef3f8', lapelW: 0.03 },
      placket: true, buttons: true, button: '#eef3f8',
      hair: {
        color: '#2b2523', scalp: '#2b2523', faceLat: -0.15, faceA: 1.5, back: [],
        fringe: [{ lon: 0, lat: 1.35, a: 0.72, color: '#ecbb97' }, { lon: 1.75, lat: 0.4, a: 0.7 }, { lon: -1.75, lat: 0.4, a: 0.7 }],
      },
      eye: { lon: 0.42, lat: -0.07, rx: 0.125, ry: 0.14, pupil: 0.095, lashW: 0.034 },
      brow: { y: 0.3, w: 0.26, t: 0.07, arch: 0.03, droop: 0.0 }, browCol: '#2b2523',
      nose: { lat: -0.3, out: 0.08, rx: 0.1, ry: 0.085, color: '#dd9f7c', hi: true },
      mouth: { lat: -0.66, w: 0.15, h: 0.17, t: 0.034 }, chin: { lat: -0.98, rx: 0.6, ry: 0.38 },
      smileLines: 0.16,
      torso: { shK: 0.98, chestK: 1.02, waistK: 1.0, hipK: 1.2, hipDK: 0.92 },
    },
  },
  amei: {
    name: '阿梅', desc: '四十岁的利落阿姨：烫卷的短发、细挑的眉、墨绿开衫卷着袖子、系珊瑚红围裙', persona: 'brisk', voice: { gender: 'f', age: 'adult', pace: 1.06 },
    body: makeBody({ scale: 0.97, dims: { shW: 0.15, hipW: 0.092, chestD: 0.115, bellyD: 0.13, waistW: 0.152, hemW: 0.2, hemD: 0.16, hemLen: 0.2 } }),
    look: {
      ...baseLook, blush: 0.26, mouthCol: '#a83e44', earring: '#e2b64f',
      skin: '#f0c9a8', skinShade: '#dba986', lid: '#e9bd9b',
      coat: '#2f7d6d', coatDark: '#215c50', sleeve: '#2f7d6d', cuff: '#215c50', pants: '#3f3a48', shoe: '#5a3a34',
      sleeveLen: 0.72,
      apron: { color: '#dc7f66', dark: '#b85c47', tie: '#f1dfc2', bibW: 0.07, w: 0.85, pocket: '#f1dfc2' },
      hair: {
        color: '#4a2a26', faceLat: -0.24, faceA: 1.04,
        back: [{ f: -0.15, u: 0.05, rx: 1.08, ry: 1.08 }, { f: -0.05, u: 1.0, s: 0, rx: 0.42, ry: 0.3 }, { f: -0.05, u: 0.85, s: 0.55, rx: 0.38, ry: 0.32 }, { f: -0.05, u: 0.85, s: -0.55, rx: 0.38, ry: 0.32 }, { f: -0.1, u: 0.3, s: 0.95, rx: 0.3, ry: 0.34 }, { f: -0.1, u: 0.3, s: -0.95, rx: 0.3, ry: 0.34 }, { f: -0.2, u: -0.3, s: 0.88, rx: 0.28, ry: 0.3 }, { f: -0.2, u: -0.3, s: -0.88, rx: 0.28, ry: 0.3 }],
        fringe: [{ lon: 0, lat: 1.02, a: 0.6 }, { lon: 0.62, lat: 0.78, a: 0.42 }, { lon: -0.62, lat: 0.78, a: 0.42 }, { lon: 1.2, lat: 0.35, a: 0.5 }, { lon: -1.2, lat: 0.35, a: 0.5 }],
      },
      eye: { lon: 0.4, lat: -0.08, rx: 0.14, ry: 0.165, pupil: 0.105, lashW: 0.045, wing: true },
      brow: { y: 0.33, w: 0.29, t: 0.042, arch: 0.045, droop: -0.025 }, browCol: '#2e1c1a',
      nose: { lat: -0.3, out: 0.05, rx: 0.06, ry: 0.05 },
      mouth: { lat: -0.62, w: 0.13, h: 0.16, t: 0.04 }, chin: { lat: -1.0, rx: 0.48, ry: 0.37 },
      smileLines: 0.1,
      torso: { shK: 0.96, chestK: 1.0, waistK: 1.0, hipK: 1.08 },
    },
  },
  alan: {
    name: '阿岚', desc: '三十岁的干练姐姐：黑发束成一束搭在左肩前、深青灰长风衣系腰带、浅色高领，冷静利落', persona: 'cool', voice: { gender: 'f', age: 'adult', pace: 1.04 },
    gait: { armSwing: 0.15 },
    body: makeBody({ scale: 1.0, dims: { shW: 0.14, hipW: 0.082, chestD: 0.1, bellyD: 0.1, waistW: 0.122, hemW: 0.2, hemD: 0.155, hemLen: 0.33, armK: 0.95, legK: 0.92 } }),
    look: {
      ...baseLook, ears: false, blush: 0.16, iris: '#3d3340', mouthCol: '#9c3b40',
      skin: '#f1d5c0', skinShade: '#dfb79f', lid: '#eac8b0',
      coat: '#3f6176', coatDark: '#2a4557', sleeve: '#3f6176', cuff: '#2a4557', pants: '#23262e', shoe: '#1c1b20',
      placket: true, buttons: true, button: '#22323d', collar: '#e3eaef', collarH: 1.3,
      inner: { color: '#e3eaef', depth: 0.5, top: 0.065, lapel: '#2a4557', lapelW: 0.032 },
      belt: { color: '#22323d', buckle: '#cbb47c', w: 0.034 },
      hair: {
        color: '#1f2230', faceLat: -0.32, faceA: 1.42,
        back: [{ f: -0.14, u: 0.06, rx: 0.99, ry: 1.0 }],
        fringe: [{ lon: 0.5, lat: 1.15, a: 0.8 }, { lon: -0.95, lat: 1.2, a: 0.62 }, { lon: 1.6, lat: 0.12, a: 0.62 }, { lon: -1.6, lat: 0.12, a: 0.6 }],
        tail: { f: -0.2, u: -0.66, s: 0.52, dir: [1, -0.5, 0.06], out: 0.42, rise: 0, len: 1.05, w0: 0.27, w1: 0.16, lag: 0.5, tie: '#9cc3d6' },
      },
      eye: { lon: 0.4, lat: -0.08, rx: 0.15, ry: 0.15, pupil: 0.105, lashW: 0.05, wing: true },
      brow: { y: 0.31, w: 0.3, t: 0.04, arch: 0.02, droop: -0.015 }, browCol: '#1f2230',
      nose: { lat: -0.3, out: 0.05, rx: 0.045, ry: 0.04 },
      mouth: { lat: -0.62, w: 0.12, h: 0.15, t: 0.036 }, chin: { lat: -1.03, rx: 0.36, ry: 0.38 },
      torso: { shK: 0.97, chestK: 1.0, waistK: 0.98, hipK: 1.0 },
    },
  },
  xiaobei: {
    name: '小北', desc: '二十七岁的弟弟：头发乱、有胡茬、牛仔外套敞着怀、里面铁锈红T恤，吊儿郎当', persona: 'slouch', voice: { gender: 'm', age: 'young', pace: 1.0 },
    gait: { bob: 0.022, sway: 0.018, armSwing: 0.1, leanK: 1.4 },
    body: makeBody({ scale: 1.04, dims: { shW: 0.175, hipW: 0.088, chestD: 0.125, bellyD: 0.12, waistW: 0.155, hemW: 0.175, hemD: 0.14, hemLen: 0.05 } }),
    look: {
      ...baseLook, blush: 0.18,
      skin: '#e9c09c', skinShade: '#d2a07c', lid: '#e0b38e',
      coat: '#5f82ab', coatDark: '#44648a', sleeve: '#5f82ab', cuff: '#44648a', pants: '#2c2d36', shoe: '#e6e2d8',
      collar: '#e9dcc0', collarW: 1.45, collarH: 1.2,
      inner: { color: '#b9573c', open: true, top: 0.05, mid: 0.05, bot: 0.055 },
      beard: { color: '#4a3327', alpha: 0.1, lat: -1.25, a: 0.74 }, stubble: { color: '#4a3327', alpha: 0.5 },
      hair: {
        color: '#4f3526', faceLat: -0.35, faceA: 1.45,
        back: [{ f: -0.18, u: 0.1, rx: 1.02, ry: 1.02 }, { f: -0.5, u: -0.45, rx: 0.66, ry: 0.42, lag: 0.3 }],
        fringe: [{ lon: 0, lat: 1.45, a: 0.82 }, { lon: -0.45, lat: 0.84, a: 0.58 }, { lon: 0.4, lat: 1.0, a: 0.5 }, { lon: 1.75, lat: 0.4, a: 0.62 }, { lon: -1.75, lat: 0.4, a: 0.62 }],
        spikes: [{ lon: 0.3, lat: 1.3, len: 0.3, w: 0.28, bend: 0.14 }, { lon: -0.7, lat: 1.15, len: 0.26, w: 0.28, bend: -0.1 }, { lon: 1.3, lat: 0.85, len: 0.26, w: 0.26, bend: 0.14 }, { lon: -1.4, lat: 0.75, len: 0.24, w: 0.26, bend: -0.12 }, { lon: 2.4, lat: 0.9, len: 0.26, w: 0.28, bend: 0.1 }, { lon: -2.5, lat: 0.8, len: 0.26, w: 0.28 }, { lon: 3.0, lat: 0.3, len: 0.2, w: 0.28, bend: -0.1 }, { lon: 1.5, lat: -0.25, len: 0.14, w: 0.2, bend: -0.1 }, { lon: -1.5, lat: -0.25, len: 0.14, w: 0.2, bend: 0.1 }],
        locks: [{ lon: -0.5, lat: 0.52, w: 0.1, h: 0.2, rot: 0.4 }, { lon: -0.1, lat: 0.6, w: 0.09, h: 0.18, rot: 0.2 }],
      },
      eye: { lon: 0.4, lat: -0.08, rx: 0.14, ry: 0.16, pupil: 0.1, lashW: 0.038 },
      brow: { y: 0.3, w: 0.3, t: 0.062, arch: 0.0, droop: 0.02 }, browCol: '#3a271e',
      nose: { lat: -0.3, out: 0.06, rx: 0.065, ry: 0.055 },
      mouth: { lat: -0.66, w: 0.13, h: 0.15, t: 0.032 }, chin: { lat: -1.02, rx: 0.46, ry: 0.37 },
      torso: { shK: 1.0, chestK: 1.02, waistK: 1.0, hipK: 1.0 },
    },
  },
  nainai: {
    name: '奶奶', desc: '七十多岁的小个子奶奶：银白发髻、枣红棉袄、肩上披着灰紫色披肩，慈祥', persona: 'gentle', gaitStyle: 'old', speedK: 0.78, voice: { gender: 'f', age: 'old', pace: 0.9 },
    body: makeBody({ scale: 0.86, dims: { headR: 0.212, shW: 0.136, hipW: 0.08, chestD: 0.112, bellyD: 0.128, waistW: 0.148, hemW: 0.175, hemD: 0.145, hemLen: 0.16 } }),
    look: {
      ...baseLook, blush: 0.3, blushCol: '#e08a78', lineCol: '#6a4a40',
      skin: '#eac3a3', skinShade: '#d2a080', lid: '#e0b594',
      coat: '#8c4046', coatDark: '#6b2e35', sleeve: '#8c4046', cuff: '#6b2e35', pants: '#3a3640', shoe: '#27232a',
      placket: true, buttons: true, button: '#dab66c', collar: '#6b2e35',
      shawl: { color: '#b3abc6', dark: '#9289ab', len: 0.5, arm: 0.44 },
      hair: {
        color: '#bdbac0', scalp: '#bdbac0', faceLat: -0.3, faceA: 1.42, back: [],
        fringe: [{ lon: 0.75, lat: 1.15, a: 0.72 }, { lon: -0.75, lat: 1.15, a: 0.72 }, { lon: 1.8, lat: 0.45, a: 0.6 }, { lon: -1.8, lat: 0.45, a: 0.6 }],
        buns: [{ f: -0.45, u: 0.92, r: 0.4, ry: 0.36, lag: 0.1, pin: '#6a5140' }],
      },
      eye: { lon: 0.4, lat: -0.1, rx: 0.12, ry: 0.13, pupil: 0.09, lashW: 0.032, bag: true },
      brow: { y: 0.27, w: 0.26, t: 0.04, arch: 0.02, droop: 0.04 }, browCol: '#a9a49c',
      nose: { lat: -0.3, out: 0.06, rx: 0.075, ry: 0.065, color: '#d79d80' },
      mouth: { lat: -0.68, w: 0.11, h: 0.13, t: 0.03 }, chin: { lat: -1.0, rx: 0.5, ry: 0.36 },
      wrinkle: true, smileLines: 0.38,
      torso: { shK: 0.98, chestK: 1.0, waistK: 1.02, hipK: 1.05 },
    },
  },
  dou: {
    name: '豆豆', desc: '八岁的小男孩：锅盖头、大眼睛、明黄色连帽外套、蓝短裤、红靴子，蹦蹦跳跳', persona: 'child', gaitStyle: 'light', speedK: 1.0, voice: { gender: 'm', age: 'child', pace: 1.06 },
    body: makeBody({ scale: 0.7, dims: { headR: 0.195, shW: 0.105, hipW: 0.06, chestD: 0.088, bellyD: 0.098, waistW: 0.108, hemW: 0.135, hemD: 0.11, hemLen: 0.07, hand: 0.042, neck: 0.02, armK: 1.12, legK: 1.12, footL: 0.115 } }),
    look: {
      ...baseLook, blush: 0.42, freckles: '#c98a6a',
      skin: '#f6d4b6', skinShade: '#e6b697', lid: '#f1c8a8',
      coat: '#f5c93f', coatDark: '#d2a328', sleeve: '#f5c93f', cuff: '#d2a328', pants: '#3f6fb8', shoe: '#d9463a',
      placket: true, buttons: true, button: '#d9463a',
      hood: { color: '#f5c93f', dark: '#d2a328' },
      pantLen: 0.45, sock: { color: '#f6f3ec', len: 0.3 },
      hair: {
        color: '#2b211f', faceLat: -0.4, faceA: 1.4,
        back: [{ f: -0.14, u: 0.1, rx: 1.02, ry: 1.0 }],
        fringe: [{ lon: 0, lat: 1.05, a: 0.82 }, { lon: 1.1, lat: 0.55, a: 0.55 }, { lon: -1.1, lat: 0.55, a: 0.55 }, { lon: 1.9, lat: 0.3, a: 0.62 }, { lon: -1.9, lat: 0.3, a: 0.62 }],
        spikes: [{ lon: 0.2, lat: 1.45, len: 0.3, w: 0.13, bend: 0.14 }, { lon: -0.5, lat: 1.4, len: 0.2, w: 0.12, bend: -0.1 }],
      },
      eye: { lon: 0.42, lat: -0.1, rx: 0.17, ry: 0.21, pupil: 0.135, lashW: 0.04 },
      brow: { y: 0.37, w: 0.24, t: 0.045, arch: 0.02, droop: 0 }, browCol: '#2b211f',
      nose: { lat: -0.32, out: 0.03, rx: 0.04, ry: 0.035 },
      mouth: { lat: -0.62, w: 0.12, h: 0.2, t: 0.032 }, chin: { lat: -1.0, rx: 0.5, ry: 0.34 },
      torso: { shK: 0.98, chestK: 1.0, waistK: 1.0, hipK: 1.0 },
    },
  },
};

export function neutralFace() {
  return { lid: 0.12, squint: 0, wide: 0, lidTilt: 0, brow: 0, browAng: 0, browPinch: 0, smile: 0.05, open: 0, mouthW: 0, pucker: 0, mouthSkew: 0, teeth: 0, blush: 0, gaze: [0, 0], smileEye: 0 };
}

/* ——— 可选造型字段（都在 engine/draw.js 里实现；不写就和原来一样，小满/老周没有用到任何一项）———
 条目级：
   voice: { gender:'f'|'m', age:'child'|'young'|'adult'|'old', pace }   配音选角与语速
   gaitStyle / speedK / gait: {...}                                      步态（gaitStyle 会同时替换 normal 和 slow）
   persona: '原型名' | { base, ...覆盖 }                                  个性：体态、习惯手位、闲时小动作、听人说话的反应（见 engine/persona.js）
 body（makeBody 的 dims）：
   armK / legK            只改四肢粗细的倍数（不影响躯干、手、头）
 look · 衣服：
   inner: { color, top, depth, lapel, lapelW }      V 领内搭；{ open:true, top, mid, bot } 敞开的前襟
   stripes: { color, n, w, alpha, from, to }        横条纹；{ dir:'v', gap, w, color } 竖条纹
   limbStripe: { color, w, off }                    袖子/裤腿上的竖条
   belt: { color, w, up, buckle }                   腰带
   apron: { color, dark, tie, bibW, w, top, len, bib, pocket }   围裙（带腰绳和背后蝴蝶结）
   shawl: { color, dark, len, arm }                 披肩（盖住肩和上臂）
   skirt: { color, dark, len, w, d, pleats, hang, topK }         裙子（跟随两腿）
   hood: { color, dark, strings, back, up, rx, ry } 垂在背后的兜帽
   sleeveLen (0..1) + armCol                        短袖/七分袖，露出的部分用 armCol
   pantLen (0..1) + legCol, sock: { color, len }    短裤/裙下的腿与袜子
   collarW / collarH                                领口椭圆的倍数
 look · 头发（look.hair 下）：
   back[].s               后发块的左右偏移
   fringe[].color         某一片刘海单独的颜色（比如用肤色做发际线后退）
   buns: [{ f, u, s, r, ry, lag, color, pin }]      任意位置的发髻/发夹
   spikes: [{ lon, lat, len, w, bend, color }]      头顶轮廓上的尖发梢
   long: [{ f, u, s, d, rx, ry, lag }]              披在背后的长发（几个椭圆的外包络）
   tail / tails: { f, u, s, out, rise, dir, len, w0, w1, lag, tie }   马尾/辫子，dir 可以搭到肩前
 look · 脸：
   glasses: { color, rx, ry, lw, lens, square, dy, glint }
   beard: { color, alpha, lat, a, lon }（可为数组）   stubble: { color, alpha }
   freckles: color      smileLines: true | alpha     earring: color
*/
