import { useCallback, useEffect, useRef, useState } from 'react';
import { Ctx } from './appContext';
import { auth } from './api';
import AuthModal from './components/AuthModal';

// Shared app state: signed-in user, sign-in popup, toast messages, selected restaurant.
export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [authState, setAuthState] = useState(null); // { mode: 'in' | 'up' | 'forgot' | 'reset' | 'otp', after?: fn, token?: string }
  const [toastMsg, setToastMsg] = useState('');
  const [rest, setRest] = useState(null); // restaurant whose menu is open
  const timer = useRef();

  // Restore the session on page load (GET /auth/me)
  useEffect(() => { auth.me().then(setUser).finally(() => setReady(true)); }, []);

  // Reset-password link from the email looks like  https://yoursite/#reset/TOKEN
  useEffect(() => {
    const m = /^#reset\/([\w-]+)$/.exec(location.hash);
    if (m) { setAuthState({ mode: 'reset', token: m[1] }); history.replaceState(null, '', location.pathname + '#home'); }
  }, []);

  const toast = useCallback((m) => { setToastMsg(m); clearTimeout(timer.current); timer.current = setTimeout(() => setToastMsg(''), 3200); }, []);
  const openAuth = (mode = 'in', after) => setAuthState({ mode, after });
  const needLogin = (fn) => (user ? fn() : openAuth('in', fn)); // run fn only when signed in
  const signOut = async () => { await auth.signOut(); setUser(null); toast('Signed out'); location.hash = 'home'; };

  return (
    <Ctx.Provider value={{ user, ready, setUser, toast, openAuth, needLogin, signOut, rest, setRest }}>
      {children}
      <AuthModal state={authState} onClose={() => setAuthState(null)} />
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </Ctx.Provider>
  );
}
