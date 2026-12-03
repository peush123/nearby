import { useEffect, useState } from 'react';
import { orders } from '../api';
import { useLoad, Async } from '../hooks';
import { useApp } from '../appContext';
import { inr, fmtDateTime } from '../utils';
import { payForOrder } from '../payment';
import { BRAND } from '../config';
import Modal from '../components/Modal';

const PAY_LABEL = { unpaid: 'Not paid', paid: 'Paid', refunded: 'Refunded', refund_pending: 'Refund in progress' };

export default function Orders() {
  const { user, openAuth, toast } = useApp();
  const [invoice, setInvoice] = useState(null);
  const state = useLoad(() => (user ? orders.list() : Promise.resolve([])), [user?.id]); // -> GET /orders

  // Live status: check the server every 15 seconds while this page is open and visible.
  useEffect(() => {
    if (!user) return;
    const id = setInterval(() => { if (!document.hidden) state.reload(); }, 15000);
    return () => clearInterval(id);
  }, [user?.id]); // eslint-disable-line

  const pay = async (o) => {
    try { const ok = await payForOrder(o); toast(ok ? 'Payment received' : 'Payment cancelled'); } catch (e) { toast(e.message); }
    state.reload();
  };
  const cancel = async (o) => {
    if (!confirm(`Cancel this order?${o.paymentStatus === 'paid' ? ' Your payment will be refunded.' : ''}`)) return;
    try { await orders.cancel(o.id); toast('Order cancelled'); } catch (e) { toast(e.message); }
    state.reload();
  };

  if (!user) return (
    <div className="panel stack"><h2>My orders</h2><p className="muted">Sign in to see your food orders and service bookings.</p><button className="btn" onClick={() => openAuth('in')}>Sign in</button></div>
  );

  return (
    <>
      <h2 style={{ marginBottom: 14 }}>My orders</h2>
      <Async state={state}>{(list) => list.length === 0
        ? <div className="panel"><h3>No orders yet</h3><p className="muted">Order food or book a service and it will show up here.</p></div>
        : list.map((o) => (
          <div key={o.id} className="panel">
            <div className="row sp"><h3>{o.kind === 'Food' ? '🍽️' : '🛠️'} {o.title}</h3><span className={'status' + (o.status === 'Completed' ? ' done' : o.status === 'Cancelled' ? ' bad' : '')}>{o.status}</span></div>
            <p className="muted">{o.detail}<br />{o.place} · {fmtDateTime(o.createdAt)} · {o.eta}</p>
            <div className="row sp wrapr">
              <span><strong>{inr(o.amount)}</strong> <span className="muted">· {o.method === 'cod' && o.paymentStatus === 'unpaid' ? 'Pay on delivery' : PAY_LABEL[o.paymentStatus] || o.paymentStatus}</span></span>
              <span className="row">
                {o.canPay && <button className="btn" onClick={() => pay(o)}>Pay now</button>}
                {o.status !== 'Cancelled' && o.status !== 'Pending payment' && <button className="btn ghost" onClick={() => setInvoice(o)}>Invoice</button>}
                {o.canCancel && <button className="btn ghost" onClick={() => cancel(o)}>Cancel order</button>}
              </span>
            </div>
          </div>
        ))}</Async>
      <Modal open={!!invoice} onClose={() => setInvoice(null)}>{invoice && <Invoice o={invoice} user={user} onClose={() => setInvoice(null)} />}</Modal>
    </>
  );
}

// Printable invoice. It shows YOUR company details and FSSAI licence number (set in .env), as FSSAI requires for food orders.
function Invoice({ o, user, onClose }) {
  const food = o.amount - (o.deliveryFee || 0);
  return (
    <div className="stack invoice">
      <h2>Invoice #{o.id}</h2>
      <div><strong>{BRAND.company || BRAND.name}</strong>{BRAND.address && <div className="muted">{BRAND.address}</div>}{BRAND.fssai && <div className="muted">FSSAI Lic. No. {BRAND.fssai}</div>}</div>
      <div className="muted">Billed to {user.name} · {fmtDateTime(o.createdAt)}<br />{o.place}</div>
      <table><tbody>
        <tr><td>{o.title}<div className="muted">{o.detail}</div></td><td>{inr(food)}</td></tr>
        {o.deliveryFee > 0 && <tr><td>Delivery fee</td><td>{inr(o.deliveryFee)}</td></tr>}
        <tr><td><strong>Total</strong></td><td><strong>{inr(o.amount)}</strong></td></tr>
      </tbody></table>
      <div className="muted">{o.method === 'cod' ? 'Payment: cash on delivery' : 'Payment: online'} · {PAY_LABEL[o.paymentStatus]}</div>
      <div className="row sp noprint"><button className="btn ghost" onClick={onClose}>Close</button><button className="btn" onClick={() => window.print()}>Print / save as PDF</button></div>
    </div>
  );
}
