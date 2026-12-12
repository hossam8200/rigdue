-- Rigdue schema, for a fresh D1 database in your own Cloudflare account.
-- The Worker also creates these on its first request (worker/store.js), so applying
-- this file is optional; it is here so the database can be inspected and reset by hand.

CREATE TABLE IF NOT EXISTS carriers (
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
  random_pool_pct INTEGER,
  source TEXT,
  entity_type TEXT,
  mc_number TEXT,
  out_of_service_date TEXT,
  safety_json TEXT,
  checked_at TEXT,
  motus_json TEXT
);

CREATE TABLE IF NOT EXISTS drivers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dot TEXT NOT NULL,
  name TEXT NOT NULL,
  cdl_expiry TEXT,
  med_card_expiry TEXT,
  mvr_date TEXT,
  clearinghouse_query_date TEXT
);

CREATE TABLE IF NOT EXISTS basics (
  dot TEXT NOT NULL,
  basic_key TEXT NOT NULL,
  percentile INTEGER,
  violations INTEGER DEFAULT 0,
  inspections INTEGER DEFAULT 0,
  PRIMARY KEY (dot, basic_key)
);

-- What only the carrier knows: insurance filing, UCR/IRP years, BOC-3, grant date.
-- A separate table so a fresh FMCSA lookup never overwrites entered values.
CREATE TABLE IF NOT EXISTS profiles (
  dot TEXT PRIMARY KEY,
  insurance_expiry TEXT,
  insurance_carrier TEXT,
  ucr_year INTEGER,
  irp_year INTEGER,
  boc3_filed TEXT,
  boc3_agent TEXT,
  authority_granted TEXT,
  updated_at TEXT
);

-- Contact-form submissions, kept even when email delivery fails or is unconfigured.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  dot TEXT,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  delivered INTEGER DEFAULT 0
);

-- What a tester sends from a check on the report or from the bottom of the audit binder.
CREATE TABLE IF NOT EXISTS feedback (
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
);
