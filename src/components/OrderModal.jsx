import { useEffect, useState } from 'react';
import Modal from './Modal';
import AddressField from './AddressField';
import PhoneVerify from './PhoneVerify';
import { catalog } from '../api';
import { useApp } from '../appContext';

// Shared checkout popup for food orders and service bookings.
// onConfirm({ address, lat, lng, method }) must create the order (and take payment when method is "online").
export default function OrderModal({ open, onClose, title, summary, cta, onConfirm, children }) {
  const { user } = useApp();
  const [cfg, setCfg] = useState(null);
  const [loc, setLoc] = useState({ address: '', lat: null, lng: null });
  const [method, setMethod] = useState('online');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setErr(''); catalog.config().then((c) => { setCfg(c); setMethod(c.onlinePayments ? 'online' : 'cod'); }).catch((e) => setErr(e.message)); } }, [open]);

  const needsOtp = open && cfg?.requirePhoneVerified && user && !user.phoneVerified;

  const go = async () => {
    if (loc.address.trim().length < 5) return setErr('Enter your delivery address.');
    setBusy(true); setErr('');
    try { await onConfirm({ ...loc, method }); onClose(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose}>
      {open && (needsOtp ? <PhoneVerify onSkip={onClose} /> : (
        <div className="stack">
          <h2>{title}</h2>
          {summary && <p className="muted">{summary}</p>}
          {children}
          <AddressField onChange={setLoc} />
          {cfg && (
            <fieldset className="pay">
              <legend>Payment</legend>
              {cfg.onlinePayments && <label className="check"><input type="radio" name="pm" checked={method === 'online'} onChange={() => setMethod('online')} /><span>Pay online (UPI, card, netbanking)</span></label>}
              {cfg.allowCod && <label className="check"><input type="radio" name="pm" checked={method === 'cod'} onChange={() => setMethod('cod')} /><span>Pay on delivery</span></label>}
              {!cfg.onlinePayments && !cfg.allowCod && <p className="err">Payments are not available right now.</p>}
            </fieldset>
          )}
          <div className="err" role="alert">{err}</div>
          <div className="row sp">
            <button className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn" disabled={busy || !cfg} onClick={go}>{cta}</button>
          </div>
        </div>
      ))}
    </Modal>
  );
}
