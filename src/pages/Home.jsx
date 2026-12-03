import { catalog } from '../api';
import { useLoad, Async } from '../hooks';
import { useApp } from '../appContext';
import { inr } from '../utils';
import Pic from '../components/Pic';
import { BRAND } from '../config';

// CHANGE: all marketing text on this page (headline, steps, banner) is yours to rewrite. The brand name comes from VITE_BRAND_NAME.
export default function Home() {
  const { user, openAuth, setRest } = useApp();
  const services = useLoad(catalog.services);       // data comes from src/api.js
  const restaurants = useLoad(catalog.restaurants);
  const openRest = (r) => { setRest(r); location.hash = 'food'; };

  return (
    <>
      <div className="hero">
        <div>
          <h1>Dinner, home help and your neighbours, all in {BRAND.name}.</h1>
          <p>Order dinner, book a maid or garbage pickup in minutes, and see what is happening on your street.</p>
          <div className="row"><a className="btn sun big" href="#food">Order food</a><a className="btn ghost big" href="#services">Book a service</a></div>
        </div>
        <div className="mock" aria-hidden="true">
          <div className="mc a"><span className="em">🛵</span><div><b>Your order</b><span className="m">On its way to you</span><div className="bar2"><i></i></div></div></div>
          <div className="mc b"><span className="em">🧹</span><div><b>Help booked</b><span className="m">Pick a time that suits you</span></div></div>
          <div className="mc c"><span className="em">💬</span><div><b>Neighbours posted</b><span className="m">Tips and local news</span></div></div>
        </div>
      </div>

      <section className="blk">
        <h2>What do you need today?</h2><p className="sub">Pick a service and book it in under a minute.</p>
        <Async state={services}>{(list) => (
          <div className="grid">{list.map((s) => (
            <a key={s.id} className="card" style={{ textDecoration: 'none' }} href="#services">
              <Pic item={s} /><h3>{s.name}</h3><div className="muted">{s.desc}</div><strong>From {inr(s.price)}</strong>
            </a>))}</div>
        )}</Async>
      </section>

      <section className="blk">
        <h2>How it works</h2><p className="sub">Three steps, no phone calls.</p>
        <div className="steps">
          <div className="card"><h3>Choose</h3><p className="muted">Pick a restaurant or a home service available in your area.</p></div>
          <div className="card"><h3>Confirm</h3><p className="muted">Add your address and place the order or booking.</p></div>
          <div className="card"><h3>Track</h3><p className="muted">Follow the status of every order in My orders.</p></div>
        </div>
      </section>

      <section className="blk">
        <h2>Restaurants</h2><p className="sub">Order from kitchens that deliver to you.</p>
        <Async state={restaurants}>{(list) => (
          <div className="grid">{list.map((r) => (
            <button key={r.id} className="card" onClick={() => openRest(r)}>
              <Pic item={r} /><h3>{r.name}</h3><div className="muted">{r.cuisine} · {r.eta} min</div>
            </button>))}</div>
        )}</Async>
      </section>

      <div className="cta">
        <div><h2>Join your neighbourhood</h2><p style={{ margin: '6px 0 0' }}>Create a free account to order, book and post.</p></div>
        {user ? <a className="btn big" href="#feed">Go to community</a> : <button className="btn big" onClick={() => openAuth('up')}>Sign up free</button>}
      </div>
    </>
  );
}
