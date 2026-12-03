import { useState } from 'react';
import Modal from './Modal';
import PhoneVerify from './PhoneVerify';
import { auth } from '../api';
import { useApp } from '../appContext';

export default function AuthModal({ state, onClose }) {
  return <Modal open={!!state} onClose={onClose}>{state && <AuthForm key={state.mode} initial={state.mode} after={state.after} token={state.token} onClose={onClose} />}</Modal>;
}

const emailOk = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

function AuthForm({ initial, after, token, onClose }) {
  const { setUser, toast } = useApp();
  const [mode, setMode] = useState(initial); // in | up | forgot | reset | otp
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', terms: false });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const up = mode === 'up';
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const switchTo = (m) => { setMode(m); setErr(''); };
  const finish = () => { onClose(); if (after) setTimeout(after, 0); };

  if (mode === 'otp') return <PhoneVerify onDone={finish} onSkip={finish} />;

  const submit = async (e) => {
    e.preventDefault();
    const d = { ...f, name: f.name.trim(), email: f.email.trim().toLowerCase(), phone: f.phone.trim() };
    let m = '';
    if (up && d.name.length < 2) m = 'Enter your full name.';
    else if (mode !== 'reset' && !emailOk(d.email)) m = 'Enter a valid email address.';
    else if (up && !/^[6-9]\d{9}$/.test(d.phone)) m = 'Enter a valid 10-digit mobile number.';
    else if (mode !== 'forgot' && d.password.length < 8) m = 'Password must be at least 8 characters.';
    else if (up && !f.terms) m = 'Please accept the Terms and Privacy Policy.';
    if (m) return setErr(m);
    setBusy(true);
    try {
      if (mode === 'forgot') { await auth.forgot(d.email); setErr(''); toast('If that email has an account, a reset link is on its way.'); return onClose(); }
      if (mode === 'reset') { await auth.reset(token, d.password); toast('Password changed. Please sign in.'); return switchTo('in'); }
      const user = up ? await auth.signUp({ name: d.name, email: d.email, phone: d.phone, password: d.password, acceptTerms: true }) : await auth.signIn(d);
      setUser(user);
      if (up || !user.phoneVerified) { toast(up ? `Account created. Welcome, ${user.name.split(' ')[0]}!` : 'Signed in'); return setMode('otp'); }
      toast('Signed in'); finish();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  const title = { in: 'Welcome back', up: 'Create your account', forgot: 'Forgot your password?', reset: 'Choose a new password' }[mode];
  return (
    <div className="stack">
      {(mode === 'in' || mode === 'up') && (
        <div className="tabs2" role="tablist">
          <button role="tab" aria-selected={!up} onClick={() => switchTo('in')}>Sign in</button>
          <button role="tab" aria-selected={up} onClick={() => switchTo('up')}>Sign up</button>
        </div>
      )}
      <h2>{title}</h2>
      {mode === 'forgot' && <p className="muted">Enter your email and we will send a link that works for 30 minutes.</p>}
      <form className="stack" onSubmit={submit} noValidate>
        {up && <div><label htmlFor="fn">Full name</label><input id="fn" autoComplete="name" value={f.name} onChange={set('name')} autoFocus /></div>}
        {mode !== 'reset' && <div><label htmlFor="fe">Email</label><input id="fe" type="email" autoComplete="email" value={f.email} onChange={set('email')} autoFocus={!up} /></div>}
        {up && <div><label htmlFor="fp">Mobile number</label><input id="fp" type="tel" inputMode="numeric" autoComplete="tel" placeholder="10-digit number" value={f.phone} onChange={set('phone')} /></div>}
        {mode !== 'forgot' && <div><label htmlFor="fw">{mode === 'reset' ? 'New password' : 'Password'}</label><input id="fw" type="password" autoComplete={up || mode === 'reset' ? 'new-password' : 'current-password'} value={f.password} onChange={set('password')} autoFocus={mode === 'reset'} /></div>}
        {up && (
          <label className="check"><input type="checkbox" checked={f.terms} onChange={(e) => setF({ ...f, terms: e.target.checked })} />
            <span>I accept the <a href="#terms" onClick={onClose}>Terms</a> and <a href="#privacy" onClick={onClose}>Privacy Policy</a></span></label>
        )}
        <div className="err" role="alert">{err}</div>
        <button className="btn big" style={{ width: '100%' }} disabled={busy}>{{ in: 'Sign in', up: 'Create account', forgot: 'Send reset link', reset: 'Save new password' }[mode]}</button>
      </form>
      {mode === 'in' && <p style={{ textAlign: 'center', margin: 0 }}><button className="btn ghost" style={{ border: 0 }} onClick={() => switchTo('forgot')}>Forgot password?</button></p>}
      {mode === 'forgot' && <p style={{ textAlign: 'center', margin: 0 }}><button className="btn ghost" style={{ border: 0 }} onClick={() => switchTo('in')}>Back to sign in</button></p>}
      <p style={{ textAlign: 'center', margin: 0 }}><button className="btn ghost" style={{ border: 0 }} onClick={onClose}>Cancel</button></p>
    </div>
  );
}
