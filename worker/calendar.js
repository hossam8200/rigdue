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

function htmlEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// A page a broker, insurer or shipper can open without an account. It is the read-only half of
// the report: authority, insurance dates, score and the open gaps. No email address is shown.
export function buildBrokerPage(report, { origin = '', at = new Date().toISOString() } = {}) {
  const severity = { critical: 'Critical', warning: 'Warning', info: 'Upcoming' };
  const gaps = (report.gaps || [])
    .slice(0, 30)
    .map(
      (gap) => `<tr><td class="sev ${htmlEscape(gap.severity)}">${htmlEscape(severity[gap.severity] || gap.severity)}</td>
        <td><b>${htmlEscape(gap.title)}</b><br /><span class="muted">${htmlEscape(gap.area || '')}</span></td>
        <td>${gap.dueDate ? htmlEscape(gap.dueDate) : 'no date published'}</td></tr>`,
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
<link rel="stylesheet" href="/styles.css" />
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
