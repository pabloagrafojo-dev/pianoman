import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Modal } from './Modal';

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={title} eyebrow="CONFIRMAR" size="sm" onClose={onClose}>
      <div className="confirm-body">
        <span className="confirm-icon"><TriangleAlert size={22} /></span>
        <p>{description}</p>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>Cancelar</button>
        <button type="button" className="btn btn-danger" onClick={() => void confirm()} disabled={busy} data-autofocus>
          {busy ? 'Eliminando…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
