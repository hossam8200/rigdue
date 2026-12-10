// Live FMCSA adapter, in three tiers.
//
// 1. Public data (always on, no credentials). FMCSA publishes the Company Census File
//    on the DOT open-data portal; the Socrata endpoint below answers by USDOT number
//    with no key and no account. Docs: https://dev.socrata.com/foundry/data.transportation.gov/az4n-8mr2
//
// 2. SAFER company snapshot (always on, no credentials). The public snapshot page is the
//    same record FMCSA shows the public: USDOT status, out-of-service date, entity type,
//    operating authority, MC number, power units, drivers, 24 months of roadside
//    inspections with out-of-service counts, and 24 months of reportable crashes.
//    https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=<dot>
//
// 3. QCMobile (optional). If an FMCSA_WEBKEY secret is set on the deployment, the
//    developer API is tried first because it also returns docket detail. Requires a
//    Login.gov developer account: https://mobile.fmcsa.dot.gov/QCDevsite/docs/qcApi
//
// 4. MOTUS (always on, no credentials). FMCSA froze the legacy Licensing & Insurance
//    system on 14 May 2026 and registration, authority and insurance filings now live in
//    MOTUS, which FMCSA publishes as Socrata tables on the same open-data portal. It is
//    queried in motus.js and supplies the insurance on file, the required minimum, the
//    BOC-3 agent and the authority grant date. What no feed carries — the insurance
//    renewal date, UCR, CSA percentiles and driver dates — stays in `partial`, and the
//    report says plainly what to confirm.

import { fetchMotusFilings, applyMotus, motusOnlyRecord } from './motus.js';
import { fetchSms, applySms, emptySms } from './sms.js';

const QC_ENDPOINT = 'https://mobile.fmcsa.dot.gov/qc/services/carriers';
const CENSUS_ENDPOINT = 'https://data.transportation.gov/resource/az4n-8mr2.json';
const SAFER_ENDPOINT = 'https://safer.fmcsa.dot.gov/query.asp';
const USER_AGENT = 'Rigdue/1.0 (+https://github.com/hossam8200/rigdue)';

const SAFETY_RATINGS = { S: 'Satisfactory', C: 'Conditional', U: 'Unsatisfactory' };

// Fields no public FMCSA source carries. Shown to the client as "confirm this".
export const LIVE_GAPS = [
  'insurance renewal date (the filing is published, the expiry is not)',
  'UCR registration year',
  'CSA BASIC percentiles (FMCSA publishes the measures and alerts, not the rank)',
  'driver qualification dates',
];

function isoDate(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length !== 8) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

// SAFER prints dates as MM/DD/YYYY.
function isoFromSlash(value) {
  const m = String(value ?? '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

function num(value) {
  const cleaned = String(value ?? '').replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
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
    entity_type: null,
    mc_number: null,
    out_of_service_date: null,
    safety: null,
    partial: LIVE_GAPS,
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
    entity_type: null,
    mc_number: null,
    out_of_service_date: null,
    safety: null,
    partial: LIVE_GAPS,
  };
}

// ---------------------------------------------------------------------------
// SAFER snapshot parsing. The page is server-rendered HTML tables, so it is
// reduced to text lines and read by label. No scripts, no captcha.
// ---------------------------------------------------------------------------

const SAFER_LABELS = new Set([
  'Entity Type:',
  'New Entrant Status:',
  'USDOT Status:',
  'Out of Service Date:',
  'USDOT Number:',
  'State Carrier ID Number:',
  'MCS-150 Form Date:',
  'MCS-150 Mileage (Year):',
  'Operating Authority Status:',
  'AUTHORIZED FOR:',
  'MC/MX/FF Number(s):',
  'Legal Name:',
  'DBA Name:',
  'Physical Address:',
  'Phone:',
  'Mailing Address:',
  'DUNS Number:',
  'Power Units:',
  'Non-CMV Units:',
  'Drivers:',
  'Total Inspections:',
  'Total IEP Inspections:',
]);

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

function htmlToLines(html) {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(td|tr|div|p|th|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(stripped)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line && line !== '-->' && line !== '|' && line !== 'SAFER Layout');
}

function labelValue(lines, label, from = 0) {
  const start = lines.indexOf(label, from);
  if (start < 0) return null;
  for (let i = start + 1; i < Math.min(start + 5, lines.length); i += 1) {
    const value = lines[i];
    if (SAFER_LABELS.has(value)) return null;
    return value;
  }
  return null;
}

function authorityList(lines) {
  const start = lines.indexOf('AUTHORIZED FOR:');
  if (start < 0) return null;
  const out = [];
  for (let i = start + 1; i < Math.min(start + 8, lines.length); i += 1) {
    const value = lines[i];
    if (!value || SAFER_LABELS.has(value) || /^For Licensing/i.test(value) || value === 'click here.') break;
    out.push(value);
  }
  return out.length ? out.join('; ') : null;
}

function rowNumbers(lines, label, from, count) {
  const start = lines.indexOf(label, from);
  if (start < 0) return null;
  const values = [];
  for (let i = start + 1; i < lines.length && values.length < count; i += 1) {
    const n = num(lines[i]);
    if (n === null) break;
    values.push(n);
  }
  return values.length === count ? values : null;
}

export function parseSaferSnapshot(html) {
  const lines = htmlToLines(html);
  const start = lines.indexOf('USDOT INFORMATION');
  if (start < 0) return null;

  const usdotStatus = String(labelValue(lines, 'USDOT Status:', start) || '').toUpperCase();
  const operating = String(labelValue(lines, 'Operating Authority Status:', start) || '').toUpperCase();
  const authorized = authorityList(lines);
  const outOfServiceRaw = labelValue(lines, 'Out of Service Date:', start);

  let authorityStatus = 'unknown';
  if (operating.includes('OUT-OF-SERVICE') || usdotStatus === 'OUT-OF-SERVICE') authorityStatus = 'out_of_service';
  else if (operating.includes('NOT AUTHORIZED')) authorityStatus = 'inactive';
  else if (usdotStatus === 'ACTIVE' && authorized) authorityStatus = 'active';
  else if (usdotStatus === 'ACTIVE') authorityStatus = 'active';
  else if (usdotStatus === 'INACTIVE') authorityStatus = 'inactive';

  const inspectionStart = lines.indexOf('US Inspection results for 24 months prior to:', start);
  const inspections =
    inspectionStart < 0
      ? null
      : rowNumbers(lines, 'Inspections', inspectionStart, 4);
  const oos = inspectionStart < 0 ? null : rowNumbers(lines, 'Out of Service', inspectionStart, 4);
  const crashStart = lines.indexOf('Crashes:', inspectionStart < 0 ? start : inspectionStart);
  const crashes = crashStart < 0 ? null : rowNumbers(lines, 'Crashes', crashStart + 1, 4);
  const totalInspections = inspectionStart < 0 ? null : num(labelValue(lines, 'Total Inspections:', inspectionStart));
  const windowMatch = lines[inspectionStart + 1] ? String(lines[inspectionStart + 1]).match(/(\d{1,2}\/\d{1,2}\/\d{4})/) : null;

  const physical = [];
  for (let i = lines.indexOf('Physical Address:', start) + 1; i < lines.length && physical.length < 3; i += 1) {
    if (SAFER_LABELS.has(lines[i])) break;
    physical.push(lines[i]);
  }
  const stateMatch = physical.join(' ').match(/,\s*([A-Z]{2})\s+\d{5}/);

  return {
    entityType: labelValue(lines, 'Entity Type:', start),
    authorityStatus,
    authorityTypes: authorized,
    outOfServiceDate: outOfServiceRaw && outOfServiceRaw !== 'None' ? isoFromSlash(outOfServiceRaw) || outOfServiceRaw : null,
    mcNumber: labelValue(lines, 'MC/MX/FF Number(s):', start),
    legalName: labelValue(lines, 'Legal Name:', start),
    dbaName: labelValue(lines, 'DBA Name:', start),
    state: stateMatch ? stateMatch[1] : null,
    powerUnits: num(labelValue(lines, 'Power Units:', start)),
    drivers: num(labelValue(lines, 'Drivers:', start)),
    mcs150Date: isoFromSlash(labelValue(lines, 'MCS-150 Form Date:', start)),
    windowEnd: windowMatch ? isoFromSlash(windowMatch[1]) : null,
    safety: {
      inspectionsTotal: totalInspections ?? (inspections ? inspections.reduce((a, b) => a + b, 0) : null),
      vehicleInspections: inspections ? inspections[0] : null,
      driverInspections: inspections ? inspections[1] : null,
      hazmatInspections: inspections ? inspections[2] : null,
      vehicleOos: oos ? oos[0] : null,
      driverOos: oos ? oos[1] : null,
      hazmatOos: oos ? oos[2] : null,
      crashesFatal: crashes ? crashes[0] : null,
      crashesInjury: crashes ? crashes[1] : null,
      crashesTow: crashes ? crashes[2] : null,
      crashesTotal: crashes ? crashes[3] : null,
      windowEnd: windowMatch ? isoFromSlash(windowMatch[1]) : null,
    },
  };
}

function mergeSafer(carrier, safer) {
  if (!safer) return carrier;
  const merged = { ...carrier };
  merged.entity_type = safer.entityType || carrier.entity_type;
  merged.mc_number = safer.mcNumber || carrier.mc_number;
  merged.out_of_service_date = safer.outOfServiceDate || carrier.out_of_service_date;
  if (safer.authorityStatus && safer.authorityStatus !== 'unknown') merged.authority_status = safer.authorityStatus;
  if (safer.authorityTypes) merged.authority_types = safer.authorityTypes;
  if (!merged.legal_name || merged.legal_name === 'Unknown carrier') merged.legal_name = safer.legalName || merged.legal_name;
  if (!merged.dba_name) merged.dba_name = safer.dbaName || null;
  if (!merged.state) merged.state = safer.state || null;
  if (!merged.power_units && safer.powerUnits) merged.power_units = safer.powerUnits;
  if (!merged.mcs150_date) merged.mcs150_date = safer.mcs150Date || null;
  merged.safety = { ...safer.safety, driverCount: safer.drivers };
  merged.partial = LIVE_GAPS;
  return merged;
}

function saferOnlyRecord(safer) {
  if (!safer || !safer.legalName) return null;
  return {
    dot: safer.dot || '',
    legal_name: safer.legalName,
    dba_name: safer.dbaName || null,
    state: safer.state || null,
    authority_status: safer.authorityStatus || 'unknown',
    authority_types: safer.authorityTypes || null,
    authority_granted: null,
    power_units: safer.powerUnits || 0,
    mcs150_date: safer.mcs150Date || null,
    ucr_year: null,
    insurance_expiry: null,
    insurance_carrier: null,
    boc3_on_file: null,
    safety_rating: 'None',
    irp_year: null,
    random_pool_pct: null,
    entity_type: safer.entityType || null,
    mc_number: safer.mcNumber || null,
    out_of_service_date: safer.outOfServiceDate || null,
    safety: { ...safer.safety, driverCount: safer.drivers },
    partial: LIVE_GAPS,
  };
}

async function request(url, timeoutMs = 8000, accept = 'application/json') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Socrata throttles shared egress addresses, and a Worker shares its address with
    // every other tenant. One short retry clears most 429s without a key.
    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      response = await fetch(url, {
        headers: { accept, 'user-agent': USER_AGENT },
        signal: controller.signal,
      });
      if (response.status !== 429) break;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    if (!response.ok) {
      console.error('FMCSA lookup returned', response.status, 'for', url.split('?')[0]);
      return null;
    }
    return await response.text();
  } catch (error) {
    console.error('FMCSA lookup failed:', error && error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getJson(url) {
  const body = await request(url);
  if (!body) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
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

async function censusRow(dot) {
  const rows = await getJson(`${CENSUS_ENDPOINT}?$limit=1&dot_number=${encodeURIComponent(dot)}`);
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function saferSnapshot(dot) {
  const query = new URLSearchParams({
    searchtype: 'ANY',
    query_type: 'queryCarrierSnapshot',
    query_param: 'USDOT',
    query_string: String(dot),
  });
  const html = await request(`${SAFER_ENDPOINT}?${query.toString()}`, 12000, 'text/html');
  if (!html) return null;
  return parseSaferSnapshot(html);
}

async function fromPublicData(dot) {
  const [row, safer] = await Promise.all([censusRow(dot), saferSnapshot(dot)]);
  if (row) {
    return { carrier: mergeSafer(mapPublicCarrier(row), safer), drivers: [], basics: [], live: 'fmcsa-public' };
  }
  // A brand-new carrier can be in SAFER before the census file is rebuilt.
  const fallback = saferOnlyRecord(safer ? { ...safer, dot: String(dot) } : null);
  if (fallback) return { carrier: fallback, drivers: [], basics: [], live: 'safer' };
  return null;
}

// `safety: false` skips the SMS tables entirely. A first lookup used to wait for all four of
// them (7 seconds on a large carrier) before the report could paint, so the report is built
// from the registration feeds alone and /api/carrier/:dot/safety fills the safety tab in
// afterwards.
export async function fetchCarrierFromFmcsa(dot, env, { safety = true } = {}) {
  // MOTUS runs alongside the census/SAFER lookup rather than after it, so the whole record
  // still resolves in about one round trip.
  const motusPromise = fetchMotusFilings(dot);
  const smsPromise = safety ? fetchSms(dot) : null;
  // The census and SAFER lookups run at the same time as MOTUS and the SMS tables; awaiting
  // them in sequence added the whole SAFER round trip to every first lookup.
  const publicPromise = env && env.FMCSA_WEBKEY ? null : fromPublicData(dot);
  const viaQc = await fromQcMobile(dot, env);
  const [motus, sms, publicRecord] = await Promise.all([motusPromise, smsPromise, publicPromise]);

  const base = viaQc || publicRecord || (publicPromise ? null : await fromPublicData(dot));
  // A registration can reach MOTUS before the census file is rebuilt.
  const record = base || motusOnlyRecord(dot, motus);
  if (!record) return null;

  const merged = applyMotus(record, motus);
  if (!safety) return merged;
  // An unreachable SMS table is recorded as "no data" rather than blocking the report.
  return applySms(merged, sms || emptySms());
}

// Search the public census file by company name. A new carrier knows its name before it knows
// its USDOT number, and a name is what is printed on the side of the truck. Free, no key.
export async function searchCarriersByName(query) {
  const cleaned = String(query || '')
    .toUpperCase()
    .replace(/[^A-Z0-9 &.'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  if (cleaned.length < 3) return [];
  const where = `upper(legal_name) like '%${cleaned.replace(/'/g, "''")}%'`;
  const url =
    CENSUS_ENDPOINT +
    '?$select=dot_number,legal_name,dba_name,phy_state,power_units,status_code,docket1prefix' +
    '&$where=' +
    encodeURIComponent(where) +
    '&$order=power_units DESC&$limit=8';
  const rows = await getJson(url);
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row) => ({
      dot: String(row.dot_number || '').trim(),
      legalName: row.legal_name || row.dba_name || '',
      dbaName: row.dba_name || null,
      state: row.phy_state || null,
      powerUnits: Number(row.power_units ?? 0) || 0,
      authorityStatus: publicAuthorityStatus(row),
    }))
    .filter((row) => row.dot && row.legalName);
}
