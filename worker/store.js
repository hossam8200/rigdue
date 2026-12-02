import { seedData } from './seed.js';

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
];

const CARRIER_DATE_FIELDS = ['authority_granted', 'mcs150_date', 'insurance_expiry'];
const DRIVER_DATE_FIELDS = ['cdl_expiry', 'med_card_expiry', 'mvr_date', 'clearinghouse_query_date'];

// A stored date is either a day offset ("-41", "240") or, from an older seed, an ISO string.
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

function normalizeCarrier(row) {
  const out = { ...row };
  for (const field of CARRIER_DATE_FIELDS) out[field] = materialize(row[field]);
  return out;
}

function normalizeDriver(row) {
  const out = { ...row };
  for (const field of DRIVER_DATE_FIELDS) out[field] = materialize(row[field]);
  return out;
}

let memoryCache = null;

function memoryStore() {
  if (!memoryCache) memoryCache = seedData();
  return {
    kind: 'memory',
    async listCarriers() {
      return memoryCache.map((r) => ({
        dot: r.carrier.dot,
        legalName: r.carrier.legal_name,
        state: r.carrier.state,
        authorityStatus: r.carrier.authority_status,
        powerUnits: r.carrier.power_units,
      }));
    },
    async getCarrier(dot) {
      const found = memoryCache.find((r) => r.carrier.dot === String(dot));
      if (!found) return null;
      return {
        carrier: normalizeCarrier(found.carrier),
        drivers: found.drivers.map(normalizeDriver),
        basics: found.basics.map((b) => ({ ...b })),
      };
    },
  };
}

async function seed(db) {
  await db.prepare('DELETE FROM basics').run();
  await db.prepare('DELETE FROM drivers').run();
  await db.prepare('DELETE FROM carriers').run();

  for (const entry of seedData()) {
    await db
      .prepare(`INSERT INTO carriers (${CARRIER_COLUMNS.join(',')}) VALUES (${CARRIER_COLUMNS.map(() => '?').join(',')})`)
      .bind(...CARRIER_COLUMNS.map((c) => entry.carrier[c] ?? null))
      .run();
    for (const d of entry.drivers) {
      await db
        .prepare('INSERT INTO drivers (dot, name, cdl_expiry, med_card_expiry, mvr_date, clearinghouse_query_date) VALUES (?,?,?,?,?,?)')
        .bind(entry.carrier.dot, d.name, d.cdl_expiry, d.med_card_expiry, d.mvr_date, d.clearinghouse_query_date)
        .run();
    }
    for (const b of entry.basics) {
      await db
        .prepare('INSERT INTO basics (dot, basic_key, percentile, violations, inspections) VALUES (?,?,?,?,?)')
        .bind(entry.carrier.dot, b.basic_key, b.percentile, b.violations, b.inspections)
        .run();
    }
  }
}

async function ensureSchema(db) {
  for (const statement of SCHEMA) await db.prepare(statement).run();
  const probe = await db.prepare('SELECT insurance_expiry, ucr_year FROM carriers LIMIT 1').first();
  const sane = probe && isOffset(probe.insurance_expiry) && Number(probe.ucr_year) >= 2000;
  if (sane) return;
  // Empty, or seeded under a bad clock (absolute dates / a 1970 registration year): rebuild.
  await seed(db);
}

function d1Store(db) {
  return {
    kind: 'd1',
    async listCarriers() {
      const { results } = await db
        .prepare('SELECT dot, legal_name, state, authority_status, power_units FROM carriers ORDER BY legal_name')
        .all();
      return (results || []).map((r) => ({
        dot: r.dot,
        legalName: r.legal_name,
        state: r.state,
        authorityStatus: r.authority_status,
        powerUnits: r.power_units,
      }));
    },
    async getCarrier(dot) {
      const carrier = await db.prepare('SELECT * FROM carriers WHERE dot = ?').bind(String(dot)).first();
      if (!carrier) return null;
      const drivers = await db
        .prepare('SELECT name, cdl_expiry, med_card_expiry, mvr_date, clearinghouse_query_date FROM drivers WHERE dot = ? ORDER BY name')
        .bind(String(dot))
        .all();
      const basics = await db.prepare('SELECT basic_key, percentile, violations, inspections FROM basics WHERE dot = ?').bind(String(dot)).all();
      return {
        carrier: normalizeCarrier(carrier),
        drivers: (drivers.results || []).map(normalizeDriver),
        basics: basics.results || [],
      };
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
  return memoryStore();
}
