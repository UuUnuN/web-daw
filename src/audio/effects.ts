import type { EffectType } from '../types';
import { clamp } from '../utils/misc';

export interface ParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  unit?: string;
  /** display mapping for integer options */
  options?: string[];
  /** logarithmic-ish display */
  bipolar?: boolean;
}

export interface EffectPreset {
  name: string;
  params: Record<string, number>;
}

export interface EffectRuntime {
  input: AudioNode;
  output: AudioNode;
  setParam: (key: string, value: number) => void;
  dispose: () => void;
}

export interface EffectDef {
  type: EffectType;
  name: string;
  short: string;
  category: '动态' | '均衡' | '空间' | '调制' | '失真' | '工具';
  description: string;
  params: ParamDef[];
  presets: EffectPreset[];
  create: (ctx: BaseAudioContext) => EffectRuntime;
}

const smooth = (p: AudioParam, v: number, ctx: BaseAudioContext) => {
  p.setTargetAtTime(v, ctx.currentTime, 0.012);
};

/* ------------------------------------------------------------------ */
/* Reverb impulse response (procedural, no external assets)            */
/* ------------------------------------------------------------------ */

const irCache = new Map<string, AudioBuffer>();

function makeImpulse(ctx: BaseAudioContext, decay: number, damping: number): AudioBuffer {
  const key = `${ctx.sampleRate}:${decay.toFixed(2)}:${damping.toFixed(2)}`;
  const cached = irCache.get(key);
  if (cached) return cached;
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * decay));
  const buf = ctx.createBuffer(2, length, rate);
  const damp = clamp(damping, 0, 1) * 0.85;
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, 2.2);
      const noise = (Math.random() * 2 - 1) * env;
      lp = lp * damp + noise * (1 - damp);
      // early reflections
      const er =
        i < rate * 0.08
          ? Math.sin((i / rate) * 900 * (ch + 1)) * Math.exp(-i / (rate * 0.012)) * 0.35
          : 0;
      data[i] = (lp + er) * 0.7;
    }
  }
  if (irCache.size > 24) irCache.clear();
  irCache.set(key, buf);
  return buf;
}

function distortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const k = Math.max(0.001, amount);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

/* ------------------------------------------------------------------ */
/* Effect definitions                                                  */
/* ------------------------------------------------------------------ */

export const EFFECTS: Record<EffectType, EffectDef> = {
  eq: {
    type: 'eq',
    name: '参数均衡器',
    short: 'EQ',
    category: '均衡',
    description: '三段参数均衡：低架、中频峰值、高架',
    params: [
      { key: 'low', label: '低频增益', min: -18, max: 18, step: 0.1, default: 0, unit: 'dB' },
      { key: 'midFreq', label: '中频频率', min: 200, max: 6000, step: 10, default: 1200, unit: 'Hz' },
      { key: 'midGain', label: '中频增益', min: -18, max: 18, step: 0.1, default: 0, unit: 'dB' },
      { key: 'midQ', label: '中频 Q', min: 0.2, max: 8, step: 0.05, default: 1, unit: '' },
      { key: 'high', label: '高频增益', min: -18, max: 18, step: 0.1, default: 0, unit: 'dB' }
    ],
    presets: [
      { name: '平直', params: { low: 0, midFreq: 1200, midGain: 0, midQ: 1, high: 0 } },
      { name: '温暖人声', params: { low: -2, midFreq: 2400, midGain: 2.5, midQ: 0.9, high: 1.5 } },
      { name: '低切明亮', params: { low: -8, midFreq: 1800, midGain: 3, midQ: 1.2, high: 3.5 } },
      { name: '鼓组冲击', params: { low: 4, midFreq: 400, midGain: -3, midQ: 1.5, high: 4 } }
    ],
    create: (ctx) => {
      const low = ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 180;
      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      const high = ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 4200;
      low.connect(mid).connect(high);
      return {
        input: low,
        output: high,
        setParam: (k, v) => {
          if (k === 'low') smooth(low.gain, v, ctx);
          else if (k === 'midFreq') smooth(mid.frequency, v, ctx);
          else if (k === 'midGain') smooth(mid.gain, v, ctx);
          else if (k === 'midQ') smooth(mid.Q, v, ctx);
          else if (k === 'high') smooth(high.gain, v, ctx);
        },
        dispose: () => {
          low.disconnect();
          mid.disconnect();
          high.disconnect();
        }
      };
    }
  },
  compressor: {
    type: 'compressor',
    name: '压缩器',
    short: 'COMP',
    category: '动态',
    description: '动态压缩与补偿增益',
    params: [
      { key: 'threshold', label: '阈值', min: -60, max: 0, step: 1, default: -20, unit: 'dB' },
      { key: 'ratio', label: '压缩比', min: 1, max: 20, step: 0.1, default: 3, unit: ':1' },
      { key: 'attack', label: '启动', min: 0.001, max: 0.3, step: 0.001, default: 0.01, unit: 's' },
      { key: 'release', label: '释放', min: 0.02, max: 1.5, step: 0.01, default: 0.25, unit: 's' },
      { key: 'knee', label: '拐点', min: 0, max: 40, step: 1, default: 10, unit: 'dB' },
      { key: 'makeup', label: '补偿增益', min: -12, max: 24, step: 0.5, default: 0, unit: 'dB' }
    ],
    presets: [
      { name: '轻压缩', params: { threshold: -18, ratio: 2, attack: 0.02, release: 0.25, knee: 20, makeup: 2 } },
      { name: '人声', params: { threshold: -24, ratio: 4, attack: 0.008, release: 0.18, knee: 8, makeup: 5 } },
      { name: '鼓组粘合', params: { threshold: -16, ratio: 4, attack: 0.03, release: 0.12, knee: 4, makeup: 3 } },
      { name: '重压', params: { threshold: -30, ratio: 10, attack: 0.003, release: 0.1, knee: 2, makeup: 8 } }
    ],
    create: (ctx) => {
      const comp = ctx.createDynamicsCompressor();
      const gain = ctx.createGain();
      comp.connect(gain);
      return {
        input: comp,
        output: gain,
        setParam: (k, v) => {
          if (k === 'threshold') smooth(comp.threshold, v, ctx);
          else if (k === 'ratio') smooth(comp.ratio, v, ctx);
          else if (k === 'attack') smooth(comp.attack, v, ctx);
          else if (k === 'release') smooth(comp.release, v, ctx);
          else if (k === 'knee') smooth(comp.knee, v, ctx);
          else if (k === 'makeup') smooth(gain.gain, Math.pow(10, v / 20), ctx);
        },
        dispose: () => {
          comp.disconnect();
          gain.disconnect();
        }
      };
    }
  },
  reverb: {
    type: 'reverb',
    name: '混响',
    short: 'REV',
    category: '空间',
    description: '程序化脉冲响应卷积混响',
    params: [
      { key: 'decay', label: '衰减时间', min: 0.2, max: 8, step: 0.1, default: 2.2, unit: 's' },
      { key: 'damping', label: '高频阻尼', min: 0, max: 1, step: 0.01, default: 0.45, unit: '' },
      { key: 'predelay', label: '预延迟', min: 0, max: 0.2, step: 0.001, default: 0.02, unit: 's' },
      { key: 'mix', label: '干湿比', min: 0, max: 1, step: 0.01, default: 0.28, unit: '' }
    ],
    presets: [
      { name: '房间', params: { decay: 0.9, damping: 0.6, predelay: 0.008, mix: 0.18 } },
      { name: '大厅', params: { decay: 3.2, damping: 0.4, predelay: 0.03, mix: 0.3 } },
      { name: '板式', params: { decay: 1.8, damping: 0.25, predelay: 0.015, mix: 0.35 } },
      { name: '无限空间', params: { decay: 7.5, damping: 0.5, predelay: 0.06, mix: 0.5 } }
    ],
    create: (ctx) => {
      const input = ctx.createGain();
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const conv = ctx.createConvolver();
      const pre = ctx.createDelay(0.5);
      let decay = 2.2;
      let damping = 0.45;
      conv.buffer = makeImpulse(ctx, decay, damping);
      dry.gain.value = 0.7;
      wet.gain.value = 0.3;
      input.connect(dry);
      input.connect(pre);
      pre.connect(conv);
      conv.connect(wet);
      const out = ctx.createGain();
      dry.connect(out);
      wet.connect(out);
      return {
        input,
        output: out,
        setParam: (k, v) => {
          if (k === 'mix') {
            const m = clamp(v, 0, 1);
            smooth(dry.gain, Math.cos(m * Math.PI * 0.5), ctx);
            smooth(wet.gain, Math.sin(m * Math.PI * 0.5), ctx);
          } else if (k === 'predelay') {
            smooth(pre.delayTime, v, ctx);
          } else if (k === 'decay' || k === 'damping') {
            if (k === 'decay') decay = v;
            else damping = v;
            conv.buffer = makeImpulse(ctx, decay, damping);
          }
        },
        dispose: () => {
          input.disconnect();
          dry.disconnect();
          wet.disconnect();
          conv.disconnect();
          pre.disconnect();
          out.disconnect();
        }
      };
    }
  },
  delay: {
    type: 'delay',
    name: '延迟',
    short: 'DLY',
    category: '空间',
    description: '带反馈与音色控制的延迟',
    params: [
      { key: 'time', label: '延迟时间', min: 0.02, max: 1.5, step: 0.005, default: 0.28, unit: 's' },
      { key: 'feedback', label: '反馈', min: 0, max: 0.9, step: 0.01, default: 0.32, unit: '' },
      { key: 'tone', label: '音色', min: 400, max: 16000, step: 50, default: 4800, unit: 'Hz' },
      { key: 'mix', label: '干湿比', min: 0, max: 1, step: 0.01, default: 0.25, unit: '' }
    ],
    presets: [
      { name: '八分音符', params: { time: 0.3, feedback: 0.3, tone: 5000, mix: 0.22 } },
      { name: '附点八分', params: { time: 0.45, feedback: 0.42, tone: 4200, mix: 0.28 } },
      { name: '长回声', params: { time: 0.7, feedback: 0.62, tone: 3200, mix: 0.35 } },
      { name: '拍打', params: { time: 0.09, feedback: 0.2, tone: 7000, mix: 0.2 } }
    ],
    create: (ctx) => {
      const input = ctx.createGain();
      const out = ctx.createGain();
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const delay = ctx.createDelay(2);
      const feedback = ctx.createGain();
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 4800;
      dry.gain.value = 0.8;
      wet.gain.value = 0.25;
      input.connect(dry).connect(out);
      input.connect(delay);
      delay.connect(tone).connect(feedback).connect(delay);
      delay.connect(wet).connect(out);
      return {
        input,
        output: out,
        setParam: (k, v) => {
          if (k === 'time') smooth(delay.delayTime, v, ctx);
          else if (k === 'feedback') smooth(feedback.gain, v, ctx);
          else if (k === 'tone') smooth(tone.frequency, v, ctx);
          else if (k === 'mix') {
            smooth(dry.gain, 1 - v * 0.6, ctx);
            smooth(wet.gain, v, ctx);
          }
        },
        dispose: () => {
          input.disconnect();
          out.disconnect();
          dry.disconnect();
          wet.disconnect();
          delay.disconnect();
          feedback.disconnect();
          tone.disconnect();
        }
      };
    }
  },
  chorus: {
    type: 'chorus',
    name: '合唱',
    short: 'CHOR',
    category: '调制',
    description: '双延迟线 LFO 调制合唱',
    params: [
      { key: 'rate', label: '速率', min: 0.05, max: 6, step: 0.01, default: 0.8, unit: 'Hz' },
      { key: 'depth', label: '深度', min: 0, max: 0.015, step: 0.0005, default: 0.004, unit: 's' },
      { key: 'mix', label: '干湿比', min: 0, max: 1, step: 0.01, default: 0.4, unit: '' }
    ],
    presets: [
      { name: '轻微加宽', params: { rate: 0.5, depth: 0.0025, mix: 0.28 } },
      { name: '经典合唱', params: { rate: 1.2, depth: 0.005, mix: 0.45 } },
      { name: '旋转', params: { rate: 3.2, depth: 0.008, mix: 0.5 } }
    ],
    create: (ctx) => {
      const input = ctx.createGain();
      const out = ctx.createGain();
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const d1 = ctx.createDelay(0.1);
      const d2 = ctx.createDelay(0.1);
      d1.delayTime.value = 0.012;
      d2.delayTime.value = 0.018;
      const lfo1 = ctx.createOscillator();
      const lfo2 = ctx.createOscillator();
      lfo1.type = 'sine';
      lfo2.type = 'triangle';
      const g1 = ctx.createGain();
      const g2 = ctx.createGain();
      g1.gain.value = 0.004;
      g2.gain.value = 0.003;
      lfo1.connect(g1).connect(d1.delayTime);
      lfo2.connect(g2).connect(d2.delayTime);
      lfo1.start();
      lfo2.start();
      const merger = ctx.createStereoPanner();
      const p2 = ctx.createStereoPanner();
      p2.pan.value = -0.8;
      merger.pan.value = 0.8;
      dry.gain.value = 0.7;
      wet.gain.value = 0.4;
      input.connect(dry).connect(out);
      input.connect(d1).connect(merger).connect(wet);
      input.connect(d2).connect(p2).connect(wet);
      wet.connect(out);
      return {
        input,
        output: out,
        setParam: (k, v) => {
          if (k === 'rate') {
            lfo1.frequency.setTargetAtTime(v, ctx.currentTime, 0.05);
            lfo2.frequency.setTargetAtTime(v * 0.73, ctx.currentTime, 0.05);
          } else if (k === 'depth') {
            g1.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
            g2.gain.setTargetAtTime(v * 0.8, ctx.currentTime, 0.05);
          } else if (k === 'mix') {
            smooth(dry.gain, 1 - v * 0.5, ctx);
            smooth(wet.gain, v, ctx);
          }
        },
        dispose: () => {
          try {
            lfo1.stop();
            lfo2.stop();
          } catch {
            /* already stopped */
          }
          [input, out, dry, wet, d1, d2, g1, g2, merger, p2].forEach((n) => n.disconnect());
        }
      };
    }
  },
  distortion: {
    type: 'distortion',
    name: '失真',
    short: 'DIST',
    category: '失真',
    description: '波形整形失真与音色控制',
    params: [
      { key: 'drive', label: '驱动', min: 1, max: 100, step: 1, default: 18, unit: '' },
      { key: 'tone', label: '音色', min: 400, max: 12000, step: 50, default: 4200, unit: 'Hz' },
      { key: 'mix', label: '干湿比', min: 0, max: 1, step: 0.01, default: 1, unit: '' }
    ],
    presets: [
      { name: '温暖过载', params: { drive: 6, tone: 6000, mix: 0.7 } },
      { name: '重失真', params: { drive: 45, tone: 3200, mix: 1 } },
      { name: '电话音', params: { drive: 30, tone: 1600, mix: 1 } }
    ],
    create: (ctx) => {
      const input = ctx.createGain();
      const pre = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      const tone = ctx.createBiquadFilter();
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const out = ctx.createGain();
      shaper.curve = distortionCurve(18);
      shaper.oversample = '4x';
      tone.type = 'lowpass';
      tone.frequency.value = 4200;
      pre.gain.value = 1;
      dry.gain.value = 0;
      wet.gain.value = 1;
      input.connect(dry).connect(out);
      input.connect(pre).connect(shaper).connect(tone).connect(wet).connect(out);
      return {
        input,
        output: out,
        setParam: (k, v) => {
          if (k === 'drive') {
            shaper.curve = distortionCurve(v);
            smooth(pre.gain, 1 + v / 40, ctx);
          } else if (k === 'tone') smooth(tone.frequency, v, ctx);
          else if (k === 'mix') {
            smooth(dry.gain, 1 - v, ctx);
            smooth(wet.gain, v, ctx);
          }
        },
        dispose: () => {
          [input, pre, shaper, tone, dry, wet, out].forEach((n) => n.disconnect());
        }
      };
    }
  },
  filter: {
    type: 'filter',
    name: '滤波器',
    short: 'FILT',
    category: '均衡',
    description: '低通 / 高通 / 带通滤波器',
    params: [
      { key: 'type', label: '类型', min: 0, max: 2, step: 1, default: 0, options: ['低通', '高通', '带通'] },
      { key: 'cutoff', label: '截止频率', min: 40, max: 18000, step: 10, default: 1200, unit: 'Hz' },
      { key: 'q', label: '共振', min: 0.1, max: 18, step: 0.1, default: 1, unit: '' }
    ],
    presets: [
      { name: '低通暗淡', params: { type: 0, cutoff: 700, q: 1 } },
      { name: '高通清场', params: { type: 1, cutoff: 350, q: 0.8 } },
      { name: '共振扫描', params: { type: 0, cutoff: 900, q: 9 } }
    ],
    create: (ctx) => {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      return {
        input: f,
        output: f,
        setParam: (k, v) => {
          if (k === 'type') f.type = v === 1 ? 'highpass' : v === 2 ? 'bandpass' : 'lowpass';
          else if (k === 'cutoff') smooth(f.frequency, v, ctx);
          else if (k === 'q') smooth(f.Q, v, ctx);
        },
        dispose: () => f.disconnect()
      };
    }
  },
  gain: {
    type: 'gain',
    name: '增益',
    short: 'GAIN',
    category: '工具',
    description: '简单增益级',
    params: [{ key: 'gain', label: '增益', min: -36, max: 24, step: 0.5, default: 0, unit: 'dB' }],
    presets: [
      { name: '0 dB', params: { gain: 0 } },
      { name: '+6 dB', params: { gain: 6 } },
      { name: '-6 dB', params: { gain: -6 } }
    ],
    create: (ctx) => {
      const g = ctx.createGain();
      return {
        input: g,
        output: g,
        setParam: (k, v) => {
          if (k === 'gain') smooth(g.gain, Math.pow(10, v / 20), ctx);
        },
        dispose: () => g.disconnect()
      };
    }
  },
  pan: {
    type: 'pan',
    name: '声像',
    short: 'PAN',
    category: '工具',
    description: '立体声声像定位',
    params: [{ key: 'pan', label: '声像', min: -1, max: 1, step: 0.01, default: 0, unit: '', bipolar: true }],
    presets: [
      { name: '居中', params: { pan: 0 } },
      { name: '左', params: { pan: -0.7 } },
      { name: '右', params: { pan: 0.7 } }
    ],
    create: (ctx) => {
      const p = ctx.createStereoPanner();
      return {
        input: p,
        output: p,
        setParam: (k, v) => {
          if (k === 'pan') smooth(p.pan, v, ctx);
        },
        dispose: () => p.disconnect()
      };
    }
  },
  limiter: {
    type: 'limiter',
    name: '限制器',
    short: 'LIM',
    category: '动态',
    description: '峰值限制器，防止削波',
    params: [
      { key: 'threshold', label: '阈值', min: -24, max: 0, step: 0.5, default: -1, unit: 'dB' },
      { key: 'release', label: '释放', min: 0.02, max: 0.5, step: 0.01, default: 0.1, unit: 's' }
    ],
    presets: [
      { name: '安全 -1dB', params: { threshold: -1, release: 0.1 } },
      { name: '响亮', params: { threshold: -6, release: 0.05 } }
    ],
    create: (ctx) => {
      const comp = ctx.createDynamicsCompressor();
      comp.ratio.value = 20;
      comp.knee.value = 0;
      comp.attack.value = 0.001;
      return {
        input: comp,
        output: comp,
        setParam: (k, v) => {
          if (k === 'threshold') smooth(comp.threshold, v, ctx);
          else if (k === 'release') smooth(comp.release, v, ctx);
        },
        dispose: () => comp.disconnect()
      };
    }
  }
};

export const EFFECT_LIST: EffectDef[] = Object.values(EFFECTS);

export function effectDefaultParams(type: EffectType): Record<string, number> {
  const def = EFFECTS[type];
  const params: Record<string, number> = {};
  for (const p of def.params) params[p.key] = p.default;
  return params;
}

