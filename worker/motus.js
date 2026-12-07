// MOTUS is FMCSA's registration system. The legacy Licensing & Insurance (L&I) system
// was frozen on 14 May 2026 and everything since lives in MOTUS, which FMCSA publishes
// on the DOT open-data portal as Socrata tables. They answer by USDOT number with no key
// and no account, the same way the Company Census File already used by fmcsa.js does.
//
//   inys-ebih  Motus Carrier - All With History   authority rows per authority type:
//                                                status, the minimum coverage required
//                                                (min_cov_amount) and the BIPD actually
//                                                on file (bipd_file)
//   yu5v-wbh6  Motus AuthHist - All With History  grant and status-change dates
//   wb4f-neki  Motus RevokeSuspend - All With …   suspension and revocation orders
//   6snj-ed7q  Motus BOC3 - All With History      the process agent on file
//   x96h-evps  Motus Insur                        current filings, with insurer name
//
// What MOTUS still does not publish is the insurance renewal date: a filing exists and
// carries an effective date, but the policy term is not in the feed. The report keeps
// that one date as the carrier's own entry and never guesses it.

const BASE = 'https://data.transportation.gov/resource';
const USER_AGENT = 'Rigdue/1.0 (+https://github.com/hossam8200/rigdue)';

const DATASETS = {
  carrier: 'inys-ebih',
  authority: 'yu5v-wbh6',
  orders: 'wb4f-neki',
  boc3: '6snj-ed7q',
  insurance: 'x96h-evps',
};

async function rows(dataset, query, timeoutMs = 12000) {
  const url = `${BASE}/${dataset}.json?${query}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // MOTUS is served from the same Socrata host as the census file, so it sees the same
    // shared-address throttling; one short retry is enough in practice.
    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      response = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        signal: controller.signal,
      });
      if (response.status !== 429) break;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    if (!response.ok) {
      console.error('MOTUS', dataset, 'returned', response.status);
      return null;
    }
    const body = await response.json();
    return Array.isArray(body) ? body : null;
  } catch (error) {
    console.error('MOTUS lookup failed:', dataset, error && error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// MOTUS dates are YYYYMMDD strings.
function isoDigits(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length !== 8) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

// MOTUS money arrives as strings with many decimal places, e.g. "750000.000000000000".
function money(value) {
  const n = Number(String(value ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

const byDot = (dot, extra = '') => `usdot_number=${encodeURIComponent(String(dot))}${extra}`;

export async function fetchMotusFilings(dot) {
  const [carrier, authority, orders, boc3, insurance] = await Promise.all([
    rows(DATASETS.carrier, byDot(dot)),
    rows(DATASETS.authority, byDot(dot, '&$order=status_change_date%20DESC&$limit=20')),
    rows(DATASETS.orders, byDot(dot, '&$limit=5')),
    rows(DATASETS.boc3, byDot(dot, '&$limit=1')),
    rows(DATASETS.insurance, byDot(dot, '&$order=effective_date%20DESC&$limit=1')),
  ]);

  // Every request failed, or MOTUS has never heard of this carrier.
  if (!carrier && !authority && !orders && !boc3 && !insurance) return null;
  if (!(carrier || []).length && !(authority || []).length && !(boc3 || []).length) return null;

  return mapMotus({ carrier, authority, orders, boc3, insurance });
}

export function mapMotus({ carrier, authority, orders, boc3, insurance }) {
  const carrierRows = carrier || [];
  const statuses = carrierRows.map((row) => String(row.op_auth_status || '').toLowerCase());

  // A carrier can hold several authority types (common, contract, broker). Any active
  // authority means it may dispatch; only when none is active is the record not active.
  let authorityStatus = null;
  if (statuses.includes('active')) authorityStatus = 'active';
  else if (statuses.includes('pending')) authorityStatus = 'pending';
  else if (statuses.length) authorityStatus = 'inactive';

  const required = carrierRows.map((row) => money(row.min_cov_amount)).filter((v) => v !== null);
  const onFile = carrierRows.map((row) => money(row.bipd_file)).filter((v) => v !== null);

  // The earliest grant still on an active authority is the date the carrier first became
  // authorised, which is what the 18-month new-entrant audit window is measured from.
  const grants = (authority || [])
    .filter((row) => /granted/i.test(String(row.reason || '')) && String(row.op_auth_status || '').toLowerCase() === 'active')
    .map((row) => isoDigits(row.status_change_date))
    .filter(Boolean)
    .sort();

  const agent = (boc3 || [])[0] || null;
  const filing = (insurance || [])[0] || null;

  return {
    authorityStatus,
    authorityTypes: [...new Set(carrierRows.map((row) => row.op_auth_type).filter(Boolean))],
    legalName: carrierRows[0] ? carrierRows[0].legal_name || null : null,
    state: carrierRows[0] ? carrierRows[0].bus_state_code || null : null,
    requiredCoverage: required.length ? Math.max(...required) : null,
    coverageOnFile: onFile.length ? Math.max(...onFile) : null,
    granted: grants.length ? grants[0] : null,
    boc3: agent
      ? { agent: agent.co_name || null, city: agent.city || null, state: agent.state_code || null }
      : null,
    orders: (orders || [])
      .map((row) => ({
        type: row.order1_type_desc || 'Order',
        served: isoDigits(row.order1_serve_date),
        effective: isoDigits(row.order1_effective_date),
      }))
      .filter((order) => order.type),
    insurer: filing ? filing.insurance_company_name || null : null,
    policyEffective: filing ? isoDigits(filing.effective_date) : null,
    checkedAt: new Date().toISOString(),
  };
}

// MOTUS wins on the fields it publishes, because it is the system FMCSA enforces from
// today; SAFER and the census file fill everything else.
export function applyMotus(record, motus) {
  if (!motus) return record;
  const merged = { ...record, carrier: { ...record.carrier } };
  const carrier = merged.carrier;

  carrier.motus = motus;
  if (motus.authorityStatus) carrier.authority_status = motus.authorityStatus;
  if (motus.granted && !carrier.authority_granted) carrier.authority_granted = motus.granted;
  if (motus.boc3) {
    carrier.boc3_on_file = true;
    carrier.boc3_agent = motus.boc3.agent || null;
  }
  if (motus.insurer && !carrier.insurance_carrier) carrier.insurance_carrier = motus.insurer;
  if ((!carrier.legal_name || carrier.legal_name === 'Unknown carrier') && motus.legalName) {
    carrier.legal_name = motus.legalName;
  }
  if (!carrier.state && motus.state) carrier.state = motus.state;

  return merged;
}

// A registration can exist in MOTUS before the census file picks it up.
export function motusOnlyRecord(dot, motus) {
  if (!motus || !motus.legalName) return null;
  return {
    carrier: {
      dot: String(dot),
      legal_name: motus.legalName,
      dba_name: null,
      state: motus.state || null,
      authority_status: motus.authorityStatus || 'unknown',
      authority_types: motus.authorityTypes.join(', ') || null,
      authority_granted: motus.granted || null,
      power_units: 0,
      mcs150_date: null,
      ucr_year: null,
      insurance_expiry: null,
      insurance_carrier: motus.insurer || null,
      boc3_on_file: motus.boc3 ? true : null,
      safety_rating: 'None',
      irp_year: null,
      random_pool_pct: null,
      entity_type: null,
      mc_number: null,
      out_of_service_date: null,
      safety: null,
      motus,
    },
    drivers: [],
    basics: [],
    live: 'motus',
  };
}
