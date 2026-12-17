import { getStore } from './store.js';
import { REVIEWED, RULE_CHANGES, RULE_REVIEWS, applyDone, buildReport } from './rules.js';
import { buildBinder, buildBrokerPage, buildCalendar, buildDigest, buildDriverPage, buildReminder } from './calendar.js';
import { fetchCarrierFromFmcsa, searchCarriersByName } from './fmcsa.js';
import { fetchDieselPrice } from './fuel.js';
import { buildEquipment, lookupVin, VIN_RE } from './equipment.js';
import { fetchSms } from './sms.js';
import { FEATURE_META } from './features-meta.js';
import {
  SESSION_COOKIE,
  SESSION_DAYS,
  clearSessionCookie,
  hashPassword,
  newSessionToken,
  parseCookies,
  sessionCookie,
  tokenHash,
  verifyPassword,
} from './auth.js';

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

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });
}

// Headers on every response. The content policy keeps a stolen file from running script in the
// site's name, and it allows the one thing the pages need: stylesheets from this origin.
const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'geolocation=(), microphone=(), camera=()',
};

function harden(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) if (!headers.has(name)) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// A cookie-authenticated write must come from this site. Browsers send Origin on every POST, so a
// missing header is a script or curl, not a page on another domain.
function crossOrigin(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return false;
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const target = new URL(request.url);
  let host = target.host;
  // A local dev proxy rewrites Host, so the public host it forwards is the one the page used.
  // Only a loopback or private address can be behind that proxy; a real request is judged on
  // its own Host header.
  const forwarded = request.headers.get('x-forwarded-host');
  if (forwarded && /^(localhost$|127\.|10\.|192\.168\.|::1$)/.test(target.hostname)) host = forwarded;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

// A response that also starts or ends a session.
function jsonWithCookie(data, cookie, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, 'set-cookie': cookie },
  });
}

const isSecure = (request) => new URL(request.url).protocol === 'https:';

// The signed-in account for this request, or null. Reads the cookie, hashes the token and
// looks the session up, so an expired or stale token is simply anonymous.
async function currentUser(request, store) {
  const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return null;
  try {
    return await store.getSessionUser(await tokenHash(token));
  } catch (error) {
    console.error('Could not read the session:', error && error.message);
    return null;
  }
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

// A write needs either the deployment's edit code or a signed-in account that has looked this
// carrier up. That lets a registered carrier keep its own dates while an anonymous visitor
// still cannot change a record without the shared code.
async function writeProblem(request, env, dot, store) {
  const given = request.headers.get('x-rigdue-code') || '';
  if (env.EDIT_CODE && given) {
    const problem = await editCodeProblem(request, env);
    if (!problem) return null;
  }

  const user = await currentUser(request, store);
  if (user) {
    const link = await store.getCarrierLink(user.id, dot);
    if (link) {
      return link.role === 'viewer'
        ? { status: 403, error: 'Your account can read this carrier but not change it.' }
        : null;
    }
  }

  if (!env.EDIT_CODE && !user) {
    return {
      status: 503,
      error: 'Sign in and check this carrier first, or set an edit code on this deployment.',
    };
  }
  if (!env.EDIT_CODE) {
    return { status: 403, error: 'Check this carrier while signed in, then you can save its dates.' };
  }
  return { status: 401, error: 'That edit code is not right.' };
}

// Ten wrong passwords in ten minutes from one address and the address waits, per email.
const THROTTLE_WINDOW_MS = 10 * 60 * 1000;
const THROTTLE_MAX = 10;
const attempts = new Map();

const throttleKey = (request, email) =>
  (request.headers.get('cf-connecting-ip') || 'local') + '|' + String(email || '');

function attemptBlocked(key) {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > THROTTLE_WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= THROTTLE_MAX;
}

function noteAttempt(key) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || now - entry.first > THROTTLE_WINDOW_MS) attempts.set(key, { first: now, count: 1 });
  else entry.count += 1;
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

// A report shaped for one account: the gaps that account has already ticked off are removed and
// the score is recomputed from what is left. With `track`, the report also says what moved since
// the same account last looked, and that snapshot is replaced. Cron jobs pass track=false, or a
// reminder email would reset the "since last visit" baseline every morning.
async function reportFor(store, record, user, track = true) {
  const done = user ? await store.listDone(user.id, record.carrier.dot) : [];
  const report = shapeReport(record, done);
  // Items parked on somebody else stay in the list and in the score. Only the note changes.
  if (user && store.listWaits) {
    try {
      const waits = await store.listWaits(user.id, record.carrier.dot);
      if (waits.length) {
        const byKey = new Map(waits.map((wait) => [wait.key, wait]));
        for (const gap of report.gaps) if (byKey.has(gap.key)) gap.wait = byKey.get(gap.key);
        report.waits = waits;
      }
    } catch (error) {
      console.error('Could not read parked items:', error && error.message);
    }
  }
  if (user && track && store.getVisit) {
    try {
      const visit = await store.getVisit(user.id, record.carrier.dot);
      if (visit) report.sinceLastVisit = diffVisit(visit, report);
      await store.saveVisit(user.id, record.carrier.dot, {
        score: report.score,
        gaps: report.gaps.map((gap) => gap.key),
      });
    } catch (error) {
      console.error('Could not read the last visit:', error && error.message);
    }
  }
  return report;
}

// The difference between the snapshot from the last visit and the report on screen now.
function diffVisit(visit, report) {
  let before = [];
  try {
    before = JSON.parse(visit.gaps || '[]');
  } catch {
    before = [];
  }
  const previous = new Set(Array.isArray(before) ? before : []);
  const current = new Set(report.gaps.map((gap) => gap.key));
  return {
    at: visit.seenAt,
    scoreDelta: report.score - (visit.score ?? report.score),
    added: report.gaps.filter((gap) => !previous.has(gap.key)).map((gap) => ({ key: gap.key, title: gap.title })).slice(0, 10),
    closed: [...previous].filter((key) => !current.has(key)).slice(0, 10),
  };
}

async function dashboardFor(store, user) {
  const links = await store.listUserCarriers(user.id);
  const rows = [];
  for (const link of links.slice(0, 40)) {
    const record = await store.getCarrier(link.dot);
    if (!record) continue;
    const report = await reportFor(store, record, user);
    rows.push({
      dot: report.dot,
      legalName: report.carrier.legalName,
      score: report.score,
      grade: report.grade,
      gradeLabel: report.gradeLabel,
      counts: report.counts,
      role: link.role || 'editor',
      next: report.calendar && report.calendar.length ? report.calendar[0] : null,
      doneCount: report.doneCount || 0,
    });
  }
  rows.sort((a, b) => a.score - b.score);
  return rows;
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

function shapeReport(record, doneKeys) {
  const report = applyDone(buildReport(record), doneKeys);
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

  const store = await getStore(env);
  if (request.method !== 'GET') {
    const problem = await writeProblem(request, env, dot, store);
    if (problem) return denyWrite(problem);
  }

  const record = await loadCarrier(store, dot, env);
  if (!record) return json({ error: 'No record found for USDOT ' + dot }, 404);
  if (request.method === 'GET') return json(await reportFor(store, record, await currentUser(request, store)));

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

  const before = record.profile || {};
  await store.saveProfile(dot, fields);

  // A change log, so a shared account can see who moved which date.
  const actor = await currentUser(request, store);
  for (const [field, value] of Object.entries(fields)) {
    const oldValue = before[field] ?? null;
    if (String(oldValue ?? '') === String(value ?? '')) continue;
    await store.saveChange({ userId: actor ? actor.id : null, dot, field, oldValue, newValue: value });
  }

  // A save is not a "visit": the change it made should show up on the next page load.
  return json(await reportFor(store, await store.getCarrier(dot), actor, false));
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
    const problem = await writeProblem(request, env, dot, store);
    if (problem) return denyWrite(problem);
    await store.deleteDriver(dot, driverId);
    await store.saveChange({ userId: null, dot, field: 'driver_removed', oldValue: String(driverId), newValue: null });
    return json(await reportFor(store, await store.getCarrier(dot), await currentUser(request, store)));
  }

  if (request.method === 'GET') return json({ drivers: record.drivers });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const problem = await writeProblem(request, env, dot, store);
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
  await store.saveChange({ userId: null, dot, field: 'driver_added', oldValue: null, newValue: fields.name });
  return json(await reportFor(store, await store.getCarrier(dot), await currentUser(request, store)));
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

async function sendEmail(env, { to, subject, text, replyTo }) {
  if (!env.RESEND_API_KEY) return false;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.CONTACT_FROM || CONTACT_FROM,
        to: [to],
        ...(replyTo ? { reply_to: replyTo } : {}),
        subject,
        text,
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error('Resend rejected an email:', response.status, detail.slice(0, 300));
      return false;
    }
    return true;
  } catch (error) {
    console.error('Email failed:', error && error.message);
    return false;
  }
}

// A one-use link for verifying an address or resetting a password. When mail is not configured
// the link goes to the Worker log only — never back to the browser, or anyone could ask for a
// reset link for somebody else's account.
async function sendLink(env, store, user, kind, origin) {
  const token = newSessionToken();
  await store.createEmailToken(
    await tokenHash(token),
    user.id,
    kind,
    new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  );
  const link = `${origin}/#${kind}=${token}`;
  const subject = kind === 'reset' ? 'Reset your Rigdue password' : 'Confirm your Rigdue email';
  const text =
    `Open this link to ${kind === 'reset' ? 'choose a new password' : 'confirm your email address'}:\n\n` +
    `${link}\n\nThe link works once and expires in one hour. If you did not ask for it, ignore this email.`;
  const sent = await sendEmail(env, { to: user.email, subject, text });
  if (!sent) console.log(`Rigdue ${kind} link for ${user.email}: ${link}`);
  return sent;
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function csvReport(report) {
  const rows = [['severity', 'area', 'title', 'detail', 'due_date', 'source', 'action']];
  for (const gap of report.gaps) {
    rows.push([gap.severity, gap.area, gap.title, gap.detail, gap.dueDate || '', gap.source, gap.action || '']);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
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

// A tester writes back from one check on the report, or from the box at the bottom of the
// binder. Both paths land in the same table so there is one place to read them. The binder
// posts a plain form, so it needs no script on a page that is also printed.
async function readFeedbackBody(request) {
  const type = request.headers.get('content-type') || '';
  if (!/form-urlencoded|multipart\/form-data/.test(type)) {
    return { body: await readJson(request), form: false };
  }
  try {
    const data = await request.formData();
    const body = {};
    for (const [key, value] of data.entries()) if (typeof value === 'string') body[key] = value;
    return { body, form: true };
  } catch {
    return { body: null, form: true };
  }
}

// Only a path on this site, so a filled-in hidden field cannot send someone elsewhere.
function sameSitePath(value, fallback) {
  const path = String(value || '');
  if (!path.startsWith('/') || path.startsWith('//')) return fallback;
  return path;
}

async function sendFeedbackEmail(env, entry) {
  const lines = [
    'Rigdue tester feedback',
    '',
    'Page:   ' + entry.page,
    entry.dot ? 'USDOT: ' + entry.dot : 'USDOT: not given',
    entry.item_title ? 'Check: ' + entry.item_title : 'Check: whole binder',
    entry.item_key ? 'Key:   ' + entry.item_key : '',
    'Sent:   ' + entry.created_at,
    entry.email ? 'Reply to: ' + entry.email : 'Reply to: not given',
    '',
    entry.note,
  ].filter((line) => line !== '');

  return sendEmail(env, {
    to: env.CONTACT_TO || CONTACT_TO,
    subject: 'Rigdue feedback — ' + (entry.page === 'binder' ? 'audit binder' : entry.item_title || 'a check'),
    text: lines.join('\n'),
    replyTo: entry.email || undefined,
  });
}

async function handleFeedback(request, env) {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const { body, form } = await readFeedbackBody(request);
  const back = form ? sameSitePath(body && body.redirect, '/') : null;
  const stop = (problem) =>
    form
      ? new Response(null, { status: 303, headers: { location: back + (back.includes('?') ? '&' : '?') + 'feedback=' + problem } })
      : json({ error: problem }, 400);

  if (!body) return stop('Send a short note.');

  // A field no person sees or fills in. Bots get a success and nothing is stored.
  if (textValue(body.website)) {
    return form ? new Response(null, { status: 303, headers: { location: back + (back.includes('?') ? '&' : '?') + 'feedback=1' } }) : json({ ok: true });
  }

  const note = textValue(body.note, 2000);
  if (!note || note.length < 3) return stop('Write a few words about what is wrong.');

  const rawEmail = textValue(body.email, 120);
  if (rawEmail && !EMAIL_RE.test(rawEmail)) return stop('That email address does not look right.');

  const store = await getStore(env);
  const user = await currentUser(request, store);
  const entry = {
    created_at: new Date().toISOString(),
    page: textValue(body.page, 20) === 'binder' ? 'binder' : 'report',
    dot: digitsOnly(body.dot).slice(0, 10) || null,
    item_key: textValue(body.itemKey, 80),
    item_title: textValue(body.itemTitle, 200),
    note,
    email: rawEmail,
    user_id: user ? user.id : null,
    user_agent: textValue(request.headers.get('user-agent'), 200),
  };

  try {
    await store.saveFeedback(entry);
  } catch (error) {
    console.error('Could not save feedback:', error && error.message);
    return stop('Could not save that. Please try again.');
  }

  // The note is already safe in the database, so a mail failure never loses it.
  if (env.RESEND_API_KEY) {
    try {
      await sendFeedbackEmail(env, entry);
    } catch (error) {
      console.error('Feedback email failed:', error && error.message);
    }
  }

  if (form) {
    return new Response(null, {
      status: 303,
      headers: { location: back + (back.includes('?') ? '&' : '?') + 'feedback=1' },
    });
  }
  return json({ ok: true, saved: true });
}

async function handleAuth(request, env, path) {
  const store = await getStore(env);

  if (path === '/api/auth/me') {
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
    const user = await currentUser(request, store);
    if (!user) return json({ user: null });
    const full = await store.getUserByEmail(user.email);
    const token = await store.getCalendarToken(user.id);
    return json({
      user: {
        email: user.email,
        createdAt: user.createdAt,
        verified: Boolean(full && full.verified),
        digest: !full || full.digest !== false,
      },
      carriers: await store.listUserCarriers(user.id),
      calendar: token ? `${new URL(request.url).origin}/api/calendar/${token}.ics` : null,
      mail: Boolean(env.RESEND_API_KEY),
    });
  }

  if (path === '/api/auth/forgot') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const body = await readJson(request);
    const email = String((body && body.email) || '').trim().toLowerCase().slice(0, 120);
    const key = throttleKey(request, 'forgot|' + email);
    if (attemptBlocked(key)) return json({ ok: true });
    noteAttempt(key);
    const found = EMAIL_RE.test(email) ? await store.getUserByEmail(email) : null;
    if (found) await sendLink(env, store, found, 'reset', new URL(request.url).origin);
    return json({ ok: true, emailed: Boolean(env.RESEND_API_KEY) });
  }

  // Sign in without a password: a one-use link to the address on the account. It is only sent
  // to an address that already has an account, and the answer is the same either way.
  if (path === '/api/auth/link') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const body = await readJson(request);
    const email = String((body && body.email) || '').trim().toLowerCase().slice(0, 120);
    const key = throttleKey(request, 'link|' + email);
    if (attemptBlocked(key)) return json({ ok: true, emailed: Boolean(env.RESEND_API_KEY) });
    noteAttempt(key);
    const found = EMAIL_RE.test(email) ? await store.getUserByEmail(email) : null;
    if (found) {
      const token = newSessionToken();
      await store.createEmailToken(
        await tokenHash(token),
        found.id,
        'login',
        new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      );
      const link = `${new URL(request.url).origin}/#login=${token}`;
      const sent = await sendEmail(env, {
        to: found.email,
        subject: 'Your Rigdue sign-in link',
        text: `Open this link to sign in to Rigdue:\n\n${link}\n\nIt works once and expires in 15 minutes. If you did not ask for it, ignore this email.`,
      });
      if (!sent) console.log(`Rigdue sign-in link for ${found.email}: ${link}`);
    }
    return json({ ok: true, emailed: Boolean(env.RESEND_API_KEY) });
  }

  if (path === '/api/auth/login-link') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const body = await readJson(request);
    const token = String((body && body.token) || '').trim();
    const userId = token ? await store.consumeEmailToken(await tokenHash(token), 'login') : null;
    if (!userId) return json({ error: 'That link is used up or expired. Ask for a new one.' }, 400);
    const user = await store.getUserById(userId);
    if (!user) return json({ error: 'That account is gone.' }, 400);
    const session = newSessionToken();
    await store.createSession(
      await tokenHash(session),
      user.id,
      new Date(Date.now() + SESSION_DAYS * 86400000).toISOString(),
    );
    return jsonWithCookie({ user: { email: user.email, createdAt: user.createdAt } }, sessionCookie(session, { secure: isSecure(request) }));
  }

  if (path === '/api/auth/verify' || path === '/api/auth/verify/send' || path === '/api/auth/reset') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const body = await readJson(request);

    if (path === '/api/auth/verify/send') {
      const user = await currentUser(request, store);
      if (!user) return json({ error: 'Sign in first.' }, 401);
      const sent = await sendLink(env, store, user, 'verify', new URL(request.url).origin);
      return json({ ok: true, emailed: sent });
    }

    if (path === '/api/auth/verify') {
      const token = String((body && body.token) || '').trim();
      const userId = token ? await store.consumeEmailToken(await tokenHash(token), 'verify') : null;
      if (!userId) return json({ error: 'That link is used up or expired. Sign in and send a new one.' }, 400);
      await store.markVerified(userId);
      return json({ ok: true });
    }

    const token = String((body && body.token) || '').trim();
    const password = String((body && body.password) || '');
    if (password.length < 8) return json({ error: 'Use a password of at least 8 characters.' }, 400);
    const userId = token ? await store.consumeEmailToken(await tokenHash(token), 'reset') : null;
    if (!userId) return json({ error: 'That link is used up or expired. Ask for a new one.' }, 400);
    await store.updatePassword(userId, await hashPassword(password));
    // A reset signs every device out, which is the point of it.
    await store.deleteSessions(userId);
    return json({ ok: true });
  }

  if (path === '/api/auth/logout') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
    if (token) await store.deleteSession(await tokenHash(token));
    return jsonWithCookie({ ok: true }, clearSessionCookie(isSecure(request)));
  }

  if (path !== '/api/auth/register' && path !== '/api/auth/login') {
    return json({ error: 'Not found' }, 404);
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const body = await readJson(request);
  if (!body) return json({ error: 'Send a JSON body with email and password.' }, 400);

  const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
  const password = String(body.password || '');
  if (!EMAIL_RE.test(email)) return json({ error: 'Enter a valid email address.' }, 400);
  if (!password) return json({ error: 'Enter a password.' }, 400);

  const key = throttleKey(request, email);
  if (attemptBlocked(key)) {
    return json({ error: 'Too many attempts from this address. Try again in ten minutes.' }, 429);
  }

  let user = null;
  if (path === '/api/auth/register') {
    if (password.length < 8) return json({ error: 'Use a password of at least 8 characters.' }, 400);
    if (password.length > 200) return json({ error: 'That password is too long.' }, 400);
    noteAttempt(key);
    user = await store.createUser({ email, passwordHash: await hashPassword(password) });
    if (!user) return json({ error: 'An account with that email already exists. Sign in instead.' }, 409);
  } else {
    noteAttempt(key);
    const found = await store.getUserByEmail(email);
    if (found) {
      if (await verifyPassword(password, found.passwordHash)) user = found;
    } else {
      // Hash anyway, so a missing address costs the same time as a wrong password.
      await hashPassword(password);
    }
    if (!user) return json({ error: 'That email and password do not match an account.' }, 401);
  }

  const token = newSessionToken();
  await store.createSession(
    await tokenHash(token),
    user.id,
    new Date(Date.now() + SESSION_DAYS * 86400000).toISOString(),
  );
  return jsonWithCookie(
    { user: { email: user.email, createdAt: user.createdAt } },
    sessionCookie(token, { secure: isSecure(request) }),
    path === '/api/auth/register' ? 201 : 200,
  );
}

async function handleApi(request, env, url) {
  const path = url.pathname.replace(/\/+$/, '');

  if (crossOrigin(request)) return json({ error: 'That request came from another site.' }, 403);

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
      email: Boolean(env.RESEND_API_KEY),
    });
  }

  // Weekly U.S. diesel price, used by the cost-per-mile panel. Cached in the isolate.
  if (path === '/api/fuel' && request.method === 'GET') {
    const diesel = await fetchDieselPrice(env);
    return json({ diesel });
  }

  if (path === '/api/contact') return handleContact(request, env);

  // What a tester sends back: one check on the report, or the box on the binder.
  if (path === '/api/feedback') return handleFeedback(request, env);

  if (path.startsWith('/api/auth/')) return handleAuth(request, env, path);

  // The rule set and its review date. Public on purpose: a carrier should be able to see what
  // each check rests on without an account.
  if (path === '/api/rules' && request.method === 'GET') {
    return json({ reviewed: REVIEWED, rules: RULE_REVIEWS, changes: RULE_CHANGES });
  }

  // A company name in, the matching USDOT numbers out, from the free public census file.
  if (path === '/api/search' && request.method === 'GET') {
    const name = String(url.searchParams.get('name') || '').trim();
    if (name.length < 3) return json({ error: 'Type at least three letters of the company name.' }, 400);
    return json({ query: name, results: await searchCarriersByName(name) });
  }

  if (path === '/api/account/password' || path === '/api/account/sessions' || path === '/api/account/export.json') {
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in first.' }, 401);

    if (path === '/api/account/password') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const body = await readJson(request);
      const current = String((body && body.current) || '');
      const next = String((body && body.next) || '');
      if (next.length < 8) return json({ error: 'Use a password of at least 8 characters.' }, 400);
      if (next.length > 200) return json({ error: 'That password is too long.' }, 400);
      const full = await store.getUserByEmail(user.email);
      if (!full || !(await verifyPassword(current, full.passwordHash))) {
        return json({ error: 'That current password is not right.' }, 401);
      }
      await store.updatePassword(user.id, await hashPassword(next));
      // The device making the change stays signed in; every other device is signed out.
      const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
      if (token) await store.deleteOtherSessions(user.id, await tokenHash(token));
      await store.saveChange({ userId: user.id, dot: 'account', field: 'password_changed', oldValue: null, newValue: null });
      return json({ ok: true });
    }

    if (path === '/api/account/sessions') {
      const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
      if (request.method === 'POST') {
        const removed = token ? await store.deleteOtherSessions(user.id, await tokenHash(token)) : 0;
        return json({ ok: true, removed });
      }
      return json({ sessions: await store.listSessions(user.id) });
    }

    // Everything this account holds, in one file: carriers, entered dates, drivers and the file
    // names. It is the carrier's data, so it has to be able to leave.
    const carriers = [];
    for (const link of await store.listUserCarriers(user.id)) {
      const record = await store.getCarrier(link.dot);
      if (!record) continue;
      carriers.push({
        dot: link.dot,
        role: link.role || 'editor',
        profile: record.profile,
        drivers: record.drivers,
        report: shapeReport(record, await store.listDone(user.id, link.dot)),
        documents: await store.listDocuments(user.id, link.dot),
      });
    }
    return new Response(
      JSON.stringify({ account: user.email, exportedAt: new Date().toISOString(), carriers }, null, 2),
      {
        headers: {
          ...JSON_HEADERS,
          'content-disposition': `attachment; filename="rigdue-account-${new Date().toISOString().slice(0, 10)}.json"`,
        },
      },
    );
  }

  // Everything a signed-in account owns or reads: dashboard, calendar, exports, ticks, team.
  if (path === '/api/dashboard' || path === '/api/team' || path === '/api/team/invite' || path === '/api/team/accept' || path === '/api/team/remove' || path === '/api/account/calendar' || path === '/api/account/digest' || path === '/api/account/changes' || path === '/api/account/share' || path === '/api/account/test-email' || path === '/api/digest/preview') {
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in first.' }, 401);
    const origin = new URL(request.url).origin;

    if (path === '/api/dashboard') return json({ carriers: await dashboardFor(store, user) });

    if (path === '/api/account/changes') return json({ changes: await store.listChanges(user.id, 25) });

    if (path === '/api/account/calendar') {
      let token = await store.getCalendarToken(user.id);
      if (!token || (request.method === 'POST' && (await readJson(request))?.rotate)) {
        token = newSessionToken();
        await store.setCalendarToken(user.id, token);
      }
      return json({ url: `${origin}/api/calendar/${token}.ics` });
    }

    if (path === '/api/account/digest') {
      const body = await readJson(request);
      await store.setDigest(user.id, Boolean(body && body.on));
      return json({ ok: true });
    }

    if (path === '/api/account/test-email') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const sent = await sendEmail(env, {
        to: user.email,
        subject: 'Rigdue test email',
        text: 'This is a test from your Rigdue account. If you can read this, reminders and reset links also reach you.',
      });
      return json({ ok: true, sent, configured: Boolean(env.RESEND_API_KEY) });
    }

    // A read-only page for a broker or insurer, published per carrier by its owner.
    if (path === '/api/account/share') {
      if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const body = request.method === 'POST' ? await readJson(request) : null;
      const dot = digitsOnly((body && body.dot) || url.searchParams.get('dot'));
      if (!dot) return json({ error: 'Say which carrier.' }, 400);
      const owner = await store.getCarrierOwner(dot);
      if (!owner || owner.userId !== user.id) {
        return json({ error: 'Only the account that owns this carrier can publish a link for it.' }, 403);
      }
      let token = owner.token;
      if (request.method === 'POST' && (body.rotate || !token)) {
        token = newSessionToken();
        await store.setShareToken(dot, user.id, token);
      }
      return json({ url: token ? `${origin}/b/${token}` : null });
    }

    if (path === '/api/digest/preview') {
      const links = await store.listUserCarriers(user.id);
      const entries = [];
      for (const link of links.slice(0, 20)) {
        const record = await store.getCarrier(link.dot);
        if (record) entries.push({ legalName: record.carrier.legal_name, report: await reportFor(store, record, user) });
      }
      return json(buildDigest(entries, origin));
    }

    if (path === '/api/team') {
      return json({ members: await store.listTeam(user.id), invites: await store.listInvites(user.id) });
    }

    if (path === '/api/team/invite') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const body = await readJson(request);
      const email = String((body && body.email) || '').trim().toLowerCase().slice(0, 120);
      const role = body && body.role === 'viewer' ? 'viewer' : 'editor';
      if (!EMAIL_RE.test(email)) return json({ error: 'Enter a valid email address.' }, 400);
      const token = newSessionToken();
      await store.createInvite({
        tokenHash: token,
        ownerId: user.id,
        email,
        role,
        expiresAt: new Date(Date.now() + 14 * 86400000).toISOString(),
      });
      const link = `${origin}/#invite=${token}`;
      const emailed = await sendEmail(env, {
        to: email,
        subject: 'You are invited to a Rigdue account',
        text: `${user.email} invited you to see their carriers on Rigdue.\n\nOpen this link and sign in or register with this address:\n\n${link}\n\nThe invitation lasts 14 days.`,
      });
      return json({ ok: true, emailed, link });
    }

    if (path === '/api/team/accept') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const body = await readJson(request);
      const invite = await store.getInvite(String((body && body.token) || ''));
      if (!invite) return json({ error: 'That invitation is not valid.' }, 400);
      if (invite.acceptedAt) return json({ error: 'That invitation was already used.' }, 400);
      if (Date.parse(invite.expiresAt) < Date.now()) return json({ error: 'That invitation has expired.' }, 400);
      if (invite.ownerId === user.id) return json({ error: 'That invitation is your own.' }, 400);
      const ownerLinks = await store.listUserCarriers(invite.ownerId);
      for (const link of ownerLinks) {
        await store.addUserCarrier(user.id, link.dot, { role: invite.role, sharedBy: invite.ownerId });
      }
      await store.acceptInvite(invite.id);
      return json({ ok: true, carriers: ownerLinks.length, role: invite.role });
    }

    if (path === '/api/team/remove') {
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const body = await readJson(request);
      const memberId = Number((body && body.userId) || 0);
      if (!memberId) return json({ error: 'Say which member to remove.' }, 400);
      await store.removeTeamMember(user.id, memberId);
      return json({ ok: true });
    }
  }

  // A calendar file the phone and desktop apps can subscribe to. The token is the only key, so
  // this one route reads without a cookie.
  const calendarMatch = path.match(/^\/api\/calendar\/([A-Za-z0-9_-]+)\.ics$/);
  if (calendarMatch && request.method === 'GET') {
    const store = await getStore(env);
    const user = await store.getUserByCalendarToken(calendarMatch[1]);
    if (!user) return new Response('Calendar not found', { status: 404, headers: { 'content-type': 'text/plain' } });
    const links = await store.listUserCarriers(user.id);
    const entries = [];
    for (const link of links.slice(0, 40)) {
      const record = await store.getCarrier(link.dot);
      if (record) entries.push({ legalName: record.carrier.legal_name, report: await reportFor(store, record, user) });
    }
    const { text } = buildCalendar(entries, new URL(request.url).origin);
    return new Response(text, {
      headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  // The carrier's own dates out, as a file they keep.
  const exportMatch = path.match(/^\/api\/export\/([^/]+)\.(csv|json)$/);
  if (exportMatch && request.method === 'GET') {
    const dot = digitsOnly(decodeURIComponent(exportMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in to export a record.' }, 401);
    if (!(await store.hasUserCarrier(user.id, dot))) return json({ error: 'Check this carrier while signed in first.' }, 403);
    const record = await store.getCarrier(dot);
    if (!record) return json({ error: 'No record found for USDOT ' + dot }, 404);
    const report = await reportFor(store, record, user);
    const filename = `rigdue-${dot}.${exportMatch[2]}`;
    if (exportMatch[2] === 'json') {
      return new Response(JSON.stringify({ account: user.email, exportedAt: new Date().toISOString(), report }, null, 2), {
        headers: { ...JSON_HEADERS, 'content-disposition': `attachment; filename="${filename}"` },
      });
    }
    return new Response(csvReport(report), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'cache-control': 'no-store',
        'content-disposition': `attachment; filename="${filename}"`,
      },
    });
  }

  // Tick an item off, or put it back. The rule is untouched; only this account's view changes.
  const doneMatch = path.match(/^\/api\/carrier\/([^/]+)\/done\/([A-Za-z0-9_]+)$/);
  if (doneMatch && (request.method === 'PUT' || request.method === 'DELETE')) {
    const dot = digitsOnly(decodeURIComponent(doneMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in to keep a checklist.' }, 401);
    if (!(await store.hasUserCarrier(user.id, dot))) return json({ error: 'Check this carrier while signed in first.' }, 403);
    const record = await store.getCarrier(dot);
    if (!record) return json({ error: 'No record found for USDOT ' + dot }, 404);
    if (request.method === 'PUT') await store.setDone(user.id, dot, doneMatch[2]);
    else await store.clearDone(user.id, dot, doneMatch[2]);
    return json(await reportFor(store, record, user, false));
  }

  // Proof files for one carrier: the insurance certificate, medical cards, MVRs. The bytes live
  // in the database, so no bucket is needed, and each file is capped well under the row limit.
  const documentsMatch = path.match(/^\/api\/carrier\/([^/]+)\/documents$/);
  if (documentsMatch) {
    const dot = digitsOnly(decodeURIComponent(documentsMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in to keep files.' }, 401);
    const link = await store.getCarrierLink(user.id, dot);
    if (!link) return json({ error: 'Check this carrier while signed in first.' }, 403);

    if (request.method === 'GET') return json({ documents: await store.listDocuments(user.id, dot) });
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    const problem = await writeProblem(request, env, dot, store);
    if (problem) return denyWrite(problem);

    const body = await readJson(request);
    if (!body) return json({ error: 'Send a JSON body with name and data.' }, 400);
    const name = textValue(body.name, 120);
    if (!name) return json({ error: 'Give the file a name.' }, 400);
    const data = String(body.data || '').replace(/^data:[^,]*,/, '');
    if (!data) return json({ error: 'Choose a file.' }, 400);
    const size = Math.floor((data.length * 3) / 4);
    if (size > 1400000) return json({ error: 'That file is over 1.4 MB. Compress it, or keep only the first pages.' }, 413);
    const existing = await store.listDocuments(user.id, dot);
    if (existing.length >= 20) return json({ error: 'Twenty files per carrier is the limit. Delete one first.' }, 409);
    const doc = await store.addDocument({ userId: user.id, dot, name, mime: textValue(body.mime, 80), size, data });
    await store.saveChange({ userId: user.id, dot, field: 'document_added', oldValue: null, newValue: name });
    return json({ ok: true, document: doc }, 201);
  }

  // One stored file. Only the account that uploaded it, or a member the owner shared the carrier
  // with, can read the bytes.
  const documentMatch = path.match(/^\/api\/documents\/(\d+)$/);
  if (documentMatch) {
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in to read a file.' }, 401);
    const doc = await store.getDocument(documentMatch[1]);
    if (!doc) return json({ error: 'No such file.' }, 404);
    if (doc.userId !== user.id && !(await store.getCarrierLink(user.id, doc.dot))) {
      return json({ error: 'That file belongs to another account.' }, 403);
    }
    if (request.method === 'GET') {
      const binary = Uint8Array.from(atob(doc.data || ''), (c) => c.charCodeAt(0));
      const safeName = String(doc.name || 'file').replace(/[^A-Za-z0-9._ -]/g, '_');
      return new Response(binary, {
        headers: {
          'content-type': doc.mime || 'application/octet-stream',
          'content-disposition': `inline; filename="${safeName}"`,
          'cache-control': 'no-store',
        },
      });
    }
    if (request.method === 'DELETE') {
      if (doc.userId !== user.id) return json({ error: 'Only the account that uploaded a file can delete it.' }, 403);
      const problem = await writeProblem(request, env, doc.dot, store);
      if (problem) return denyWrite(problem);
      await store.deleteDocument(user.id, doc.id);
      await store.saveChange({ userId: user.id, dot: doc.dot, field: 'document_removed', oldValue: doc.name, newValue: null });
      return json({ ok: true });
    }
    return json({ error: 'Method not allowed' }, 405);
  }

  // The printable audit binder: the record, the open items, the drivers and the proof, in one set
  // of pages the carrier can hand over.
  const binderMatch = path.match(/^\/api\/carrier\/([^/]+)\/binder$/);
  if (binderMatch && request.method === 'GET') {
    const dot = digitsOnly(decodeURIComponent(binderMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in to build a binder.' }, 401);
    if (!(await store.hasUserCarrier(user.id, dot))) return json({ error: 'Check this carrier while signed in first.' }, 403);
    const record = await store.getCarrier(dot);
    if (!record) return json({ error: 'No record found for USDOT ' + dot }, 404);
    const report = await reportFor(store, record, user, false);
    return html(
      buildBinder(report, {
        origin: url.origin,
        documents: await store.listDocuments(user.id, dot),
        thanks: url.searchParams.get('feedback') === '1',
      }),
    );
  }

  // A link for one driver, so the driver types their own dates instead of the office guessing.
  const driverLinkMatch = path.match(/^\/api\/carrier\/([^/]+)\/drivers\/(\d+)\/link$/);
  if (driverLinkMatch && request.method === 'POST') {
    const dot = digitsOnly(decodeURIComponent(driverLinkMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in first.' }, 401);
    const link = await store.getCarrierLink(user.id, dot);
    if (!link) return json({ error: 'Check this carrier while signed in first.' }, 403);
    if (link.role === 'viewer') return json({ error: 'Your account can read this carrier but not change it.' }, 403);
    const driver = await store.getDriver(dot, driverLinkMatch[2]);
    if (!driver) return json({ error: 'No driver with that number on this carrier.' }, 404);
    const token = newSessionToken();
    await store.setDriverLink(
      await tokenHash(token),
      { userId: user.id, dot, driverId: driverLinkMatch[2] },
      new Date(Date.now() + 7 * 86400000).toISOString(),
    );
    return json({ url: `${url.origin}/d/${token}`, days: 7, driver: driver.name });
  }

  // The driver's own form, opened from the link. No account: the token is the key, it is tied to
  // one driver of one carrier, and it stops after it is used once.
  const driverTokenMatch = path.match(/^\/api\/driver-link\/([A-Za-z0-9_-]+)$/);
  if (driverTokenMatch) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const hash = await tokenHash(driverTokenMatch[1]);
    const store = await getStore(env);
    const link = await store.getDriverLink(hash);
    const record = link ? await store.getCarrier(link.dot) : null;
    const driver = link ? await store.getDriver(link.dot, link.driverId) : null;
    if (!link || !record || !driver || link.usedAt) return html(buildDriverPage(driverTokenMatch[1]), 410);

    let form = null;
    try {
      form = await request.formData();
    } catch {
      form = null;
    }
    if (!form) return html(buildDriverPage(driverTokenMatch[1], { driver, carrier: record.carrier, error: 'Send the form again.' }), 400);

    const fields = {};
    const invalid = [];
    for (const [key, column] of DRIVER_DATE_INPUTS) {
      const raw = form.get(key);
      if (raw === null || typeof raw !== 'string') continue;
      if (!raw.trim()) {
        fields[column] = null;
        continue;
      }
      const value = isoDay(raw);
      if (value === undefined) invalid.push(key);
      else fields[column] = value;
    }
    if (invalid.length) {
      return html(buildDriverPage(driverTokenMatch[1], { driver, carrier: record.carrier, error: 'One of those dates is not valid. Use the date picker.' }), 400);
    }

    const updated = Object.keys(fields).length ? await store.setDriverDates(link.dot, link.driverId, fields) : driver;

    const file = form.get('file');
    if (file && typeof file !== 'string' && file.size) {
      if (file.size > 1400000) {
        return html(buildDriverPage(driverTokenMatch[1], { driver: updated || driver, carrier: record.carrier, error: 'That file is over 1.4 MB. Send a smaller photo.' }), 413);
      }
      const existing = await store.listDocuments(link.userId, link.dot);
      if (existing.length < 20) {
        const name = 'Driver file: ' + (driver.name || 'driver');
        await store.addDocument({
          userId: link.userId,
          dot: link.dot,
          name,
          mime: file.type || 'application/octet-stream',
          size: file.size,
          data: toBase64(await file.arrayBuffer()),
        });
        await store.saveChange({ userId: link.userId, dot: link.dot, field: 'document_added', oldValue: null, newValue: name });
      }
    }

    await store.markDriverLinkUsed(hash);
    await store.saveChange({
      userId: link.userId,
      dot: link.dot,
      field: 'driver_dates_entered_by_driver',
      oldValue: driver.name,
      newValue: Object.keys(fields).join(', ') || 'no date changed',
    });
    return html(buildDriverPage(driverTokenMatch[1], { driver: updated || driver, carrier: record.carrier, saved: true }));
  }

  // Park an item on a person or a company, with a date. It stays in the score: a parked item is
  // not a closed item, and the score has to keep saying so.
  const waitMatch = path.match(/^\/api\/carrier\/([^/]+)\/wait\/([A-Za-z0-9_]+)$/);
  if (waitMatch && (request.method === 'PUT' || request.method === 'DELETE')) {
    const dot = digitsOnly(decodeURIComponent(waitMatch[1]));
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);
    const store = await getStore(env);
    const user = await currentUser(request, store);
    if (!user) return json({ error: 'Sign in to park an item.' }, 401);
    const link = await store.getCarrierLink(user.id, dot);
    if (!link) return json({ error: 'Check this carrier while signed in first.' }, 403);
    if (link.role === 'viewer') return json({ error: 'Your account can read this carrier but not change it.' }, 403);
    const key = waitMatch[2];
    if (request.method === 'DELETE') {
      await store.clearWait(user.id, dot, key);
    } else {
      const body = await readJson(request);
      if (!body) return json({ error: 'Send a JSON body with who and until when.' }, 400);
      const note = textValue(body.note, 120);
      if (!note) return json({ error: 'Say who or what you are waiting on.' }, 400);
      const until = isoDay(body.until);
      if (until === undefined) return json({ error: 'The date must look like 2027-03-01.' }, 400);
      await store.setWait(user.id, dot, key, { until: until || null, note });
    }
    const record = await store.getCarrier(dot);
    if (!record) return json({ error: 'No record found for USDOT ' + dot }, 404);
    return json(await reportFor(store, record, user, false));
  }

  if (path === '/api/carriers' && request.method === 'GET') {
    const store = await getStore(env);
    const user = await currentUser(request, store);
    const carriers = user ? await store.listUserCarriers(user.id) : await store.listCarriers();
    return json({ carriers, signedIn: Boolean(user) });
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

    // A signed-in lookup joins that account's list, which is also what lets it save dates. The
    // first account to look a carrier up owns it; a second account can read the report but does
    // not join the list, so two carriers cannot edit the same dates by accident.
    const user = await currentUser(request, store);
    const report = await reportFor(store, record, user);
    if (user) {
      let claim = null;
      try {
        claim = await store.claimCarrier(dot, user.id);
      } catch (error) {
        console.error('Could not claim carrier', dot, error && error.message);
      }
      const link = claim && !claim.claimed ? await store.getCarrierLink(user.id, dot) : null;
      if (!claim || claim.claimed || link) await store.addUserCarrier(user.id, dot);
      else {
        report.locked = true;
        report.lockedNote =
          'Another Rigdue account owns this carrier, so you can read the report but not change its dates. Ask the owner to invite you to it.';
      }
    }
    return json(report);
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
    const report = await reportFor(store, record, await currentUser(request, store));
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

// Dated reminders, run once a day. Each deadline is announced once as it enters the 90-, 30- and
// 7-day band, and the `reminders` table stops a second email for the same item and band.
const REMINDER_BANDS = [
  { min: 31, max: 90 },
  { min: 8, max: 30 },
  { min: 0, max: 7 },
];

async function runReminders(env) {
  if (!env.RESEND_API_KEY) {
    console.log('Reminders skipped: RESEND_API_KEY is not set on this deployment.');
    return;
  }
  const store = await getStore(env);
  const users = await store.listDigestUsers();
  const origin = env.PUBLIC_ORIGIN || 'https://rigdue.hossam-8200.workers.dev';

  for (const user of users.slice(0, 100)) {
    const entries = [];
    for (const dot of user.dots.slice(0, 20)) {
      const record = await store.getCarrier(dot);
      if (record) {
        entries.push({ legalName: record.carrier.legal_name, report: await reportFor(store, record, user, false) });
      }
    }
    if (!entries.length) continue;

    for (const band of REMINDER_BANDS) {
      const fresh = [];
      for (const entry of entries) {
        const due = [];
        for (const item of entry.report.calendar || []) {
          if (item.daysLeft === null || item.daysLeft < band.min || item.daysLeft > band.max) continue;
          if (await store.reminderSent(user.id, entry.report.dot, item.key, band.max)) continue;
          due.push(item);
        }
        if (due.length) fresh.push({ legalName: entry.legalName, report: { ...entry.report, calendar: due } });
      }
      if (!fresh.length) continue;

      const mail = buildReminder(fresh, band, origin);
      if (!mail) continue;
      const sent = await sendEmail(env, { to: user.email, ...mail });
      if (!sent) continue;
      for (const entry of fresh) {
        for (const item of entry.report.calendar) {
          await store.markReminder(user.id, entry.report.dot, item.key, band.max);
        }
      }
    }
  }
}

// The Monday digest. A Cron Trigger calls this, so a carrier hears about a deadline without
// opening the site. Without RESEND_API_KEY it logs one line and stops.
async function runDigest(env) {
  const store = await getStore(env);
  const users = await store.listDigestUsers();
  const origin = env.PUBLIC_ORIGIN || 'https://rigdue.hossam-8200.workers.dev';
  for (const user of users.slice(0, 100)) {
    const entries = [];
    for (const dot of user.dots.slice(0, 20)) {
      const record = await store.getCarrier(dot);
      if (record) {
        entries.push({ legalName: record.carrier.legal_name, report: await reportFor(store, record, user) });
      }
    }
    if (!entries.length) continue;
    const { subject, text } = buildDigest(entries, origin);
    const sent = await sendEmail(env, { to: user.email, subject, text });
    if (!sent) console.log('Digest not sent to ' + user.email + ': email delivery is not configured or failed.');
  }
}

export default {
  // Two triggers: the daily reminder pass, and the Monday digest. `event.cron` says which one
  // fired, so the digest is not sent seven times a week.
  async scheduled(event, env, ctx) {
    const jobs = [runReminders(env)];
    if (!event || !event.cron || event.cron === '0 13 * * 1') jobs.push(runDigest(env));
    ctx.waitUntil(
      Promise.all(jobs).catch((error) => console.error('Scheduled job failed:', error && error.message)),
    );
  },

  async fetch(request, env) {
    return harden(await handleRequest(request, env));
  },
};

async function handleRequest(request, env) {
  const url = new URL(request.url);

    // The broker page: a link the carrier publishes. It reads without a cookie, and the token is
    // the only key, so the owner can revoke it by making a new one.
    const shareMatch = url.pathname.match(/^\/b\/([A-Za-z0-9_-]+)$/);
    if (shareMatch && request.method === 'GET') {
      const store = await getStore(env);
      const found = await store.getCarrierByShareToken(shareMatch[1]);
      const record = found ? await store.getCarrier(found.dot) : null;
      if (!record) {
        return new Response('This link is not valid.', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        });
      }
      const report = await reportFor(store, record, { id: found.userId }, false);
      return new Response(buildBrokerPage(report, { origin: url.origin }), {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'x-robots-tag': 'noindex',
        },
      });
    }

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (error) {
        console.error('API error:', error && error.stack);
        return json({ error: 'Unexpected server error' }, 500);
      }
    }

  // The insurance landing page. The file is static; this makes the short address work.
  if ((url.pathname === '/insurance' || url.pathname === '/insurance/') && request.method === 'GET') {
    return env.ASSETS.fetch(new Request(new URL('/insurance.html', url.origin), request));
  }

  // A driver opening the link from a phone. The token is the only key, and a GET never writes.
  const driverPageMatch = url.pathname.match(/^\/d\/([A-Za-z0-9_-]+)$/);
  if (driverPageMatch && request.method === 'GET') {
    const store = await getStore(env);
    const hash = await tokenHash(driverPageMatch[1]);
    const link = await store.getDriverLink(hash);
    const record = link ? await store.getCarrier(link.dot) : null;
    const driver = link ? await store.getDriver(link.dot, link.driverId) : null;
    if (!link || !record || !driver || link.usedAt) return html(buildDriverPage(driverPageMatch[1]), 410);
    return html(buildDriverPage(driverPageMatch[1], { driver, carrier: record.carrier }));
  }

  // A shared feature link: /features/31. The part after # never reaches the server, so this
  // path lets the Worker put that slide's title, text and photo in the link preview card.
  // (/ and /index.html are served straight from the asset cache, so the path is what reaches us.)
  const featPath = url.pathname.match(/^\/features\/(\d{1,2})\/?$/);
  const featQuery = (url.pathname === '/' || url.pathname === '/index.html') && request.method === 'GET' ? url.searchParams.get('feat') : null;
  if (request.method === 'GET' && (featPath || featQuery)) {
    const raw = featPath ? featPath[1] : featQuery;
    const n = /^\d{1,2}$/.test(raw || '') ? Number(raw) : 0;
    if (n >= 1 && n <= FEATURE_META.length) {
      // Ask for "/", not "/index.html": the asset router redirects /index.html to /.
      const asset = await env.ASSETS.fetch(new Request(new URL('/', url.origin), request));
      if (asset.status === 200) {
        const page = injectFeatureMeta(await asset.text(), n, url.origin);
        return new Response(page, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' },
        });
      }
    }
  }

  const asset = await env.ASSETS.fetch(request);
  if (asset.status === 404 && request.method === 'GET') {
    const fallback = await env.ASSETS.fetch(new Request(new URL('/', url.origin), request));
    if (fallback.status === 200) return fallback;
  }
  return asset;
}

// Put one feature in the page head so a link preview (WhatsApp, LinkedIn, Slack) shows which
// slide it is before the click. The rest of the page is unchanged.
function injectFeatureMeta(page, n, origin) {
  const f = FEATURE_META[n - 1];
  const esc = (value) =>
    String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const title = `${f.title} — Rigdue features`;
  const short = f.text.length > 200 ? f.text.slice(0, 200).replace(/\s+\S*$/, '') + '…' : f.text;
  const desc = `${short} Feature ${n} of ${FEATURE_META.length} in Rigdue.`;
  const pageUrl = `${origin}/features/${n}`;
  const image = `${origin}/img/features/${f.img}.jpg`;
  let out = page.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`);
  const meta = (key, value, attr = 'property') => {
    const re = new RegExp(`<meta\\b[^>]*(?:name|property)="${key}"[^>]*>`, 'i');
    if (re.test(out)) out = out.replace(re, `<meta ${attr}="${key}" content="${esc(value)}" />`);
  };
  meta('description', desc, 'name');
  meta('og:title', title);
  meta('og:description', desc);
  meta('og:url', pageUrl);
  meta('og:image', image);
  meta('twitter:title', title, 'name');
  meta('twitter:description', desc, 'name');
  meta('twitter:image', image, 'name');
  // The preload hint points at the first slide by default; point it at this slide.
  out = out
    .replaceAll('/img/features/sm/01-readiness-score.jpg', `/img/features/sm/${f.img}.jpg`)
    .replaceAll('/img/features/01-readiness-score.jpg', `/img/features/${f.img}.jpg`);
  return out;
}
