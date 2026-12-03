// Branding and business details. Set these in .env (see .env.example); nothing else needs editing.
const e = import.meta.env;
export const BRAND = {
  name: e.VITE_BRAND_NAME || 'Nearby',
  company: e.VITE_COMPANY_NAME || '',       // legal name, e.g. "Nearby Services Pvt Ltd"
  address: e.VITE_COMPANY_ADDRESS || '',    // registered address
  fssai: e.VITE_FSSAI_LICENSE || '',        // YOUR FSSAI licence number (shown in footer and on invoices)
  email: e.VITE_CONTACT_EMAIL || '',
  phone: e.VITE_CONTACT_PHONE || '',
  mapsKey: e.VITE_GOOGLE_MAPS_KEY || '',    // Google Maps key, restricted to your website address
};
