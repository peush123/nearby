import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

// Reads server/.env (if present) and process.env. `over` lets tests replace any value.
export function loadConfig(over = {}) {
  const envFile = path.join(SERVER_ROOT, '.env');
  if (fs.existsSync(envFile)) { try { process.loadEnvFile(envFile); } catch { /* ignore */ } }
  const e = process.env;
  const production = e.NODE_ENV === 'production';
  const appUrl = (e.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
  const cfg = {
    production,
    brand: e.BRAND_NAME || 'Nearby',
    port: Number(e.PORT) || 4000,
    appUrl,
    corsOrigins: [appUrl, ...list(e.CORS_ORIGINS).map((s) => s.replace(/\/$/, ''))],
    dbFile: path.resolve(SERVER_ROOT, e.DB_FILE || './data/nearby.db'),
    trustProxy: bool(e.TRUST_PROXY, false),
    serveStatic: bool(e.SERVE_STATIC, false),
    staticDir: path.resolve(SERVER_ROOT, '../dist'),
    cookieSameSite: (e.COOKIE_SAMESITE || 'lax').toLowerCase(),
    cookieSecure: bool(e.COOKIE_SECURE, production),
    requirePhoneVerified: bool(e.REQUIRE_PHONE_VERIFIED, true),
    twilio: { sid: e.TWILIO_ACCOUNT_SID || '', token: e.TWILIO_AUTH_TOKEN || '', from: e.TWILIO_FROM || '' },
    resendKey: e.RESEND_API_KEY || '',
    emailFrom: e.EMAIL_FROM || 'Nearby <no-reply@localhost>',
    rzp: { keyId: e.RZP_KEY_ID || '', keySecret: e.RZP_KEY_SECRET || '', webhookSecret: e.RZP_WEBHOOK_SECRET || '' },
    allowCod: bool(e.ALLOW_COD, true),
    allowUnlicensed: bool(e.ALLOW_UNLICENSED_RESTAURANTS, !production),
    seedSample: bool(e.SEED_SAMPLE_DATA, !production),
    requireCoords: bool(e.REQUIRE_COORDS, false),
    slots: list(e.SLOTS).length ? list(e.SLOTS) : ['Now (within 30 min)', 'Today evening', 'Tomorrow morning'],
    bannedWords: list(e.BANNED_WORDS).map((w) => w.toLowerCase()),
    ...over,
  };
  if (cfg.cookieSameSite === 'none') cfg.cookieSecure = true; // browsers require Secure with SameSite=None
  cfg.onlinePayments = !!(cfg.rzp.keyId && cfg.rzp.keySecret);
  if (production && cfg.allowUnlicensed) console.warn('WARNING: ALLOW_UNLICENSED_RESTAURANTS=true in production. FSSAI rules require a licence for every listed restaurant.');
  return cfg;
}
