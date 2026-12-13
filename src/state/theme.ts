import { create } from 'zustand';

const key = 'web-daw.theme';
const light = {
  background: '#ffffff', ruler: '#f1f5fa', label: '#435571', line: '#ccd6e3',
  row: '#ffffff', black: '#f1f4f9', scale: '#eaf4ff', scaleBlack: '#e3edf9',
  root: '#daeaff', rootBlack: '#cfdef3', selected: '#173777',
  shade: 'rgba(110,133,160,0.15)', grid: (alpha: number) => `rgba(26,53,91,${alpha * 1.5})`
};
const dark = {
  background: '#080c11', ruler: '#0e131a', label: '#8b97a7', line: '#27303d',
  row: '#0f151d', black: '#0c1118', scale: '#141f29', scaleBlack: '#101a23',
  root: '#17293a', rootBlack: '#152633', selected: '#ffffff',
  shade: 'rgba(5,8,12,0.55)', grid: (alpha: number) => `rgba(255,255,255,${alpha})`
};

function apply(isLight: boolean) {
  document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isLight ? '#ffffff' : '#0b0d10');
  return { isLight, canvas: isLight ? light : dark };
}

let initial = true;
try { initial = localStorage.getItem(key) !== 'dark'; } catch { /* Storage may be blocked. */ }

export const useTheme = create<ReturnType<typeof apply> & { toggle: () => void }>((set, get) => ({
  ...apply(initial),
  toggle: () => {
    const next = apply(!get().isLight);
    set(next);
    try { localStorage.setItem(key, next.isLight ? 'light' : 'dark'); } catch { /* Session only. */ }
  }
}));
