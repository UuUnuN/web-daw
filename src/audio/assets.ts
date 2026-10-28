import type { AssetMeta } from '../types';

export interface Peaks {
  min: Float32Array;
  max: Float32Array;
  bucket: number;
}

const buffers = new Map<string, AudioBuffer>();
const peaksMap = new Map<string, Peaks>();
const reversed = new Map<string, AudioBuffer>();
const rawData = new Map<string, ArrayBuffer>();

export function computePeaks(buffer: AudioBuffer, buckets = 4096): Peaks {
  const chans = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const total = buffer.length;
  const bucket = Math.max(1, Math.floor(total / buckets));
  const count = Math.ceil(total / bucket);
  const min = new Float32Array(count);
  const max = new Float32Array(count);
  for (let b = 0; b < count; b++) {
    const start = b * bucket;
    const end = Math.min(total, start + bucket);
    let lo = 1;
    let hi = -1;
    for (let i = start; i < end; i += 4) {
      let v = 0;
      for (const ch of chans) v += ch[i] ?? 0;
      v /= chans.length;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (lo > hi) {
      lo = 0;
      hi = 0;
    }
    min[b] = lo;
    max[b] = hi;
  }
  return { min, max, bucket };
}

export function registerBuffer(id: string, buffer: AudioBuffer, raw?: ArrayBuffer) {
  buffers.set(id, buffer);
  peaksMap.set(id, computePeaks(buffer));
  reversed.delete(id);
  if (raw) rawData.set(id, raw);
}

export function getBuffer(id: string): AudioBuffer | undefined {
  return buffers.get(id);
}

export function hasBuffer(id: string): boolean {
  return buffers.has(id);
}

export function getPeaks(id: string): Peaks | undefined {
  return peaksMap.get(id);
}

export function getRaw(id: string): ArrayBuffer | undefined {
  return rawData.get(id);
}

export function setRaw(id: string, data: ArrayBuffer) {
  rawData.set(id, data);
}

export function getReversedBuffer(ctx: BaseAudioContext, id: string): AudioBuffer | undefined {
  const cached = reversed.get(id);
  if (cached) return cached;
  const src = buffers.get(id);
  if (!src) return undefined;
  const buf = ctx.createBuffer(src.numberOfChannels, src.length, src.sampleRate);
  for (let ch = 0; ch < src.numberOfChannels; ch++) {
    const from = src.getChannelData(ch);
    const to = buf.getChannelData(ch);
    for (let i = 0; i < from.length; i++) to[i] = from[from.length - 1 - i];
  }
  reversed.set(id, buf);
  return buf;
}

export function assetMetaFromBuffer(
  id: string,
  name: string,
  buffer: AudioBuffer,
  size: number
): AssetMeta {
  return {
    id,
    name,
    kind: 'audio',
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    size,
    addedAt: Date.now()
  };
}

export function clearAssetBuffers() {
  buffers.clear();
  peaksMap.clear();
  reversed.clear();
  rawData.clear();
}

export function removeAssetBuffer(id: string) {
  buffers.delete(id);
  peaksMap.delete(id);
  reversed.delete(id);
  rawData.delete(id);
}
