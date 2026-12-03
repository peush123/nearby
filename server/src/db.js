import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer', phone_verified INTEGER NOT NULL DEFAULT 0,
  terms_accepted_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS otps (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS resets (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS restaurants (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, cuisine TEXT NOT NULL, eta INTEGER NOT NULL DEFAULT 30, emoji TEXT, image_url TEXT,
  fssai_license TEXT, lat REAL, lng REAL, radius_km REAL NOT NULL DEFAULT 6, delivery_fee INTEGER NOT NULL DEFAULT 30, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS menu_items (id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE, name TEXT NOT NULL, price INTEGER NOT NULL, available INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT, emoji TEXT, image_url TEXT, price INTEGER NOT NULL, unit TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS likes (post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, reason TEXT, created_at TEXT NOT NULL, UNIQUE (post_id, user_id));
CREATE TABLE IF NOT EXISTS blocks (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (user_id, blocked_id));
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, ref_id INTEGER NOT NULL,
  title TEXT NOT NULL, detail TEXT NOT NULL, items_json TEXT, slot TEXT, address TEXT NOT NULL, lat REAL, lng REAL,
  amount INTEGER NOT NULL, delivery_fee INTEGER NOT NULL DEFAULT 0, method TEXT NOT NULL, status TEXT NOT NULL, payment_status TEXT NOT NULL DEFAULT 'unpaid',
  rzp_order_id TEXT, rzp_payment_id TEXT, eta TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, id DESC);
CREATE INDEX IF NOT EXISTS orders_rzp ON orders(rzp_order_id);
CREATE INDEX IF NOT EXISTS posts_id ON posts(id DESC);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

// Runs fn inside a transaction (rolls back if it throws).
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function seedSample(db) {
  if (db.prepare('SELECT COUNT(*) n FROM restaurants').get().n || db.prepare('SELECT COUNT(*) n FROM services').get().n) return;
  const R = db.prepare('INSERT INTO restaurants (name, cuisine, eta, emoji) VALUES (?,?,?,?)');
  const M = db.prepare('INSERT INTO menu_items (restaurant_id, name, price) VALUES (?,?,?)');
  const data = [
    ['Tandoor Express', 'North Indian', 30, '🍗', [['Butter chicken', 280], ['Paneer tikka', 220], ['Garlic naan', 50], ['Dal makhani', 190]]],
    ['Dosa Corner', 'South Indian', 25, '🥞', [['Masala dosa', 120], ['Idli sambar', 80], ['Filter coffee', 45], ['Uttapam', 110]]],
    ['Slice Society', 'Pizza', 35, '🍕', [['Margherita', 249], ['Farmhouse', 329], ['Garlic bread', 99], ['Cold coffee', 89]]],
    ['Green Bowl', 'Healthy', 20, '🥗', [['Quinoa salad', 210], ['Fruit smoothie', 120], ['Veg wrap', 150]]],
  ];
  for (const [n, c, eta, e, menu] of data) { const id = R.run(n, c, eta, e).lastInsertRowid; for (const [mn, p] of menu) M.run(id, mn, p); }
  const S = db.prepare('INSERT INTO services (name, emoji, price, unit, description) VALUES (?,?,?,?,?)');
  for (const s of [
    ['Maid / house help', '🧹', 299, 'per visit', 'Sweeping, mopping, dishes'], ['Garbage pickup', '🗑️', 99, 'per pickup', 'Doorstep waste collection'],
    ['Plumber', '🔧', 349, 'visit charge', 'Leaks, taps, fittings'], ['Electrician', '💡', 299, 'visit charge', 'Switches, fans, wiring'],
    ['Cook', '👩‍🍳', 399, 'per meal', 'Home-cooked meals'], ['Deep cleaning', '✨', 1499, 'per home', 'Kitchen and bathroom'],
  ]) S.run(...s);
}
