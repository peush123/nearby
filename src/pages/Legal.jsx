import { BRAND } from '../config';

// CHANGE: these are plain-language TEMPLATES filled from your .env details. Have a lawyer review and adapt them before launch.
const who = () => BRAND.company || BRAND.name;
const contact = () => [BRAND.email, BRAND.phone].filter(Boolean).join(' · ') || 'the contact details on this page';

function Page({ title, children }) {
  return (
    <article className="legal">
      <h2>{title}</h2>
      <p className="muted">Last updated: {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      {children}
    </article>
  );
}

export function Terms() {
  return (
    <Page title="Terms of Use">
      <p>These terms apply when you use {BRAND.name}, run by {who()}{BRAND.address && `, ${BRAND.address}`}. By creating an account you accept them.</p>
      <h3>Your account</h3><p>Give correct details, keep your password private, and tell us if you think someone else is using your account. You must be 18 or older to place orders.</p>
      <h3>Orders and bookings</h3><p>Food is prepared and delivered by the restaurants and riders listed in the app. Home services are done by independent providers. Prices shown are final at checkout and include any delivery fee shown. We may cancel an order if an item is unavailable or the address is outside the delivery area, and refund any payment made.</p>
      <h3>Payments</h3><p>Online payments are processed by Razorpay. We never see or store your card details. Cash on delivery orders must be paid when the order arrives.</p>
      <h3>Community</h3><p>Be respectful. Do not post spam, abuse, illegal content or other people's private information. We may remove posts and suspend accounts that break these rules. You can report or block any user.</p>
      <h3>Changes and contact</h3><p>We may update these terms and will show the new date above. Questions: {contact()}.</p>
    </Page>
  );
}

export function Privacy() {
  return (
    <Page title="Privacy Policy">
      <p>{who()} ("we") respects your privacy. This page explains what we collect and why.</p>
      <h3>What we collect</h3><p>Your name, email, mobile number, delivery addresses and map location (only when you choose to share it), your orders, and what you post in the community. Payment details are handled by Razorpay and are not stored by us.</p>
      <h3>How we use it</h3><p>To run your account, verify your mobile number, deliver orders, process payments and refunds, show your orders, keep the community safe, and send service messages (order updates, OTP, password reset). We do not sell your data.</p>
      <h3>Who sees it</h3><p>Restaurants, providers and riders see your name, phone and address only for orders assigned to them. Service providers we use (hosting, SMS, email, payments, maps) process data for us.</p>
      <h3>Your choices</h3><p>You can delete your account in My account. Your profile, posts and comments are then removed. Order and payment records are kept without your name for as long as tax and accounting law requires. For other requests write to {contact()}.</p>
      <h3>Security</h3><p>Passwords are stored hashed, sessions use secure cookies, and connections use HTTPS.</p>
    </Page>
  );
}

export function Refund() {
  return (
    <Page title="Refund and Cancellation Policy">
      <h3>Cancelling</h3><p>You can cancel from My orders until the restaurant or provider starts working on the order. After that, please contact us.</p>
      <h3>Refunds</h3><p>If you paid online and your order is cancelled by you or by us, the full amount is refunded to the original payment method. Banks usually take 5-7 working days to show it. If food or service was wrong or missing, write to {contact()} within 24 hours with your order number.</p>
      <h3>Cash on delivery</h3><p>Nothing is charged for a cancelled cash on delivery order.</p>
    </Page>
  );
}

export function Contact() {
  return (
    <Page title="Contact us">
      <p>{who()}</p>
      {BRAND.address && <p>{BRAND.address}</p>}
      {BRAND.email && <p>Email: <a href={'mailto:' + BRAND.email}>{BRAND.email}</a></p>}
      {BRAND.phone && <p>Phone: <a href={'tel:' + BRAND.phone}>{BRAND.phone}</a></p>}
      {!BRAND.email && !BRAND.phone && <p className="muted">Add VITE_CONTACT_EMAIL and VITE_CONTACT_PHONE in your .env file to show them here.</p>}
      {BRAND.fssai && <p className="muted">FSSAI Lic. No. {BRAND.fssai}</p>}
    </Page>
  );
}
