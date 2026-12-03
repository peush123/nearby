import { useEffect, useRef, useState } from 'react';
import { auth } from '../api';
import { useApp } from '../appContext';

// Asks for the 6-digit SMS code. Used after sign-up, before the first order, and on the Account page.
export default function PhoneVerify({ onDone, onSkip }) {
  const { user, setUser, toast } = useApp();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const sent = useRef(false);

  const send = async () => {
    setErr('');
    try { await auth.sendOtp(); setWait(30); toast('Code sent by SMS'); } catch (e) { setErr(e.message); }
  };
  useEffect(() => { if (!sent.current) { sent.current = true; send(); } }, []); // eslint-disable-line
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const submit = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) return setErr('Enter the 6-digit code.');
    setBusy(true);
    try { const u = await auth.verifyOtp(code); setUser(u); toast('Mobile number verified'); onDone?.(u); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <form className="stack" onSubmit={submit}>
      <h2>Verify your mobile</h2>
      <p className="muted">We sent a 6-digit code to {user?.phone ? `+91 ${user.phone}` : 'your mobile number'}.</p>
      <div><label htmlFor="otp">Code</label><input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength="6" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus /></div>
      <div className="err" role="alert">{err}</div>
      <button className="btn big" style={{ width: '100%' }} disabled={busy}>Verify</button>
      <div className="row sp">
        <button type="button" className="btn ghost" disabled={wait > 0} onClick={send}>{wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</button>
        {onSkip && <button type="button" className="btn ghost" style={{ border: 0 }} onClick={onSkip}>Verify later</button>}
      </div>
    </form>
  );
}
