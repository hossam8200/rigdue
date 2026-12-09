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
