import { useEffect, useState } from 'react';
import { partner } from '../api';
import { useLoad, Async } from '../hooks';
import { useApp } from '../appContext';
import { inr, fmtDateTime } from '../utils';

// For restaurants, service providers and riders: see new orders and move them to the next status.
// Give someone access with:  node server/scripts/make-role.js their@email.com partner
export default function Partner() {
  const { user, toast } = useApp();
  const ok = user && (user.role === 'partner' || user.role === 'admin');
  const state = useLoad(() => (ok ? partner.orders() : Promise.resolve([])), [user?.id]);
  const [busy, setBusy] = useState(0);

  useEffect(() => {
    if (!ok) return;
    const id = setInterval(() => { if (!document.hidden) state.reload(); }, 10000);
    return () => clearInterval(id);
  }, [ok]); // eslint-disable-line

  if (!ok) return <div className="panel"><h2>Partner dashboard</h2><p className="muted">This page is only for approved partners.</p></div>;

  const move = async (o, status) => {
    if (status === 'Cancelled' && !confirm('Cancel this order? The customer will be refunded if they paid.')) return;
    setBusy(o.id);
    try { await partner.setStatus(o.id, status); toast(`Order #${o.id}: ${status}`); } catch (e) { toast(e.message); }
    setBusy(0); state.reload();
  };

  return (
    <>
      <h2 style={{ marginBottom: 14 }}>Partner dashboard</h2>
      <Async state={state}>{(list) => list.length === 0
        ? <div className="panel"><h3>No active orders</h3><p className="muted">New orders appear here automatically.</p></div>
        : list.map((o) => (
          <div key={o.id} className="panel stack">
            <div className="row sp"><h3>#{o.id} · {o.title}</h3><span className="status">{o.status}</span></div>
            <p className="muted" style={{ margin: 0 }}>{o.detail}<br />{o.customer} · <a href={'tel:' + o.phone}>{o.phone}</a><br />{o.place}{o.lat != null && <> · <a href={`https://www.google.com/maps?q=${o.lat},${o.lng}`} target="_blank" rel="noreferrer">Open map</a></>}<br />{fmtDateTime(o.createdAt)} · {o.method === 'cod' ? `Collect ${inr(o.amount)} in cash` : 'Paid online'}</p>
            <div className="row wrapr">{o.next.map((s) => <button key={s} className={'btn' + (s === 'Cancelled' ? ' ghost' : '')} disabled={busy === o.id} onClick={() => move(o, s)}>{s === 'Cancelled' ? 'Cancel order' : `Mark: ${s}`}</button>)}</div>
          </div>
        ))}</Async>
    </>
  );
}
