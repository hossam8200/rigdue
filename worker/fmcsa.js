// Live FMCSA adapter, in two tiers.
//
// 1. Public data (always on, no credentials). FMCSA publishes the Company Census File
//    on the DOT open-data portal; the Socrata endpoint below answers by USDOT number
//    with no key and no account. Docs: https://dev.socrata.com/foundry/data.transportation.gov/az4n-8mr2
//
// 2. QCMobile (optional). If an FMCSA_WEBKEY secret is set on the deployment, the
//    developer API is tried first because it also returns docket detail. Requires a
//    Login.gov developer account: https://mobile.fmcsa.dot.gov/QCDevsite/docs/qcApi
//
// Neither tier exposes insurance filings or CSA BASIC percentiles, so records from
// live lookup carry a `partial` list and the report says plainly what to confirm.

const QC_ENDPOINT = 'https://mobile.fmcsa.dot.gov/qc/services/carriers';
const CENSUS_ENDPOINT = 'https://data.transportation.gov/resource/az4n-8mr2.json';

const SAFETY_RATINGS = { S: 'Satisfactory', C: 'Conditional', U: 'Unsatisfactory' };

// Fields the open feed simply does not carry. Shown to the client as "confirm this".
const PUBLIC_GAPS = [
  'insurance filing and expiry (BMC-91/91X)',
  'UCR registration year',
  'BOC-3 process agent',
  'authority grant date',
  'CSA BASIC percentiles',
  'driver qualification dates',
];

function isoDate(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length !== 8) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

function qcAuthorityStatus(carrier) {
  if (carrier.outOfService === 'Y') return 'out_of_service';
  if (carrier.allowToOperate === 'N') return 'inactive';
  return 'active';
}

function publicAuthorityStatus(row) {
  const dotStatus = String(row.status_code ?? '').toUpperCase();
  const docketStatus = String(row.docket1_status_code ?? '').toUpperCase();
  if (dotStatus === 'I') return 'inactive';
  if (dotStatus === 'P') return 'pending';
  if (row.docket1 && docketStatus && docketStatus !== 'A') return 'inactive';
  if (dotStatus === 'A') return 'active';
  return 'unknown';
}

export function mapFmcsaCarrier(carrier) {
  return {
    dot: String(carrier.dotNumber ?? ''),
    legal_name: carrier.legalName || 'Unknown carrier',
    dba_name: carrier.dbaName || null,
    state: carrier.phyState || carrier.carrierOperation?.carrierOperationDesc || null,
    authority_status: qcAuthorityStatus(carrier),
    authority_types: (carrier.docketNumbers || []).map((d) => d.prefix).join(',') || null,
    authority_granted: null,
    power_units: Number(carrier.totalPowerUnits ?? 0) || 0,
    mcs150_date: carrier.mcs150Date ? String(carrier.mcs150Date).slice(0, 10) : null,
    ucr_year: null,
    insurance_expiry: null,
    insurance_carrier: null,
    boc3_on_file: null,
    safety_rating: carrier.safetyRating || 'None',
    irp_year: null,
    random_pool_pct: null,
    partial: PUBLIC_GAPS,
  };
}

export function mapPublicCarrier(row) {
  return {
    dot: String(row.dot_number ?? '').trim(),
    legal_name: row.legal_name || 'Unknown carrier',
    dba_name: row.dba_name || null,
    state: row.phy_state || null,
    authority_status: publicAuthorityStatus(row),
    authority_types: row.docket1prefix || null,
    authority_granted: null,
    power_units: Number(row.power_units ?? row.truck_units ?? 0) || 0,
    mcs150_date: isoDate(row.mcs150_date),
    ucr_year: null,
    insurance_expiry: null,
    insurance_carrier: null,
    boc3_on_file: null,
    safety_rating: SAFETY_RATINGS[String(row.safety_rating ?? '').toUpperCase()] || 'None',
    irp_year: null,
    random_pool_pct: null,
    partial: PUBLIC_GAPS,
  };
}

async function getJson(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' }, signal: controller.signal });
    if (!response.ok) {
      console.error('FMCSA lookup returned', response.status, 'for', url.split('?')[0]);
      return null;
    }
    return await response.json();
  } catch (error) {
    console.error('FMCSA lookup failed:', error && error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fromQcMobile(dot, env) {
  const key = env && env.FMCSA_WEBKEY;
  if (!key) return null;
  const url = `${QC_ENDPOINT}/${encodeURIComponent(dot)}?webKey=${encodeURIComponent(key)}`;
  const body = await getJson(url);
  const carrier = body?.content?.carrier;
  if (!carrier) return null;
  return { carrier: mapFmcsaCarrier(carrier), drivers: [], basics: [], live: 'qc-mobile' };
}

async function fromPublicData(dot) {
  const url = `${CENSUS_ENDPOINT}?$limit=1&dot_number=${encodeURIComponent(dot)}`;
  const rows = await getJson(url);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return null;
  return { carrier: mapPublicCarrier(row), drivers: [], basics: [], live: 'fmcsa-public' };
}

export async function fetchCarrierFromFmcsa(dot, env) {
  const viaQc = await fromQcMobile(dot, env);
  if (viaQc) return viaQc;
  return fromPublicData(dot);
}
