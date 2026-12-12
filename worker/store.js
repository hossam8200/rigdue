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
  // What a tester sends from a check on the report or from the bottom of the audit binder.
  // Kept apart from `messages`, so a report about a wrong date is not lost among contact mail.
  `CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    page TEXT NOT NULL,
    dot TEXT,
    item_key TEXT,
    item_title TEXT,
    note TEXT NOT NULL,
    email TEXT,
    user_id INTEGER,
    user_agent TEXT
  )`,
  // Accounts. The password column holds algorithm, cost, salt and hash in one string, and a
  // session holds only the SHA-256 of its cookie token.
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    verified INTEGER DEFAULT 0,
    calendar_token TEXT,
    digest INTEGER DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  // The carriers an account has looked up, so its list follows the person, not the browser.
  // `shared_by` is set when the row came from a team invite; `role` says whether the member
  // may change dates or only read them.
  `CREATE TABLE IF NOT EXISTS user_carriers (
    user_id INTEGER NOT NULL,
    dot TEXT NOT NULL,
    added_at TEXT NOT NULL,
    role TEXT DEFAULT 'editor',
    shared_by INTEGER,
    PRIMARY KEY (user_id, dot)
  )`,
  // One-use links: verify an address, reset a password.
  `CREATE TABLE IF NOT EXISTS email_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  // Items the carrier marked as handled. Keyed by account, so one member's ticks are personal.
  `CREATE TABLE IF NOT EXISTS done_items (
    user_id INTEGER NOT NULL,
    dot TEXT NOT NULL,
    item_key TEXT NOT NULL,
    done_at TEXT NOT NULL,
    note TEXT,
    PRIMARY KEY (user_id, dot, item_key)
  )`,
  `CREATE TABLE IF NOT EXISTS changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    dot TEXT NOT NULL,
    field TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL,
    owner_id INTEGER NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    accepted_at TEXT
  )`,
  // One account owns a carrier. Anyone may read it, but only the owner (or a member the owner
  // invited) changes its dates. The share token is the key to the broker-readable page.
  `CREATE TABLE IF NOT EXISTS carrier_owners (
    dot TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    claimed_at TEXT NOT NULL,
    share_token TEXT
  )`,
  // Proof files the carrier uploads: the insurance certificate, medical cards, MVRs. The bytes
  // live in the database, capped well under the row limit, so no extra service is needed.
  `CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    dot TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT,
    size INTEGER,
    data TEXT,
    created_at TEXT NOT NULL
  )`,
  // One row per deadline and account that has already had its reminder email.
  `CREATE TABLE IF NOT EXISTS reminders (
    user_id INTEGER NOT NULL,
    dot TEXT NOT NULL,
    item_key TEXT NOT NULL,
    milestone INTEGER NOT NULL,
    sent_at TEXT NOT NULL,
    PRIMARY KEY (user_id, dot, item_key, milestone)
  )`,
  // A one-use link a carrier sends to a driver, so the driver enters their own dates from a
  // phone. Only the hash of the token is stored, and it stops working after it is used.
  `CREATE TABLE IF NOT EXISTS driver_links (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    dot TEXT NOT NULL,
    driver_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT
  )`,
  // An item that is parked on somebody else, with a date. It stays in the score on purpose:
  // a parked item is not a closed item.
  `CREATE TABLE IF NOT EXISTS waits (
    user_id INTEGER NOT NULL,
    dot TEXT NOT NULL,
    item_key TEXT NOT NULL,
    until TEXT,
    note TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, dot, item_key)
  )`,
  // The last report an account saw, so the next visit can say what moved since.
  `CREATE TABLE IF NOT EXISTS visits (
    user_id INTEGER NOT NULL,
    dot TEXT NOT NULL,
    seen_at TEXT NOT NULL,
    score INTEGER,
    gaps TEXT,
    PRIMARY KEY (user_id, dot)
  )`,
];

// Columns added after the first production release. Applied with ALTER TABLE so an
// existing database keeps its rows.
const ADDED_COLUMNS = [
  ['carriers', 'source', 'TEXT'],
  ['carriers', 'entity_type', 'TEXT'],
  ['carriers', 'mc_number', 'TEXT'],
  ['carriers', 'out_of_service_date', 'TEXT'],
  ['carriers', 'safety_json', 'TEXT'],
  ['carriers', 'checked_at', 'TEXT'],
  ['carriers', 'motus_json', 'TEXT'],
  ['carriers', 'sms_json', 'TEXT'],
  ['users', 'verified', 'INTEGER DEFAULT 0'],
  ['users', 'calendar_token', 'TEXT'],
  ['users', 'digest', 'INTEGER DEFAULT 1'],
  ['user_carriers', 'role', "TEXT DEFAULT 'editor'"],
  ['user_carriers', 'shared_by', 'INTEGER'],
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
  const feedback = [];
  const users = [];
  const sessions = new Map();
  const userCarriers = new Map();
  const done = new Map();
  const changes = [];
  const emailTokens = new Map();
  const invites = [];
  const owners = new Map();
  const documents = [];
  const reminders = new Set();
  const visits = new Map();
  const driverLinks = new Map();
  const waits = new Map();
  let nextUserId = 1;
  let nextDocId = 1;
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
    async saveFeedback(entry) {
      feedback.push({ id: feedback.length + 1, ...entry });
      return feedback.length;
    },
    async listFeedback(limit = 100) {
      return feedback.slice(-limit).reverse();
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
    async getUserById(id) {
      const user = users.find((u) => u.id === Number(id));
      return user ? { id: user.id, email: user.email, createdAt: user.createdAt } : null;
    },
    async createSession(tokenHash, userId, expiresAt) {
      sessions.set(tokenHash, { userId, expiresAt, createdAt: new Date().toISOString() });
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
    async addUserCarrier(userId, dot, { role = 'editor', sharedBy = null } = {}) {
      const key = String(dot);
      const links = userCarriers.get(userId) || new Map();
      if (!links.has(key)) links.set(key, { role, sharedBy });
      userCarriers.set(userId, links);
    },
    async hasUserCarrier(userId, dot) {
      const links = userCarriers.get(userId);
      return Boolean(links && links.has(String(dot)));
    },
    async listUserCarriers(userId) {
      const links = userCarriers.get(userId) || new Map();
      return [...links.entries()]
        .map(([dot, link]) => {
          const row = carriers.get(dot);
          return row ? { ...listShape(row), role: link.role } : null;
        })
        .filter(Boolean)
        .sort((a, b) => String(a.legalName).localeCompare(String(b.legalName)));
    },
    async getCarrierLink(userId, dot) {
      const links = userCarriers.get(userId);
      return links ? links.get(String(dot)) || null : null;
    },
    async setCarrierRole(userId, dot, role) {
      const links = userCarriers.get(userId);
      if (!links || !links.has(String(dot))) return false;
      links.get(String(dot)).role = role;
      return true;
    },
    async listDone(userId, dot) {
      return [...(done.get(userId) || new Map()).entries()]
        .filter(([k]) => k.startsWith(String(dot) + '|'))
        .map(([k]) => k.slice(String(dot).length + 1));
    },
    async setDone(userId, dot, key) {
      const user = done.get(userId) || new Map();
      user.set(String(dot) + '|' + String(key), new Date().toISOString());
      done.set(userId, user);
      return true;
    },
    async clearDone(userId, dot, key) {
      const user = done.get(userId);
      if (!user) return false;
      return user.delete(String(dot) + '|' + String(key));
    },
    async saveChange(entry) {
      changes.unshift({ ...entry, createdAt: new Date().toISOString() });
      if (changes.length > 500) changes.length = 500;
      return true;
    },
    async listChanges(userId, limit = 20) {
      return changes.filter((c) => c.userId === userId).slice(0, limit);
    },
    async updatePassword(userId, passwordHash) {
      const user = users.find((u) => u.id === userId);
      if (!user) return false;
      user.passwordHash = passwordHash;
      return true;
    },
    async markVerified(userId) {
      const user = users.find((u) => u.id === userId);
      if (!user) return false;
      user.verified = true;
      return true;
    },
    async setDigest(userId, on) {
      const user = users.find((u) => u.id === userId);
      if (!user) return false;
      user.digest = Boolean(on);
      return true;
    },
    async setCalendarToken(userId, tokenHash) {
      const user = users.find((u) => u.id === userId);
      if (!user) return false;
      user.calendarToken = tokenHash;
      return true;
    },
    async getCalendarToken(userId) {
      const user = users.find((u) => u.id === userId);
      return user ? user.calendarToken || null : null;
    },
    async getUserByCalendarToken(tokenHash) {
      const user = users.find((u) => u.calendarToken && u.calendarToken === tokenHash);
      return user ? { id: user.id, email: user.email } : null;
    },
    async createEmailToken(tokenHash, userId, kind, expiresAt) {
      emailTokens.set(tokenHash, { userId, kind, expiresAt });
      return true;
    },
    async consumeEmailToken(tokenHash, kind) {
      const entry = emailTokens.get(tokenHash);
      if (!entry || entry.kind !== kind) return null;
      emailTokens.delete(tokenHash);
      if (Date.parse(entry.expiresAt) < Date.now()) return null;
      return entry.userId;
    },
    async deleteSessions(userId) {
      for (const [key, session] of sessions) if (session.userId === userId) sessions.delete(key);
      return true;
    },
    async createInvite(entry) {
      invites.push({ ...entry, id: invites.length + 1, acceptedAt: null });
      return invites.length;
    },
    async getInvite(tokenHash) {
      return invites.find((i) => i.tokenHash === tokenHash) || null;
    },
    async acceptInvite(id) {
      const invite = invites.find((i) => i.id === id);
      if (!invite) return false;
      invite.acceptedAt = new Date().toISOString();
      return true;
    },
    async listInvites(ownerId) {
      return invites.filter((i) => i.ownerId === ownerId && !i.acceptedAt);
    },
    async listTeam(ownerId) {
      const members = new Map();
      for (const [userId, links] of userCarriers) {
        for (const link of links.values()) {
          if (link.sharedBy === ownerId) {
            const user = users.find((u) => u.id === userId);
            if (user) members.set(userId, { userId, email: user.email, role: link.role });
          }
        }
      }
      return [...members.values()];
    },
    async removeTeamMember(ownerId, memberId) {
      const links = userCarriers.get(memberId);
      if (!links) return false;
      let removed = false;
      for (const [dot, link] of links) {
        if (link.sharedBy === ownerId) {
          links.delete(dot);
          removed = true;
        }
      }
      return removed;
    },
    async claimCarrier(dot, userId) {
      const key = String(dot);
      const owner = owners.get(key);
      if (owner) return { claimed: owner.userId === userId, ownerId: owner.userId, token: owner.token || null };
      const token = null;
      owners.set(key, { userId, claimedAt: new Date().toISOString(), token });
      return { claimed: true, ownerId: userId, token };
    },
    async getCarrierOwner(dot) {
      const owner = owners.get(String(dot));
      return owner ? { userId: owner.userId, token: owner.token || null } : null;
    },
    async setShareToken(dot, userId, token) {
      const owner = owners.get(String(dot));
      if (!owner || owner.userId !== userId) return false;
      owner.token = token;
      return true;
    },
    async getCarrierByShareToken(token) {
      for (const [dot, owner] of owners) if (owner.token && owner.token === token) return { dot, userId: owner.userId };
      return null;
    },
    async addDocument({ userId, dot, name, mime, size, data }) {
      const row = {
        id: nextDocId,
        userId,
        dot: String(dot),
        name,
        mime: mime || null,
        size: size || 0,
        data,
        createdAt: new Date().toISOString(),
      };
      nextDocId += 1;
      documents.push(row);
      return { id: row.id, name: row.name, mime: row.mime, size: row.size, createdAt: row.createdAt };
    },
    async listDocuments(userId, dot) {
      return documents
        .filter((d) => d.userId === userId && String(d.dot) === String(dot))
        .map((d) => ({ id: d.id, name: d.name, mime: d.mime, size: d.size, createdAt: d.createdAt }))
        .sort((a, b) => b.id - a.id);
    },
    async getDocument(id) {
      const found = documents.find((d) => String(d.id) === String(id));
      return found ? { ...found } : null;
    },
    async deleteDocument(userId, id) {
      const index = documents.findIndex((d) => d.userId === userId && String(d.id) === String(id));
      if (index < 0) return false;
      documents.splice(index, 1);
      return true;
    },
    async reminderSent(userId, dot, key, milestone) {
      return reminders.has([userId, dot, key, milestone].join('|'));
    },
    async markReminder(userId, dot, key, milestone) {
      reminders.add([userId, dot, key, milestone].join('|'));
      return true;
    },
    async getVisit(userId, dot) {
      const row = visits.get(String(userId) + '|' + String(dot));
      return row ? { ...row } : null;
    },
    async saveVisit(userId, dot, { score, gaps }) {
      visits.set(String(userId) + '|' + String(dot), {
        seenAt: new Date().toISOString(),
        score,
        gaps: JSON.stringify(gaps || []),
      });
      return true;
    },
    async setDriverLink(tokenHashValue, { userId, dot, driverId }, expiresAt) {
      driverLinks.set(tokenHashValue, {
        userId,
        dot: String(dot),
        driverId: String(driverId),
        createdAt: new Date().toISOString(),
        expiresAt,
        usedAt: null,
      });
      return true;
    },
    async getDriverLink(tokenHashValue) {
      const row = driverLinks.get(tokenHashValue);
      if (!row) return null;
      if (Date.parse(row.expiresAt) < Date.now()) return null;
      return { ...row };
    },
    async markDriverLinkUsed(tokenHashValue) {
      const row = driverLinks.get(tokenHashValue);
      if (!row) return false;
      row.usedAt = new Date().toISOString();
      return true;
    },
    async getDriver(dot, id) {
      const list = drivers.get(String(dot)) || [];
      const row = list.find((d) => String(d.id) === String(id));
      return row ? normalizeDriver(row) : null;
    },
    async setDriverDates(dot, id, fields) {
      const list = drivers.get(String(dot)) || [];
      const row = list.find((d) => String(d.id) === String(id));
      if (!row) return null;
      Object.assign(row, pick(fields, DRIVER_DATE_FIELDS));
      return normalizeDriver(row);
    },
    async setWait(userId, dot, key, { until = null, note = null } = {}) {
      const map = waits.get(userId) || new Map();
      map.set(String(dot) + '|' + String(key), { until, note, createdAt: new Date().toISOString() });
      waits.set(userId, map);
      return true;
    },
    async clearWait(userId, dot, key) {
      const map = waits.get(userId);
      if (!map) return false;
      return map.delete(String(dot) + '|' + String(key));
    },
    async listWaits(userId, dot) {
      const map = waits.get(userId) || new Map();
      const prefix = String(dot) + '|';
      return [...map.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, value]) => ({ key: k.slice(prefix.length), until: value.until, note: value.note }));
    },
    async listSessions(userId) {
      return [...sessions.entries()]
        .filter(([, session]) => session.userId === userId)
        .map(([, session]) => ({ createdAt: session.createdAt || null, expiresAt: session.expiresAt }))
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    },
    async deleteOtherSessions(userId, keepHash) {
      let removed = 0;
      for (const [key, session] of sessions) {
        if (session.userId === userId && key !== keepHash) {
          sessions.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
    async listDigestUsers() {
      return users
        .filter((u) => u.digest !== false)
        .map((u) => ({
          id: u.id,
          email: u.email,
          dots: [...(userCarriers.get(u.id) || new Map()).keys()],
        }))
        .filter((u) => u.dots.length);
    },
  };
}

let memorySingleton = null;

async function ensureSchema(db) {
  for (const statement of SCHEMA) await db.prepare(statement).run();

  for (const [table, name, type] of ADDED_COLUMNS) {
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`).run();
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
    async saveFeedback(entry) {
      const result = await db
        .prepare(
          'INSERT INTO feedback (created_at, page, dot, item_key, item_title, note, email, user_id, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(
          entry.created_at,
          entry.page,
          entry.dot || null,
          entry.item_key || null,
          entry.item_title || null,
          entry.note,
          entry.email || null,
          entry.user_id || null,
          entry.user_agent || null,
        )
        .run();
      return result.meta ? result.meta.last_row_id : null;
    },
    async listFeedback(limit = 100) {
      const { results } = await db
        .prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT ?')
        .bind(Math.max(1, Math.min(500, Number(limit) || 100)))
        .all();
      return results || [];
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
    async getUserById(id) {
      const row = await db.prepare('SELECT id, email, created_at FROM users WHERE id = ?').bind(Number(id)).first();
      return row ? { id: row.id, email: row.email, createdAt: row.created_at } : null;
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
    async addUserCarrier(userId, dot, { role = 'editor', sharedBy = null } = {}) {
      await db
        .prepare('INSERT OR IGNORE INTO user_carriers (user_id, dot, added_at, role, shared_by) VALUES (?, ?, ?, ?, ?)')
        .bind(userId, String(dot), new Date().toISOString(), role, sharedBy)
        .run();
    },
    async hasUserCarrier(userId, dot) {
      const row = await db
        .prepare('SELECT 1 AS ok FROM user_carriers WHERE user_id = ? AND dot = ?')
        .bind(userId, String(dot))
        .first();
      return Boolean(row);
    },
    async getCarrierLink(userId, dot) {
      const row = await db
        .prepare('SELECT role, shared_by FROM user_carriers WHERE user_id = ? AND dot = ?')
        .bind(userId, String(dot))
        .first();
      return row ? { role: row.role || 'editor', sharedBy: row.shared_by ?? null } : null;
    },
    async setCarrierRole(userId, dot, role) {
      const result = await db
        .prepare('UPDATE user_carriers SET role = ? WHERE user_id = ? AND dot = ?')
        .bind(role, userId, String(dot))
        .run();
      return Boolean(result.meta && result.meta.changes);
    },
    async listUserCarriers(userId) {
      const { results } = await db
        .prepare(
          'SELECT c.dot, c.legal_name, c.state, c.authority_status, c.power_units, c.source, c.checked_at, u.role FROM user_carriers u JOIN carriers c ON c.dot = u.dot WHERE u.user_id = ? ORDER BY c.legal_name',
        )
        .bind(userId)
        .all();
      return (results || []).map((row) => ({ ...listShape(row), role: row.role || 'editor' }));
    },
    async listDone(userId, dot) {
      const { results } = await db
        .prepare('SELECT item_key FROM done_items WHERE user_id = ? AND dot = ?')
        .bind(userId, String(dot))
        .all();
      return (results || []).map((row) => row.item_key);
    },
    async setDone(userId, dot, key) {
      await db
        .prepare('INSERT OR REPLACE INTO done_items (user_id, dot, item_key, done_at) VALUES (?, ?, ?, ?)')
        .bind(userId, String(dot), String(key), new Date().toISOString())
        .run();
      return true;
    },
    async clearDone(userId, dot, key) {
      const result = await db
        .prepare('DELETE FROM done_items WHERE user_id = ? AND dot = ? AND item_key = ?')
        .bind(userId, String(dot), String(key))
        .run();
      return Boolean(result.meta && result.meta.changes);
    },
    async saveChange({ userId, dot, field, oldValue, newValue }) {
      await db
        .prepare('INSERT INTO changes (user_id, dot, field, old_value, new_value, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(userId ?? null, String(dot), String(field), oldValue === null || oldValue === undefined ? null : String(oldValue), newValue === null || newValue === undefined ? null : String(newValue), new Date().toISOString())
        .run();
      return true;
    },
    async listChanges(userId, limit = 20) {
      const { results } = await db
        .prepare('SELECT dot, field, old_value, new_value, created_at FROM changes WHERE user_id = ? ORDER BY id DESC LIMIT ?')
        .bind(userId, limit)
        .all();
      return (results || []).map((row) => ({
        dot: row.dot,
        field: row.field,
        oldValue: row.old_value,
        newValue: row.new_value,
        createdAt: row.created_at,
      }));
    },
    async updatePassword(userId, passwordHash) {
      const result = await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(passwordHash, userId).run();
      return Boolean(result.meta && result.meta.changes);
    },
    async markVerified(userId) {
      await db.prepare('UPDATE users SET verified = 1 WHERE id = ?').bind(userId).run();
      return true;
    },
    async setDigest(userId, on) {
      await db.prepare('UPDATE users SET digest = ? WHERE id = ?').bind(on ? 1 : 0, userId).run();
      return true;
    },
    async setCalendarToken(userId, tokenHash) {
      await db.prepare('UPDATE users SET calendar_token = ? WHERE id = ?').bind(tokenHash, userId).run();
      return true;
    },
    async getCalendarToken(userId) {
      const row = await db.prepare('SELECT calendar_token FROM users WHERE id = ?').bind(userId).first();
      return row ? row.calendar_token || null : null;
    },
    async getUserByCalendarToken(tokenHash) {
      const row = await db.prepare('SELECT id, email FROM users WHERE calendar_token = ?').bind(tokenHash).first();
      return row ? { id: row.id, email: row.email } : null;
    },
    async createEmailToken(tokenHash, userId, kind, expiresAt) {
      await db
        .prepare('INSERT INTO email_tokens (token_hash, user_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .bind(tokenHash, userId, kind, new Date().toISOString(), expiresAt)
        .run();
      return true;
    },
    async consumeEmailToken(tokenHash, kind) {
      const row = await db
        .prepare('SELECT user_id, expires_at FROM email_tokens WHERE token_hash = ? AND kind = ?')
        .bind(tokenHash, kind)
        .first();
      if (!row) return null;
      await db.prepare('DELETE FROM email_tokens WHERE token_hash = ?').bind(tokenHash).run();
      if (Date.parse(row.expires_at) < Date.now()) return null;
      return row.user_id;
    },
    async deleteSessions(userId) {
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
      return true;
    },
    async createInvite({ tokenHash, ownerId, email, role, expiresAt }) {
      const result = await db
        .prepare('INSERT INTO invites (token_hash, owner_id, email, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(tokenHash, ownerId, email, role, new Date().toISOString(), expiresAt)
        .run();
      return result.meta ? result.meta.last_row_id : null;
    },
    async getInvite(tokenHash) {
      const row = await db
        .prepare('SELECT id, owner_id, email, role, expires_at, accepted_at FROM invites WHERE token_hash = ?')
        .bind(tokenHash)
        .first();
      if (!row) return null;
      return { id: row.id, ownerId: row.owner_id, email: row.email, role: row.role, expiresAt: row.expires_at, acceptedAt: row.accepted_at };
    },
    async acceptInvite(id) {
      await db.prepare('UPDATE invites SET accepted_at = ? WHERE id = ?').bind(new Date().toISOString(), id).run();
      return true;
    },
    async listInvites(ownerId) {
      const { results } = await db
        .prepare('SELECT email, role, created_at, expires_at FROM invites WHERE owner_id = ? AND accepted_at IS NULL ORDER BY id DESC')
        .bind(ownerId)
        .all();
      return results || [];
    },
    async listTeam(ownerId) {
      const { results } = await db
        .prepare(
          'SELECT DISTINCT u.id AS userId, u.email AS email, uc.role AS role FROM user_carriers uc JOIN users u ON u.id = uc.user_id WHERE uc.shared_by = ?',
        )
        .bind(ownerId)
        .all();
      return results || [];
    },
    async removeTeamMember(ownerId, memberId) {
      const result = await db
        .prepare('DELETE FROM user_carriers WHERE user_id = ? AND shared_by = ?')
        .bind(memberId, ownerId)
        .run();
      return Boolean(result.meta && result.meta.changes);
    },
    async claimCarrier(dot, userId) {
      const key = String(dot);
      const existing = await db.prepare('SELECT user_id, share_token FROM carrier_owners WHERE dot = ?').bind(key).first();
      if (existing) {
        return { claimed: existing.user_id === userId, ownerId: existing.user_id, token: existing.share_token || null };
      }
      try {
        await db
          .prepare('INSERT INTO carrier_owners (dot, user_id, claimed_at) VALUES (?, ?, ?)')
          .bind(key, userId, new Date().toISOString())
          .run();
        return { claimed: true, ownerId: userId, token: null };
      } catch (error) {
        // Two first lookups in the same second: the primary key decides the owner.
        if (!/unique|constraint/i.test(String(error && error.message))) throw error;
        const row = await db.prepare('SELECT user_id, share_token FROM carrier_owners WHERE dot = ?').bind(key).first();
        return { claimed: row && row.user_id === userId, ownerId: row ? row.user_id : null, token: row ? row.share_token : null };
      }
    },
    async getCarrierOwner(dot) {
      const row = await db.prepare('SELECT user_id, share_token FROM carrier_owners WHERE dot = ?').bind(String(dot)).first();
      return row ? { userId: row.user_id, token: row.share_token || null } : null;
    },
    async setShareToken(dot, userId, token) {
      const result = await db
        .prepare('UPDATE carrier_owners SET share_token = ? WHERE dot = ? AND user_id = ?')
        .bind(token, String(dot), userId)
        .run();
      return Boolean(result.meta && result.meta.changes);
    },
    async getCarrierByShareToken(token) {
      const row = await db.prepare('SELECT dot, user_id FROM carrier_owners WHERE share_token = ?').bind(String(token)).first();
      return row ? { dot: row.dot, userId: row.user_id } : null;
    },
    async addDocument({ userId, dot, name, mime, size, data }) {
      const createdAt = new Date().toISOString();
      const result = await db
        .prepare('INSERT INTO documents (user_id, dot, name, mime, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(userId, String(dot), name, mime || null, size || 0, data, createdAt)
        .run();
      return { id: result.meta ? result.meta.last_row_id : null, name, mime: mime || null, size: size || 0, createdAt };
    },
    async listDocuments(userId, dot) {
      const { results } = await db
        .prepare('SELECT id, name, mime, size, created_at FROM documents WHERE user_id = ? AND dot = ? ORDER BY id DESC')
        .bind(userId, String(dot))
        .all();
      return (results || []).map((row) => ({ id: row.id, name: row.name, mime: row.mime, size: row.size, createdAt: row.created_at }));
    },
    async getDocument(id) {
      const row = await db.prepare('SELECT id, user_id, dot, name, mime, size, data, created_at FROM documents WHERE id = ?').bind(id).first();
      if (!row) return null;
      return {
        id: row.id,
        userId: row.user_id,
        dot: row.dot,
        name: row.name,
        mime: row.mime,
        size: row.size,
        data: row.data,
        createdAt: row.created_at,
      };
    },
    async deleteDocument(userId, id) {
      const result = await db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').bind(id, userId).run();
      return Boolean(result.meta && result.meta.changes);
    },
    async reminderSent(userId, dot, key, milestone) {
      const row = await db
        .prepare('SELECT 1 AS ok FROM reminders WHERE user_id = ? AND dot = ? AND item_key = ? AND milestone = ?')
        .bind(userId, String(dot), String(key), milestone)
        .first();
      return Boolean(row);
    },
    async markReminder(userId, dot, key, milestone) {
      await db
        .prepare('INSERT OR REPLACE INTO reminders (user_id, dot, item_key, milestone, sent_at) VALUES (?, ?, ?, ?, ?)')
        .bind(userId, String(dot), String(key), milestone, new Date().toISOString())
        .run();
      return true;
    },
    async getVisit(userId, dot) {
      const row = await db
        .prepare('SELECT seen_at, score, gaps FROM visits WHERE user_id = ? AND dot = ?')
        .bind(userId, String(dot))
        .first();
      return row ? { seenAt: row.seen_at, score: row.score, gaps: row.gaps } : null;
    },
    async saveVisit(userId, dot, { score, gaps }) {
      await db
        .prepare('INSERT OR REPLACE INTO visits (user_id, dot, seen_at, score, gaps) VALUES (?, ?, ?, ?, ?)')
        .bind(userId, String(dot), new Date().toISOString(), score, JSON.stringify(gaps || []))
        .run();
      return true;
    },
    async setDriverLink(tokenHashValue, { userId, dot, driverId }, expiresAt) {
      await db
        .prepare('INSERT INTO driver_links (token_hash, user_id, dot, driver_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(tokenHashValue, userId, String(dot), String(driverId), new Date().toISOString(), expiresAt)
        .run();
      return true;
    },
    async getDriverLink(tokenHashValue) {
      const row = await db
        .prepare('SELECT user_id, dot, driver_id, created_at, expires_at, used_at FROM driver_links WHERE token_hash = ?')
        .bind(tokenHashValue)
        .first();
      if (!row) return null;
      if (Date.parse(row.expires_at) < Date.now()) return null;
      return {
        userId: row.user_id,
        dot: row.dot,
        driverId: row.driver_id,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        usedAt: row.used_at,
      };
    },
    async markDriverLinkUsed(tokenHashValue) {
      await db.prepare('UPDATE driver_links SET used_at = ? WHERE token_hash = ?').bind(new Date().toISOString(), tokenHashValue).run();
      return true;
    },
    async getDriver(dot, id) {
      const row = await db
        .prepare('SELECT id, name, cdl_expiry, med_card_expiry, mvr_date, clearinghouse_query_date FROM drivers WHERE dot = ? AND id = ?')
        .bind(String(dot), String(id))
        .first();
      return row ? normalizeDriver(row) : null;
    },
    async setDriverDates(dot, id, fields) {
      const values = pick(fields, DRIVER_DATE_FIELDS);
      const keys = Object.keys(values);
      if (!keys.length) return null;
      await db
        .prepare(`UPDATE drivers SET ${keys.map((k) => k + ' = ?').join(', ')} WHERE dot = ? AND id = ?`)
        .bind(...keys.map((k) => values[k] ?? null), String(dot), String(id))
        .run();
      return this.getDriver(dot, id);
    },
    async setWait(userId, dot, key, { until = null, note = null } = {}) {
      await db
        .prepare('INSERT OR REPLACE INTO waits (user_id, dot, item_key, until, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(userId, String(dot), String(key), until || null, note || null, new Date().toISOString())
        .run();
      return true;
    },
    async clearWait(userId, dot, key) {
      const result = await db
        .prepare('DELETE FROM waits WHERE user_id = ? AND dot = ? AND item_key = ?')
        .bind(userId, String(dot), String(key))
        .run();
      return Boolean(result.meta && result.meta.changes);
    },
    async listWaits(userId, dot) {
      const { results } = await db
        .prepare('SELECT item_key, until, note FROM waits WHERE user_id = ? AND dot = ?')
        .bind(userId, String(dot))
        .all();
      return (results || []).map((row) => ({ key: row.item_key, until: row.until, note: row.note }));
    },
    async listSessions(userId) {
      const { results } = await db
        .prepare('SELECT created_at, expires_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC')
        .bind(userId)
        .all();
      return (results || []).map((row) => ({ createdAt: row.created_at, expiresAt: row.expires_at }));
    },
    async deleteOtherSessions(userId, keepHash) {
      const result = await db
        .prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')
        .bind(userId, String(keepHash))
        .run();
      return (result.meta && result.meta.changes) || 0;
    },
    async listDigestUsers() {
      const { results } = await db
        .prepare(
          'SELECT u.id, u.email, GROUP_CONCAT(uc.dot) AS dots FROM users u JOIN user_carriers uc ON uc.user_id = u.id WHERE u.digest = 1 GROUP BY u.id, u.email',
        )
        .all();
      return (results || []).map((row) => ({ id: row.id, email: row.email, dots: String(row.dots || '').split(',').filter(Boolean) }));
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
