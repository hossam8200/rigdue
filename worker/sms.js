// FMCSA Safety Measurement System, from the DOT open-data portal.
//
// The current report used to say "no data" for CSA because the percentile rank is not
// published for anonymous queries. That is only half true: FMCSA publishes the SMS input
// tables, which carry each carrier's measure per BASIC, its own alert flags, and every
// inspection, violation and crash behind them. What is missing is the percentile column,
// and that is what the report now says instead of pretending there is no data at all.
//
//  4y6x-dmck  SMS AB PassProperty      one row per carrier: inspection and OOS totals plus
//                                       a measure and an alert flag per BASIC
//  rbkj-cgst   SMS Input - Inspection   5.8M inspections: date, state, level, VIN, plate
//  8mt8-2mdr  SMS Input - Violation     6.6M violations: code, BASIC, severity weight, OOS
//  4wxs-vbns  SMS Input - Crash         256k reportable crashes with severity and conditions
//  kjg3-diqy  SMS Input - Census        fleet size, mileage and hazmat flag
//
// All four answer by USDOT number with no key and no account. Dates are DD-MON-YY strings,
// which cannot be ordered in SoQL reliably, so the year is filtered in the query and the
// rows are sorted here.

const BASE = 'https://data.transportation.gov/resource';
const USER_AGENT = 'Rigdue/1.0 (+https://github.com/hossam8200/rigdue)';

const DATASETS = {
  basics: '4y6x-dmck',
  inspections: 'rbkj-cgst',
  violations: '8mt8-2mdr',
  crashes: '4wxs-vbns',
};

// How much history one lookup reads. A small carrier has dozens of rows; a 15,000-inspection
// carrier hits the cap, and the report says the list is truncated rather than implying it
// is complete.
// Socrata answers these in three to four seconds each at these sizes; asking for a column
// subset made it slower, not faster, so the limits are the only lever that matters.
const LIMITS = { inspections: 400, violations: 800, crashes: 120 };

const MONTHS = {
  JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
};

// One measure and one alert flag per BASIC. `hm` and `crash` are not in this table; the
// hazmat BASIC only applies to hazmat carriers and the crash indicator is shown from the
// crash rows instead of being recomputed.
export const SMS_BASICS = [
  { key: 'unsafe_driving', measure: 'unsafe_driv_measure', withViolations: 'unsafe_driv_insp_w_viol', alert: 'unsafe_driv_ac' },
  { key: 'hos_compliance', measure: 'hos_driv_measure', withViolations: 'hos_driv_insp_w_viol', alert: 'hos_driv_ac' },
  { key: 'driver_fitness', measure: 'driv_fit_measure', withViolations: 'driv_fit_insp_w_viol', alert: 'driv_fit_ac' },
  { key: 'controlled_substances', measure: 'contr_subst_measure', withViolations: 'contr_subst_insp_w_viol', alert: 'contr_subst_ac' },
  { key: 'vehicle_maintenance', measure: 'veh_maint_measure', withViolations: 'veh_maint_insp_w_viol', alert: 'veh_maint_ac' },
];

const LEVELS = {
  1: 'Full inspection',
  2: 'Walk-around',
  3: 'Driver only',
  4: 'Special study',
  5: 'Terminal',
  6: 'Radioactive',
};

async function rows(dataset, query, timeoutMs = 15000) {
  const url = `${BASE}/${dataset}.json?${query}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // Four Socrata queries leave one Worker egress address at once, which is exactly the
    // case that gets throttled; three attempts with a growing pause clears it in practice.
    let response;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      response = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': USER_AGENT },
        signal: controller.signal,
      });
      if (response.status !== 429) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
    if (!response.ok) {
      console.error('SMS', dataset, 'returned', response.status);
      return null;
    }
    const body = await response.json();
    return Array.isArray(body) ? body : null;
  } catch (error) {
    console.error('SMS lookup failed:', dataset, error && error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isoFromSms(value) {
  const m = /^(\d{1,2})-([A-Z]{3})-(\d{2})$/.exec(String(value ?? '').trim().toUpperCase());
  if (!m) return null;
  const month = MONTHS[m[2]];
  if (!month) return null;
  return `20${m[3]}-${month}-${m[1].padStart(2, '0')}`;
}

function num(value) {
  const n = Number(String(value ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

const truthy = (value) => value === true || String(value ?? '').toLowerCase() === 'true' || String(value ?? '').toLowerCase() === 'y';

// The date column is text ("DD-MON-YY"), so a range filter is not possible in SoQL and
// ordering by it is alphabetical nonsense. Instead the last 26 months are written out as
// month tokens, which keeps every row returned inside the measurement window and keeps a
// 15,000-inspection carrier from filling the page with 2024 rows.
const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function recentWindowFilter(column, now) {
  const tokens = [];
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 25, 1));
  for (let i = 0; i < 26; i += 1) {
    const suffix = String(cursor.getUTCFullYear() % 100).padStart(2, '0');
    tokens.push(`${column} like '%${MONTH_NAMES[cursor.getUTCMonth()]}-${suffix}'`);
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return `(${tokens.join(' or ')})`;
}

// The window starts at the beginning of the earliest month the query reads, so the rows and
// the reported totals cover the same period rather than silently disagreeing by a few weeks.
function cutoffDay(now) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 25, 1)).toISOString().slice(0, 10);
}

function where(dot, extra) {
  return `dot_number='${String(dot).replace(/\D/g, '')}'` + (extra ? ` and ${extra}` : '');
}

export async function fetchSms(dot, now = new Date()) {
  const id = String(dot).replace(/\D/g, '');
  if (!id) return null;

  const inspectionWindow = recentWindowFilter('insp_date', now);
  const crashWindow = recentWindowFilter('report_date', now);
  const [basics, inspections, violations, crashes] = await Promise.all([
    // The one row that carries the measures: given its own, longer budget, because losing it
    // costs the whole tab while the other three queries only cost detail.
    rows(DATASETS.basics, `$where=${encodeURIComponent(where(id))}&$limit=1`, 20000),
    // unique_id rises with the inspection, so DESC is newest first — which matters when a
    // large carrier reaches the row cap and only the most recent activity should survive it.
    rows(
      DATASETS.inspections,
      `$where=${encodeURIComponent(where(id, inspectionWindow))}&$order=unique_id%20DESC&$limit=${LIMITS.inspections}`,
      15000,
    ),
    rows(
      DATASETS.violations,
      `$where=${encodeURIComponent(where(id, inspectionWindow))}&$order=unique_id%20DESC&$limit=${LIMITS.violations}`,
      15000,
    ),
    rows(DATASETS.crashes, `$where=${encodeURIComponent(where(id, crashWindow))}&$limit=${LIMITS.crashes}`),
  ]);

  // The carrier's own trucks, taken from the VINs on its roadside inspections — no typing
  // and no equipment list to keep up. Ordered by how often each VIN appears.
  const vinCounts = new Map();
  for (const row of inspections || []) {
    const vin = String(row.vin || '').trim().toUpperCase();
    if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) continue;
    const seen = vinCounts.get(vin) || { vin, make: String(row.unit_make || '').trim() || null, inspections: 0 };
    seen.inspections += 1;
    vinCounts.set(vin, seen);
  }
  const vins = [...vinCounts.values()].sort((a, b) => b.inspections - a.inspections).slice(0, 20);

  return mapSms({ basics, inspections, violations, crashes, vins, now });
}

export function mapSms({ basics, inspections, violations, crashes, vins, now = new Date() }) {
  // Every request failing is not the same as "FMCSA has no safety record"; only a clean
  // answer from all four tables is stored as unavailable.
  if (!basics && !inspections && !violations && !crashes) return null;

  const cutoff = cutoffDay(now);
  const inWindow = (iso) => Boolean(iso) && iso >= cutoff;
  const carrier = (basics || [])[0] || null;
  const basicsOut = SMS_BASICS.map((b) => ({
    key: b.key,
    measure: carrier ? num(carrier[b.measure]) : null,
    withViolations: carrier ? num(carrier[b.withViolations]) : null,
    alert: carrier ? truthy(carrier[b.alert]) : false,
  }));

  const totals = carrier
    ? {
        inspections: num(carrier.insp_total),
        driverInspections: num(carrier.driver_insp_total),
        driverOos: num(carrier.driver_oos_insp_total),
        vehicleInspections: num(carrier.vehicle_insp_total),
        vehicleOos: num(carrier.vehicle_oos_insp_total),
      }
    : null;

  if (totals && totals.vehicleInspections) {
    totals.vehicleOosRate = Math.round((totals.vehicleOos / totals.vehicleInspections) * 1000) / 10;
  }

  // Violations are grouped by the inspection they belong to, so the recent list can show
  // the plain-English description next to each code.
  const byInspection = new Map();
  for (const row of violations || []) {
    const key = String(row.unique_id || '');
    if (!key) continue;
    if (!byInspection.has(key)) byInspection.set(key, []);
    byInspection.get(key).push({
      code: row.viol_code || null,
      basic: row.basic_desc || null,
      severity: num(row.severity_weight),
      oos: truthy(row.oos_indicator),
      desc: row.section_desc || null,
      group: row.group_desc || null,
    });
  }

  const inspectionsOut = (inspections || [])
    .map((row) => {
      const date = isoFromSms(row.insp_date);
      const found = byInspection.get(String(row.unique_id || '')) || [];
      return {
        date,
        state: row.report_state || row.county_code_state || null,
        level: LEVELS[String(row.insp_level_id)] || null,
        oos: (num(row.oos_total) || 0) > 0,
        violations: found.slice(0, 8),
      };
    })
    .filter((row) => inWindow(row.date))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  // Repeat violations: the same code three or more times in the window is the coaching
  // list, and it is the thing a repeat inspection will write up again.
  const repeatMap = new Map();
  for (const row of violations || []) {
    const code = String(row.viol_code || '').trim();
    if (!code) continue;
    const date = isoFromSms(row.insp_date);
    if (!inWindow(date)) continue;
    const entry = repeatMap.get(code) || {
      code,
      basic: row.basic_desc || null,
      desc: row.section_desc || null,
      count: 0,
      oosCount: 0,
      lastDate: null,
    };
    entry.count += 1;
    if (truthy(row.oos_indicator)) entry.oosCount += 1;
    if (date && (!entry.lastDate || date > entry.lastDate)) entry.lastDate = date;
    repeatMap.set(code, entry);
  }

  const repeat = [...repeatMap.values()]
    .filter((row) => row.count >= 2)
    .sort((a, b) => b.count - a.count || String(b.lastDate || '').localeCompare(String(a.lastDate || '')))
    .slice(0, 6);

  const crashesOut = (crashes || [])
    .map((row) => ({
      date: isoFromSms(row.report_date),
      state: row.report_state || null,
      fatalities: num(row.fatalities) || 0,
      injuries: num(row.injuries) || 0,
      towAway: truthy(row.tow_away),
      hazmat: truthy(row.hazmat_released),
      weather: row.weather_condition_desc || null,
      road: row.road_surface_condition_desc || null,
      citation: String(row.citation_issued_desc || '').toUpperCase() === 'YES',
    }))
    .filter((row) => inWindow(row.date))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const crashTotals = crashesOut.reduce(
    (acc, row) => {
      acc.total += 1;
      acc.fatalities += row.fatalities;
      acc.injuries += row.injuries;
      if (row.towAway) acc.towAway += 1;
      return acc;
    },
    { total: 0, fatalities: 0, injuries: 0, towAway: 0 },
  );

  return {
    available: true,
    checkedAt: now.toISOString(),
    totals,
    basics: basicsOut,
    alertCount: basicsOut.filter((b) => b.alert).length,
    recent: inspectionsOut.slice(0, 12),
    inspected: inspectionsOut.length,
    repeat,
    crashes: {
      ...crashTotals,
      recent: crashesOut.slice(0, 5),
      truncated: crashesOut.length >= LIMITS.crashes,
    },
    vins: (vins || []).slice(0, 20),
    truncated: (inspections || []).length >= LIMITS.inspections || (violations || []).length >= LIMITS.violations,
    windowStart: cutoff,
    source: 'FMCSA Safety Measurement System (open data)',
  };
}

// A carrier with no SMS row still gets a record, so the report can say "no inspections on
// file" instead of showing an empty tab as if it were a loading failure.
export function emptySms(now = new Date()) {
  return {
    available: false,
    checkedAt: now.toISOString(),
    totals: null,
    basics: SMS_BASICS.map((b) => ({ key: b.key, measure: null, withViolations: null, alert: false })),
    alertCount: 0,
    recent: [],
    inspected: 0,
    repeat: [],
    crashes: { total: 0, fatalities: 0, injuries: 0, towAway: 0, recent: [], truncated: false },
    vins: [],
    truncated: false,
    source: 'FMCSA Safety Measurement System (open data)',
  };
}

export function applySms(record, sms) {
  if (!record || !sms) return record;
  return { ...record, carrier: { ...record.carrier, sms } };
}
