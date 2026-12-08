import { getStore } from './store.js';
import { buildReport } from './rules.js';
import { fetchCarrierFromFmcsa } from './fmcsa.js';
import { fetchDieselPrice } from './fuel.js';
import { buildEquipment, lookupVin, VIN_RE } from './equipment.js';
import { fetchSms } from './sms.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

// Contact form destination. The address is a deployment setting, not a secret.
const CONTACT_TO = 'hossam.8200@gmail.com';
// Until a domain is verified in Resend, its shared sender may only deliver to the
// Resend account owner's own address — which is exactly this mailbox.
const CONTACT_FROM = 'Rigdue <onboarding@resend.dev>';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

// Records and driver dates are typed in by the carrier, so writing them needs the
// deployment's edit code. Reads stay public: the report is FMCSA data plus these records.
async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

// null means the write is allowed; otherwise the status and message to return.
async function editCodeProblem(request, env) {
  if (!env.EDIT_CODE) {
    return { status: 503, error: 'Editing is turned off on this deployment until an edit code is set.' };
  }
  const given = request.headers.get('x-rigdue-code') || '';
  const [a, b] = await Promise.all([sha256(given), sha256(env.EDIT_CODE)]);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  if (diff !== 0) return { status: 401, error: 'That edit code is not right.' };
  return null;
}

function denyWrite(problem) {
  return json({ error: problem.error, editCode: true }, problem.status);
}

async function readJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

// Look the carrier up from FMCSA the first time it is seen, then serve it from the store.
// A record stored before MOTUS was read has no filings, so it is refreshed once rather
// than shown without them; the hour guard keeps that refresh from repeating on every view
// for the carriers MOTUS genuinely has no record of.
const MOTUS_BACKFILL_MS = 60 * 60 * 1000;
// The SMS tables are a monthly snapshot, so a week is soon enough to look again.
const SMS_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
// The hour guard keeps a failing SMS lookup from being retried on every page view. A snapshot
// with no measures (the one query that timed out) is retried hourly rather than being shown
// as "no data" for a week.
const SMS_RETRY_MS = 60 * 60 * 1000;

function safetyAge(sms) {
  return sms && sms.checkedAt ? Date.now() - Date.parse(sms.checkedAt) : Infinity;
}

function safetyFresh(sms) {
  if (!sms) return false;
  return sms.totals === null ? safetyAge(sms) < SMS_RETRY_MS : safetyAge(sms) < SMS_REFRESH_MS;
}

// The registration record only: census, SAFER and MOTUS. The SMS tables are read by
// loadSafety, so a first lookup paints as soon as the quick feeds answer.
async function loadCarrier(store, dot, env) {
  const existing = await store.getCarrier(dot);
  if (existing) {
    const checkedAt = existing.carrier.checked_at ? Date.parse(existing.carrier.checked_at) : 0;
    const age = Date.now() - (Number.isFinite(checkedAt) ? checkedAt : 0);
    const missingFilings = !existing.carrier.motus && age > MOTUS_BACKFILL_MS;
    if (!missingFilings) return existing;
  }

  const record = await fetchCarrierFromFmcsa(dot, env, { safety: false });
  if (!record) return existing || null;
  // The safety snapshot has its own refresh route; saving the registration record must not
  // erase the one already stored.
  if (existing && existing.carrier.sms && !record.carrier.sms) record.carrier.sms = existing.carrier.sms;
  if (store.saveCarrier) {
    try {
      await store.saveCarrier(record);
    } catch (error) {
      console.error('Could not save carrier', dot, error && error.message);
      return existing || null;
    }
  }
  return (await store.getCarrier(dot)) || existing || null;
}

// The safety half of the report: the four FMCSA SMS tables, read once the page is already up.
// Returns the stored record unchanged when its snapshot is still fresh or when the lookup
// fails, so a Socrata outage never blanks a record that was read yesterday.
async function loadSafety(store, dot, env) {
  const existing = await store.getCarrier(dot);
  if (!existing) return null;
  if (safetyFresh(existing.carrier.sms)) return existing;

  const sms = await fetchSms(dot);
  if (!sms) return existing;
  if (store.saveSms) {
    try {
      await store.saveSms(dot, sms);
    } catch (error) {
      console.error('Could not save safety snapshot', dot, error && error.message);
      return existing;
    }
  }
  return (await store.getCarrier(dot)) || { ...existing, carrier: { ...existing.carrier, sms } };
}

function shapeReport(record) {
  const report = buildReport(record);
  report.dataSource = record.carrier.live || record.carrier.source || 'fmcsa-public';
  report.checkedAt = record.carrier.checked_at || new Date().toISOString();
  if (record.carrier.safety) report.safety = record.carrier.safety;
  // The page renders now and asks for /safety next; this tells it whether to. A genuinely
  // empty SMS record counts as answered, so it is not refetched on every page view.
  report.safetyPending = !safetyFresh(record.carrier.sms);
  return report;
}

// undefined means "not sent", null means "clear it"; an invalid value is rejected.
function isoDay(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
  const parsed = new Date(text + 'T00:00:00Z');
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) return undefined;
  return text;
}

function yearValue(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1990 || n > 2100) return undefined;
  return n;
}

function textValue(value, max = 120) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const text = String(value).trim().slice(0, max);
  return text || null;
}

const digitsOnly = (value) => String(value || '').replace(/\D/g, '');

async function handleProfile(request, env, dot) {
  if (request.method !== 'GET' && request.method !== 'PUT' && request.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  if (request.method !== 'GET') {
    const problem = await editCodeProblem(request, env);
    if (problem) return denyWrite(problem);
  }

  const store = await getStore(env);
  const record = await loadCarrier(store, dot, env);
  if (!record) return json({ error: 'No record found for USDOT ' + dot }, 404);
  if (request.method === 'GET') return json(shapeReport(record));

  const body = await readJson(request);
  if (!body) return json({ error: 'Send a JSON body with the fields to save.' }, 400);

  const fields = {};
  const invalid = [];

  for (const [key, column] of [
    ['insuranceExpiry', 'insurance_expiry'],
    ['authorityGranted', 'authority_granted'],
  ]) {
    if (!(key in body)) continue;
    const value = isoDay(body[key]);
    if (value === undefined) invalid.push(key);
    else fields[column] = value;
  }

  for (const [key, column] of [
    ['ucrYear', 'ucr_year'],
    ['irpYear', 'irp_year'],
  ]) {
    if (!(key in body)) continue;
    const value = yearValue(body[key]);
    if (value === undefined) invalid.push(key);
    else fields[column] = value;
  }

  const insuranceCarrier = textValue(body.insuranceCarrier);
  if (insuranceCarrier !== undefined) fields.insurance_carrier = insuranceCarrier;
  const boc3Agent = textValue(body.boc3Agent);
  if (boc3Agent !== undefined) fields.boc3_agent = boc3Agent;

  if ('boc3Filed' in body) {
    const value = body.boc3Filed;
    if (value === '' || value === null) fields.boc3_filed = null;
    else if (value === 'yes' || value === 'no') fields.boc3_filed = value;
    else invalid.push('boc3Filed');
  }

  if (invalid.length) {
    return json({ error: 'Check these fields: ' + invalid.join(', '), fields: invalid }, 400);
  }
  if (!Object.keys(fields).length) return json({ error: 'Nothing to save.' }, 400);

  await store.saveProfile(dot, fields);
  return json(shapeReport(await store.getCarrier(dot)));
}

const DRIVER_DATE_INPUTS = [
  ['cdlExpiry', 'cdl_expiry'],
  ['medCardExpiry', 'med_card_expiry'],
  ['mvrDate', 'mvr_date'],
  ['clearinghouseQueryDate', 'clearinghouse_query_date'],
];

async function handleDrivers(request, env, dot, driverId) {
  const store = await getStore(env);
  const record = await store.getCarrier(dot);
  if (!record) return json({ error: 'No record found for USDOT ' + dot }, 404);

  if (driverId) {
    if (request.method !== 'DELETE') return json({ error: 'Method not allowed' }, 405);
    const problem = await editCodeProblem(request, env);
    if (problem) return denyWrite(problem);
    await store.deleteDriver(dot, driverId);
    return json(shapeReport(await store.getCarrier(dot)));
  }

  if (request.method === 'GET') return json({ drivers: record.drivers });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const problem = await editCodeProblem(request, env);
  if (problem) return denyWrite(problem);

  const body = await readJson(request);
  if (!body) return json({ error: 'Send a JSON body with the driver fields.' }, 400);

  const name = textValue(body.name, 80);
  if (!name) return json({ error: 'A driver name is required.' }, 400);

  const fields = { name };
  const invalid = [];
  for (const [key, column] of DRIVER_DATE_INPUTS) {
    if (!(key in body)) continue;
    const value = isoDay(body[key]);
    if (value === undefined) invalid.push(key);
    else fields[column] = value;
  }
  if (invalid.length) return json({ error: 'Check these dates: ' + invalid.join(', '), fields: invalid }, 400);

  await store.addDriver(dot, fields);
  return json(shapeReport(await store.getCarrier(dot)));
}

async function sendContactEmail(env, entry) {
  if (!env.RESEND_API_KEY) return false;

  const lines = [
    'Rigdue contact form',
    '',
    'Name:  ' + entry.name,
    'Email: ' + entry.email,
    entry.dot ? 'USDOT: ' + entry.dot : 'USDOT: not given',
    'Received: ' + entry.created_at,
    '',
    'Message:',
    entry.message,
    '',
    'Reply to this email to answer the sender directly.',
  ];

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.RESEND_API_KEY,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: env.CONTACT_FROM || CONTACT_FROM,
      to: [env.CONTACT_TO || CONTACT_TO],
      reply_to: entry.email,
      subject: 'Rigdue contact form — ' + entry.name,
      text: lines.join('\n'),
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    console.error('Resend rejected the message:', response.status, detail.slice(0, 300));
    return false;
  }
  return true;
}

async function handleContact(request, env) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const body = await readJson(request);
  if (!body) return json({ error: 'Send a JSON body with the message.' }, 400);

  // Honeypot: a field no person sees or fills in. Bots get a success and nothing is stored.
  if (textValue(body.website)) return json({ ok: true, emailed: false });

  const name = textValue(body.name, 80);
  const email = textValue(body.email, 120);
  const message = textValue(body.message, 2000);
  const dot = digitsOnly(body.dot).slice(0, 10) || null;

  if (!name) return json({ error: 'Please add your name.' }, 400);
  if (!email || !EMAIL_RE.test(email)) return json({ error: 'Please add a valid email address.' }, 400);
  if (!message || message.length < 5) return json({ error: 'Please write a short message.' }, 400);

  const entry = { name, email, dot, message, created_at: new Date().toISOString(), delivered: false };

  try {
    entry.delivered = await sendContactEmail(env, entry);
  } catch (error) {
    console.error('Contact email failed:', error && error.message);
  }

  const store = await getStore(env);
  try {
    await store.saveMessage(entry);
  } catch (error) {
    console.error('Could not save contact message:', error && error.message);
  }

  if (!entry.delivered && !env.RESEND_API_KEY) {
    return json({ ok: true, emailed: false, note: 'Saved. Email delivery is not configured on this deployment yet.' });
  }
  return json({ ok: true, emailed: entry.delivered });
}

async function handleApi(request, env, url) {
  const path = url.pathname.replace(/\/+$/, '');

  if (path === '/api/health') {
    const store = await getStore(env);
    return json({
      ok: true,
      store: store.kind,
      fmcsa: true,
      fmcsaSource: env.FMCSA_WEBKEY ? 'qc-mobile' : 'fmcsa-public',
      safer: true,
      motus: true,
      sms: true,
      equipment: 'nhtsa',
      fuel: 'eia',
    });
  }

  // Weekly U.S. diesel price, used by the cost-per-mile panel. Cached in the isolate.
  if (path === '/api/fuel' && request.method === 'GET') {
    const diesel = await fetchDieselPrice(env);
    return json({ diesel });
  }

  if (path === '/api/contact') return handleContact(request, env);

  if (path === '/api/carriers' && request.method === 'GET') {
    const store = await getStore(env);
    const carriers = await store.listCarriers();
    return json({ carriers });
  }

  // Equipment and open recalls for the trucks FMCSA has seen at a scale. Read-only, no key.
  const equipmentMatch = path.match(/^\/api\/equipment\/([^/]+)$/);
  if (equipmentMatch && request.method === 'GET') {
    const dot = digitsOnly(decodeURIComponent(equipmentMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    const store = await getStore(env);
    let record = await store.getCarrier(dot);
    // The truck list is built from VINs in the safety snapshot. Opening this tab before the
    // report has finished reading it would otherwise show no trucks at all, so read it here.
    if (record && !record.carrier.sms) record = (await loadSafety(store, dot, env)) || record;
    const vins = record && record.carrier && record.carrier.sms ? record.carrier.sms.vins : [];
    return json(await buildEquipment(vins));
  }

  // One VIN the carrier types in: decode it and list its open recalls.
  if (path === '/api/vin' && request.method === 'GET') {
    const vin = String(url.searchParams.get('vin') || '').trim().toUpperCase();
    if (!VIN_RE.test(vin)) return json({ error: 'A VIN is 17 characters and never contains I, O or Q.' }, 400);
    return json(await lookupVin(vin));
  }

  const reportMatch = path.match(/^\/api\/report\/([^/]+)$/);
  if (reportMatch && request.method === 'GET') {
    const dot = digitsOnly(decodeURIComponent(reportMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);

    const store = await getStore(env);
    const record = await loadCarrier(store, dot, env);

    if (!record) {
      return json(
        {
          error: 'No record found for USDOT ' + dot,
          hint: 'That number is not in the FMCSA public census feed or the SAFER snapshot. Check the USDOT number (digits only, no MC prefix).',
        },
        404,
      );
    }

    return json(shapeReport(record));
  }

  // The safety tab fills in behind the report: four SMS tables take about seven seconds on
  // a large carrier, and the score, calendar and records do not need them.
  const safetyMatch = path.match(/^\/api\/carrier\/([^/]+)\/safety$/);
  if (safetyMatch && request.method === 'GET') {
    const dot = digitsOnly(decodeURIComponent(safetyMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    const store = await getStore(env);
    const record = await loadSafety(store, dot, env);
    if (!record) return json({ error: 'No record found for USDOT ' + dot }, 404);
    const report = shapeReport(record);
    // The client shows "could not read it just now" rather than leaving the tab spinning.
    if (!record.carrier.sms) report.safetyError = true;
    return json(report);
  }

  const profileMatch = path.match(/^\/api\/carrier\/([^/]+)\/profile$/);
  if (profileMatch) {
    const dot = digitsOnly(decodeURIComponent(profileMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    return handleProfile(request, env, dot);
  }

  const driversMatch = path.match(/^\/api\/carrier\/([^/]+)\/drivers$/);
  if (driversMatch) {
    const dot = digitsOnly(decodeURIComponent(driversMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    return handleDrivers(request, env, dot, null);
  }

  const driverMatch = path.match(/^\/api\/carrier\/([^/]+)\/drivers\/(\d+)$/);
  if (driverMatch) {
    const dot = digitsOnly(decodeURIComponent(driverMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    return handleDrivers(request, env, dot, driverMatch[2]);
  }

  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (error) {
        console.error('API error:', error && error.stack);
        return json({ error: 'Unexpected server error' }, 500);
      }
    }

    const asset = await env.ASSETS.fetch(request);
    if (asset.status === 404 && request.method === 'GET') {
      const fallback = await env.ASSETS.fetch(new Request(new URL('/', url.origin), request));
      if (fallback.status === 200) return fallback;
    }
    return asset;
  },
};
