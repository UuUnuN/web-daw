import { engine } from './engine';

let decoder: OfflineAudioContext | null = null;

/** Decode compressed/raw audio without requiring a user gesture. */
export async function decodeAudioData(raw: ArrayBuffer): Promise<AudioBuffer> {
  if (engine.ctx) {
    try {
      return await engine.ctx.decodeAudioData(raw.slice(0));
    } catch {
      /* fall through to offline decoder */
    }
  }
  if (!decoder) {
    const Ctor =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    if (!Ctor) throw new Error('当前浏览器不支持音频解码');
    decoder = new Ctor(2, 1, 44100);
  }
  return decoder.decodeAudioData(raw.slice(0));
}
