import { useState } from 'react';
import { auth } from '../api';
import { useApp } from '../appContext';
import Modal from '../components/Modal';
import PhoneVerify from '../components/PhoneVerify';

// "My account": profile, phone verification and account deletion (required by Apple for apps with sign-up).
export default function Account() {
  const { user, setUser, openAuth, toast } = useApp();
  const [verify, setVerify] = useState(false);
  const [del, setDel] = useState(false);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  if (!user) return <div className="panel stack"><h2>My account</h2><p className="muted">Sign in to manage your account.</p><button className="btn" onClick={() => openAuth('in')}>Sign in</button></div>;

  const remove = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await auth.deleteAccount(pw); setUser(null); setDel(false); toast('Your account was deleted'); location.hash = 'home'; }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  return (
    <>
      <h2 style={{ marginBottom: 14 }}>My account</h2>
      <div className="panel stack">
        <div><div className="muted">Name</div><strong>{user.name}</strong></div>
        <div><div className="muted">Email</div><strong>{user.email}</strong></div>
        <div><div className="muted">Mobile</div><strong>+91 {user.phone}</strong> {user.phoneVerified ? <span className="status done">Verified</span> : <button className="btn ghost" onClick={() => setVerify(true)}>Verify now</button>}</div>
      </div>
      <div className="panel stack">
        <h3>Delete account</h3>
        <p className="muted">This removes your profile, posts and comments. Order records are kept without your name, as the law requires for payments and tax.</p>
        <button className="btn ghost" style={{ color: 'var(--danger)' }} onClick={() => { setDel(true); setPw(''); setErr(''); }}>Delete my account</button>
      </div>
      <Modal open={verify} onClose={() => setVerify(false)}>{verify && <PhoneVerify onDone={() => setVerify(false)} onSkip={() => setVerify(false)} />}</Modal>
      <Modal open={del} onClose={() => setDel(false)}>{del && (
        <form className="stack" onSubmit={remove}>
          <h2>Delete your account?</h2><p className="muted">This cannot be undone. Enter your password to confirm.</p>
          <div><label htmlFor="dp">Password</label><input id="dp" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></div>
          <div className="err" role="alert">{err}</div>
          <div className="row sp"><button type="button" className="btn ghost" onClick={() => setDel(false)}>Keep my account</button><button className="btn" style={{ background: 'var(--danger)', color: '#fff' }} disabled={busy || !pw}>Delete</button></div>
        </form>
      )}</Modal>
    </>
  );
}
