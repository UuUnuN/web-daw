import { useEffect } from 'react';
import { useDAW } from '../state/store';

export function ContextMenu() {
  const menu = useDAW((s) => s.ui.contextMenu);
  const close = useDAW((s) => s.closeMenu);

  useEffect(() => {
    if (!menu) return;
    const handler = () => close();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', handler);
    window.addEventListener('blur', handler);
    window.addEventListener('resize', handler);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', handler);
      window.removeEventListener('blur', handler);
      window.removeEventListener('resize', handler);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu, close]);

  if (!menu) return null;
  const width = 200;
  const height = Math.min(420, menu.items.length * 30 + 10);
  const left = Math.min(menu.x, window.innerWidth - width - 8);
  const top = Math.min(menu.y, window.innerHeight - height - 8);
  return (
    <div
      className="context-menu"
      style={{ left: Math.max(6, left), top: Math.max(6, top) }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {menu.items.map((item, i) =>
        item.separator ? (
          <div className="ctx-sep" key={`sep-${i}`} />
        ) : (
          <button
            key={`${item.label}-${i}`}
            className={`ctx-item ${item.danger ? 'danger' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              item.action?.();
              close();
            }}
          >
            <span>{item.label}</span>
            {item.shortcut && <span className="shortcut">{item.shortcut}</span>}
          </button>
        )
      )}
    </div>
  );
}
