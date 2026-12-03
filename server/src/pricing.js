// Money and distance rules. All prices are whole rupees.
export function distanceKm(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

// items: [{ id, qty }]; menu: rows from menu_items. Returns { lines, subtotal } or throws a string message.
export function priceFood(items, menu) {
  if (!Array.isArray(items) || items.length === 0) throw 'Your cart is empty.';
  if (items.length > 40) throw 'Too many different items in one order.';
  const byId = new Map(menu.map((m) => [m.id, m]));
  const seen = new Set();
  const lines = [];
  let subtotal = 0;
  for (const it of items) {
    const m = byId.get(Number(it?.id));
    const qty = Number(it?.qty);
    if (!m || !m.available) throw 'An item in your cart is no longer available.';
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) throw 'Invalid quantity.';
    if (seen.has(m.id)) throw 'Duplicate item in cart.';
    seen.add(m.id);
    lines.push({ id: m.id, name: m.name, qty, price: m.price });
    subtotal += m.price * qty;
  }
  return { lines, subtotal };
}

export function checkDeliveryArea(restaurant, coords, requireCoords) {
  if (restaurant.lat == null || restaurant.lng == null) return null; // no area configured for this restaurant
  if (!coords) return requireCoords ? 'Please pick your address from the map suggestions or use your current location.' : null;
  const km = distanceKm({ lat: restaurant.lat, lng: restaurant.lng }, coords);
  return km > (restaurant.radius_km ?? 6) ? 'This address is outside the delivery area.' : null;
}
