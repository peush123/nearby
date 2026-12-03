// Usage: node scripts/make-role.js you@example.com admin     (roles: admin | partner | customer)
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

const [email, role] = process.argv.slice(2);
if (!email || !['admin', 'partner', 'customer'].includes(role)) { console.error('Usage: node scripts/make-role.js <email> <admin|partner|customer>'); process.exit(1); }
const db = openDb(loadConfig().dbFile);
const r = db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, email.toLowerCase());
console.log(r.changes ? `${email} is now ${role}.` : 'No user with that email. Sign up in the app first.');
