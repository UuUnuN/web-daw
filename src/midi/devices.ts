interface MidiInputLike {
  id: string;
  name: string | null;
  manufacturer: string | null;
  state: string;
  onmidimessage: ((e: { data: Uint8Array }) => void) | null;
}

interface MidiAccessLike {
  inputs: Map<string, MidiInputLike>;
  onstatechange: (() => void) | null;
}

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: string;
}

type NoteListener = (pitch: number, velocity: number, on: boolean, channel: number) => void;

class MidiManager {
  supported =
    typeof navigator !== 'undefined' &&
    typeof (navigator as unknown as { requestMIDIAccess?: unknown }).requestMIDIAccess === 'function';
  enabled = false;
  error: string | null = null;
  devices: MidiDeviceInfo[] = [];
  lastEvent: { pitch: number; on: boolean; at: number } | null = null;
  private access: MidiAccessLike | null = null;
  private noteListeners = new Set<NoteListener>();
  private stateListeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }

  onNote(fn: NoteListener): () => void {
    this.noteListeners.add(fn);
    return () => this.noteListeners.delete(fn);
  }

  private emit() {
    for (const fn of this.stateListeners) fn();
  }

  async enable(): Promise<boolean> {
    if (!this.supported) {
      this.error = '当前浏览器不支持 Web MIDI API，请使用 Chrome / Edge，或使用虚拟键盘演奏。';
      this.emit();
      return false;
    }
    try {
      const request = (
        navigator as unknown as {
          requestMIDIAccess: (opts?: { sysex?: boolean }) => Promise<MidiAccessLike>;
        }
      ).requestMIDIAccess;
      const access = await request.call(navigator, { sysex: false });
      this.access = access;
      this.enabled = true;
      this.error = null;
      access.onstatechange = () => {
        this.refresh();
        this.emit();
      };
      this.refresh();
      return true;
    } catch (err) {
      const e = err as DOMException;
      this.error =
        e.name === 'SecurityError'
          ? 'MIDI 权限被拒绝，请检查浏览器站点权限。可使用虚拟键盘代替。'
          : `无法启用 MIDI：${e.message || e.name}`;
      this.enabled = false;
      this.emit();
      return false;
    }
  }

  private refresh() {
    if (!this.access) {
      this.devices = [];
      return;
    }
    const devices: MidiDeviceInfo[] = [];
    this.access.inputs.forEach((input) => {
      if (input.state !== 'connected') return;
      devices.push({
        id: input.id,
        name: input.name || '未命名 MIDI 输入',
        manufacturer: input.manufacturer || '',
        state: input.state
      });
      input.onmidimessage = (e) => this.handleMessage(e.data);
    });
    this.devices = devices;
    this.emit();
  }

  private handleMessage(data: Uint8Array) {
    if (!data || data.length < 2) return;
    const status = data[0];
    const cmd = status & 0xf0;
    const channel = (status & 0x0f) + 1;
    if (cmd === 0x90 && data[2] > 0) {
      this.lastEvent = { pitch: data[1], on: true, at: Date.now() };
      for (const fn of this.noteListeners) fn(data[1], data[2], true, channel);
    } else if (cmd === 0x80 || (cmd === 0x90 && data[2] === 0)) {
      this.lastEvent = { pitch: data[1], on: false, at: Date.now() };
      for (const fn of this.noteListeners) fn(data[1], 0, false, channel);
    }
  }

  getInputs(): MidiDeviceInfo[] {
    return this.devices;
  }
}

export const midiManager = new MidiManager();
