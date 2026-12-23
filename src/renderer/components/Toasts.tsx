import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import type { ToastKind } from '../state/AppContext';

export interface ToastItem {
  id: string;
  message: string;
  kind: ToastKind;
}

export function Toasts({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: string) => void }) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          <span className="toast-icon" aria-hidden="true">
            {toast.kind === 'success' ? <CheckCircle2 size={18} /> : toast.kind === 'error' ? <TriangleAlert size={18} /> : <Info size={18} />}
          </span>
          <span className="toast-message">{toast.message}</span>
          <button type="button" className="toast-close" aria-label="Descartar aviso" onClick={() => onDismiss(toast.id)}>
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
