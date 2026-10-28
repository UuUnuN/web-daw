import type { ParamDef } from './effects';

export interface VoiceOptions {
  dest: AudioNode;
  when: number;
  /** seconds */
  duration: number;
  pitch: number;
  /** 0..1 */
  velocity: number;
  params: Record<string, number>;
}

export interface VoiceHandle {
  /** fast fade-out and release of all nodes (used by transport stop/pause) */
  kill: () => void;
}

export interface InstrumentPreset {
  name: string;
  params: Record<string, number>;
}

export interface InstrumentDef {
  id: string;
  name: string;
  category: '键盘' | '合成器' | '低音' | '铺底' | '鼓组' | '电子';
  description: string;
  params: ParamDef[];
  presets: InstrumentPreset[];
  createVoice: (ctx: BaseAudioContext, opts: VoiceOptions) => VoiceHandle;
}

export const midiToFreq = (pitch: number) => 440 * Math.pow(2, (pitch - 69) / 12);

/* ---------------------------------- helpers -------------------------------- */

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function getNoise(ctx: BaseAudioContext): AudioBuffer {
  let buf = noiseCache.get(ctx);
  if (!buf) {
    const rate = ctx.sampleRate;
    buf = ctx.createBuffer(1, Math.floor(rate * 2), rate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buf);
  }
  return buf;
}

function noiseSource(ctx: BaseAudioContext, when: number, duration: number): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = getNoise(ctx);
  src.playbackRate.value = 1;
  const offset = Math.random() * 0.8;
  src.start(when, offset, Math.max(0.01, duration));
  return src;
}

function expEnv(
  param: AudioParam,
  t0: number,
  peak: number,
  attack: number,
  decay: number,
  sustain: number,
  gate: number,
  release: number
) {
  const p = Math.max(0.0002, peak);
  const a = Math.max(0.002, attack);
  param.cancelScheduledValues(t0);
  param.setValueAtTime(0.0001, t0);
  param.linearRampToValueAtTime(p, t0 + a);
  const decEnd = t0 + a + Math.max(0.01, decay);
  if (decEnd < gate) {
    param.exponentialRampToValueAtTime(Math.max(0.0002, p * sustain), decEnd);
    param.setValueAtTime(Math.max(0.0002, p * sustain), Math.max(decEnd, gate));
    param.exponentialRampToValueAtTime(0.0001, gate + Math.max(0.01, release));
  } else {
    param.exponentialRampToValueAtTime(Math.max(0.0002, p * 0.3), Math.max(t0 + a + 0.01, gate));
    param.exponentialRampToValueAtTime(0.0001, gate + Math.max(0.01, release));
  }
}

function makeOutput(ctx: BaseAudioContext, dest: AudioNode, gainValue: number) {
  const out = ctx.createGain();
  out.gain.value = gainValue;
  out.connect(dest);
  return out;
}

function stopAll(nodes: OscillatorNode[], sources: AudioBufferSourceNode[], when: number) {
  for (const o of nodes) {
    try {
      o.stop(when);
    } catch {
      /* noop */
    }
  }
  for (const s of sources) {
    try {
      s.stop(when);
    } catch {
      /* noop */
    }
  }
}

/* ---------------------------------- piano ---------------------------------- */

function createPianoVoice(ctx: BaseAudioContext, o: VoiceOptions): VoiceHandle {
  const { dest, when, duration, pitch, velocity, params } = o;
  const f = midiToFreq(pitch);
  const tone = params.tone ?? 0.55;
  const decay = params.decay ?? 1.8;
  const release = params.release ?? 0.35;
  const vel = Math.pow(velocity, 0.8);
  const gate = when + Math.max(0.05, duration);
  const out = makeOutput(ctx, dest, 0.72 * vel);
  const oscs: OscillatorNode[] = [];
  const srcs: AudioBufferSourceNode[] = [];

  const env = ctx.createGain();
  expEnv(env.gain, when, 0.55, 0.004, decay * 0.55, 0.22, gate, release);
  env.connect(out);

  // FM body for metallic attack
  const carrier = ctx.createOscillator();
  carrier.type = 'sine';
  carrier.frequency.value = f;
  const mod = ctx.createOscillator();
  mod.type = 'sine';
  mod.frequency.value = f * 2.01;
  const modGain = ctx.createGain();
  const idx = f * (0.6 + tone * 2.2);
  modGain.gain.setValueAtTime(Math.max(1, idx), when);
  modGain.gain.exponentialRampToValueAtTime(Math.max(1, idx * 0.02), when + 0.28);
  mod.connect(modGain).connect(carrier.frequency);
  carrier.connect(env);

  // body partials
  const body1 = ctx.createOscillator();
  body1.type = 'triangle';
  body1.frequency.value = f;
  const bodyGain = ctx.createGain();
  bodyGain.gain.value = 0.3 + tone * 0.15;
  body1.connect(bodyGain).connect(env);

  const body2 = ctx.createOscillator();
  body2.type = 'sine';
  body2.frequency.value = f * 3.004;
  const body2Gain = ctx.createGain();
  body2Gain.gain.value = 0.04 + tone * 0.1;
  body2.connect(body2Gain).connect(env);

  // hammer noise
  const hammer = noiseSource(ctx, when, 0.05);
  const hp = ctx.createBiquadFilter();
  hp.type = 'bandpass';
  hp.frequency.value = 2600 + f * 0.4;
  hp.Q.value = 0.8;
  const hg = ctx.createGain();
  hg.gain.setValueAtTime(0.0001, when);
  hg.gain.linearRampToValueAtTime(0.18 * vel, when + 0.003);
  hg.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
  hammer.connect(hp).connect(hg).connect(out);
  srcs.push(hammer);

  oscs.push(carrier, mod, body1, body2);
  for (const osc of oscs) osc.start(when);
  const stopAt = gate + release + 0.05;
  stopAll(oscs, srcs, stopAt);

  return {
    kill: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.008);
      stopAll(oscs, srcs, now + 0.06);
    }
  };
}

/* ---------------------------------- synth ---------------------------------- */

function createSynthVoice(ctx: BaseAudioContext, o: VoiceOptions): VoiceHandle {
  const { dest, when, duration, pitch, velocity, params } = o;
  const f = midiToFreq(pitch);
  const gate = when + Math.max(0.05, duration);
  const attack = params.attack ?? 0.01;
  const decay = params.decay ?? 0.25;
  const sustain = params.sustain ?? 0.6;
  const release = params.release ?? 0.28;
  const cutoff = params.cutoff ?? 3200;
  const reso = params.resonance ?? 3;
  const detune = params.detune ?? 8;
  const waveSel = Math.round(params.wave ?? 0);
  const unison = Math.round(params.unison ?? 2);
  const type: OscillatorType = waveSel === 1 ? 'square' : waveSel === 2 ? 'triangle' : 'sawtooth';
  const out = makeOutput(ctx, dest, 0.5 * Math.pow(velocity, 0.85));

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = reso;
  filter.frequency.setValueAtTime(Math.min(18000, cutoff * 2 + velocity * 2500), when);
  filter.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff * 0.6 + 120), when + Math.max(0.05, decay));
  filter.connect(out);

  const env = ctx.createGain();
  expEnv(env.gain, when, 0.8, attack, decay, sustain, gate, release);
  env.connect(filter);

  const oscs: OscillatorNode[] = [];
  const voices = Math.max(1, Math.min(3, unison));
  for (let i = 0; i < voices; i++) {
    const osc = ctx.createOscillator();
    osc.type = type;
    const spread = (i - (voices - 1) / 2) * detune;
    osc.frequency.value = f;
    osc.detune.value = spread;
    const g = ctx.createGain();
    g.gain.value = 1 / voices;
    osc.connect(g).connect(env);
    osc.start(when);
    oscs.push(osc);
  }
  stopAll(oscs, [], gate + release + 0.06);

  return {
    kill: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.008);
      stopAll(oscs, [], now + 0.06);
    }
  };
}

/* ----------------------------------- bass ---------------------------------- */

function createBassVoice(ctx: BaseAudioContext, o: VoiceOptions): VoiceHandle {
  const { dest, when, duration, pitch, velocity, params } = o;
  const f = midiToFreq(pitch);
  const gate = when + Math.max(0.05, duration);
  const cutoff = params.cutoff ?? 700;
  const drive = params.drive ?? 1.4;
  const attack = params.attack ?? 0.006;
  const decay = params.decay ?? 0.3;
  const sustain = params.sustain ?? 0.55;
  const release = params.release ?? 0.12;
  const waveSel = Math.round(params.wave ?? 0);
  const out = makeOutput(ctx, dest, 0.9 * Math.pow(velocity, 0.9));

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = params.resonance ?? 4;
  filter.frequency.setValueAtTime(Math.min(12000, cutoff * (1.5 + velocity)), when);
  filter.frequency.exponentialRampToValueAtTime(Math.max(60, cutoff * 0.7), when + 0.18 + decay);
  filter.connect(out);

  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(new ArrayBuffer(1024 * 4));
  for (let i = 0; i < 1024; i++) {
    const x = (i * 2) / 1024 - 1;
    curve[i] = Math.tanh(x * drive);
  }
  shaper.curve = curve;
  shaper.connect(filter);

  const env = ctx.createGain();
  expEnv(env.gain, when, 0.65, attack, decay, sustain, gate, release);
  env.connect(shaper);

  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.value = f;
  const subG = ctx.createGain();
  subG.gain.value = 0.75;
  sub.connect(subG).connect(env);

  const main = ctx.createOscillator();
  main.type = waveSel === 1 ? 'square' : waveSel === 2 ? 'sawtooth' : 'triangle';
  main.frequency.value = f;
  const mainG = ctx.createGain();
  mainG.gain.value = 0.5;
  main.connect(mainG).connect(env);

  sub.start(when);
  main.start(when);
  const oscs = [sub, main];
  stopAll(oscs, [], gate + release + 0.06);

  return {
    kill: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.008);
      stopAll(oscs, [], now + 0.06);
    }
  };
}

/* ----------------------------------- pad ----------------------------------- */

function createPadVoice(ctx: BaseAudioContext, o: VoiceOptions): VoiceHandle {
  const { dest, when, duration, pitch, velocity, params } = o;
  const f = midiToFreq(pitch);
  const attack = params.attack ?? 0.5;
  const release = params.release ?? 1.2;
  const cutoff = params.cutoff ?? 1600;
  const detune = params.detune ?? 14;
  const spread = params.spread ?? 0.6;
  const gate = when + Math.max(0.1, duration);
  const out = makeOutput(ctx, dest, 0.95 * Math.pow(velocity, 0.8));

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = params.resonance ?? 1.2;
  filter.frequency.value = cutoff;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.18;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = cutoff * 0.25;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start(when);
  filter.connect(out);

  const env = ctx.createGain();
  expEnv(env.gain, when, 0.7, attack, 0.6, 0.85, gate, release);
  env.connect(filter);

  const oscs: OscillatorNode[] = [lfo];
  const pans = [ctx.createStereoPanner(), ctx.createStereoPanner(), ctx.createStereoPanner()];
  pans.forEach((p, i) => {
    p.pan.value = (i - 1) * spread;
    p.connect(env);
  });
  const ratios = [1, 1.005, 0.997];
  for (let i = 0; i < 3; i++) {
    const osc = ctx.createOscillator();
    osc.type = i === 2 ? 'triangle' : 'sawtooth';
    osc.frequency.value = f * (i === 1 ? 1.004 : 1);
    osc.detune.value = (i - 1) * detune;
    const g = ctx.createGain();
    g.gain.value = 0.33;
    osc.connect(g).connect(pans[i]);
    osc.start(when);
    oscs.push(osc);
  }
  // gentle high shimmer
  const shimmer = ctx.createOscillator();
  shimmer.type = 'sine';
  shimmer.frequency.value = f * 2.002;
  const sg = ctx.createGain();
  sg.gain.value = 0.06;
  shimmer.connect(sg).connect(env);
  shimmer.start(when);
  oscs.push(shimmer);

  stopAll(oscs, [], gate + release + 0.08);

  return {
    kill: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.02);
      stopAll(oscs, [], now + 0.1);
    }
  };
}

/* ------------------------------------ EP ----------------------------------- */

function createEpVoice(ctx: BaseAudioContext, o: VoiceOptions): VoiceHandle {
  const { dest, when, duration, pitch, velocity, params } = o;
  const f = midiToFreq(pitch);
  const gate = when + Math.max(0.05, duration);
  const decay = params.decay ?? 1.4;
  const ratio = params.ratio ?? 7;
  const release = params.release ?? 0.4;
  const tremolo = params.tremolo ?? 0.2;
  const out = makeOutput(ctx, dest, 0.75 * Math.pow(velocity, 0.9));

  const env = ctx.createGain();
  expEnv(env.gain, when, 0.5, 0.003, decay * 0.5, 0.12, gate, release);
  env.connect(out);

  const car = ctx.createOscillator();
  car.type = 'sine';
  car.frequency.value = f;
  const mod = ctx.createOscillator();
  mod.type = 'sine';
  mod.frequency.value = f * ratio;
  const modG = ctx.createGain();
  modG.gain.setValueAtTime(f * 1.9, when);
  modG.gain.exponentialRampToValueAtTime(f * 0.02, when + 0.35);
  mod.connect(modG).connect(car.frequency);
  car.connect(env);

  const body = ctx.createOscillator();
  body.type = 'triangle';
  body.frequency.value = f;
  const bg = ctx.createGain();
  bg.gain.value = 0.35;
  body.connect(bg).connect(env);

  // tremolo
  const tre = ctx.createGain();
  tre.gain.value = 1 - tremolo * 0.5;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 4.5;
  const lg = ctx.createGain();
  lg.gain.value = tremolo * 0.5;
  lfo.connect(lg).connect(tre.gain);
  lfo.start(when);
  env.disconnect();
  env.connect(tre);
  tre.connect(out);

  car.start(when);
  mod.start(when);
  body.start(when);
  const oscs = [car, mod, body, lfo];
  stopAll(oscs, [], gate + release + 0.06);

  return {
    kill: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.008);
      stopAll(oscs, [], now + 0.06);
    }
  };
}

/* ---------------------------------- pluck ---------------------------------- */

function createPluckVoice(ctx: BaseAudioContext, o: VoiceOptions): VoiceHandle {
  const { dest, when, duration, pitch, velocity, params } = o;
  const f = midiToFreq(pitch);
  const gate = when + Math.max(0.04, duration);
  const decay = params.decay ?? 0.35;
  const bright = params.brightness ?? 0.5;
  const out = makeOutput(ctx, dest, 0.8 * Math.pow(velocity, 0.9));

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 2 + bright * 6;
  filter.frequency.setValueAtTime(Math.min(16000, 900 + bright * 9000 + velocity * 2000), when);
  filter.frequency.exponentialRampToValueAtTime(420, when + 0.12 + decay);
  filter.connect(out);

  const env = ctx.createGain();
  expEnv(env.gain, when, 0.7, 0.003, decay, 0.05, gate, 0.09);
  env.connect(filter);

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = f;
  const osc2 = ctx.createOscillator();
  osc2.type = 'square';
  osc2.frequency.value = f * 1.003;
  const g2 = ctx.createGain();
  g2.gain.value = 0.35;
  osc.connect(env);
  osc2.connect(g2).connect(env);

  osc.start(when);
  osc2.start(when);
  const oscs = [osc, osc2];
  stopAll(oscs, [], gate + 0.15);

  return {
    kill: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.008);
      stopAll(oscs, [], now + 0.06);
    }
  };
}

/* ---------------------------------- organ ---------------------------------- */

function createOrganVoice(ctx: BaseAudioContext, o: VoiceOptions): VoiceHandle {
  const { dest, when, duration, pitch, velocity, params } = o;
  const f = midiToFreq(pitch);
  const gate = when + Math.max(0.05, duration);
  const attack = params.attack ?? 0.02;
  const release = params.release ?? 0.12;
  const out = makeOutput(ctx, dest, 0.38 * Math.pow(velocity, 0.85));

  const env = ctx.createGain();
  expEnv(env.gain, when, 0.8, attack, 0.08, 0.9, gate, release);
  env.connect(out);

  const bars = [1, 2, 3, 4];
  const levels = [1, (params.drawbar2 ?? 0.5), (params.drawbar3 ?? 0.3), (params.drawbar4 ?? 0.15)];
  const oscs: OscillatorNode[] = [];
  bars.forEach((b, i) => {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = f * b;
    const g = ctx.createGain();
    g.gain.value = levels[i] * 0.3;
    osc.connect(g).connect(env);
    osc.start(when);
    oscs.push(osc);
  });
  stopAll(oscs, [], gate + release + 0.06);

  return {
    kill: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.008);
      stopAll(oscs, [], now + 0.06);
    }
  };
}

/* ---------------------------------- drums ---------------------------------- */

export const DRUM_LANES = [
  { pitch: 36, key: 'kick', label: 'Kick', color: '#ff6b8b' },
  { pitch: 38, key: 'snare', label: 'Snare', color: '#ffb347' },
  { pitch: 39, key: 'clap', label: 'Clap', color: '#a78bfa' },
  { pitch: 42, key: 'hat', label: 'Hi-Hat', color: '#2ee6c0' },
  { pitch: 46, key: 'openhat', label: 'Open Hat', color: '#4dd4ff' },
  { pitch: 45, key: 'tom', label: 'Tom', color: '#9ae66e' },
  { pitch: 37, key: 'rim', label: 'Rim', color: '#f472b6' },
  { pitch: 43, key: 'perc', label: 'Perc', color: '#38bdf8' }
];

export function drumLaneForPitch(pitch: number) {
  return DRUM_LANES.find((l) => l.pitch === pitch);
}

function createDrumVoice(ctx: BaseAudioContext, o: VoiceOptions): VoiceHandle {
  const { dest, when, pitch, velocity, params } = o;
  const vel = Math.pow(velocity, 1.1);
  const kit = Math.round(params.kit ?? 0);
  const tune = params.tune ?? 0;
  const out = makeOutput(ctx, dest, 1.15 * vel);
  const oscs: OscillatorNode[] = [];
  const srcs: AudioBufferSourceNode[] = [];
  const lane = drumLaneForPitch(pitch)?.key ?? 'perc';

  const noiseHit = (
    type: BiquadFilterType,
    freq: number,
    q: number,
    dur: number,
    level: number,
    start = when
  ) => {
    const src = noiseSource(ctx, start, dur + 0.05);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(level, start + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    src.connect(f).connect(g).connect(out);
    srcs.push(src);
  };

  const tone = (
    freq: number,
    endFreq: number,
    dur: number,
    level: number,
    type: OscillatorType = 'sine',
    start = when
  ) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + dur * 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(level, start + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(out);
    osc.start(start);
    oscs.push(osc);
  };

  const tuneMul = Math.pow(2, tune / 12);

  switch (lane) {
    case 'kick': {
      const dur = kit === 0 ? 0.55 : kit === 1 ? 0.38 : 0.3;
      tone(150 * tuneMul, 44 * tuneMul, dur, 0.9);
      noiseHit('lowpass', 180, 0.7, 0.02, 0.25);
      break;
    }
    case 'snare': {
      const dur = kit === 0 ? 0.22 : kit === 1 ? 0.16 : 0.26;
      tone(190 * tuneMul, 150 * tuneMul, 0.12, 0.4, 'triangle');
      noiseHit('bandpass', kit === 2 ? 2400 : 1700, 0.7, dur, 0.7);
      noiseHit('highpass', 5200, 0.5, dur * 0.8, 0.3);
      break;
    }
    case 'clap': {
      const start = when;
      for (let i = 0; i < 4; i++) {
        noiseHit('bandpass', 1500, 1.2, 0.06, 0.32, start + i * 0.012);
      }
      noiseHit('bandpass', 1200, 1, kit === 1 ? 0.18 : 0.28, 0.4, start + 0.05);
      break;
    }
    case 'hat': {
      const dur = kit === 0 ? 0.045 : kit === 1 ? 0.06 : 0.07;
      noiseHit('highpass', 7600, 0.8, dur, 0.4);
      tone(400, 300, 0.03, 0.05, 'square');
      break;
    }
    case 'openhat': {
      noiseHit('highpass', 6800, 0.7, kit === 2 ? 0.5 : 0.34, 0.34);
      noiseHit('bandpass', 9000, 1.5, 0.25, 0.15);
      break;
    }
    case 'tom': {
      tone(220 * tuneMul, 105 * tuneMul, 0.34, 0.65);
      noiseHit('bandpass', 900, 1, 0.1, 0.15);
      break;
    }
    case 'rim': {
      tone(1750 * tuneMul, 1400, 0.04, 0.3, 'square');
      noiseHit('bandpass', 2500, 2, 0.05, 0.22);
      break;
    }
    default: {
      const freq = 420 + ((pitch * 37) % 300);
      tone(freq * tuneMul, freq * 0.8, 0.18, 0.4, 'triangle');
      noiseHit('bandpass', freq * 3, 1.2, 0.08, 0.18);
      break;
    }
  }

  const stopAt = when + 0.9;
  stopAll(oscs, srcs, stopAt);

  return {
    kill: () => {
      const now = ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.005);
      stopAll(oscs, srcs, now + 0.04);
    }
  };
}

/* -------------------------------- definitions ------------------------------ */

const pianoParams: ParamDef[] = [
  { key: 'tone', label: '明亮度', min: 0, max: 1, step: 0.01, default: 0.55, unit: '' },
  { key: 'decay', label: '衰减', min: 0.2, max: 5, step: 0.05, default: 1.9, unit: 's' },
  { key: 'release', label: '放音', min: 0.05, max: 1.5, step: 0.01, default: 0.35, unit: 's' }
];

const synthParams: ParamDef[] = [
  { key: 'wave', label: '波形', min: 0, max: 2, step: 1, default: 0, options: ['锯齿', '方波', '三角'] },
  { key: 'cutoff', label: '截止频率', min: 80, max: 14000, step: 10, default: 3200, unit: 'Hz' },
  { key: 'resonance', label: '共振', min: 0.1, max: 18, step: 0.1, default: 3, unit: '' },
  { key: 'attack', label: '起音', min: 0.001, max: 1, step: 0.001, default: 0.008, unit: 's' },
  { key: 'decay', label: '衰减', min: 0.02, max: 1.5, step: 0.01, default: 0.25, unit: 's' },
  { key: 'sustain', label: '持续', min: 0.05, max: 1, step: 0.01, default: 0.6, unit: '' },
  { key: 'release', label: '释放', min: 0.01, max: 2, step: 0.01, default: 0.28, unit: 's' },
  { key: 'detune', label: '失谐', min: 0, max: 40, step: 1, default: 8, unit: '¢' },
  { key: 'unison', label: '齐奏', min: 1, max: 3, step: 1, default: 2, unit: '' }
];

const bassParams: ParamDef[] = [
  { key: 'wave', label: '波形', min: 0, max: 2, step: 1, default: 0, options: ['三角', '方波', '锯齿'] },
  { key: 'cutoff', label: '截止频率', min: 80, max: 4000, step: 10, default: 700, unit: 'Hz' },
  { key: 'resonance', label: '共振', min: 0.1, max: 14, step: 0.1, default: 4, unit: '' },
  { key: 'drive', label: '饱和', min: 1, max: 6, step: 0.1, default: 1.6, unit: '' },
  { key: 'attack', label: '起音', min: 0.001, max: 0.3, step: 0.001, default: 0.006, unit: 's' },
  { key: 'decay', label: '衰减', min: 0.02, max: 1.5, step: 0.01, default: 0.3, unit: 's' },
  { key: 'sustain', label: '持续', min: 0.05, max: 1, step: 0.01, default: 0.55, unit: '' },
  { key: 'release', label: '释放', min: 0.01, max: 1, step: 0.01, default: 0.12, unit: 's' }
];

const padParams: ParamDef[] = [
  { key: 'cutoff', label: '截止频率', min: 200, max: 8000, step: 10, default: 1600, unit: 'Hz' },
  { key: 'resonance', label: '共振', min: 0.1, max: 10, step: 0.1, default: 1.2, unit: '' },
  { key: 'attack', label: '起音', min: 0.05, max: 4, step: 0.01, default: 0.5, unit: 's' },
  { key: 'release', label: '释放', min: 0.1, max: 5, step: 0.01, default: 1.3, unit: 's' },
  { key: 'detune', label: '失谐', min: 0, max: 40, step: 1, default: 14, unit: '¢' },
  { key: 'spread', label: '立体声宽度', min: 0, max: 1, step: 0.01, default: 0.6, unit: '' }
];

const epParams: ParamDef[] = [
  { key: 'ratio', label: 'FM 比例', min: 1, max: 16, step: 0.5, default: 7, unit: '' },
  { key: 'decay', label: '衰减', min: 0.2, max: 4, step: 0.05, default: 1.4, unit: 's' },
  { key: 'release', label: '释放', min: 0.05, max: 1.5, step: 0.01, default: 0.4, unit: 's' },
  { key: 'tremolo', label: '颤音', min: 0, max: 1, step: 0.01, default: 0.2, unit: '' }
];

const pluckParams: ParamDef[] = [
  { key: 'brightness', label: '明亮度', min: 0, max: 1, step: 0.01, default: 0.5, unit: '' },
  { key: 'decay', label: '衰减', min: 0.05, max: 2, step: 0.01, default: 0.35, unit: 's' }
];

const organParams: ParamDef[] = [
  { key: 'drawbar2', label: '泛音 2', min: 0, max: 1, step: 0.01, default: 0.5, unit: '' },
  { key: 'drawbar3', label: '泛音 3', min: 0, max: 1, step: 0.01, default: 0.3, unit: '' },
  { key: 'drawbar4', label: '泛音 4', min: 0, max: 1, step: 0.01, default: 0.15, unit: '' },
  { key: 'attack', label: '起音', min: 0.001, max: 0.5, step: 0.001, default: 0.02, unit: 's' },
  { key: 'release', label: '释放', min: 0.02, max: 1, step: 0.01, default: 0.12, unit: 's' }
];

const drumParams: ParamDef[] = [
  { key: 'kit', label: '鼓组', min: 0, max: 2, step: 1, default: 1, options: ['808', '909', 'Acoustic'] },
  { key: 'tune', label: '整体调音', min: -12, max: 12, step: 1, default: 0, unit: '半音' }
];

function params(keys: [string, number][]): Record<string, number> {
  return Object.fromEntries(keys);
}

export const INSTRUMENTS: Record<string, InstrumentDef> = {
  piano: {
    id: 'piano',
    name: 'Studio Piano',
    category: '键盘',
    description: 'FM 加法混合的三角钢琴音色',
    params: pianoParams,
    presets: [
      { name: '音乐会钢琴', params: params([['tone', 0.55], ['decay', 1.9], ['release', 0.35]]) },
      { name: '明亮钢琴', params: params([['tone', 0.85], ['decay', 1.4], ['release', 0.25]]) },
      { name: '柔和钢琴', params: params([['tone', 0.25], ['decay', 2.8], ['release', 0.6]]) }
    ],
    createVoice: createPianoVoice
  },
  synth: {
    id: 'synth',
    name: 'Poly Synth',
    category: '合成器',
    description: '双振荡器 + 谐振低通的多复音合成器',
    params: synthParams,
    presets: [
      { name: '初始主音', params: params([['wave', 0], ['cutoff', 3200], ['resonance', 3], ['attack', 0.008], ['decay', 0.25], ['sustain', 0.6], ['release', 0.28], ['detune', 8], ['unison', 2]]) },
      { name: '超级锯齿', params: params([['wave', 0], ['cutoff', 5200], ['resonance', 5], ['attack', 0.02], ['decay', 0.4], ['sustain', 0.75], ['release', 0.5], ['detune', 22], ['unison', 3]]) },
      { name: '方波Lead', params: params([['wave', 1], ['cutoff', 2600], ['resonance', 7], ['attack', 0.005], ['decay', 0.2], ['sustain', 0.5], ['release', 0.2], ['detune', 5], ['unison', 2]]) },
      { name: '柔软Keys', params: params([['wave', 2], ['cutoff', 1800], ['resonance', 1.5], ['attack', 0.02], ['decay', 0.6], ['sustain', 0.4], ['release', 0.6], ['detune', 4], ['unison', 1]]) }
    ],
    createVoice: createSynthVoice
  },
  bass: {
    id: 'bass',
    name: 'Sub Bass',
    category: '低音',
    description: '正弦子低音 + 谐波层，带饱和',
    params: bassParams,
    presets: [
      { name: 'Round Sub', params: params([['wave', 0], ['cutoff', 620], ['resonance', 3], ['drive', 1.4], ['attack', 0.006], ['decay', 0.3], ['sustain', 0.55], ['release', 0.12]]) },
      { name: 'Acid Bass', params: params([['wave', 2], ['cutoff', 480], ['resonance', 11], ['drive', 3.2], ['attack', 0.003], ['decay', 0.18], ['sustain', 0.25], ['release', 0.08]]) },
      { name: '808 Bass', params: params([['wave', 0], ['cutoff', 320], ['resonance', 1], ['drive', 2.4], ['attack', 0.002], ['decay', 1.2], ['sustain', 0.15], ['release', 0.3]]) }
    ],
    createVoice: createBassVoice
  },
  pad: {
    id: 'pad',
    name: 'Warm Pad',
    category: '铺底',
    description: '三声部失谐铺底，缓慢起音',
    params: padParams,
    presets: [
      { name: '温暖弦垫', params: params([['cutoff', 1600], ['resonance', 1.2], ['attack', 0.5], ['release', 1.3], ['detune', 14], ['spread', 0.6]]) },
      { name: '电影感', params: params([['cutoff', 900], ['resonance', 2.5], ['attack', 1.6], ['release', 3], ['detune', 24], ['spread', 0.9]]) },
      { name: '明亮空气', params: params([['cutoff', 3800], ['resonance', 0.8], ['attack', 0.25], ['release', 1.6], ['detune', 8], ['spread', 0.7]]) }
    ],
    createVoice: createPadVoice
  },
  ep: {
    id: 'ep',
    name: 'Electric Piano',
    category: '键盘',
    description: 'FM 电钢琴，带颤音',
    params: epParams,
    presets: [
      { name: '经典电钢', params: params([['ratio', 7], ['decay', 1.4], ['release', 0.4], ['tremolo', 0.2]]) },
      { name: '铃铛电钢', params: params([['ratio', 14], ['decay', 2.2], ['release', 0.6], ['tremolo', 0.1]]) },
      { name: '放克电钢', params: params([['ratio', 4], ['decay', 0.8], ['release', 0.25], ['tremolo', 0.5]]) }
    ],
    createVoice: createEpVoice
  },
  pluck: {
    id: 'pluck',
    name: 'Pluck Synth',
    category: '电子',
    description: '短促拨弦，适合琶音与旋律',
    params: pluckParams,
    presets: [
      { name: '明亮拨弦', params: params([['brightness', 0.7], ['decay', 0.3]]) },
      { name: '柔和拨弦', params: params([['brightness', 0.3], ['decay', 0.55]]) },
      { name: '短促电子', params: params([['brightness', 0.9], ['decay', 0.14]]) }
    ],
    createVoice: createPluckVoice
  },
  organ: {
    id: 'organ',
    name: 'Tonewheel Organ',
    category: '键盘',
    description: '加法风琴，可调泛音拉杆',
    params: organParams,
    presets: [
      { name: '爵士风琴', params: params([['drawbar2', 0.5], ['drawbar3', 0.3], ['drawbar4', 0.15], ['attack', 0.02], ['release', 0.12]]) },
      { name: '全开风琴', params: params([['drawbar2', 0.9], ['drawbar3', 0.7], ['drawbar4', 0.5], ['attack', 0.01], ['release', 0.08]]) }
    ],
    createVoice: createOrganVoice
  },
  drums: {
    id: 'drums',
    name: 'Drum Machine',
    category: '鼓组',
    description: '内置合成鼓组（808 / 909 / Acoustic）',
    params: drumParams,
    presets: [
      { name: '909 鼓组', params: params([['kit', 1], ['tune', 0]]) },
      { name: '808 鼓组', params: params([['kit', 0], ['tune', -2]]) },
      { name: 'Acoustic', params: params([['kit', 2], ['tune', 0]]) }
    ],
    createVoice: createDrumVoice
  }
};

export const INSTRUMENT_LIST: InstrumentDef[] = Object.values(INSTRUMENTS);

export function instrumentDefaultParams(id: string): Record<string, number> {
  const def = INSTRUMENTS[id] ?? INSTRUMENTS.piano;
  const p: Record<string, number> = {};
  for (const param of def.params) p[param.key] = param.default;
  return p;
}

/* ------------------------------- metronome -------------------------------- */

export function playMetronomeClick(
  ctx: BaseAudioContext,
  dest: AudioNode,
  when: number,
  accent: boolean
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = accent ? 1760 : 1200;
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.linearRampToValueAtTime(accent ? 0.22 : 0.12, when + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
  osc.connect(gain).connect(dest);
  osc.start(when);
  osc.stop(when + 0.06);
}
