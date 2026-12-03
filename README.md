# Nearby (React + Node) – social + food delivery + home services

Everything from the TODO list is now built. The website is in `src/`, the backend is in `server/`.
The server has **no npm dependencies** (it uses Node's built-in SQLite, HTTP and crypto). It needs **Node.js 22.13 or newer**.

## Run it on your computer
```
npm install                      # website packages
cp .env.example .env             # website settings (branding, maps key)
cp server/.env.example server/.env
npm run server                   # terminal 1: API on http://localhost:4000
npm run dev                      # terminal 2: website on http://localhost:5173
```
Sample restaurants and services are created on first start (development only). OTP codes and reset-password links are printed in the server terminal until you add SMS/email keys.

Run the backend tests: `npm run server:test` (13 tests: login, OTP, pricing, delivery area, payment signatures, refunds, partner flow, security).

## What was done for each marker
| Marker | What exists now |
|---|---|
| **API** | `server/src/app.js`: auth, restaurants, services, posts, comments, likes, report/block, orders, cancel, payments, partner and admin routes. SQLite file at `server/data/nearby.db` (back it up). The React app calls it only through `src/api.js`. |
| **AUTH** | Passwords hashed with scrypt. Login cookie is `httpOnly` + `Secure` + `SameSite` (no token in JavaScript). Phone OTP (Twilio built in, 6-digit, 10 min, 5 tries). Forgot/reset password by emailed link (30 min, one use, signs out all devices). Rate limits on login, sign-up, OTP, reset, posting. Terms checkbox on sign-up. Origin check against CSRF. Account deletion page. |
| **PAYMENT** | Razorpay. Server prices the order, creates the Razorpay order (rupees to paise), checks the checkout signature using the order id saved on the server, and also accepts the `payment.captured` / `order.paid` webhook. Cancelling a paid order refunds it automatically. Cash on delivery is also available. |
| **MAPS** | `src/components/AddressField.jsx`: Google Places autocomplete (`PlaceAutocompleteElement`) when `VITE_GOOGLE_MAPS_KEY` is set; otherwise a text box plus "Use my current location". Coordinates are sent with the order and the server checks the delivery radius (per restaurant, default 6 km). |
| **REALTIME** | My orders refreshes every 15 s; partner dashboard every 10 s. (Push notifications / WebSockets are the next step.) |
| **FSSAI** | Restaurant licence shown on the menu page; stored per restaurant (14 digits, validated). With `ALLOW_UNLICENSED_RESTAURANTS=false` restaurants without a licence are hidden. Your own licence (`VITE_FSSAI_LICENSE`) is in the footer and on every invoice (My orders > Invoice > Print). |
| **CHANGE** | Brand name, company, address, contact, licence, maps key come from `.env`. Terms, Privacy, Refund and Contact pages exist in `src/pages/Legal.jsx` as templates. Colours are at the top of `src/styles.css`. Photos: set `imageUrl` on a restaurant or service and it replaces the emoji. |
| **DEMO ONLY** | Removed: demo data, demo mode, localStorage fake accounts, "Advance status (demo)" button. Real status changes come from the partner dashboard. |

## Go live (about one hour)
1. **Server .env**: set `NODE_ENV=production`, `APP_URL=https://yourdomain.com`, `ALLOW_UNLICENSED_RESTAURANTS=false`, `SEED_SAMPLE_DATA=false`.
2. **Razorpay**: add `RZP_KEY_ID`, `RZP_KEY_SECRET` (test keys first). In Razorpay Dashboard > Webhooks add `https://YOUR_API/payments/webhook`, events `payment.captured` and `order.paid`, and put the same secret in `RZP_WEBHOOK_SECRET`.
3. **SMS / email**: `TWILIO_*` and `RESEND_API_KEY` + `EMAIL_FROM`. Indian SMS needs DLT registration with your provider. To use MSG91 or another service change the marked block in `server/src/notify.js`.
4. **Google Maps**: enable *Maps JavaScript API* and *Places API (New)*, restrict the key to your website address and those two APIs, put it in `.env` as `VITE_GOOGLE_MAPS_KEY`. Set `REQUIRE_COORDS=true` on the server once maps works.
5. **Branding**: fill the `VITE_*` values in `.env` (company name, address, contact, FSSAI licence). Get the legal pages reviewed by a lawyer.
6. **Build and host**: `npm run build`, then run the server with `SERVE_STATIC=true` (it serves `dist/` itself, so website and API share one address). Put it behind HTTPS on Render, Railway, DigitalOcean etc. and set `TRUST_PROXY=true`. If you host the website and API on different domains instead, set `VITE_API_URL`, `CORS_ORIGINS` and `COOKIE_SAMESITE=none`.
7. **Onboard partners**: sign up in the app, then
   `node server/scripts/make-role.js you@email.com admin` (full access) or `... partner` (sees orders, updates status at `#partner`).
   Admins add restaurants with `POST /admin/restaurants` (name, cuisine, fssaiLicense, lat, lng, radiusKm, deliveryFee, menu) and services with `POST /admin/services`.
8. Test the whole flow with Razorpay test keys on a phone before switching to live keys.

## Honest limits (not done, plan these next)
- No admin screen yet: restaurants and services are added through the admin API (or the database).
- Partners see **all** active orders; per-restaurant partner accounts are a later step.
- Rate limits are in memory (fine for one server; use Redis if you run several).
- SQLite suits one server and early traffic; move to PostgreSQL when you grow.
- Delivery fee is a flat per-restaurant amount; no surge or distance pricing. No GST breakdown on invoices: ask your CA what your invoices must show.
- Rating, reorder and live map tracking are not built.

## Files
- `src/api.js` all backend calls · `src/payment.js` Razorpay checkout · `src/config.js` branding from `.env`
- `src/pages/` Home, Community, Food, Services, Orders, Account, Partner, Legal
- `src/components/` AuthModal, PhoneVerify, AddressField, OrderModal, Pic, Modal
- `server/src/` `app.js` (all routes), `db.js`, `payments.js`, `notify.js`, `pricing.js`, `security.js`, `http.js`, `config.js`
- `server/test/api.test.js` backend tests
