import { useEffect, useState } from 'react';
import { engine } from '../audio/engine';
import { useDAW } from '../state/store';
import { liveNote } from '../midi/live';
import { INSTRUMENTS } from '../audio/instruments';

const KEY_MAP: Record<string, number> = {
  a: 0,
  w: 1,
  s: 2,
  e: 3,
  d: 4,
  f: 5,
  t: 6,
  g: 7,
  y: 8,
  h: 9,
  u: 10,
  j: 11,
  k: 12,
  o: 13,
  l: 14,
  p: 15,
  ';': 16
};

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/** Computer-keyboard piano. Returns currently held MIDI pitches. */
export function useComputerKeyboard(trackId: string | null, octave: number): number[] {
  const [pressed, setPressed] = useState<number[]>([]);

  useEffect(() => {
    const held = new Set<string>();
    const onDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      const offset = KEY_MAP[key];
      if (offset === undefined) return;
      if (held.has(key)) return;
      held.add(key);
      const pitch = (octave + 1) * 12 + offset;
      setPressed((prev) => [...prev.filter((p) => p !== pitch), pitch]);
      const state = useDAW.getState();
      const track = trackId ? state.project.tracks.find((t) => t.id === trackId) : null;
      const inst = INSTRUMENTS[track?.instrument ?? 'piano'];
      const params = track?.instrumentParams ?? inst.presets[0]?.params ?? {};
      engine.audition(track?.instrument ?? 'piano', params, pitch, 0.75, 0.5);
      if (track) liveNote(track.id, pitch, 100, true, engine.position());
    };
    const onUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const offset = KEY_MAP[key];
      if (offset === undefined) return;
      held.delete(key);
      const pitch = (octave + 1) * 12 + offset;
      setPressed((prev) => prev.filter((p) => p !== pitch));
      const state = useDAW.getState();
      const track = trackId ? state.project.tracks.find((t) => t.id === trackId) : null;
      if (track) liveNote(track.id, pitch, 0, false, engine.position());
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [trackId, octave]);

  return pressed;
}

export const KEY_HINTS: Record<string, string> = Object.fromEntries(
  Object.entries({ C: 'a', 'C#': 'w', D: 's', 'D#': 'e', E: 'd', F: 'f', 'F#': 't', G: 'g', 'G#': 'y', A: 'h', 'A#': 'u', B: 'j' })
);
