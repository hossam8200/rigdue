const $ = (sel) => document.querySelector(sel);

const state = { report: null, carriers: [] };

const SEV_LABEL = { critical: 'Critical', warning: 'Warning', info: 'Upcoming' };

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function dayLabel(days) {
  if (days === null || days === undefined) return '';
  if (days < 0) return Math.abs(days) + 'd late';
  if (days === 0) return 'today';
  return 'in ' + days + 'd';
}

function pillClass(days) {
  if (days === null || days === undefined) return '';
  if (days < 0) return 'over';
  if (days <= 30) return 'soon';
  return '';
}

function renderRing(score) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.max(0, Math.min(100, score));
  const offset = circumference - (pct / 100) * circumference;
  const color = pct >= 85 ? 'var(--green)' : pct >= 60 ? 'var(--amber)' : 'var(--red)';
  return `
    <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
      <circle cx="48" cy="48" r="${radius}" fill="none" stroke="#e9e7df" stroke-width="8" />
      <circle cx="48" cy="48" r="${radius}" fill="none" stroke="${color}" stroke-width="8"
        stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}" />
    </svg>
    <span class="ring-value">${pct}</span>`;
}

function renderReport(report) {
  state.report = report;
  const c = report.carrier;

  const badge = $('#data-badge');
  if (badge) {
    badge.textContent = 'Live FMCSA data';
    badge.classList.add('is-live');
    badge.title = report.checkedAt ? 'Checked ' + new Date(report.checkedAt).toLocaleString('en-US') : '';
  }

  $('#ring').innerHTML = renderRing(report.score);
  $('#carrier-name').textContent = c.dbaName || c.legalName;
  $('#carrier-meta').textContent = [
    'USDOT ' + c.dot,
    c.mcNumber || null,
    c.state || null,
    c.powerUnits ? c.powerUnits + ' power units' : null,
    c.drivers ? c.drivers + ' drivers' : null,
    'authority: ' + c.authorityStatus.replace(/_/g, ' '),
  ]
    .filter(Boolean)
    .join('  ·  ');

  $('#counts').innerHTML = `
    <div class="count critical"><div class="n">${report.counts.critical}</div><div class="l">Critical</div></div>
    <div class="count warning"><div class="n">${report.counts.warning}</div><div class="l">Warning</div></div>
    <div class="count"><div class="n">${report.counts.info}</div><div class="l">Upcoming</div></div>
    <div class="count"><div class="n">${report.gradeLabel}</div><div class="l">Status</div></div>`;

  renderGaps(report);
  renderCalendar(report);
  renderDrivers(report);
  renderCsa(report);

  $('#report').hidden = false;
  $('#report').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderGaps(report) {
  if (!report.gaps.length) {
    $('#panel-overview').innerHTML =
      '<div class="empty">Nothing overdue and nothing due in the next 12 months. That is rare — check the calendar anyway.</div>';
    return;
  }

  $('#panel-overview').innerHTML = report.gaps
    .map(
      (g) => `
    <article class="gap sev-${g.severity}">
      <div class="bar"></div>
      <div class="gap-body">
        <h3>${esc(g.title)} <span class="area-tag">${esc(g.area)}</span></h3>
        <p class="detail">${esc(g.detail)}</p>
        ${g.why ? `<p class="why">${esc(g.why)}</p>` : ''}
        ${g.action ? `<p class="fix"><b>Do this:</b> ${esc(g.action)}</p>` : ''}
      </div>
      <div class="gap-side">
        ${
          g.dueDate
            ? `<span class="due-pill ${pillClass(g.daysLeft)}">${fmtDate(g.dueDate)} · ${dayLabel(g.daysLeft)}</span>`
            : '<span class="due-pill over">now</span>'
        }
        <span class="source">${esc(g.source)}</span>
      </div>
    </article>`,
    )
    .join('');
}

function renderCalendar(report) {
  if (!report.calendar.length) {
    $('#panel-calendar').innerHTML = '<div class="empty">No dated obligations in the next 12 months.</div>';
    return;
  }

  const groups = new Map();
  for (const item of report.calendar) {
    const key = item.dueDate.slice(0, 7);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  const html = [...groups.entries()]
    .map(([month, items]) => {
      const label = new Date(month + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const rows = items
        .map(
          (i) => `
        <div class="cal-row">
          <span class="cal-date">${fmtDate(i.dueDate).replace(/,.*/, '')}</span>
          <span class="cal-title">${esc(i.title)}<span class="area">${esc(i.area)}</span></span>
          <span class="due-pill ${pillClass(i.daysLeft)}">${dayLabel(i.daysLeft)}</span>
        </div>`,
        )
        .join('');
      return `<div class="month-group"><div class="month-label">${label}</div>${rows}</div>`;
    })
    .join('');

  $('#panel-calendar').innerHTML = html;
}

function renderDrivers(report) {
  if (!report.drivers.length) {
    $('#panel-drivers').innerHTML =
      '<div class="empty">No drivers tracked for this carrier. Driver qualification files are the most common audit finding.</div>';
    return;
  }

  const dateCell = (iso, days, warn) => {
    if (!iso) return '<td class="num">—</td>';
    const cls = days < 0 ? 'late' : days <= warn ? 'soon' : 'ok';
    return `<td class="num"><span class="pill ${cls}">${days < 0 ? dayLabel(days) : fmtDate(iso)}</span></td>`;
  };

  const agoCell = (daysLeft, limit) => {
    if (daysLeft === null || daysLeft === undefined) return '<td class="num">—</td>';
    const ago = Math.abs(daysLeft);
    const cls = ago > limit ? 'late' : ago > limit - 30 ? 'soon' : 'ok';
    return `<td class="num"><span class="pill ${cls}">${ago}d ago</span></td>`;
  };

  const rows = report.drivers
    .map(
      (d) => `
    <tr>
      <td>${esc(d.name)}</td>
      ${dateCell(d.cdlExpiry, d.cdlDays, 30)}
      ${dateCell(d.medCardExpiry, d.medDays, 30)}
      ${agoCell(d.mvrDays, 365)}
      ${agoCell(d.clearinghouseDays, 365)}
    </tr>`,
    )
    .join('');

  $('#panel-drivers').innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Driver</th><th>CDL</th><th>Medical card</th><th>Last MVR</th><th>Clearinghouse</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="muted" style="font-size:13px">Dates only. Rigdue does not store licence numbers or test results.</p>`;
}

function renderSafetyStrip(report) {
  const s = report.safety;
  if (!s) return '';
  const windowEnd = s.windowEnd ? fmtDate(s.windowEnd) : null;
  const cells = [
    [s.inspectionsTotal === null || s.inspectionsTotal === undefined ? '—' : s.inspectionsTotal, 'Roadside inspections'],
    [s.vehicleOos === null || s.vehicleOos === undefined ? '—' : s.vehicleOos, 'Vehicle out of service'],
    [s.driverOos === null || s.driverOos === undefined ? '—' : s.driverOos, 'Driver out of service'],
    [s.crashesTotal === null || s.crashesTotal === undefined ? '—' : s.crashesTotal, 'Reportable crashes'],
    [s.crashesFatal === null || s.crashesFatal === undefined ? '—' : s.crashesFatal, 'Fatal crashes'],
  ];
  return `
    <div class="safety-block">
      <p class="eyebrow">Safety record from FMCSA${windowEnd ? ' · 24 months to ' + windowEnd : ''}</p>
      <div class="safety-strip">
        ${cells
          .map(([value, label]) => `<div class="safety-cell"><div class="safety-n">${esc(value)}</div><div class="safety-l">${esc(label)}</div></div>`)
          .join('')}
      </div>
    </div>`;
}

function renderCsa(report) {
  const rows = report.basics
    .map((b) => {
      const pct = b.percentile === null ? null : b.percentile;
      return `
      <div class="basic ${b.over ? 'over' : ''}">
        <div class="basic-head">
          <h3>${esc(b.label)}</h3>
          <span class="basic-pct">${pct === null ? 'no data' : pct}</span>
        </div>
        <div class="track">
          ${pct === null ? '' : `<div class="fill" style="width:${pct}%"></div>`}
          <div class="threshold" style="left:65%"></div>
        </div>
        <p class="meaning">${esc(b.meaning)}</p>
        <p class="fix">If it moves: ${esc(b.fix)}</p>
      </div>`;
    })
    .join('');

  $('#panel-csa').innerHTML =
    renderSafetyStrip(report) +
    rows +
    '<p class="muted" style="font-size:12px">The mark at 65 is the FMCSA intervention threshold. BASIC percentiles need the SMS data, which FMCSA does not publish for anonymous queries; the counts above come from the SAFER snapshot.</p>';
}

async function loadReport(dot) {
  const errorEl = $('#error');
  errorEl.hidden = true;

  try {
    const res = await fetch('/api/report/' + encodeURIComponent(dot));
    const body = await res.json();
    if (!res.ok) {
      errorEl.textContent = body.error + (body.hint ? ' — ' + body.hint : '');
      errorEl.hidden = false;
      return;
    }
    renderReport(body);
  } catch (err) {
    errorEl.textContent = 'Could not reach the server. Try again.';
    errorEl.hidden = false;
  }
}

function wireTabs() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      document.querySelectorAll('.panel').forEach((p) => {
        p.hidden = p.dataset.panel !== tab.dataset.tab;
      });
    });
  });
}

async function loadChips() {
  try {
    const res = await fetch('/api/carriers');
    const { carriers } = await res.json();
    state.carriers = carriers || [];
    const html = state.carriers
      .map((c) => {
        const dot = c.authorityStatus === 'active' ? 'var(--green)' : 'var(--red)';
        return `<button class="chip" type="button" data-dot="${esc(c.dot)}"><span class="chip-dot" style="background:${dot}"></span>${esc(c.legalName)} · ${esc(c.dot)}</button>`;
      })
      .join('');
    $('#chips').innerHTML = html ? '<span class="chips-label">Carriers you have checked:</span>' + html : '';
    $('#chips')
      .querySelectorAll('.chip')
      .forEach((chip) => chip.addEventListener('click', () => {
        $('#dot').value = chip.dataset.dot;
        loadReport(chip.dataset.dot);
      }));
  } catch {
    $('#chips').innerHTML = '';
  }
}

$('#lookup').addEventListener('submit', (event) => {
  event.preventDefault();
  const dot = $('#dot').value.replace(/\D/g, '');
  if (!dot) {
    const errorEl = $('#error');
    errorEl.textContent = 'Enter a USDOT number (digits only).';
    errorEl.hidden = false;
    return;
  }
  loadReport(dot);
});

$('#print-btn').addEventListener('click', () => window.print());

// Top-level views: the compliance check, the product page and the team page. The hash is the
// source of truth, so /#about and /#about-us can be linked to directly.
const VIEWS = { app: 'view-app', about: 'view-about', aboutus: 'view-aboutus' };
const VIEW_HASH = { app: '#check', about: '#about', aboutus: '#about-us' };

function currentView() {
  const hash = window.location.hash;
  if (hash === '#about') return 'about';
  if (hash === '#about-us') return 'aboutus';
  return 'app';
}

function applyRoute() {
  const view = currentView();
  Object.entries(VIEWS).forEach(([name, id]) => {
    const el = $('#' + id);
    if (el) el.hidden = name !== view;
  });
  document.querySelectorAll('.topnav .navlink').forEach((link) => {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  if (window.__rigdueRouted) window.scrollTo({ top: 0, behavior: 'smooth' });
  window.__rigdueRouted = true;
}

function wireNav() {
  document.querySelectorAll('[data-view], [data-go]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = el.dataset.view || el.dataset.go;
      window.location.hash = VIEW_HASH[target] || '#check';
      applyRoute();
    });
  });
  window.addEventListener('hashchange', applyRoute);
  applyRoute();
}

wireTabs();
wireNav();
loadChips();
