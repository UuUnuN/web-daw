import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';

export function useTransport() {
  const [playing, setPlaying] = useState(engine.playing);
  const [recording, setRecording] = useState(engine.recording);
  useEffect(() => {
    const unsub = engine.subscribe(() => {
      setPlaying(engine.playing);
      setRecording(engine.recording);
    });
    return () => {
      unsub();
    };
  }, []);
  return { playing, recording };
}

/** Position in beats, updated every animation frame while playing. */
export function usePlayhead(): number {
  const [beat, setBeat] = useState(engine.position());
  const raf = useRef(0);
  useEffect(() => {
    let mounted = true;
    const loop = () => {
      if (!mounted) return;
      setBeat(engine.position());
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    const unsub = engine.subscribe(() => setBeat(engine.position()));
    return () => {
      mounted = false;
      cancelAnimationFrame(raf.current);
      unsub();
    };
  }, []);
  return beat;
}

export function usePeak(read: () => number, active = true): number {
  const [peak, setPeak] = useState(0);
  const raf = useRef(0);
  const smoothed = useRef(0);
  useEffect(() => {
    let mounted = true;
    const loop = () => {
      if (!mounted) return;
      const value = active ? read() : 0;
      const prev = smoothed.current;
      const next = value > prev ? value : prev * 0.86;
      smoothed.current = next;
      setPeak(next);
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => {
      mounted = false;
      cancelAnimationFrame(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  return peak;
}

export function useInterval(fn: () => void, ms: number | null) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (ms === null) return;
    const id = window.setInterval(() => saved.current(), ms);
    return () => window.clearInterval(id);
  }, [ms]);
}
