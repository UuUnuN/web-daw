import type { MidiFileData, MidiFileTrack, Project } from '../types';

/* ------------------------------- reading ---------------------------------- */

function readVarLen(view: DataView, pos: number): [number, number] {
  let value = 0;
  let p = pos;
  for (let i = 0; i < 4; i++) {
    const b = view.getUint8(p++);
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return [value, p];
}

function readString(view: DataView, pos: number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(view.getUint8(pos + i));
  return s;
}

export function parseMidi(data: ArrayBuffer, fallbackName = 'MIDI'): MidiFileData {
  const view = new DataView(data);
  if (view.byteLength < 14) throw new Error('文件过小，不是有效的 MIDI 文件');
  const magic = readString(view, 0, 4);
  if (magic !== 'MThd') throw new Error('不是标准 MIDI 文件（缺少 MThd 头）');
  const headerLen = view.getUint32(4);
  const format = view.getUint16(8);
  const ntrks = view.getUint16(10);
  const division = view.getUint16(12);
  if (division === 0) throw new Error('MIDI 时间分辨率无效');
  if (division & 0x8000) throw new Error('暂不支持 SMPTE 时间格式的 MIDI 文件');

  let pos = 8 + headerLen;
  const tracks: MidiFileTrack[] = [];
  let bpm: number | undefined;
  let timeSigNum: number | undefined;
  let timeSigDen: number | undefined;

  for (let t = 0; t < ntrks && pos + 8 <= view.byteLength; t++) {
    const id = readString(view, pos, 4);
    const len = view.getUint32(pos + 4);
    let p = pos + 8;
    const end = p + len;
    pos = end;
    if (id !== 'MTrk') {
      p = end;
      continue;
    }
    let tick = 0;
    let runningStatus = 0;
    let name = '';
    const active = new Map<string, { start: number; velocity: number; pitch: number }>();
    const notes: MidiFileTrack['notes'] = [];

    while (p < end && p < view.byteLength) {
      const [delta, np] = readVarLen(view, p);
      p = np;
      tick += delta;
      if (p >= end) break;
      let status = view.getUint8(p);
      if (status & 0x80) {
        p++;
        if (status < 0xf0) runningStatus = status;
      } else {
        status = runningStatus;
        if (!status) throw new Error('MIDI 数据流损坏（缺少状态字节）');
      }

      if (status === 0xff) {
        const type = view.getUint8(p++);
        const [mlen, mp] = readVarLen(view, p);
        p = mp;
        if (type === 0x03) name = readString(view, p, mlen).replace(/\0/g, '').trim();
        else if (type === 0x51 && mlen === 3) {
          const us = (view.getUint8(p) << 16) | (view.getUint8(p + 1) << 8) | view.getUint8(p + 2);
          if (us > 0 && bpm === undefined) bpm = Math.round((60000000 / us) * 100) / 100;
        } else if (type === 0x58 && mlen >= 2) {
          timeSigNum = view.getUint8(p);
          timeSigDen = Math.pow(2, view.getUint8(p + 1));
        }
        p += mlen;
      } else if (status === 0xf0 || status === 0xf7) {
        const [slen, sp] = readVarLen(view, p);
        p = sp + slen;
      } else {
        const cmd = status & 0xf0;
        const channel = status & 0x0f;
        if (cmd === 0x90 || cmd === 0x80) {
          const pitch = view.getUint8(p);
          const vel = view.getUint8(p + 1);
          p += 2;
          const key = `${channel}:${pitch}`;
          if (cmd === 0x90 && vel > 0) {
            active.set(key, { start: tick, velocity: vel, pitch });
          } else {
            const on = active.get(key);
            if (on) {
              active.delete(key);
              const beats = (tick - on.start) / division;
              if (beats > 0.01) {
                notes.push({
                  pitch,
                  start: on.start / division,
                  length: beats,
                  velocity: on.velocity
                });
              }
            }
          }
        } else if (cmd === 0xc0 || cmd === 0xd0) {
          p += 1;
        } else {
          p += 2;
        }
      }
    }
    // close leftovers
    for (const [, on] of active) {
      const beats = (tick - on.start) / division;
      if (beats > 0.01) {
        notes.push({ pitch: on.pitch, start: on.start / division, length: beats, velocity: on.velocity });
      }
    }
    if (notes.length > 0) {
      notes.sort((a, b) => a.start - b.start);
      tracks.push({ name: name || `MIDI ${tracks.length + 1}`, notes });
    }
  }

  if (tracks.length === 0) throw new Error('MIDI 文件中没有可导入的音符');
  return {
    name: fallbackName.replace(/\.(mid|midi)$/i, ''),
    bpm,
    timeSigNum,
    timeSigDen,
    tracks: tracks.slice(0, 12)
  };
}

/* ------------------------------- writing ---------------------------------- */

function varLen(value: number): number[] {
  const v = Math.max(0, Math.round(value));
  const bytes = [v & 0x7f];
  let rest = v >> 7;
  while (rest > 0) {
    bytes.unshift((rest & 0x7f) | 0x80);
    rest >>= 7;
  }
  return bytes;
}

function strBytes(s: string): number[] {
  return Array.from(s).map((c) => c.charCodeAt(0) & 0xff);
}

function metaEvent(type: number, payload: number[]): number[] {
  return [0xff, type, ...varLen(payload.length), ...payload];
}

function trackChunk(events: number[]): number[] {
  return [...strBytes('MTrk'), (events.length >>> 24) & 0xff, (events.length >>> 16) & 0xff, (events.length >>> 8) & 0xff, events.length & 0xff, ...events];
}

export function writeMidi(project: Project): Blob {
  const PPQ = 480;
  const bytes: number[] = [];

  // header, format 1
  bytes.push(...strBytes('MThd'), 0, 0, 0, 6, 0, 1, 0, 0, PPQ >> 8, PPQ & 0xff);
  const ntrksPos = 10;
  let trackCount = 1;

  // tempo track
  const tempoEvents: number[] = [];
  tempoEvents.push(0, ...metaEvent(0x03, strBytes(project.name || 'Web DAW Project')));
  const usPerQuarter = Math.round(60000000 / project.bpm);
  tempoEvents.push(
    0,
    ...metaEvent(0x51, [(usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff])
  );
  tempoEvents.push(0, ...metaEvent(0x58, [project.timeSigNum, Math.round(Math.log2(project.timeSigDen)), 24, 8]));
  tempoEvents.push(0, 0xff, 0x2f, 0x00);
  bytes.push(...trackChunk(tempoEvents));

  project.tracks.forEach((track, idx) => {
    if (track.type === 'audio') return;
    const channel = idx % 16;
    const events: { tick: number; order: number; data: number[] }[] = [];
    for (const clip of track.clips) {
      if (clip.kind !== 'midi' || clip.muted) continue;
      for (const note of clip.notes) {
        const absStart = clip.start + note.start - clip.offset;
        if (absStart < 0) continue;
        const startTick = Math.round(absStart * PPQ);
        const endTick = Math.round((absStart + note.length) * PPQ);
        const vel = Math.max(1, Math.min(127, Math.round(note.velocity)));
        events.push({
          tick: startTick,
          order: 1,
          data: [0x90 | channel, note.pitch & 0x7f, vel]
        });
        events.push({
          tick: endTick,
          order: 0,
          data: [0x80 | channel, note.pitch & 0x7f, 0]
        });
      }
    }
    if (events.length === 0) return;
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const trackEvents: number[] = [];
    trackEvents.push(0, ...metaEvent(0x03, strBytes(track.name)));
    let last = 0;
    for (const ev of events) {
      trackEvents.push(...varLen(ev.tick - last), ...ev.data);
      last = ev.tick;
    }
    trackEvents.push(...varLen(0), 0xff, 0x2f, 0x00);
    bytes.push(...trackChunk(trackEvents));
    trackCount++;
  });

  bytes[ntrksPos] = (trackCount >> 8) & 0xff;
  bytes[ntrksPos + 1] = trackCount & 0xff;
  return new Blob([new Uint8Array(bytes)], { type: 'audio/midi' });
}
