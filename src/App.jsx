import { useEffect, useRef, useState } from 'react';
import { AppProvider } from './context';
import { useApp } from './appContext';
import { BRAND } from './config';
import Home from './pages/Home';
import Community from './pages/Community';
import Food from './pages/Food';
import Services from './pages/Services';
import Orders from './pages/Orders';
import Account from './pages/Account';
import Partner from './pages/Partner';
import { Terms, Privacy, Refund, Contact } from './pages/Legal';

// To add a page: create it in src/pages and add a row here (menu bars) or in EXTRA below (linked only).
const ROUTES = [
  ['home', 'Home', '🏠', Home],
  ['feed', 'Community', '💬', Community],
  ['food', 'Food', '🍽️', Food],
  ['services', 'Services', '🛠️', Services],
  ['orders', 'Orders', '🧾', Orders],
];

// Pages that are not in the menu bars (reached from links, the footer or the header)
const EXTRA = [
  ['account', 'My account', '👤', Account],
  ['partner', 'Partner dashboard', '📋', Partner],
  ['terms', 'Terms', '', Terms],
  ['privacy', 'Privacy', '', Privacy],
  ['refund', 'Refunds', '', Refund],
  ['contact', 'Contact', '', Contact],
];
const ALL = [...ROUTES, ...EXTRA];

function useRoute() {
  const get = () => location.hash.slice(1) || 'home';
  const [r, setR] = useState(get);
  useEffect(() => { const f = () => setR(get()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return ALL.some((x) => x[0] === r) ? r : 'home';
}

function Shell() {
  const route = useRoute();
  const { user, openAuth, signOut, setRest } = useApp();
  const scroller = useRef(null);
  const Page = ALL.find((x) => x[0] === route)[3];
  const isPartner = user && (user.role === 'partner' || user.role === 'admin');

  useEffect(() => { scroller.current?.scrollTo(0, 0); if (route !== 'food') setRest(null); }, [route]); // eslint-disable-line
  const toggleTheme = () => { const el = document.documentElement; el.dataset.theme = getComputedStyle(el).colorScheme === 'dark' ? 'light' : 'dark'; };

  return (
    <>
      <header className="top">
        <div className="wrap nb">
          <a className="logo" href="#home">{BRAND.name}<i></i></a>
          <nav id="links" aria-label="Main">
            {ROUTES.map(([k, label]) => <a key={k} href={'#' + k} aria-current={k === route ? 'page' : undefined}>{k === 'orders' ? 'My orders' : label}</a>)}
            {isPartner && <a href="#partner" aria-current={route === 'partner' ? 'page' : undefined}>Partner</a>}
          </nav>
          <div className="right">
            {user ? (
              <>
                <a className="row" href="#account" style={{ textDecoration: 'none' }} aria-label="My account"><span className="av" style={{ width: 34, height: 34 }}>{user.name[0].toUpperCase()}</span><strong className="hide-sm">{user.name.split(' ')[0]}</strong></a>
                <button className="btn ghost" onClick={signOut}>Sign out</button>
              </>
            ) : (
              <>
                <button className="btn ghost" onClick={() => openAuth('in')}>Sign in</button>
                <button className="btn hide-sm" onClick={() => openAuth('up')}>Sign up</button>
              </>
            )}
            <button className="btn ghost" onClick={toggleTheme} aria-label="Switch light or dark theme" title="Light or dark theme">◐</button>
          </div>
        </div>
      </header>

      <div id="scroll" ref={scroller}>
        <div className="wrap crumb">{route !== 'home' && <a className="back" href="#home">← Back to home</a>}</div>
        <main className="wrap"><Page /></main>
        <footer>
          <div className="wrap">
            <div>
              <div>© {new Date().getFullYear()} {BRAND.company || BRAND.name}. Food, home services and your neighbourhood.</div>
              {BRAND.address && <div>{BRAND.address}</div>}
              {BRAND.fssai && <div>FSSAI Lic. No. {BRAND.fssai}</div>}
            </div>
            <span><a href="#terms">Terms</a> · <a href="#privacy">Privacy</a> · <a href="#refund">Refunds</a> · <a href="#contact">Contact</a>{isPartner && <> · <a href="#partner">Partner</a></>}</span>
          </div>
        </footer>
      </div>

      <nav className="bnav" aria-label="Main mobile">
        {ROUTES.map(([k, label, icon]) => <a key={k} href={'#' + k} aria-current={k === route ? 'page' : undefined}><span>{icon}</span>{label}</a>)}
      </nav>
    </>
  );
}

export default function App() { return <AppProvider><Shell /></AppProvider>; }
