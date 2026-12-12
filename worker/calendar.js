// The two derived outputs that are not JSON: a calendar file a carrier subscribes to, and the
// weekly digest text. Both are pure string builders, so they can be tested without a Worker.

function pad(n) {
  return String(n).padStart(2, '0');
}

// ICS text may not contain raw commas, semicolons or newlines in a value.
function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function stamp(date) {
  return String(date).slice(0, 10).replace(/-/g, '');
}

function addDay(isoDay) {
  const date = new Date(isoDay + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function fold(line) {
  // RFC 5545 wants long lines folded at 75 octets; calendar apps accept more, but keep it tidy.
  if (line.length <= 74) return line;
  const parts = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = rest.slice(74);
  }
  parts.push(rest);
  return parts.join('\r\n ');
}

// One VEVENT per dated obligation per carrier. The UID is stable, so a calendar app updates the
// existing event instead of adding a second one when a date moves.
export function buildCalendar(carriers, origin, now = new Date()) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Rigdue//Compliance calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Rigdue deadlines',
    'X-WR-TIMEZONE:UTC',
  ];

  let count = 0;
  for (const entry of carriers) {
    const report = entry.report;
    if (!report) continue;
    for (const item of report.calendar || []) {
      if (!item.dueDate) continue;
      count += 1;
      const summary = `USDOT ${report.dot} — ${item.title}`;
      const description = [
        `${item.area}: ${item.title}`,
        `Severity: ${item.severity}`,
        entry.legalName ? `Carrier: ${entry.legalName}` : null,
        `Report: ${origin}/#check?dot=${report.dot}`,
      ]
        .filter(Boolean)
        .join('\n');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${report.dot}-${item.key}-${stamp(item.dueDate)}@rigdue`,
        `DTSTAMP:${stamp(now.toISOString())}T000000Z`,
        `DTSTART;VALUE=DATE:${stamp(item.dueDate)}`,
        `DTEND;VALUE=DATE:${stamp(addDay(item.dueDate))}`,
        fold(`SUMMARY:${escapeText(summary)}`),
        fold(`DESCRIPTION:${escapeText(description)}`),
        'TRANSP:TRANSPARENT',
        'BEGIN:VALARM',
        'TRIGGER:-P14D',
        'ACTION:DISPLAY',
        fold(`DESCRIPTION:${escapeText(summary)}`),
        'END:VALARM',
        'END:VEVENT',
      );
    }
  }

  lines.push('END:VCALENDAR');
  return { text: lines.join('\r\n') + '\r\n', events: count };
}

function daysLabel(days) {
  if (days === null || days === undefined) return 'now';
  if (days < 0) return `${Math.abs(days)} days late`;
  if (days === 0) return 'today';
  return `in ${days} days`;
}

// The Monday email: what is due in the next 30 days, per carrier, and the ones that got worse.
export function buildDigest(entries, origin, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const rows = [];
  for (const entry of entries) {
    const report = entry.report;
    if (!report) continue;
    const soon = (report.calendar || []).filter((item) => item.daysLeft !== null && item.daysLeft <= 30);
    rows.push(
      `${entry.legalName || 'USDOT ' + report.dot} (USDOT ${report.dot}) — score ${report.score}, ${report.gradeLabel}`,
      ...(soon.length
        ? soon.map((item) => `  • ${item.dueDate} (${daysLabel(item.daysLeft)}) — ${item.title}`)
        : ['  • Nothing due in the next 30 days.']),
      `  ${origin}/#check?dot=${report.dot}`,
      '',
    );
  }

  const subject = `Rigdue: your week of ${day}`;
  const text = [
    'Your compliance week',
    '',
    ...rows,
    'This is an informational summary, not legal advice.',
    'Turn this email off under My account on Rigdue.',
  ].join('\n');
  return { subject, text };
}

// A dated reminder. Each deadline is announced once as it enters a band: 90 days out, 30 days
// out and 7 days out. A band covers a range, so a missed cron day does not lose the notice.
// Returns null when nothing entered the band, and the caller sends no email.
export function buildReminder(entries, band, origin) {
  const rows = [];
  for (const entry of entries) {
    const report = entry.report;
    if (!report) continue;
    const due = (report.calendar || []).filter(
      (item) => item.daysLeft !== null && item.daysLeft >= band.min && item.daysLeft <= band.max,
    );
    if (!due.length) continue;
    rows.push(`${entry.legalName || 'USDOT ' + report.dot} (USDOT ${report.dot})`);
    for (const item of due) {
      rows.push(`  • ${item.dueDate} (${daysLabel(item.daysLeft)}) — ${item.severity}: ${item.title}`);
    }
    rows.push(`  ${origin}/#check?dot=${report.dot}`, '');
  }
  if (!rows.length) return null;

  const heading =
    band.max >= 90 ? '90 days out' : band.max >= 30 ? '30 days out' : '7 days out';
  return {
    subject: `Rigdue: ${heading} — a deadline is coming up`,
    text: [
      `Deadlines ${heading.toLowerCase()}`,
      '',
      ...rows,
      'Mark an item done under Your records once it is handled.',
      'This is an informational summary, not legal advice.',
      'Turn these emails off under My account on Rigdue.',
    ].join('\n'),
  };
}

export function htmlEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// A page a broker, insurer or shipper can open without an account. It is the read-only half of
// the report: authority, insurance dates, score and the open gaps. No email address is shown.
export function buildBrokerPage(report, { origin = '', at = new Date().toISOString() } = {}) {
  const severity = { critical: 'Critical', warning: 'Warning', info: 'Upcoming' };
  const gaps = (report.gaps || [])
    .slice(0, 30)
    .map(
      (gap) => `<tr><td class="sev ${htmlEscape(gap.severity)}" data-label="Severity">${htmlEscape(severity[gap.severity] || gap.severity)}</td>
        <td data-label="Item"><b>${htmlEscape(gap.title)}</b><br /><span class="muted">${htmlEscape(gap.area || '')}</span></td>
        <td data-label="Due">${gap.dueDate ? htmlEscape(gap.dueDate) : 'no date published'}</td></tr>`,
    )
    .join('');
  const facts = [
    ['USDOT', report.dot],
    ['Legal name', report.carrier.legalName],
    ['State', report.carrier.state || '—'],
    ['Authority', report.carrier.authorityStatus || '—'],
    ['Power units', report.carrier.powerUnits ?? '—'],
    ['Insurance expiry', report.profile.insuranceExpiry || 'not confirmed'],
    ['UCR year', report.profile.ucrYear || 'not confirmed'],
    ['IRP year', report.profile.irpYear || 'not confirmed'],
    ['MCS-150 date', report.carrier.mcs150Date || '—'],
  ]
    .map(([label, value]) => `<div><dt>${htmlEscape(label)}</dt><dd>${htmlEscape(value)}</dd></div>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${htmlEscape(report.carrier.legalName)} — compliance status</title>
<link rel="stylesheet" href="/styles.css?v=20261223" />
</head>
<body class="broker-page">
<main class="broker-sheet">
  <header class="broker-head">
    <div>
      <p class="eyebrow">Rigdue compliance status</p>
      <h1>${htmlEscape(report.carrier.legalName)}</h1>
      <p class="muted">USDOT ${htmlEscape(report.dot)} · Prepared ${htmlEscape(String(at).slice(0, 10))}</p>
    </div>
    <div class="broker-score ${htmlEscape(report.grade)}">${htmlEscape(report.score)}<span>${htmlEscape(report.gradeLabel)}</span></div>
  </header>
  <dl class="broker-facts">${facts}</dl>
  <h2>Open compliance items</h2>
  ${gaps ? `<table class="broker-table"><thead><tr><th>Severity</th><th>Item</th><th>Due</th></tr></thead><tbody>${gaps}</tbody></table>` : '<p>No open items in the current rule set.</p>'}
  <p class="muted small">This page is published by the carrier from Rigdue. It shows FMCSA public data and the dates the carrier entered. It is not legal advice, and it is not an FMCSA or DOT endorsement. ${htmlEscape(origin)}</p>
</main>
</body>
</html>`;
}

// The audit binder: one printable page set that puts the dates, the open items and the uploaded
// proof in the order an auditor asks for them. The carrier prints it, or saves it as a PDF from
// the browser. Nothing here is filed anywhere.
export function buildBinder(report, { origin = '', documents = [], at = new Date().toISOString(), thanks = false } = {}) {
  const severity = { critical: 'Critical', warning: 'Warning', info: 'Upcoming' };
  const gaps = (report.gaps || [])
    .map(
      (gap) => `<tr><td class="sev ${htmlEscape(gap.severity)}" data-label="Severity">${htmlEscape(severity[gap.severity] || gap.severity)}</td>
      <td data-label="Item and next step"><b>${htmlEscape(gap.title)}</b><br /><span class="muted">${htmlEscape(gap.area || '')} · ${htmlEscape(gap.source || '')}</span>
      ${gap.action ? `<br /><span class="small">Next step: ${htmlEscape(gap.action)}</span>` : ''}</td>
      <td data-label="Due">${gap.dueDate ? htmlEscape(gap.dueDate) : 'no date published'}</td></tr>`,
    )
    .join('');

  const facts = [
    ['USDOT', report.dot],
    ['Legal name', report.carrier.legalName],
    ['State', report.carrier.state || '—'],
    ['Authority', String(report.carrier.authorityStatus || '—').replace(/_/g, ' ')],
    ['Power units', report.carrier.powerUnits ?? '—'],
    ['MCS-150 date', report.carrier.mcs150Date || '—'],
    ['Insurance expiry (entered)', report.profile.insuranceExpiry || 'not confirmed'],
    ['Insurance carrier (entered)', report.profile.insuranceCarrier || 'not confirmed'],
    ['UCR year (entered)', report.profile.ucrYear || 'not confirmed'],
    ['IRP year (entered)', report.profile.irpYear || 'not confirmed'],
    ['BOC-3 (entered)', report.profile.boc3Filed || 'not confirmed'],
    ['Readiness score', report.score + ' · ' + report.gradeLabel],
  ]
    .map(([label, value]) => `<div><dt>${htmlEscape(label)}</dt><dd>${htmlEscape(value)}</dd></div>`)
    .join('');

  const drivers = (report.drivers || []).length
    ? `<table class="broker-table"><thead><tr><th>Driver</th><th>CDL</th><th>Medical card</th><th>Last MVR</th><th>Clearinghouse</th></tr></thead><tbody>${report.drivers
        .map(
          (d) => `<tr><td data-label="Driver">${htmlEscape(d.name)}</td><td data-label="CDL">${htmlEscape(d.cdlExpiry || '—')}</td><td data-label="Medical card">${htmlEscape(
            d.medCardExpiry || '—',
          )}</td><td data-label="Last MVR">${htmlEscape(d.mvrDays === null ? '—' : Math.abs(d.mvrDays) + ' days ago')}</td><td data-label="Clearinghouse">${htmlEscape(
            d.clearinghouseDays === null ? '—' : Math.abs(d.clearinghouseDays) + ' days ago',
          )}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '<p>No driver records in this account.</p>';

  const files = documents.length
    ? `<ol class="binder-files">${documents
        .map(
          (doc) =>
            `<li>${htmlEscape(doc.name)} — ${htmlEscape(String(doc.createdAt || '').slice(0, 10))}${
              doc.id ? ` · <a href="${htmlEscape(origin)}/api/documents/${encodeURIComponent(doc.id)}">open file</a>` : ''
            }</li>`,
        )
        .join('')}</ol>`
    : '<p>No files uploaded for this carrier.</p>';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>${htmlEscape(report.carrier.legalName)} — audit binder</title>
<link rel="stylesheet" href="/styles.css?v=20261223" />
</head>
<body class="broker-page binder-page">
<main class="broker-sheet">
  <header class="broker-head">
    <div>
      <p class="eyebrow">Rigdue compliance binder</p>
      <h1>${htmlEscape(report.carrier.legalName)}</h1>
      <p class="muted">USDOT ${htmlEscape(report.dot)} · prepared ${htmlEscape(String(at).slice(0, 10))}</p>
    </div>
    <div class="broker-score ${htmlEscape(report.grade)}">${htmlEscape(report.score)}<span>${htmlEscape(report.gradeLabel)}</span></div>
  </header>

  <section>
    <h2>1. Carrier record</h2>
    <dl class="broker-facts">${facts}</dl>
  </section>

  <section>
    <h2>2. Open items</h2>
    ${gaps ? `<table class="broker-table"><thead><tr><th>Severity</th><th>Item and next step</th><th>Due</th></tr></thead><tbody>${gaps}</tbody></table>` : '<p>No open items in the current rule set.</p>'}
  </section>

  <section>
    <h2>3. Driver files</h2>
    ${drivers}
  </section>

  <section>
    <h2>4. Proof on file</h2>
    ${files}
  </section>

  <section>
    <h2>5. How this was made</h2>
    <p class="small">The carrier record comes from the FMCSA public census file, the SAFER snapshot and FMCSA MOTUS. The dates marked "entered" were typed by the carrier. Every check names its regulation in the report. This binder is an informational summary, not legal advice, and it is not an FMCSA or DOT endorsement.</p>
  </section>

  <section class="binder-feedback no-print" id="feedback">
    <h2>6. Tell us what is wrong</h2>
    ${thanks ? '<p class="notice-line"><b>Thank you.</b> Your note is saved. It helps fix the next report.</p>' : ''}
    <p class="small">Did an auditor ask for something this binder does not show? Is a date or a check wrong? Send a note. It is not part of the printout.</p>
    <form method="post" action="/api/feedback" class="feedback-form">
      <input type="hidden" name="page" value="binder" />
      <input type="hidden" name="dot" value="${htmlEscape(report.dot)}" />
      <input type="hidden" name="redirect" value="/api/carrier/${encodeURIComponent(report.dot)}/binder" />
      <label class="field"><span class="field-label">What is missing or wrong?</span>
        <textarea name="note" rows="4" maxlength="1200" required></textarea></label>
      <label class="field"><span class="field-label">Your email (optional, so we can reply)</span>
        <input type="email" name="email" maxlength="120" /></label>
      <label class="hp" aria-hidden="true"><span>Leave this empty</span><input type="text" name="website" tabindex="-1" autocomplete="off" /></label>
      <div class="records-actions"><button class="btn primary" type="submit">Send the note</button></div>
    </form>
  </section>
</main>
</body>
</html>`;
}

// The page a driver opens from their phone. It is the one write path that needs no account:
// the token is the key, it works for one driver of one carrier, and it stops after 7 days.
export function buildDriverPage(token, { driver = null, carrier = null, error = null, saved = false } = {}) {
  if (!driver) {
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" /><title>Driver link</title><link rel="stylesheet" href="/styles.css?v=20261223" /></head>
<body class="broker-page"><main class="broker-sheet"><h1>This link is not valid</h1>
<p>It has expired or was already used. Ask the office to send a new one.</p></main></body></html>`;
  }

  const field = (label, name, value) =>
    `<label class="field"><span class="field-label">${htmlEscape(label)}</span><input type="date" name="${name}" value="${htmlEscape(
      value || '',
    )}" /></label>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Your driver file — ${htmlEscape(carrier ? carrier.legal_name : 'Rigdue')}</title>
<link rel="stylesheet" href="/styles.css?v=20261223" />
</head>
<body class="broker-page">
<main class="broker-sheet driver-sheet">
  <p class="eyebrow">Rigdue driver file</p>
  <h1>${htmlEscape(driver.name || 'Driver')}</h1>
  <p class="muted">${htmlEscape(carrier ? carrier.legal_name + ' · USDOT ' + carrier.dot : '')}</p>

  ${saved ? '<p class="notice-line"><b>Saved.</b> The office sees the new dates now. You can close this page.</p>' : ''}
  ${error ? `<p class="notice-line"><b>Check this:</b> ${htmlEscape(error)}</p>` : ''}

  <form method="post" action="/api/driver-link/${encodeURIComponent(token)}" enctype="multipart/form-data" class="records-form">
    <div class="form-grid">
      ${field('CDL expiry', 'cdlExpiry', driver.cdl_expiry)}
      ${field('DOT medical card expiry', 'medCardExpiry', driver.med_card_expiry)}
      ${field('Date of your last MVR review', 'mvrDate', driver.mvr_date)}
      ${field('Date of the last Clearinghouse query', 'clearinghouseQueryDate', driver.clearinghouse_query_date)}
    </div>
    <label class="field field-wide">
      <span class="field-label">Medical card or CDL photo (optional)</span>
      <input type="file" name="file" accept="application/pdf,image/*" />
    </label>
    <div class="records-actions">
      <button class="btn primary" type="submit">Save my dates</button>
    </div>
    <p class="muted small">Enter the date printed on the document, not the day you send it. Rigdue stores dates and the one file you send here, nothing else. This link works once and stops after 7 days.</p>
  </form>
</main>
</body>
</html>`;
}
