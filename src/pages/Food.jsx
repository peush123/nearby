import { useEffect, useState } from 'react';
import { catalog, orders } from '../api';
import { useLoad, Async } from '../hooks';
import { useApp } from '../appContext';
import { inr } from '../utils';
import { afterCreate } from '../payment';
import OrderModal from '../components/OrderModal';
import Pic from '../components/Pic';

export default function Food() {
  const { rest, setRest, needLogin, toast } = useApp();
  const list = useLoad(catalog.restaurants);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState({}); // { menuItemId: quantity }
  const [checkout, setCheckout] = useState(false);
  useEffect(() => { setCart({}); }, [rest]);

  // ---------- Menu of one restaurant ----------
  if (rest) {
    const fee = rest.deliveryFee ?? 0;
    const items = Object.entries(cart).map(([id, qty]) => ({ item: rest.menu.find((m) => m.id === Number(id)), qty })).filter((x) => x.item);
    const count = items.reduce((a, x) => a + x.qty, 0);
    const total = items.reduce((a, x) => a + x.qty * x.item.price, 0); // display only: the server recalculates the real price
    const add = (id) => setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }));
    const sub = (id) => setCart((c) => { const x = { ...c }; if (--x[id] <= 0) delete x[id]; return x; });

    const place = async ({ address, lat, lng, method }) => {
      const order = await orders.create({ kind: 'Food', refId: rest.id, items: items.map((x) => ({ id: x.item.id, qty: x.qty })), address, lat, lng, method });
      await afterCreate(order, toast);
      location.hash = 'orders';
    };

    return (
      <>
        <button className="btn ghost" onClick={() => setRest(null)}>Back to restaurants</button>
        <div className="row" style={{ margin: '16px 0' }}>
          <Pic item={rest} small />
          <div>
            <h2>{rest.name}</h2>
            <div className="muted">{rest.cuisine} · about {rest.eta} min</div>
            {rest.fssaiLicense && <div className="muted">FSSAI Lic. No. {rest.fssaiLicense}</div>}
          </div>
        </div>
        {rest.menu.map((m) => (
          <div key={m.id} className="panel row sp">
            <div><strong>{m.name}</strong><div className="muted">{inr(m.price)}</div></div>
            <div className="row">
              {cart[m.id] && <><button className="btn ghost" aria-label={`Remove one ${m.name}`} onClick={() => sub(m.id)}>−</button><strong>{cart[m.id]}</strong></>}
              <button className="btn" onClick={() => add(m.id)}>{cart[m.id] ? '+' : 'Add'}</button>
            </div>
          </div>
        ))}
        {count > 0 && <div className="cart"><span>{count} item{count > 1 ? 's' : ''} · {inr(total)}</span><button onClick={() => needLogin(() => setCheckout(true))}>Place order</button></div>}
        <OrderModal open={checkout} onClose={() => setCheckout(false)} title="Confirm order"
          summary={`${rest.name} · ${count} item${count > 1 ? 's' : ''} · ${inr(total + fee)} including ${inr(fee)} delivery`}
          cta={`Place order · ${inr(total + fee)}`} onConfirm={place} />
      </>
    );
  }

  // ---------- Restaurant list ----------
  return (
    <>
      <h2 style={{ marginBottom: 12 }}>Order food</h2>
      <Async state={list}>{(all) => {
        const cuisines = ['All', ...new Set(all.map((r) => r.cuisine))];
        const s = search.trim().toLowerCase();
        const shown = all.filter((r) => (filter === 'All' || r.cuisine === filter) && (!s || r.name.toLowerCase().includes(s) || r.cuisine.toLowerCase().includes(s) || r.menu.some((m) => m.name.toLowerCase().includes(s))));
        return (
          <>
            <input type="search" aria-label="Search restaurants or dishes" placeholder="Search restaurants or dishes" value={search} onChange={(e) => setSearch(e.target.value)} style={{ marginBottom: 12 }} />
            <div className="chips">{cuisines.map((c) => <button key={c} className="chip" aria-pressed={filter === c} onClick={() => setFilter(c)}>{c}</button>)}</div>
            {all.length === 0 && <div className="panel"><h3>No restaurants yet</h3><p className="muted">Restaurants will appear here soon.</p></div>}
            <div className="grid">{shown.map((r) => (
              <button key={r.id} className="card" onClick={() => setRest(r)}>
                <Pic item={r} /><h3>{r.name}</h3><div className="muted">{r.cuisine} · {r.eta} min</div>
              </button>))}</div>
            {all.length > 0 && shown.length === 0 && <p className="muted">Nothing matches your search.</p>}
          </>
        );
      }}</Async>
    </>
  );
}
