import { payments } from './api';
import { BRAND } from './config';

let loading;
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = resolve;
    s.onerror = () => { loading = null; reject(new Error('Could not load the payment window. Check your connection and try again.')); };
    document.head.appendChild(s);
  });
  return loading;
}

// Opens Razorpay for an order that is "Pending payment". Resolves true when paid and verified,
// false when the customer closed the window. The server checks the signature before confirming.
export async function payForOrder(order) {
  const p = await payments.create(order.id);
  await loadRazorpay();
  return new Promise((resolve, reject) => {
    const rz = new window.Razorpay({
      key: p.keyId, amount: p.amount, currency: p.currency, order_id: p.rzpOrderId,
      name: BRAND.name, description: order.title, prefill: p.prefill, theme: { color: '#0f5c57' },
      handler: async (r) => {
        try { await payments.verify({ orderId: order.id, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature }); resolve(true); }
        catch (e) { reject(e); }
      },
      modal: { ondismiss: () => resolve(false) },
    });
    rz.open();
  });
}

// After orders.create(): take payment if needed, tell the user what happened.
export async function afterCreate(order, toast) {
  if (order.status !== 'Pending payment') return toast('Order placed');
  try {
    const paid = await payForOrder(order);
    toast(paid ? 'Payment received. Order placed' : 'Order saved. Finish payment in My orders');
  } catch (e) { toast(e.message + ' You can retry in My orders.'); }
}
