import { useDAW } from '../state/store';

export function Toasts() {
  const toasts = useDAW((s) => s.toasts);
  const dismiss = useDAW((s) => s.dismissToast);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>
          <span className="dot" />
          <span style={{ flex: 1 }}>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
