export const MP3_RATES = [128, 192, 256, 320] as const;
export type Mp3Bitrate = typeof MP3_RATES[number];

function pcm16(samples: Float32Array) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.min(1, Math.max(-1, samples[i]));
    pcm[i] = Math.round(v * (v < 0 ? 32768 : 32767));
  }
  return pcm;
}

export async function encodeMp3(
  buffer: AudioBuffer, bitrate: Mp3Bitrate, progress: (fraction: number) => void
): Promise<Blob> {
  const { sampleRate, length } = buffer;
  if (![44100, 48000].includes(sampleRate) || !MP3_RATES.includes(bitrate)) {
    throw new Error('不支持的 MP3 采样率或码率');
  }
  const l = buffer.getChannelData(0);
  const r = buffer.getChannelData(1);
  const worker = new Worker(new URL('./mp3.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Blob>((resolve, reject) => {
      // Keep only one block in flight, even for multi-minute mixes.
      let offset = 0;
      function sendBlock() {
        const end = Math.min(length, offset + 40 * 1152);
        const left = pcm16(l.subarray(offset, end));
        const right = pcm16(r.subarray(offset, end));
        offset = end;
        worker.postMessage({ left, right, sampleRate, bitrate, last: end === length },
          [left.buffer, right.buffer]);
      }
      worker.onerror = e => reject(new Error(e.message || '无法启动 MP3 编码器'));
      worker.onmessageerror = () => reject(new Error('无法读取 MP3 编码数据'));
      worker.onmessage = ({ data }) => {
        if (data.error) return reject(new Error(data.error));
        if (data.blob) return resolve(data.blob);
        try {
          progress(offset / length);
          sendBlock();
        } catch (err) { reject(err); }
      };
      sendBlock();
    });
  } finally {
    worker.terminate();
  }
}
