import { hmacHex, safeEqual } from './security.js';

// Razorpay through its REST API (no SDK needed). `fetchFn` is injectable for tests.
export function createRazorpay(cfg, fetchFn = fetch) {
  const { keyId, keySecret, webhookSecret } = cfg.rzp;
  const auth = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const call = async (path, body) => {
    const r = await fetchFn('https://api.razorpay.com/v1' + path, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data?.error?.description || 'Payment provider error ' + r.status);
    return data;
  };
  return {
    enabled: !!(keyId && keySecret),
    keyId,
    // amount in rupees; Razorpay wants paise (₹280 -> 28000)
    createOrder: (rupees, receipt) => call('/orders', { amount: rupees * 100, currency: 'INR', receipt: String(receipt).slice(0, 40) }),
    refund: (paymentId, rupees) => call(`/payments/${encodeURIComponent(paymentId)}/refund`, { amount: rupees * 100 }),
    // Checkout signature: HMAC_SHA256(order_id + "|" + payment_id) with the key secret
    verifyCheckout: (rzpOrderId, paymentId, signature) => safeEqual(hmacHex(keySecret, `${rzpOrderId}|${paymentId}`), String(signature || '')),
    // Webhook signature: HMAC_SHA256(raw body) with the webhook secret
    verifyWebhook: (rawBody, signature) => !!webhookSecret && safeEqual(hmacHex(webhookSecret, rawBody), String(signature || '')),
    hasWebhookSecret: !!webhookSecret,
  };
}
