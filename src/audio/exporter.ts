import type { Project } from '../types';
import { ProjectGraph } from './graph';
import { scheduleWindow } from './schedule';
import type { VoiceHandle } from './instruments';
import { beatsToSeconds } from '../utils/music';

export interface ExportOptions {
  startBeat: number;
  endBeat: number;
  sampleRate: number;
  /** extra seconds rendered for reverb/delay tails */
  tailSeconds: number;
  onProgress?: (progress: number, message: string) => void;
  signal?: { cancelled: boolean };
}

export interface RenderResult {
  buffer: AudioBuffer;
  peak: number;
  duration: number;
}

export function bufferPeak(buffer: AudioBuffer): number {
  let peak = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i += 7) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
    }
  }
  return peak;
}

/**
 * Fully offline render of the project using the same graph, instruments,
 * effects and mixer settings as realtime playback.
 */
export async function renderProject(project: Project, opts: ExportOptions): Promise<RenderResult> {
  const start = Math.max(0, Math.min(opts.startBeat, opts.endBeat));
  const end = Math.max(start + 0.25, opts.endBeat);
  const spb = 60 / project.bpm;
  const bodySeconds = beatsToSeconds(end - start, project.bpm);
  const tail = Math.max(0, opts.tailSeconds);
  const totalSeconds = bodySeconds + tail;
  const sampleRate = opts.sampleRate;
  const length = Math.max(1, Math.ceil(totalSeconds * sampleRate));

  opts.onProgress?.(0.04, '创建离线音频上下文…');
  const OfflineCtor =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!OfflineCtor) throw new Error('当前浏览器不支持离线音频渲染（OfflineAudioContext）');
  const ctx = new OfflineCtor(2, length, sampleRate);

  opts.onProgress?.(0.1, '构建乐器与效果器链…');
  const graph = new ProjectGraph(ctx, project);
  // let parameter ramps settle at time 0 before scheduling
  graph.update(project);

  opts.onProgress?.(0.18, '调度轨道事件…');
  const voices: VoiceHandle[] = [];
  scheduleWindow({
    ctx,
    project,
    graph,
    spb,
    baseTime: 0,
    from: start,
    to: end,
    includeOngoing: true,
    cutBeat: end,
    voices
  });

  // progress simulation while the offline renderer works
  let fake = 0.22;
  const timer = window.setInterval(() => {
    fake = Math.min(0.9, fake + 0.03);
    opts.onProgress?.(fake, '离线渲染中…');
  }, 220);

  try {
    opts.onProgress?.(0.22, '离线渲染中…');
    const buffer = await ctx.startRendering();
    window.clearInterval(timer);
    if (opts.signal?.cancelled) throw new Error('导出已取消');
    const peak = bufferPeak(buffer);
    opts.onProgress?.(1, '渲染完成');
    graph.dispose();
    return { buffer, peak, duration: totalSeconds };
  } catch (err) {
    window.clearInterval(timer);
    graph.dispose();
    throw err;
  }
}
