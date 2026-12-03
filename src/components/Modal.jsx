import { useEffect, useRef } from 'react';
// Popup built on the native <dialog> element (keyboard and screen-reader friendly).
export default function Modal({ open, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={ref} onClose={onClose}>{open && children}</dialog>;
}
