// 효과음. 파일 없이 코드로 합성하는 레트로 소리 (나중에 진짜 소리 파일로 바꿔 끼울 수 있다).
import { test } from './test';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
export let muted = false;

function init() {
  if (ctx || test.on || typeof AudioContext === 'undefined') return;
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = 0.45;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
// 브라우저는 사용자가 한 번 누르기 전에는 소리를 막는다
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { init(); ctx?.resume(); });

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.45;
  return muted;
}

/** 음 하나: 파형, 시작/끝 주파수, 길이, 크기 */
function tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
  if (!ctx || !master) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur);
}

/** 잡음: 필터 종류와 주파수 */
function noise(dur: number, vol: number, filter: BiquadFilterType, f0: number, f1 = f0) {
  if (!ctx || !master || !noiseBuf) return;
  const t = ctx.currentTime;
  const s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf;
  fl.type = filter;
  fl.frequency.setValueAtTime(f0, t);
  fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(fl).connect(g).connect(master);
  s.start(t);
  s.stop(t + dur);
}

const SOUNDS = {
  shoot: () => { tone('square', 900, 180, 0.08, 0.12); noise(0.06, 0.2, 'highpass', 2000); },
  bigShot: () => { tone('sawtooth', 400, 60, 0.25, 0.18); noise(0.2, 0.3, 'lowpass', 3000, 300); },
  swing: () => noise(0.1, 0.25, 'bandpass', 600, 2400),
  hit: () => { tone('square', 220, 70, 0.08, 0.16); noise(0.05, 0.25, 'lowpass', 1500); },
  kill: () => { tone('square', 180, 40, 0.2, 0.15); noise(0.22, 0.3, 'lowpass', 1200, 200); },
  roll: () => noise(0.14, 0.15, 'lowpass', 800, 300),
  parry: () => { tone('triangle', 1400, 1300, 0.3, 0.2); tone('triangle', 2100, 2000, 0.25, 0.12); },
  block: () => tone('triangle', 900, 800, 0.12, 0.15),
  push: () => { noise(0.15, 0.3, 'lowpass', 600, 150); tone('sine', 140, 60, 0.15, 0.2); },
  hurt: () => { tone('sawtooth', 320, 90, 0.22, 0.18); noise(0.1, 0.2, 'lowpass', 900); },
  warn: () => tone('square', 660, 640, 0.05, 0.05),
  door: () => { tone('triangle', 300, 300, 0.12, 0.12); tone('triangle', 450, 450, 0.12, 0.12, 0.1); tone('triangle', 600, 600, 0.2, 0.12, 0.2); },
  reward: () => { tone('triangle', 523, 523, 0.1, 0.12); tone('triangle', 659, 659, 0.1, 0.12, 0.08); tone('triangle', 784, 784, 0.2, 0.12, 0.16); },
  slam: () => { noise(0.4, 0.4, 'lowpass', 500, 60); tone('sine', 90, 30, 0.4, 0.3); },
  spawn: () => tone('sine', 200, 600, 0.25, 0.06),
  ui: () => tone('triangle', 700, 700, 0.04, 0.08),
};
export type SoundId = keyof typeof SOUNDS;

export function sfx(id: SoundId) {
  if (!ctx || muted) return;
  SOUNDS[id]();
}
