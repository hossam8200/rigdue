import { LIVE_GAPS } from './fmcsa.js';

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
];

const CARRIER_DATE_FIELDS = ['authority_granted', 'mcs150_date', 'insurance_expiry'];
const DRIVER_DATE_FIELDS = ['cdl_expiry', 'med_card_expiry', 'mvr_date', 'clearinghouse_query_date'];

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
  // Anything that came from a live source still lacks insurance, UCR and BOC-3 detail.
  if (out.live && !Array.isArray(out.partial)) out.partial = LIVE_GAPS;
  return out;
}

function normalizeDriver(row) {
  const out = { ...row };
  for (const field of DRIVER_DATE_FIELDS) out[field] = materialize(row[field]);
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

  return {
    kind: 'memory',
    async listCarriers() {
      return [...carriers.values()]
        .sort((a, b) => String(a.legal_name).localeCompare(String(b.legal_name)))
        .map(listShape);
    },
    async getCarrier(dot) {
      const found = carriers.get(String(dot));
      if (!found) return null;
      return {
        carrier: normalizeCarrier(found),
        drivers: (drivers.get(String(dot)) || []).map(normalizeDriver),
        basics: basics.get(String(dot)) || [],
      };
    },
    async saveCarrier(record) {
      const row = { ...record.carrier };
      row.safety_json = record.carrier.safety ? JSON.stringify(record.carrier.safety) : null;
      row.source = record.live || record.carrier.source || 'fmcsa-public';
      row.checked_at = new Date().toISOString();
      delete row.safety;
      delete row.partial;
      carriers.set(String(row.dot), row);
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
        .prepare('SELECT name, cdl_expiry, med_card_expiry, mvr_date, clearinghouse_query_date FROM drivers WHERE dot = ? ORDER BY name')
        .bind(String(dot))
        .all();
      const basicRows = await db.prepare('SELECT basic_key, percentile, violations, inspections FROM basics WHERE dot = ?').bind(String(dot)).all();
      return {
        carrier: normalizeCarrier(carrier),
        drivers: (driverRows.results || []).map(normalizeDriver),
        basics: basicRows.results || [],
      };
    },
    async saveCarrier(record) {
      const carrier = record.carrier;
      const values = {
        ...carrier,
        source: record.live || carrier.source || 'fmcsa-public',
        safety_json: carrier.safety ? JSON.stringify(carrier.safety) : null,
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
