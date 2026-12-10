// The domain core: what a small carrier must keep current, and when it is late.
// Pure functions, no I/O. Every item cites the rule it comes from.

const DAY = 24 * 60 * 60 * 1000;

export const BASICS = [
  {
    key: 'unsafe_driving',
    label: 'Unsafe Driving',
    meaning: 'Speeding, reckless driving and moving violations written on roadside inspections.',
    fix: 'Coach the specific violations, and look for a pattern concentrated in one or two drivers.',
  },
  {
    key: 'hos_compliance',
    label: 'Hours-of-Service Compliance',
    meaning: 'Log violations, form-and-manner errors and false records found at inspections.',
    fix: 'Review ELD edits and unassigned driving weekly; most points come from a handful of drivers.',
  },
  {
    key: 'driver_fitness',
    label: 'Driver Fitness',
    meaning: 'Missing or expired CDL, medical certificate, or driver qualification file items.',
    fix: 'Have a dated copy of every new medical card and CDL on file before the old one expires.',
  },
  {
    key: 'controlled_substances',
    label: 'Controlled Substances / Alcohol',
    meaning: 'Violations of the drug and alcohol rules, including Clearinghouse-related failures.',
    fix: 'Document the pre-employment and annual Clearinghouse queries for every driver.',
  },
  {
    key: 'vehicle_maintenance',
    label: 'Vehicle Maintenance',
    meaning: 'Brake, light, tire and load-securement defects found at inspections.',
    fix: 'Tie each repair order to the inspection that produced the defect and keep it 12 months.',
  },
  {
    key: 'hm_compliance',
    label: 'Hazardous Materials Compliance',
    meaning: 'Placarding, packaging, shipping-paper and training violations.',
    fix: 'Only relevant if you haul hazmat; keep training certificates current.',
  },
  {
    key: 'crash_indicator',
    label: 'Crash Indicator',
    meaning: 'Crashes in the last 24 months, weighted by severity and preventability.',
    fix: 'Challenge reportable-crash records through DataQs where the police report disagrees.',
  },
];

const SEVERITY_WEIGHT = { critical: 16, warning: 7, info: 2 };

// The date each rule was last read against the regulation, and what changed. A compliance
// product owes the carrier this: a stale rule is worse than no rule, because the carrier stops
// checking for itself. Bump REVIEWED and add a CHANGES line whenever a rule is re-read.
export const REVIEWED = '2026-12-01';

export const RULE_REVIEWS = [
  { key: 'authority', title: 'Operating authority active', source: '49 CFR 366; FMCSA Licensing & Insurance', reviewed: REVIEWED },
  { key: 'boc3', title: 'BOC-3 process agent', source: '49 CFR Part 366', reviewed: REVIEWED },
  { key: 'oos_order', title: 'Out-of-service order', source: 'FMCSA SAFER snapshot', reviewed: REVIEWED },
  { key: 'insurance', title: 'Liability insurance renewal', source: '49 CFR 387; BMC-91/91X', reviewed: REVIEWED },
  { key: 'underinsured', title: 'Coverage at or above the minimum', source: '49 CFR 387.9; FMCSA MOTUS', reviewed: REVIEWED },
  { key: 'mcs150', title: 'MCS-150 update', source: '49 CFR 390.19', reviewed: REVIEWED },
  { key: 'ucr', title: 'UCR registration', source: 'Unified Carrier Registration Plan', reviewed: REVIEWED },
  { key: 'irp', title: 'IRP apportioned registration', source: 'International Registration Plan', reviewed: REVIEWED },
  { key: 'new_entrant', title: 'New-entrant safety audit window', source: '49 CFR 385.308', reviewed: REVIEWED },
  { key: 'med', title: 'Driver medical certificate', source: '49 CFR 391.45', reviewed: REVIEWED },
  { key: 'cdl', title: 'Driver licence', source: '49 CFR 383.23', reviewed: REVIEWED },
  { key: 'mvr', title: 'Annual MVR review', source: '49 CFR 391.25', reviewed: REVIEWED },
  { key: 'ch', title: 'Clearinghouse annual query', source: '49 CFR Part 382 Subpart G', reviewed: REVIEWED },
  { key: 'random_pool', title: 'Random testing rate', source: '49 CFR 382.305', reviewed: REVIEWED },
  { key: 'basics', title: 'CSA BASIC alert threshold', source: 'FMCSA Safety Measurement System', reviewed: REVIEWED },
  { key: 'crash_record', title: 'Crash record', source: '49 CFR 390.5; FMCSA SAFER', reviewed: REVIEWED },
];

// Newest first. This is the public change log for the rule set, not a marketing page.
export const RULE_CHANGES = [
  {
    date: '2026-12-01',
    text: 'Insurance checks now compare the FMCSA MOTUS filing with the date the carrier entered, and say so when the two disagree.',
  },
  {
    date: '2026-07-01',
    text: 'Added the MOTUS coverage check after FMCSA froze Licensing & Insurance on 14 May 2026. A filing below the required minimum is a critical item.',
  },
  {
    date: '2026-01-01',
    text: 'UCR fees and the 2026 registration year were re-read against the UCR Plan schedule. The $46 figure is the 0–2 vehicle bracket.',
  },
];

function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// FMCSA publishes the filing; the carrier types the renewal date. When the two describe
// different things, that is worth saying before the authority is suspended for it.
function reconcileFilings(carrier, motus, profile) {
  const items = [];
  const expiry = carrier.insurance_expiry || null;
  const enteredCarrier = (profile && profile.insurance_carrier) || carrier.insurance_carrier || null;
  const today = new Date().toISOString().slice(0, 10);

  if (!motus) {
    items.push({
      level: 'unknown',
      text: 'FMCSA has no MOTUS filing record for this USDOT number yet. Insurance and BOC-3 filings show up there only after the insurer files them.',
    });
    return items;
  }

  if (motus.coverageOnFile && motus.insurer && enteredCarrier && normalizeName(motus.insurer) !== normalizeName(enteredCarrier)) {
    items.push({
      level: 'warning',
      text:
        'FMCSA lists ' + motus.insurer + ' as the insurer on file; your records say ' + enteredCarrier +
        '. Check which certificate is current before you send either one to a broker.',
    });
  }

  if (expiry && motus.policyEffective && expiry < motus.policyEffective) {
    items.push({
      level: 'warning',
      text:
        'Your renewal date (' + expiry + ') is before the effective date on the FMCSA filing (' + motus.policyEffective +
        '). One of the two is wrong.',
    });
  }

  if (expiry && expiry < today && motus.coverageOnFile) {
    items.push({
      level: 'warning',
      text:
        'Your records say the certificate expired on ' + expiry + ', but FMCSA still shows ' +
        usd(motus.coverageOnFile) + ' of coverage on file. A replacement certificate may already be filed — confirm which one is current, then update the date.',
    });
  }

  if (!expiry && motus.coverageOnFile) {
    items.push({
      level: 'info',
      text:
        'FMCSA shows ' + usd(motus.coverageOnFile) + ' of liability coverage on file' +
        (motus.requiredCoverage ? ' against ' + usd(motus.requiredCoverage) + ' required' : '') +
        '. Add the renewal date under Your records so the calendar can warn you before it lapses.',
    });
  }

  if (motus.boc3 && profile && profile.boc3_filed === 'no') {
    items.push({
      level: 'warning',
      text:
        'Your records say no BOC-3 is filed, but FMCSA shows a process agent' +
        (motus.boc3.agent ? ' (' + motus.boc3.agent + ')' : '') +
        '. Correct the record so the report stops asking for it.',
    });
  }

  return items;
}

// What the product can actually see of a driver qualification file. The regulation lists more
// documents than Rigdue stores, so the meter counts these four and says so.
function driverFile(driver) {
  const parts = [
    { key: 'cdl', label: 'CDL date', ok: Boolean(driver.cdlExpiry) && driver.cdlDays !== null && driver.cdlDays >= 0 },
    { key: 'med', label: 'Medical card', ok: Boolean(driver.medCardExpiry) && driver.medDays !== null && driver.medDays >= 0 },
    { key: 'mvr', label: 'MVR in the last year', ok: driver.mvrDays !== null && driver.mvrDays >= -365 },
    {
      key: 'ch',
      label: 'Clearinghouse query in the last year',
      ok: driver.clearinghouseDays !== null && driver.clearinghouseDays >= -365,
    },
  ];
  const done = parts.filter((p) => p.ok).length;
  return {
    total: parts.length,
    done,
    percent: Math.round((done / parts.length) * 100),
    missing: parts.filter((p) => !p.ok).map((p) => p.label),
  };
}

function usd(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'an amount FMCSA does not publish';
  return '$' + Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function startOfDay(d) {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function dayDiff(fromISO, todayUTC) {
  return Math.round((Date.parse(fromISO + 'T00:00:00Z') - todayUTC) / DAY);
}

function addMonths(isoDate, months) {
  const d = new Date(isoDate + 'T00:00:00Z');
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate()));
  return target.toISOString().slice(0, 10);
}

function expirySeverity(daysLeft, warnDays = 30) {
  if (daysLeft < 0) return 'critical';
  if (daysLeft <= warnDays) return 'warning';
  return 'info';
}

export function buildReport({ carrier: rawCarrier, drivers = [], basics = [], profile = null }, now = new Date()) {
  const todayUTC = startOfDay(now);
  const items = [];
  const year = now.getUTCFullYear();

  // What the carrier entered itself wins over what FMCSA published. These are the fields
  // the public feeds do not carry, so the report can only stop calling them unverified
  // once the carrier supplies them.
  const carrier = {
    ...rawCarrier,
    insurance_expiry: (profile && profile.insurance_expiry) || rawCarrier.insurance_expiry || null,
    insurance_carrier: (profile && profile.insurance_carrier) || rawCarrier.insurance_carrier || null,
    ucr_year: profile && profile.ucr_year != null ? profile.ucr_year : rawCarrier.ucr_year ?? null,
    irp_year: profile && profile.irp_year != null ? profile.irp_year : rawCarrier.irp_year ?? null,
    authority_granted:
      (profile && profile.authority_granted) || rawCarrier.authority_granted || (rawCarrier.motus && rawCarrier.motus.granted) || null,
    // MOTUS publishes these, so they only count as missing when MOTUS has no record.
    boc3_filed: (profile && profile.boc3_filed) || (rawCarrier.motus && rawCarrier.motus.boc3 ? 'yes' : null),
    boc3_agent: (profile && profile.boc3_agent) || (rawCarrier.motus && rawCarrier.motus.boc3 && rawCarrier.motus.boc3.agent) || null,
  };
  const motus = rawCarrier.motus || null;
  // The SMS snapshot: measures and FMCSA's own alert flags per BASIC, plus the inspections,
  // violations and crashes behind them. Null when the carrier has no safety record at all.
  const sms = rawCarrier.sms || null;
  const smsBasics = (sms && sms.basics) || [];

  // Missing evidence, not missing compliance: each item here keeps the score capped.
  // CSA BASIC percentiles are permanently unavailable to anonymous queries, so they are
  // reported in the Safety tab as "no data" instead of holding the whole score down.
  const unverified = [];
  if (!carrier.insurance_expiry) unverified.push('insurance renewal date (BMC-91/91X)');
  if (carrier.ucr_year == null) unverified.push('UCR registration year');
  if (carrier.irp_year == null) unverified.push('IRP registration year');
  if (!carrier.boc3_filed) unverified.push('BOC-3 process agent');
  if (!carrier.authority_granted) unverified.push('authority grant date');
  if (!drivers.length) unverified.push('driver qualification dates');

  const push = (item) => {
    if (!item || !item.title) return;
    const daysLeft = item.dueDate ? dayDiff(item.dueDate, todayUTC) : null;
    items.push({
      severity: 'info',
      area: 'General',
      source: 'FMCSA',
      action: '',
      ...item,
      daysLeft,
    });
  };

  // 1. Operating authority -------------------------------------------------
  if (carrier.authority_status !== 'active') {
    push({
      key: 'authority',
      area: 'Authority',
      title: 'Operating authority is not active',
      detail:
        'FMCSA lists this authority as "' +
        carrier.authority_status +
        '". A for-hire carrier cannot legally dispatch until it is active again.',
      why: 'Hauling on an inactive authority risks citations, rejected loads and voided insurance coverage.',
      severity: 'critical',
      source: 'FMCSA Licensing & Insurance',
      action: 'Open the L&I record to see the reason (insurance, BOC-3 or a revoked docket), then fix that one item.',
    });
  }

  if (carrier.boc3_filed === 'no') {
    push({
      key: 'boc3',
      area: 'Authority',
      title: 'No BOC-3 process agent on file',
      detail: 'FMCSA will not grant or keep operating authority without a process agent designated in every state you run.',
      why: 'Without it the application stalls, and an existing authority can be deactivated.',
      severity: 'critical',
      source: '49 CFR Part 366',
      action: 'Buy a blanket BOC-3 from a process agent; the agent files it for you and it covers all 48 states.',
    });
  }

  // Real out-of-service order, straight from the SAFER snapshot.
  if (carrier.out_of_service_date) {
    push({
      key: 'oos_order',
      area: 'Authority',
      title: 'Carrier is under an out-of-service order',
      detail: 'SAFER shows an out-of-service date of ' + carrier.out_of_service_date + '.',
      why: 'An out-of-service order stops dispatch immediately, and operating under one is a federal violation.',
      severity: 'critical',
      source: 'FMCSA SAFER snapshot',
      action: 'Find the order (safety, insurance or drug-and-alcohol), clear the condition behind it, and get the rescission in writing before moving a loaded vehicle.',
    });
  }

  // 2. Insurance -----------------------------------------------------------
  if (carrier.insurance_expiry) {
    const d = dayDiff(carrier.insurance_expiry, todayUTC);
    push({
      key: 'insurance',
      area: 'Insurance',
      title: d < 0 ? 'Liability insurance has lapsed' : 'Liability insurance renewal',
      detail:
        d < 0
          ? 'The BMC-91/91X on file expired ' + Math.abs(d) + ' days ago.'
          : 'The current filing expires on ' + carrier.insurance_expiry + '.',
      why:
        d < 0
          ? 'FMCSA revokes operating authority when financial responsibility lapses. This is the single most common cause of a dead authority.'
          : 'Insurers often need 10–15 days to file the new certificate, so the renewal has to start before the expiry date.',
      severity: expirySeverity(d, 30),
      dueDate: carrier.insurance_expiry,
      source: 'FMCSA Licensing & Insurance (BMC-91/91X)',
      action:
        d < 0
          ? 'Call the insurer today and ask them to file the certificate; then confirm it shows on L&I.'
          : 'Ask the insurer to file the renewal certificate at least two weeks before the expiry date.',
    });
  }

  // 2b. What MOTUS publishes about the filing itself -------------------------
  // FMCSA froze L&I on 14 May 2026 and moved filings to MOTUS. The filing amount is
  // published, so a filing below the minimum for the authority is a real critical item,
  // not an unknown.
  if (motus && motus.coverageOnFile && motus.requiredCoverage && motus.coverageOnFile < motus.requiredCoverage) {
    push({
      key: 'underinsured',
      area: 'Insurance',
      title: 'Insurance on file is below the required minimum',
      detail:
        'FMCSA MOTUS shows ' +
        usd(motus.coverageOnFile) +
        ' of liability coverage on file against ' +
        usd(motus.requiredCoverage) +
        ' required for this authority.',
      why: 'A filing below the minimum does not satisfy 49 CFR 387, and FMCSA suspends the authority until an endorsed certificate is on file.',
      severity: 'critical',
      source: 'FMCSA MOTUS registration',
      action: 'Ask the insurer to file an endorsement that meets ' + usd(motus.requiredCoverage) + ', then confirm the new amount on the FMCSA record before dispatching.',
    });
  }

  if (motus && motus.orders && motus.orders.length) {
    const first = motus.orders[0];
    push({
      key: 'motus_order',
      area: 'Authority',
      title: 'FMCSA order: ' + String(first.type || 'authority action'),
      detail:
        motus.orders
          .map((o) => o.type + (o.served ? ' served ' + o.served : '') + (o.effective ? ', effective ' + o.effective : ''))
          .join('; ') + '.',
      why: 'A suspension or revocation notice takes effect on the date shown, and operating after it is a federal violation.',
      severity: 'critical',
      source: 'FMCSA MOTUS RevokeSuspend',
      action: 'Read the order in the FMCSA portal, clear the condition it names — usually the insurance filing — and get the rescission in writing before dispatching.',
    });
  }

  // 3. MCS-150 -------------------------------------------------------------
  if (carrier.mcs150_date) {
    const isNewEntrant = carrier.authority_granted && dayDiff(addMonths(carrier.authority_granted, 18), todayUTC) > 0 && dayDiff(carrier.authority_granted, todayUTC) > -540;
    const dueDate = addMonths(carrier.mcs150_date, isNewEntrant ? 18 : 24);
    const d = dayDiff(dueDate, todayUTC);
    if (d <= 120) {
      push({
        key: 'mcs150',
        area: 'Registration',
        title: d < 0 ? 'MCS-150 update is overdue' : 'MCS-150 update due',
        detail: 'Last update ' + carrier.mcs150_date + '; the ' + (isNewEntrant ? 'new-entrant 18-month' : 'biennial 24-month') + ' update is due ' + dueDate + '.',
        why: 'An overdue MCS-150 freezes registration changes and can pull the carrier out of the safety measurement system entirely.',
        severity: d < 0 ? 'critical' : d <= 45 ? 'warning' : 'info',
        dueDate,
        source: '49 CFR 390.19',
        action: 'Update it free in the FMCSA portal — mileage, power units and driver count must match reality.',
      });
    }
  }

  // 4. UCR -----------------------------------------------------------------
  if (carrier.ucr_year != null && carrier.ucr_year < year) {
    push({
      key: 'ucr',
      area: 'Registration',
      title: 'UCR not registered for ' + year,
      detail: 'Unified Carrier Registration for ' + year + ' is not on file.',
      why: 'States enforce UCR at roadside; an unregistered carrier can be placed out of service and fined.',
      severity: 'critical',
      dueDate: year + '-01-01',
      source: 'Unified Carrier Registration Plan',
      action: 'Register at ucr.gov using the USDOT number and PIN; the fee for 0–2 vehicles is $46.',
    });
  }

  if (carrier.irp_year != null && carrier.irp_year < year) {
    push({
      key: 'irp',
      area: 'Registration',
      title: 'IRP apportioned plates expire',
      detail: 'IRP registration year on file is ' + carrier.irp_year + '.',
      why: 'Plates and cab cards are checked at every scale; expired apportioned registration is an out-of-service defect.',
      severity: 'warning',
      dueDate: year + '-01-31',
      source: 'International Registration Plan',
      action: 'Renew through your base state before the cab card expires.',
    });
  }

  // What only the carrier's own files can confirm, stated rather than guessed.
  if (unverified.length) {
    push({
      key: 'unverified',
      area: 'Data',
      title: unverified.length + ' item' + (unverified.length === 1 ? '' : 's') + ' not confirmed by you yet',
      detail: 'FMCSA does not publish ' + unverified.join(', ') + '. These are marked unconfirmed, not non-compliant.',
      why: 'Rigdue will not guess a date it cannot see, so the score stays below Ready until you fill these in. The number reflects missing evidence, not a compliance failure.',
      severity: 'warning',
      source: 'Carrier records',
      action: 'Open \u201cYour records\u201d on this report, enter the dates, and the score and calendar update immediately.',
    });
  }

  // 5. New entrant safety audit -------------------------------------------
  if (carrier.authority_granted) {
    const auditDue = addMonths(carrier.authority_granted, 18);
    const d = dayDiff(auditDue, todayUTC);
    if (d > -365) {
      push({
        key: 'new_entrant',
        area: 'Safety',
        title: d < 0 ? 'New entrant audit window has opened' : 'New entrant safety audit',
        detail: 'Authority granted ' + carrier.authority_granted + '; the 18-month audit window ends ' + auditDue + '.',
        why: 'A failed new-entrant audit revokes the USDOT number, and a first-time carrier must start over.',
        severity: d < 0 ? 'warning' : 'info',
        dueDate: auditDue,
        source: '49 CFR 385.308',
        action: 'Run the audit checklist yourself now: driver files, random testing pool, and 90 days of logs.',
      });
    }
  }

  // 6. Drivers -------------------------------------------------------------
  const driverRows = drivers.map((d) => {
    const med = d.med_card_expiry ? dayDiff(d.med_card_expiry, todayUTC) : null;
    const cdl = d.cdl_expiry ? dayDiff(d.cdl_expiry, todayUTC) : null;
    const mvr = d.mvr_date ? dayDiff(d.mvr_date, todayUTC) : null;
    const ch = d.clearinghouse_query_date ? dayDiff(d.clearinghouse_query_date, todayUTC) : null;

    if (med !== null && med <= 45) {
      push({
        key: 'med_' + d.name,
        area: 'Driver files',
        title: d.name + ' — medical certificate' + (med < 0 ? ' expired' : ' expiring'),
        detail: med < 0 ? 'Expired ' + Math.abs(med) + ' days ago (' + d.med_card_expiry + ').' : 'Expires ' + d.med_card_expiry + ' (' + med + ' days).',
        why: 'A driver without a current medical card is unqualified, and the carrier is cited for letting them drive.',
        severity: expirySeverity(med, 30),
        dueDate: d.med_card_expiry,
        source: '49 CFR 391.45',
        action: 'Book the DOT physical; the examiner issues the new card the same visit and a copy goes in the file.',
      });
    }

    if (cdl !== null && cdl <= 60) {
      push({
        key: 'cdl_' + d.name,
        area: 'Driver files',
        title: d.name + ' — CDL' + (cdl < 0 ? ' expired' : ' renewal'),
        detail: cdl < 0 ? 'Expired ' + Math.abs(cdl) + ' days ago (' + d.cdl_expiry + ').' : 'Expires ' + d.cdl_expiry + ' (' + cdl + ' days).',
        why: 'Driving on an expired CDL voids coverage and ends the driver’s qualification file.',
        severity: expirySeverity(cdl, 30),
        dueDate: d.cdl_expiry,
        source: '49 CFR 383.23',
        action: 'Renew at the state licensing office; confirm the medical certification date is also updated on the record.',
      });
    }

    if (mvr !== null && mvr < -365) {
      push({
        key: 'mvr_' + d.name,
        area: 'Driver files',
        title: d.name + ' — annual MVR review overdue',
        detail: 'Last motor vehicle record pull was ' + Math.abs(mvr) + ' days ago.',
        why: 'The annual review is one of the first documents an auditor samples, and it is the cheapest gap to close.',
        severity: 'warning',
        dueDate: d.mvr_date ? new Date(Date.parse(d.mvr_date + 'T00:00:00Z') + 365 * DAY).toISOString().slice(0, 10) : null,
        source: '49 CFR 391.25',
        action: 'Pull the MVR, sign and date the review, and file it.',
      });
    }

    if (ch !== null && ch < -365) {
      push({
        key: 'ch_' + d.name,
        area: 'Driver files',
        title: d.name + ' — Clearinghouse annual query',
        detail: 'Last query recorded ' + Math.abs(ch) + ' days ago.',
        why: 'The annual limited query is a company obligation; a missing query is a drug-and-alcohol program violation.',
        severity: 'warning',
        dueDate: new Date(Date.parse(d.clearinghouse_query_date + 'T00:00:00Z') + 365 * DAY).toISOString().slice(0, 10),
        source: '49 CFR Part 382 Subpart G',
        action: 'Run the limited query in the Clearinghouse and save the result with the driver file.',
      });
    }

    const worst = med !== null && med < 0 ? 'critical' : cdl !== null && cdl < 0 ? 'critical' : med !== null && med <= 30 ? 'warning' : cdl !== null && cdl <= 30 ? 'warning' : 'ok';

    const row = { name: d.name, medCardExpiry: d.med_card_expiry, medDays: med, cdlExpiry: d.cdl_expiry, cdlDays: cdl, mvrDays: mvr, clearinghouseDays: ch, status: worst };
    return { id: d.id ?? null, ...row, dq: driverFile(row) };
  });

  if (drivers.length && carrier.random_pool_pct && carrier.random_pool_pct < 50) {
    push({
      key: 'random_pool',
      area: 'Drug & alcohol',
      title: 'Random testing rate below the annual minimum',
      detail: 'Recorded random pool coverage is ' + carrier.random_pool_pct + '% of drivers for the year.',
      why: 'The FMCSA annual minimum is 50% for controlled substances and 10% for alcohol; falling short is a program violation.',
      severity: 'warning',
      source: '49 CFR 382.305',
      action: 'Add the remaining drivers to the random pool before the testing year closes.',
    });
  }

  if (!drivers.length) {
    push({
      key: 'no_drivers',
      area: 'Driver files',
      title: 'No driver files tracked yet',
      detail: 'Nothing in this account tracks CDL, medical card, MVR or Clearinghouse dates.',
      why: 'Driver qualification files are the most common finding in a new-entrant audit.',
      severity: 'info',
      source: '49 CFR Part 391',
      action: 'Add each driver with their CDL and medical card expiry dates.',
    });
  }

  // 7. Crash record, 24 months, from the SAFER snapshot ---------------------
  const safety = carrier.safety || null;
  if (safety && (safety.crashesFatal || safety.crashesInjury)) {
    const fatal = safety.crashesFatal || 0;
    const injury = safety.crashesInjury || 0;
    const window = safety.windowEnd ? ' in the 24 months to ' + safety.windowEnd : ' in the last 24 months';
    push({
      key: 'crash_record',
      area: 'Safety',
      title:
        (fatal ? fatal + ' fatal ' : '') +
        (fatal && injury ? 'and ' : '') +
        (injury ? injury + ' injury ' : '') +
        (fatal + injury === 1 ? 'crash' : 'crashes') +
        window,
      detail:
        'FMCSA crash file: ' +
        [fatal + ' fatal', injury + ' injury', (safety.crashesTow || 0) + ' tow-away'].join(', ') +
        (safety.crashesTotal ? ' (' + safety.crashesTotal + ' reportable in total).' : '.'),
      why: 'Crashes drive the Crash Indicator BASIC, broker vetting and the insurance renewal price.',
      severity: fatal ? 'critical' : 'warning',
      source: 'FMCSA SAFER snapshot (24 months)',
      action: 'Challenge any crash that is not reportable through DataQs, and document the preventability review for each one.',
    });
  }

  // 8. CSA BASICs ----------------------------------------------------------
  // Two sources feed the same seven checks: the FMCSA alert flag on the SMS measure, which
  // is published, and a percentile if the carrier recorded one. The alert is FMCSA's own
  // "this carrier is above the threshold" signal, so it is not an estimate.
  const basicRows = BASICS.map((b) => {
    const row = basics.find((x) => x.basic_key === b.key) || {};
    const percentile = row.percentile === null || row.percentile === undefined ? null : Number(row.percentile);
    const smsRow = smsBasics.find((x) => x.key === b.key) || null;
    const measure = smsRow && smsRow.measure !== null && smsRow.measure !== undefined ? Number(smsRow.measure) : null;
    const withViolations = smsRow && smsRow.withViolations !== null && smsRow.withViolations !== undefined ? Number(smsRow.withViolations) : null;
    const alert = Boolean(smsRow && smsRow.alert);
    const over = alert || (percentile !== null && percentile >= 65);
    if (over) {
      push({
        key: 'basic_' + b.key,
        area: 'Safety (CSA)',
        title: b.label + (alert ? ' carries an FMCSA alert' : ' is above the intervention threshold'),
        detail: alert
          ? 'FMCSA’s Safety Measurement System flags ' +
            b.label +
            ' with an alert: a measure of ' +
            (measure === null ? 'reported' : measure) +
            (withViolations === null ? '' : ' from ' + withViolations + ' inspection' + (withViolations === 1 ? '' : 's') + ' with violations') +
            '.'
          : 'Percentile ' + percentile + ' against carriers with a similar number of inspections.',
        why: 'A BASIC at or above the threshold is what moves a carrier into FMCSA’s intervention list, and what brokers and insurers see when they pull the safety record.',
        severity: percentile !== null && percentile >= 80 ? 'critical' : 'warning',
        source: alert ? 'FMCSA Safety Measurement System (alert)' : 'FMCSA Safety Measurement System',
        action: b.fix,
      });
    }
    return {
      ...b,
      percentile,
      over,
      alert,
      measure,
      withViolations,
      violations: row.violations ?? 0,
      inspections: row.inspections ?? 0,
    };
  });

  // The repeat list is the coaching side of the same data: the same defect written up again
  // and again is how a BASIC measure climbs, and it is what a repeat inspection looks for.
  const repeats = sms && Array.isArray(sms.repeat) ? sms.repeat.filter((r) => r && r.count >= 3) : [];
  if (repeats.length) {
    const first = repeats[0];
    const others = repeats.length - 1;
    push({
      key: 'repeat_violation',
      area: 'Safety (CSA)',
      title: 'Same violation written ' + first.count + ' times in 24 months',
      detail:
        'Code ' +
        (first.code || 'unknown') +
        (first.desc ? ' — ' + first.desc : '') +
        ' appears ' +
        first.count +
        ' times' +
        (first.oosCount ? ', ' + first.oosCount + ' of them out of service' : '') +
        (first.lastDate ? ', most recently ' + first.lastDate : '') +
        '.' +
        (others ? ' ' + others + ' more violation' + (others === 1 ? '' : 's') + ' repeat' + (others === 1 ? 's' : '') + ' as well.' : ''),
      why: 'Repeat defects are the fastest way to raise a BASIC measure, and they read as a maintenance program that is not working rather than bad luck.',
      // A repeat is not itself illegal, so by this project’s severity definitions it is a
      // warning: it costs money and it moves a BASIC, but it is not "about to be illegal".
      severity: 'warning',
      source: 'FMCSA SMS violation records',
      action: 'Fix the cause, not just the defect: add this item to the pre-trip and the preventive-maintenance checklist, and keep the repair order for every unit that had it.',
    });
  }

  // Score ----------------------------------------------------------------
  const counts = { critical: 0, warning: 0, info: 0 };
  for (const item of items) counts[item.severity] += 1;

  const penalty = items.reduce((sum, i) => sum + (SEVERITY_WEIGHT[i.severity] || 0), 0);
  // Floor at 4 so a badly out-of-compliance carrier still shows a number rather than a broken-looking zero.
  const raw = Math.max(4, Math.min(100, 100 - penalty));
  // Live records are missing insurance, UCR and CSA detail, so they cannot be called
  // "Ready" on the strength of the fields that happen to be published.
  const score = unverified.length ? Math.min(raw, 79) : raw;
  const grade = score >= 85 ? 'ready' : score >= 60 ? 'watch' : 'action';
  const gradeLabel = score >= 85 ? 'Ready' : score >= 60 ? 'Needs attention' : 'Action needed';

  const rank = { critical: 0, warning: 1, info: 2 };
  const sorted = items.slice().sort((a, b) => {
    if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
    if (a.daysLeft === null && b.daysLeft === null) return 0;
    if (a.daysLeft === null) return 1;
    if (b.daysLeft === null) return -1;
    return a.daysLeft - b.daysLeft;
  });

  const calendar = sorted
    .filter((i) => i.dueDate && i.daysLeft !== null && i.daysLeft <= 365)
    .sort((a, b) => dayDiff(a.dueDate, todayUTC) - dayDiff(b.dueDate, todayUTC));

  return {
    dot: carrier.dot,
    generatedAt: new Date(todayUTC).toISOString(),
    score,
    grade,
    gradeLabel,
    counts,
    gaps: sorted,
    calendar: calendar.map((i) => ({ key: i.key, title: i.title, area: i.area, severity: i.severity, dueDate: i.dueDate, daysLeft: i.daysLeft })),
    drivers: driverRows,
    filingsCheck: reconcileFilings(carrier, motus, profile),
    ruleReview: { reviewedAt: REVIEWED, changes: RULE_CHANGES },
    basics: basicRows,
    sms,
    unverified,
    safety,
    profile: {
      insuranceExpiry: carrier.insurance_expiry || null,
      insuranceCarrier: carrier.insurance_carrier || null,
      ucrYear: carrier.ucr_year ?? null,
      irpYear: carrier.irp_year ?? null,
      boc3Filed: carrier.boc3_filed || null,
      boc3Agent: carrier.boc3_agent || null,
      authorityGranted: carrier.authority_granted || null,
      updatedAt: (profile && profile.updated_at) || null,
    },
    carrier: {
      dot: carrier.dot,
      legalName: carrier.legal_name,
      dbaName: carrier.dba_name,
      state: carrier.state,
      authorityStatus: carrier.authority_status,
      authorityTypes: carrier.authority_types,
      powerUnits: carrier.power_units,
      drivers: safety ? safety.driverCount || null : null,
      entityType: carrier.entity_type || null,
      mcNumber: carrier.mc_number || null,
      outOfServiceDate: carrier.out_of_service_date || null,
      safetyRating: carrier.safety_rating,
      insuranceCarrier: carrier.insurance_carrier,
      insuranceExpiry: carrier.insurance_expiry,
      mcs150Date: carrier.mcs150_date,
      motus: carrier.motus || null,
    },
  };
}

// Items the carrier marked as handled leave the gap list and the score is recomputed from what
// is left. The rule itself is untouched: the tick is a note that the carrier has dealt with it,
// kept per account, so clearing it puts the finding straight back.
export function applyDone(report, doneKeys) {
  if (!doneKeys || !doneKeys.length) return report;
  const done = new Set(doneKeys);
  const gaps = report.gaps.filter((g) => !done.has(g.key));
  if (gaps.length === report.gaps.length) return report;

  const weight = { critical: 16, warning: 7, info: 2 };
  const counts = { critical: 0, warning: 0, info: 0 };
  for (const item of gaps) counts[item.severity] += 1;
  const penalty = gaps.reduce((sum, item) => sum + (weight[item.severity] || 0), 0);
  const raw = Math.max(4, Math.min(100, 100 - penalty));
  const score = report.unverified && report.unverified.length ? Math.min(raw, 79) : raw;
  const grade = score >= 85 ? 'ready' : score >= 60 ? 'watch' : 'action';

  return {
    ...report,
    gaps,
    counts,
    score,
    grade,
    gradeLabel: score >= 85 ? 'Ready' : score >= 60 ? 'Needs attention' : 'Action needed',
    calendar: (report.calendar || []).filter((item) => !done.has(item.key)),
    doneCount: report.gaps.length - gaps.length,
    doneKeys: [...done],
  };
}
