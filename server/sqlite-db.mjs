/* SQLite access using Node's built-in node:sqlite (no extra packages to install).
   The whole database is one file, so a backup is just a copy of that file. */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

// Columns added after a table was first created. `CREATE TABLE IF NOT EXISTS` in schema.sql does
// not change an existing table, so an older database file gets these with ALTER TABLE at start-up.
// Only add new columns here (nullable or with a default); never rename or drop.
const ADDED_COLUMNS = [
  ['users', 'last_login_at', 'INTEGER'],
  ['users', 'credits_milli', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'terms_version', 'TEXT'],
  ['users', 'terms_accepted_at', 'INTEGER'],
  ['users', 'ref_code', 'TEXT'],
  ['users', 'referred_by', 'INTEGER'],
  ['credit_pending', 'logged', 'INTEGER NOT NULL DEFAULT 1']
];
// Indexes on columns that an older database only gets from ADDED_COLUMNS (so they cannot be in
// schema.sql, which runs first).
const AFTER_COLUMNS_SQL = [
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ref_code ON users (ref_code)',
  'CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users (referred_by)'
];

/** users.phone used to be NOT NULL. SQLite cannot drop that rule in place, so an older users
 *  table is copied once into a new table made from the current schema.sql definition. */
function makePhoneOptional(db, schema) {
  const phone = db.prepare('PRAGMA table_info(users)').all().find(c => c.name === 'phone');
  if (!phone || !phone.notnull) return;
  const def = /CREATE TABLE IF NOT EXISTS users \(([\s\S]*?)\n\);/.exec(schema);
  if (!def) throw new Error('schema.sql: users table definition not found');
  const cols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name).join(', ');
  db.exec('BEGIN');
  try {
    db.exec(`CREATE TABLE users_new (${def[1]}\n)`);
    db.exec(`INSERT INTO users_new (${cols}) SELECT ${cols} FROM users`);
    db.exec('DROP TABLE users');
    db.exec('ALTER TABLE users_new RENAME TO users');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  // If another connection is writing (e.g. credits-admin.mjs while the server runs), wait up to
  // 5 s instead of failing at once with "database is locked".
  db.exec('PRAGMA busy_timeout = 5000;');
  const schema = readFileSync(join(here, 'schema.sql'), 'utf8');
  db.exec(schema);
  for (const [table, column, type] of ADDED_COLUMNS) {
    const has = db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === column);
    if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  makePhoneOptional(db, schema);
  for (const sql of AFTER_COLUMNS_SQL) db.exec(sql);
  return {
    all: (sql, ...args) => db.prepare(sql).all(...args),
    get: (sql, ...args) => db.prepare(sql).get(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
    transaction(fn) {
      db.exec('BEGIN');
      try {
        fn();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    close: () => db.close()
  };
}
