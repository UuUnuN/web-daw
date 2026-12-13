import type { Note } from '../types';

export const chords = {
  大三和弦: [4, 7], 小三和弦: [3, 7], 减三和弦: [3, 6],
  挂二和弦: [2, 7], 挂四和弦: [5, 7], 大七和弦: [4, 7, 11],
  小七和弦: [3, 7, 10], 属七和弦: [4, 7, 10]
};

export type Transform =
  | { kind: 'chord'; chord: keyof typeof chords }
  | { kind: 'arp'; step: number; direction: 'up' | 'down' | 'bounce'; gate: number }
  | { kind: 'velocity'; from: number; to: number }
  | { kind: 'reverse' | 'legato' };

const end = (n: Note) => n.start + n.length;
const slot = (pitch: number, start: number) => pitch + ':' + Math.round(start * 1e6);

// A blank ID means a new note. Allocate IDs only when committing the preview.
export function transform(notes: Note[], tool: Transform, protectedNotes: Note[] = []): Note[] {
  if (!notes.length) return [];
  const order = [...notes].sort((a,b) => a.start - b.start || a.pitch - b.pitch);
  const first = order[0].start;
  const last = order[order.length - 1].start;
  const finish = order.reduce((t,n) => Math.max(t, end(n)), first);
  if (tool.kind === 'velocity') {
    return notes.map(n => ({
      ...n, velocity: Math.round(tool.from + (tool.to - tool.from) * (n.start - first) / (last - first || 1))
    }));
  }
  if (tool.kind === 'reverse') {
    return notes.map(n => ({ ...n, start: first + Math.max(0, finish - end(n)) }));
  }
  const occupied = new Set(protectedNotes.map(n => slot(n.pitch, n.start)));
  if (tool.kind === 'chord') {
    const out = [...notes];
    for (const n of notes) occupied.add(slot(n.pitch, n.start));
    for (const n of order) {
      for (const interval of chords[tool.chord]) {
        const pitch = n.pitch + interval;
        if (pitch > 127 || occupied.has(slot(pitch, n.start))) continue;
        out.push({ ...n, id: '', pitch });
        occupied.add(slot(pitch, n.start));
      }
    }
    return out;
  }

  const groups: Note[][] = [];
  for (const n of order) {
    const group = groups[groups.length - 1];
    if (group && n.start - group[0].start < 1e-6) group.push(n);
    else groups.push([n]);
  }
  const out: Note[] = [];
  for (const [index, group] of groups.entries()) {
    const start = group[0].start;
    const next = groups[index + 1]?.[0].start;
    if (tool.kind === 'legato') {
      for (const n of group) out.push(next === undefined ? n : { ...n, length: next - n.start });
    } else if (tool.kind === 'arp') {
      if (group.length === 1) {
        out.push(group[0]);
        continue;
      }
      const stop = Math.min(next ?? finish, group.reduce((t,n) => Math.max(t,end(n)), start));
      const sequence = tool.direction === 'down' ? [...group].reverse()
        : tool.direction === 'bounce' ? group.concat(group.slice(1,-1).reverse()) : group;
      if (!(tool.step > 0) || out.length + Math.ceil((stop-start)/tool.step) > 16384)
        throw new Error('琶音过长，请选择较少的和弦或增大步长。');
      for (let i = 0; start + i * tool.step < stop - 1e-7; i++) {
        const at = start + i * tool.step;
        const source = sequence[i % sequence.length];
        if (occupied.has(slot(source.pitch, at))) throw new Error('琶音与未选音符重合，请调整选区或步长。');
        out.push({ ...source, id: '', start: at, length: Math.min(stop-at, tool.step * tool.gate / 100) });
      }
    }
  }
  return out;
}
