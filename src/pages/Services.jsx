import { useState } from 'react';
import { catalog, orders } from '../api';
import { useLoad, Async } from '../hooks';
import { useApp } from '../appContext';
import { inr } from '../utils';
import { afterCreate } from '../payment';
import OrderModal from '../components/OrderModal';
import Pic from '../components/Pic';

export default function Services() {
  const { needLogin, toast } = useApp();
  const list = useLoad(catalog.services);
  const config = useLoad(catalog.config); // time slots come from the server
  const [pick, setPick] = useState(null);
  const [slot, setSlot] = useState('');
  const slots = config.data?.slots || [];
  const chosen = slot || slots[0] || '';

  const book = async ({ address, lat, lng, method }) => {
    const order = await orders.create({ kind: 'Service', refId: pick.id, slot: chosen, address, lat, lng, method });
    await afterCreate(order, (m) => toast(m === 'Order placed' ? 'Booking confirmed' : m));
    location.hash = 'orders';
  };

  return (
    <>
      <h2>Book help at home</h2><p className="sub">Fixed visit prices. A provider is assigned after you book.</p>
      <Async state={list}>{(items) => (
        <div className="grid">{items.map((s) => (
          <button key={s.id} className="card" onClick={() => needLogin(() => setPick(s))}>
            <Pic item={s} /><h3>{s.name}</h3><div className="muted">{s.desc}</div><strong>{inr(s.price)}</strong> <span className="muted">{s.unit}</span>
          </button>))}</div>
      )}</Async>
      <OrderModal open={!!pick} onClose={() => setPick(null)} title={pick ? `${pick.name}` : ''} cta={pick ? `Book for ${inr(pick.price)}` : ''} onConfirm={book}>
        <div><label htmlFor="slot">When do you need it?</label>
          <select id="slot" value={chosen} onChange={(e) => setSlot(e.target.value)}>{slots.map((s) => <option key={s}>{s}</option>)}</select></div>
      </OrderModal>
    </>
  );
}
