// Storage is real carrier records only. Every carrier in the list arrived from an FMCSA
// lookup (public census file + SAFER snapshot); demo rows from earlier builds are purged.

const DAY = 24 * 60 * 60 * 1000;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS carriers (
    dot TEXT PRIMARY KEY,
    legal_name TEXT NOT NULL,
    dba_name TEXT,
    state TEXT,
    authority_status TEXT NOT NULL,
    authority_types TEXT,
    authority_granted TEXT,
    power_units INTEGER DEFAULT 0,
    mcs150_date TEXT,
    ucr_year INTEGER,
    insurance_expiry TEXT,
    insurance_carrier TEXT,
    boc3_on_file INTEGER DEFAULT 0,
    safety_rating TEXT,
    irp_year INTEGER,
    random_pool_pct INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS drivers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dot TEXT NOT NULL,
    name TEXT NOT NULL,
    cdl_expiry TEXT,
    med_card_expiry TEXT,
    mvr_date TEXT,
    clearinghouse_query_date TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS basics (
    dot TEXT NOT NULL,
    basic_key TEXT NOT NULL,
    percentile INTEGER,
    violations INTEGER DEFAULT 0,
    inspections INTEGER DEFAULT 0,
    PRIMARY KEY (dot, basic_key)
  )`,
  // What only the carrier knows: insurance filing, UCR and IRP years, BOC-3, grant date.
  // A separate table, so a fresh FMCSA lookup can never overwrite an entered date.
  `CREATE TABLE IF NOT EXISTS profiles (
    dot TEXT PRIMARY KEY,
    insurance_expiry TEXT,
    insurance_carrier TEXT,
    ucr_year INTEGER,
    irp_year INTEGER,
    boc3_filed TEXT,
    boc3_agent TEXT,
    authority_granted TEXT,
    updated_at TEXT
  )`,
  // Contact-form submissions, kept even when email delivery is unconfigured or fails.
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    dot TEXT,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    delivered INTEGER DEFAULT 0
  )`,
  // Accounts. The password column holds algorithm, cost, salt and hash in one string, and a
  // session holds only the SHA-256 of its cookie token.
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  // The carriers an account has looked up, so its list follows the person, not the browser.
  `CREATE TABLE IF NOT EXISTS user_carriers (
    user_id INTEGER NOT NULL,
    dot TEXT NOT NULL,
    added_at TEXT NOT NULL,
    PRIMARY KEY (user_id, dot)
  )`,
];

// Columns added after the first production release. Applied with ALTER TABLE so an
// existing database keeps its rows.
const ADDED_COLUMNS = [
  ['source', 'TEXT'],
  ['entity_type', 'TEXT'],
  ['mc_number', 'TEXT'],
  ['out_of_service_date', 'TEXT'],
  ['safety_json', 'TEXT'],
  ['checked_at', 'TEXT'],
  ['motus_json', 'TEXT'],
  ['sms_json', 'TEXT'],
];

const CARRIER_COLUMNS = [
  'dot',
  'legal_name',
  'dba_name',
  'state',
  'authority_status',
  'authority_types',
  'authority_granted',
  'power_units',
  'mcs150_date',
  'ucr_year',
  'insurance_expiry',
  'insurance_carrier',
  'boc3_on_file',
  'safety_rating',
  'irp_year',
  'random_pool_pct',
  'source',
  'entity_type',
  'mc_number',
  'out_of_service_date',
  'safety_json',
  'checked_at',
  'motus_json',
  'sms_json',
];

const CARRIER_DATE_FIELDS = ['authority_granted', 'mcs150_date', 'insurance_expiry'];
const DRIVER_DATE_FIELDS = ['cdl_expiry', 'med_card_expiry', 'mvr_date', 'clearinghouse_query_date'];
const PROFILE_DATE_FIELDS = ['insurance_expiry', 'authority_granted'];
const PROFILE_FIELDS = [
  'insurance_expiry',
  'insurance_carrier',
  'ucr_year',
  'irp_year',
  'boc3_filed',
  'boc3_agent',
  'authority_granted',
];
const DRIVER_FIELDS = ['name', ...DRIVER_DATE_FIELDS];

// Only the keys the caller actually sent are kept, so saving a half-filled form never
// blanks a field it did not touch.
function pick(fields, allowed) {
  const out = {};
  for (const key of allowed) {
    if (!(key in (fields || {}))) continue;
    const value = fields[key];
    out[key] = value === '' || value === undefined ? null : value;
  }
  return out;
}

// A stored date is either a day offset ("-41", "240") or an ISO string.
function isOffset(value) {
  if (value === null || value === undefined || value === '') return false;
  return Number.isFinite(Number(value));
}

function materialize(value) {
  if (value === null || value === undefined || value === '') return null;
  if (isOffset(value)) {
    const offset = Number(value);
    return new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function parseSafety(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function normalizeCarrier(row) {
  const out = { ...row };
  for (const field of CARRIER_DATE_FIELDS) out[field] = materialize(row[field]);
  out.safety = parseSafety(row.safety_json);
  out.entity_type = row.entity_type || null;
  out.mc_number = row.mc_number || null;
  out.out_of_service_date = materialize(row.out_of_service_date);
  out.live = row.source || null;
  out.checked_at = row.checked_at || null;
  out.motus = parseSafety(row.motus_json);
  out.sms = parseSafety(row.sms_json);
  return out;
}

function normalizeDriver(row) {
  const out = { ...row };
  for (const field of DRIVER_DATE_FIELDS) out[field] = materialize(row[field]);
  return out;
}

function normalizeProfile(row) {
  if (!row) return null;
  const out = { ...row };
  for (const field of PROFILE_DATE_FIELDS) out[field] = materialize(row[field]);
  delete out.dot;
  return out;
}

function listShape(row) {
  return {
    dot: row.dot,
    legalName: row.legal_name,
    state: row.state,
    authorityStatus: row.authority_status,
    powerUnits: row.power_units,
    source: row.source || null,
    checkedAt: row.checked_at || null,
  };
}

function memoryStore() {
  const carriers = new Map();
  const drivers = new Map();
  const basics = new Map();
  const profiles = new Map();
  const messages = [];
  const users = [];
  const sessions = new Map();
  const userCarriers = new Map();
  let nextUserId = 1;
  let nextDriverId = 1;

  return {
    kind: 'memory',
    async listCarriers() {
      return [...carriers.values()]
        .sort((a, b) => String(a.legal_name).localeCompare(String(b.legal_name)))
        .map(listShape);
    },
    async getCarrier(dot) {
      const key = String(dot);
      const found = carriers.get(key);
      if (!found) return null;
      return {
        carrier: normalizeCarrier(found),
        drivers: (drivers.get(key) || []).map(normalizeDriver),
        basics: basics.get(key) || [],
        profile: normalizeProfile(profiles.get(key) || null),
      };
    },
    async saveCarrier(record) {
      const row = { ...record.carrier };
      row.safety_json = record.carrier.safety ? JSON.stringify(record.carrier.safety) : null;
      row.motus_json = record.carrier.motus ? JSON.stringify(record.carrier.motus) : null;
      row.sms_json = record.carrier.sms ? JSON.stringify(record.carrier.sms) : null;
      row.source = record.live || record.carrier.source || 'fmcsa-public';
      row.checked_at = new Date().toISOString();
      delete row.safety;
      delete row.motus;
      delete row.sms;
      carriers.set(String(row.dot), row);
    },
    // The safety snapshot is written on its own, after the report is already on screen, so it
    // must not touch checked_at (that is the registration record's age).
    async saveSms(dot, sms) {
      const row = carriers.get(String(dot));
      if (!row) return false;
      row.sms_json = sms ? JSON.stringify(sms) : null;
      return true;
    },
    async saveProfile(dot, fields) {
      const key = String(dot);
      const next = { ...(profiles.get(key) || {}), ...pick(fields, PROFILE_FIELDS), dot: key, updated_at: new Date().toISOString() };
      profiles.set(key, next);
      return normalizeProfile(next);
    },
    async addDriver(dot, fields) {
      const key = String(dot);
      const row = { id: nextDriverId, dot: key, name: null, ...pick(fields, DRIVER_FIELDS) };
      nextDriverId += 1;
      const list = drivers.get(key) || [];
      list.push(row);
      drivers.set(key, list);
      return normalizeDriver(row);
    },
    async deleteDriver(dot, id) {
      const key = String(dot);
      const list = drivers.get(key) || [];
      const next = list.filter((d) => String(d.id) !== String(id));
      drivers.set(key, next);
      return next.length !== list.length;
    },
    async saveMessage(entry) {
      messages.push({ id: messages.length + 1, ...entry });
      return messages.length;
    },
    async createUser({ email, passwordHash }) {
      if (users.some((u) => u.email === email)) return null;
      const user = { id: nextUserId, email, passwordHash, createdAt: new Date().toISOString() };
      nextUserId += 1;
      users.push(user);
      return { id: user.id, email: user.email, createdAt: user.createdAt };
    },
    async getUserByEmail(email) {
      return users.find((u) => u.email === email) || null;
    },
    async createSession(tokenHash, userId, expiresAt) {
      sessions.set(tokenHash, { userId, expiresAt });
    },
    async getSessionUser(tokenHash) {
      const session = sessions.get(tokenHash);
      if (!session) return null;
      if (Date.parse(session.expiresAt) < Date.now()) {
        sessions.delete(tokenHash);
        return null;
      }
      const user = users.find((u) => u.id === session.userId);
      return user ? { id: user.id, email: user.email, createdAt: user.createdAt } : null;
    },
    async deleteSession(tokenHash) {
      sessions.delete(tokenHash);
    },
    async addUserCarrier(userId, dot) {
      const key = String(dot);
      const set = userCarriers.get(userId) || new Set();
      set.add(key);
      userCarriers.set(userId, set);
    },
    async hasUserCarrier(userId, dot) {
      const set = userCarriers.get(userId);
      return Boolean(set && set.has(String(dot)));
    },
    async listUserCarriers(userId) {
      const set = userCarriers.get(userId) || new Set();
      return [...set]
        .map((dot) => carriers.get(dot))
        .filter(Boolean)
        .sort((a, b) => String(a.legal_name).localeCompare(String(b.legal_name)))
        .map(listShape);
    },
  };
}

let memorySingleton = null;

async function ensureSchema(db) {
  for (const statement of SCHEMA) await db.prepare(statement).run();

  for (const [name, type] of ADDED_COLUMNS) {
    try {
      await db.prepare(`ALTER TABLE carriers ADD COLUMN ${name} ${type}`).run();
    } catch (error) {
      // Column already exists on a database created by a later build.
      if (!/duplicate column/i.test(String(error && error.message))) throw error;
    }
  }

  // Earlier builds shipped three demo carriers with no source. They are not real records,
  // so remove them (and their driver/BASIC rows) once, leaving only looked-up carriers.
  await db.prepare('DELETE FROM carriers WHERE source IS NULL').run();
  await db.prepare('DELETE FROM drivers WHERE dot NOT IN (SELECT dot FROM carriers)').run();
  await db.prepare('DELETE FROM basics WHERE dot NOT IN (SELECT dot FROM carriers)').run();
}

function d1Store(db) {
  return {
    kind: 'd1',
    async listCarriers() {
      const { results } = await db
        .prepare(
          'SELECT dot, legal_name, state, authority_status, power_units, source, checked_at FROM carriers ORDER BY legal_name',
        )
        .all();
      return (results || []).map(listShape);
    },
    async getCarrier(dot) {
      const carrier = await db.prepare('SELECT * FROM carriers WHERE dot = ?').bind(String(dot)).first();
      if (!carrier) return null;
      const driverRows = await db
        .prepare(
          'SELECT id, name, cdl_expiry, med_card_expiry, mvr_date, clearinghouse_query_date FROM drivers WHERE dot = ? ORDER BY name',
        )
        .bind(String(dot))
        .all();
      const basicRows = await db.prepare('SELECT basic_key, percentile, violations, inspections FROM basics WHERE dot = ?').bind(String(dot)).all();
      const profile = await db.prepare('SELECT * FROM profiles WHERE dot = ?').bind(String(dot)).first();
      return {
        carrier: normalizeCarrier(carrier),
        drivers: (driverRows.results || []).map(normalizeDriver),
        basics: basicRows.results || [],
        profile: normalizeProfile(profile || null),
      };
    },
    async saveCarrier(record) {
      const carrier = record.carrier;
      const values = {
        ...carrier,
        source: record.live || carrier.source || 'fmcsa-public',
        safety_json: carrier.safety ? JSON.stringify(carrier.safety) : null,
        motus_json: carrier.motus ? JSON.stringify(carrier.motus) : null,
        sms_json: carrier.sms ? JSON.stringify(carrier.sms) : null,
        checked_at: new Date().toISOString(),
      };
      const columns = CARRIER_COLUMNS;
      const updates = columns.filter((c) => c !== 'dot').map((c) => `${c} = excluded.${c}`).join(', ');
      await db
        .prepare(
          `INSERT INTO carriers (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')}) ON CONFLICT(dot) DO UPDATE SET ${updates}`,
        )
        .bind(...columns.map((c) => values[c] ?? null))
        .run();
    },
    async saveSms(dot, sms) {
      await db
        .prepare('UPDATE carriers SET sms_json = ? WHERE dot = ?')
        .bind(sms ? JSON.stringify(sms) : null, String(dot))
        .run();
    },
    async saveProfile(dot, fields) {
      const key = String(dot);
      const existing = await db.prepare('SELECT * FROM profiles WHERE dot = ?').bind(key).first();
      const merged = { ...(existing || {}), ...pick(fields, PROFILE_FIELDS), dot: key, updated_at: new Date().toISOString() };
      const columns = ['dot', ...PROFILE_FIELDS, 'updated_at'];
      const updates = columns.filter((c) => c !== 'dot').map((c) => `${c} = excluded.${c}`).join(', ');
      await db
        .prepare(
          `INSERT INTO profiles (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')}) ON CONFLICT(dot) DO UPDATE SET ${updates}`,
        )
        .bind(...columns.map((c) => merged[c] ?? null))
        .run();
      return normalizeProfile(merged);
    },
    async addDriver(dot, fields) {
      const key = String(dot);
      const row = { name: null, ...pick(fields, DRIVER_FIELDS) };
      const columns = ['dot', ...DRIVER_FIELDS];
      const result = await db
        .prepare(`INSERT INTO drivers (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`)
        .bind(key, ...DRIVER_FIELDS.map((f) => row[f] ?? null))
        .run();
      const id = result.meta ? result.meta.last_row_id : null;
      return normalizeDriver({ id, dot: key, ...row });
    },
    async deleteDriver(dot, id) {
      const result = await db.prepare('DELETE FROM drivers WHERE dot = ? AND id = ?').bind(String(dot), String(id)).run();
      return Boolean(result.meta && result.meta.changes);
    },
    async saveMessage(entry) {
      const result = await db
        .prepare('INSERT INTO messages (name, email, dot, message, created_at, delivered) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(entry.name, entry.email, entry.dot || null, entry.message, entry.created_at, entry.delivered ? 1 : 0)
        .run();
      return result.meta ? result.meta.last_row_id : null;
    },
    async createUser({ email, passwordHash }) {
      const createdAt = new Date().toISOString();
      try {
        const result = await db
          .prepare('INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)')
          .bind(email, passwordHash, createdAt)
          .run();
        return { id: result.meta ? result.meta.last_row_id : null, email, createdAt };
      } catch (error) {
        // The unique index is the duplicate check, so two sign-ups in the same second cannot both win.
        if (/unique|constraint/i.test(String(error && error.message))) return null;
        throw error;
      }
    },
    async getUserByEmail(email) {
      const row = await db
        .prepare('SELECT id, email, password_hash, created_at FROM users WHERE email = ?')
        .bind(email)
        .first();
      if (!row) return null;
      return { id: row.id, email: row.email, passwordHash: row.password_hash, createdAt: row.created_at };
    },
    async createSession(tokenHash, userId, expiresAt) {
      await db
        .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .bind(tokenHash, userId, new Date().toISOString(), expiresAt)
        .run();
    },
    async getSessionUser(tokenHash) {
      const row = await db
        .prepare(
          'SELECT u.id, u.email, u.created_at, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?',
        )
        .bind(tokenHash)
        .first();
      if (!row) return null;
      if (Date.parse(row.expires_at) < Date.now()) {
        await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
        return null;
      }
      return { id: row.id, email: row.email, createdAt: row.created_at };
    },
    async deleteSession(tokenHash) {
      await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    },
    async addUserCarrier(userId, dot) {
      await db
        .prepare('INSERT OR IGNORE INTO user_carriers (user_id, dot, added_at) VALUES (?, ?, ?)')
        .bind(userId, String(dot), new Date().toISOString())
        .run();
    },
    async hasUserCarrier(userId, dot) {
      const row = await db
        .prepare('SELECT 1 AS ok FROM user_carriers WHERE user_id = ? AND dot = ?')
        .bind(userId, String(dot))
        .first();
      return Boolean(row);
    },
    async listUserCarriers(userId) {
      const { results } = await db
        .prepare(
          'SELECT c.dot, c.legal_name, c.state, c.authority_status, c.power_units, c.source, c.checked_at FROM user_carriers u JOIN carriers c ON c.dot = u.dot WHERE u.user_id = ? ORDER BY c.legal_name',
        )
        .bind(userId)
        .all();
      return (results || []).map(listShape);
    },
  };
}

export async function getStore(env) {
  if (env && env.DB) {
    try {
      await ensureSchema(env.DB);
      return d1Store(env.DB);
    } catch (error) {
      console.error('D1 unavailable, falling back to memory store:', error && error.message);
    }
  }
  if (!memorySingleton) memorySingleton = memoryStore();
  return memorySingleton;
}
