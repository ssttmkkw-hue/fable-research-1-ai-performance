// 角色造型（数据）。同一副骨架，换体型、发型、服装、五官参数。
import { makeBody } from './puppet.js';

const baseLook = {
  sclera: '#fbf7ef', iris: '#5b3a26', pupil: '#1d1210', lash: '#2a1c1a', lineCol: '#5a3a30',
  mouthCol: '#7a3b34', mouthIn: '#5a2422', tongue: '#d9776c', blushCol: '#e8776a', blush: 0.28,
  ears: true,
};

export const CAST = {
  xiaoman: {
    name: '小满', desc: '二十岁上下的女孩：米色大衣、红围巾、短发',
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
    name: '老周', desc: '六十岁上下的父亲：橄榄绿棉衣、鸭舌帽、灰胡子', gaitStyle: 'old', speedK: 0.85,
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
};

export function neutralFace() {
  return { lid: 0.12, squint: 0, wide: 0, lidTilt: 0, brow: 0, browAng: 0, browPinch: 0, smile: 0.05, open: 0, mouthW: 0, pucker: 0, mouthSkew: 0, teeth: 0, blush: 0, gaze: [0, 0], smileEye: 0 };
}
