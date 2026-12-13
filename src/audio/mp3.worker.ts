import { Mp3Encoder } from '@breezystack/lamejs';

let encoder: Mp3Encoder | undefined;
const chunks: BlobPart[] = [];

self.onmessage = ({ data }) => {
  try {
    const { left, right, sampleRate, bitrate, last } = data;
    encoder ??= new Mp3Encoder(2, sampleRate, bitrate);
    const bytes = encoder.encodeBuffer(left, right);
    if (bytes.length) chunks.push(new Uint8Array(bytes));
    if (!last) {
      self.postMessage({ ready: true });
      return;
    }
    chunks.push(new Uint8Array(encoder.flush()));
    self.postMessage({ blob: new Blob(chunks, { type: 'audio/mpeg' }) });
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : 'MP3 编码失败' });
  }
};
