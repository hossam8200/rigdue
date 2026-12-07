const $ = (sel) => document.querySelector(sel);

const state = { report: null, carriers: [], fuel: undefined };

const SEV_LABEL = { critical: 'Critical', warning: 'Warning', info: 'Upcoming' };

// The edit code opens writes on this deployment. It is kept in this browser only, never sent
// with reads, so a carrier can be checked by anyone and changed only by whoever holds it.
const EDIT_CODE_KEY = 'rigdue-edit-code';

function editCode() {
  try {
    return localStorage.getItem(EDIT_CODE_KEY) || '';
  } catch {
    return '';
  }
}

function rememberEditCode(value) {
  try {
    if (value) localStorage.setItem(EDIT_CODE_KEY, value);
    else localStorage.removeItem(EDIT_CODE_KEY);
  } catch {
    /* private mode: the code is still used for this submission */
  }
}

function writeHeaders(extra = {}) {
  const code = editCode();
  return code ? { ...extra, 'x-rigdue-code': code } : extra;
}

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

function usd(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return '$' + Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

// The diesel price comes from one endpoint and changes weekly; fetch it once per page.
let fuelRequest = null;
async function loadFuel() {
  if (!fuelRequest) {
    fuelRequest = fetch('/api/fuel')
      .then((res) => res.json())
      .catch(() => ({ diesel: null }));
  }
  return fuelRequest;
}

// Cost-per-mile inputs are the carrier's own numbers, so they stay in this browser.
const COST_KEY = 'rigdue-cost';

function costPrefs() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(COST_KEY) || '{}');
  } catch {
    saved = {};
  }
  return {
    diesel: Number(saved.diesel) || null,
    mpg: Number(saved.mpg) || 6.5,
    miles: Number(saved.miles) || 8000,
    other: saved.other === 0 || saved.other ? Number(saved.other) : 0,
  };
}

function saveCostPrefs(prefs) {
  try {
    localStorage.setItem(COST_KEY, JSON.stringify(prefs));
  } catch {
    /* private mode: the numbers still work for this visit */
  }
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

function selectTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
  document.querySelectorAll('.panel').forEach((p) => {
    p.hidden = p.dataset.panel !== name;
  });
}

function renderReport(report, { scroll = true } = {}) {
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
  renderRecords(report);
  renderDrivers(report);
  renderCsa(report);
  renderCost(report);

  $('#report').hidden = false;
  if (scroll) $('#report').scrollIntoView({ behavior: 'smooth', block: 'start' });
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

function dateField(label, name, value) {
  return `<label class="field"><span class="field-label">${esc(label)}</span><input type="date" name="${name}" value="${esc(value || '')}" /></label>`;
}

function textField(label, name, value, maxlength = 120) {
  return `<label class="field"><span class="field-label">${esc(label)}</span><input type="text" name="${name}" value="${esc(value || '')}" maxlength="${maxlength}" /></label>`;
}

function yearField(label, name, value) {
  return `<label class="field"><span class="field-label">${esc(label)}</span><input type="number" name="${name}" min="1990" max="2100" step="1" value="${value ?? ''}" /></label>`;
}

function passwordField(label, name, value) {
  return `<label class="field"><span class="field-label">${esc(label)}</span><input type="password" name="${name}" value="${esc(value || '')}" autocomplete="off" maxlength="64" /></label>`;
}

// What FMCSA publishes about the filings themselves, from MOTUS (the system that
// replaced Licensing & Insurance in May 2026). Shown before the form so a carrier can
// see the filing it already has next to the dates it has to add.
function filingsBlock(report) {
  const m = report.carrier && report.carrier.motus;
  if (!m) return '';
  const rows = [];

  if (m.coverageOnFile) {
    rows.push(
      '<li><b>' +
        usd(m.coverageOnFile) +
        '</b> liability insurance on file' +
        (m.requiredCoverage ? ' against ' + usd(m.requiredCoverage) + ' required' : '') +
        (m.insurer ? ' — ' + esc(m.insurer) : '') +
        (m.policyEffective ? ', effective ' + fmtDate(m.policyEffective) : '') +
        '</li>',
    );
  } else if (m.requiredCoverage) {
    rows.push('<li>Required minimum coverage for this authority: <b>' + usd(m.requiredCoverage) + '</b></li>');
  }

  if (m.boc3) {
    rows.push(
      '<li>BOC-3 process agent on file' +
        (m.boc3.agent ? ': <b>' + esc(m.boc3.agent) + '</b>' : '') +
        (m.boc3.city ? ' (' + esc(m.boc3.city) + (m.boc3.state ? ', ' + esc(m.boc3.state) : '') + ')' : '') +
        '</li>',
    );
  }

  if (m.granted) {
    rows.push(
      '<li>Authority granted <b>' +
        fmtDate(m.granted) +
        '</b>' +
        (m.authorityTypes && m.authorityTypes.length ? ' — ' + esc(m.authorityTypes.join('; ')) : '') +
        '</li>',
    );
  }

  if (m.orders && m.orders.length) {
    rows.push(
      '<li><b>' +
        esc(m.orders[0].type) +
        '</b>' +
        (m.orders[0].effective ? ' effective ' + fmtDate(m.orders[0].effective) : '') +
        '</li>',
    );
  }

  if (!rows.length) return '';
  return `
    <div class="safety-block">
      <p class="eyebrow">What FMCSA publishes about this authority (MOTUS)</p>
      <ul class="about-list">${rows.join('')}</ul>
    </div>`;
}

function renderRecords(report) {
  const p = report.profile || {};
  const missing = report.unverified || [];

  $('#panel-records').innerHTML = `
    <form id="records-form" class="records-form" autocomplete="off">
      ${filingsBlock(report)}
      <h3 class="form-title">Your records</h3>
      <p class="muted small form-intro">
        FMCSA does not publish these ${missing.length ? '— ' + missing.length + ' item' + (missing.length === 1 ? ' is' : 's are') + ' not confirmed yet' : ''}. Enter them from your own files and the score and calendar update immediately.
      </p>
      <div class="form-grid">
        ${dateField('Insurance expiry (BMC-91/91X)', 'insuranceExpiry', p.insuranceExpiry)}
        ${textField('Insurance carrier', 'insuranceCarrier', p.insuranceCarrier)}
        ${yearField('UCR registration year', 'ucrYear', p.ucrYear)}
        ${yearField('IRP registration year', 'irpYear', p.irpYear)}
        <label class="field">
          <span class="field-label">BOC-3 process agent</span>
          <select name="boc3Filed">
            <option value="">Not sure yet</option>
            <option value="yes"${p.boc3Filed === 'yes' ? ' selected' : ''}>Filed</option>
            <option value="no"${p.boc3Filed === 'no' ? ' selected' : ''}>Not filed</option>
          </select>
        </label>
        ${textField('Process agent name', 'boc3Agent', p.boc3Agent)}
        ${dateField('Authority granted', 'authorityGranted', p.authorityGranted)}
        ${passwordField('Edit code', 'editCode', editCode())}
      </div>
      <div class="records-actions">
        <button class="btn primary" type="submit">Save records</button>
        <span class="muted small" id="records-status">${
          p.updatedAt ? 'Last saved ' + new Date(p.updatedAt).toLocaleString('en-US') : 'Nothing saved yet'
        }</span>
        <p class="form-error" id="records-error" hidden></p>
      </div>
      <p class="muted small">Dates and a carrier name only — no policy numbers, licence numbers or SSNs. Saving needs the edit code for this deployment; it is remembered in this browser.</p>
    </form>`;

  wireRecordsForm();
}

function wireRecordsForm() {
  const form = $('#records-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorEl = $('#records-error');
    errorEl.hidden = true;
    const data = new FormData(form);
    rememberEditCode(String(data.get('editCode') || '').trim());

    const payload = {
      insuranceExpiry: data.get('insuranceExpiry') || null,
      insuranceCarrier: data.get('insuranceCarrier') || null,
      ucrYear: data.get('ucrYear') || null,
      irpYear: data.get('irpYear') || null,
      boc3Filed: data.get('boc3Filed') || null,
      boc3Agent: data.get('boc3Agent') || null,
      authorityGranted: data.get('authorityGranted') || null,
    };

    try {
      const res = await fetch('/api/carrier/' + encodeURIComponent(state.report.dot) + '/profile', {
        method: 'PUT',
        headers: writeHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not save the records.');
      renderReport(body, { scroll: false });
      selectTab('records');
      const status = $('#records-status');
      if (status) status.textContent = 'Saved just now';
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
    }
  });
}

function renderDrivers(report) {
  const table = report.drivers.length
    ? `
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Driver</th><th>CDL</th><th>Medical card</th><th>Last MVR</th><th>Clearinghouse</th><th></th></tr>
        </thead>
        <tbody>${report.drivers
          .map(
            (d) => `
          <tr>
            <td>${esc(d.name)}</td>
            ${dateCell(d.cdlExpiry, d.cdlDays, 30)}
            ${dateCell(d.medCardExpiry, d.medDays, 30)}
            ${agoCell(d.mvrDays, 365)}
            ${agoCell(d.clearinghouseDays, 365)}
            <td class="actions-cell"><button class="btn ghost tiny" type="button" data-driver-id="${esc(d.id)}">Remove</button></td>
          </tr>`,
          )
          .join('')}</tbody>
      </table>
    </div>`
    : '<div class="empty">No drivers tracked for this carrier. Driver qualification files are the most common audit finding.</div>';

  $('#panel-drivers').innerHTML =
    table +
    `
    <form id="driver-form" class="records-form driver-form" autocomplete="off">
      <h3 class="form-title">Add a driver</h3>
      <div class="form-grid">
        ${textField('Driver name', 'name', '', 80)}
        ${dateField('CDL expiry', 'cdlExpiry')}
        ${dateField('DOT medical card expiry', 'medCardExpiry')}
        ${dateField('Last MVR review', 'mvrDate')}
        ${dateField('Last Clearinghouse query', 'clearinghouseQueryDate')}
        ${passwordField('Edit code', 'editCode', editCode())}
      </div>
      <div class="records-actions">
        <button class="btn primary" type="submit">Add driver</button>
        <p class="form-error" id="driver-error" hidden></p>
      </div>
      <p class="muted small">Dates only. Rigdue does not store licence numbers or test results.</p>
    </form>`;

  wireDriverForm();

  document.querySelectorAll('[data-driver-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Remove this driver and their dates?')) return;
      try {
        const res = await fetch(
          '/api/carrier/' + encodeURIComponent(state.report.dot) + '/drivers/' + encodeURIComponent(btn.dataset.driverId),
          { method: 'DELETE', headers: writeHeaders() },
        );
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Could not remove the driver.');
        renderReport(body, { scroll: false });
        selectTab('drivers');
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function dateCell(iso, days, warn) {
  if (!iso) return '<td class="num">—</td>';
  const cls = days < 0 ? 'late' : days <= warn ? 'soon' : 'ok';
  return `<td class="num"><span class="pill ${cls}">${days < 0 ? dayLabel(days) : fmtDate(iso)}</span></td>`;
}

function agoCell(daysLeft, limit) {
  if (daysLeft === null || daysLeft === undefined) return '<td class="num">—</td>';
  const ago = Math.abs(daysLeft);
  const cls = ago > limit ? 'late' : ago > limit - 30 ? 'soon' : 'ok';
  return `<td class="num"><span class="pill ${cls}">${ago}d ago</span></td>`;
}

function wireDriverForm() {
  const form = $('#driver-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorEl = $('#driver-error');
    errorEl.hidden = true;
    const data = new FormData(form);
    rememberEditCode(String(data.get('editCode') || '').trim());

    const payload = {
      name: data.get('name') || '',
      cdlExpiry: data.get('cdlExpiry') || null,
      medCardExpiry: data.get('medCardExpiry') || null,
      mvrDate: data.get('mvrDate') || null,
      clearinghouseQueryDate: data.get('clearinghouseQueryDate') || null,
    };

    try {
      const res = await fetch('/api/carrier/' + encodeURIComponent(state.report.dot) + '/drivers', {
        method: 'POST',
        headers: writeHeaders({ 'content-type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not add the driver.');
      renderReport(body, { scroll: false });
      selectTab('drivers');
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
    }
  });
}

async function renderCost(report) {
  const panel = $('#panel-cost');
  if (!panel) return;

  const prefs = costPrefs();
  panel.innerHTML = `
    <form class="records-form" id="cost-form" autocomplete="off">
      <h3 class="form-title">Cost per mile on diesel</h3>
      <p class="muted small form-intro">
        The fuel side is priced from the national weekly average; everything else is your own number.
        Nothing here is saved to a server — these four values stay in this browser.
      </p>
      <div class="form-grid">
        <label class="field"><span class="field-label">Diesel price ($/gal)</span><input id="cost-diesel" type="number" min="0" max="15" step="0.001" value="${prefs.diesel ?? ''}" /></label>
        <label class="field"><span class="field-label">Miles per gallon</span><input id="cost-mpg" type="number" min="1" max="15" step="0.1" value="${prefs.mpg}" /></label>
        <label class="field"><span class="field-label">Miles per month</span><input id="cost-miles" type="number" min="0" step="100" value="${prefs.miles}" /></label>
        <label class="field"><span class="field-label">Other cost per mile (optional)</span><input id="cost-other" type="number" min="0" step="0.01" value="${prefs.other}" /></label>
      </div>
      <p class="muted small">
        “Other” is everything that is not fuel: maintenance, tyres, insurance, tolls, truck payment. Rigdue does not
        know your numbers for those, so it will not invent them.
      </p>
    </form>
    <div class="safety-block">
      <p class="eyebrow">Your cost per mile</p>
      <div class="safety-strip" id="cost-out"></div>
      <p class="muted small" id="cost-source">Loading the EIA diesel price…</p>
    </div>`;

  const fuel = state.fuel === undefined ? await loadFuel() : state.fuel;
  state.fuel = fuel;
  const diesel = fuel && fuel.diesel;

  const dieselInput = $('#cost-diesel');
  if (dieselInput && !dieselInput.value && diesel) dieselInput.value = diesel.usdPerGallon;

  const source = $('#cost-source');
  if (source) {
    source.innerHTML = diesel
      ? 'U.S. weekly average from the Energy Information Administration, week of ' +
        fmtDate(diesel.asOf) +
        '. <a class="text-link" href="' +
        esc(diesel.sourceUrl) +
        '" rel="noopener" target="_blank">Source</a>. Override it with your own fuel price.'
      : 'The EIA price is unavailable right now — enter your own diesel price above.';
  }

  const update = () => {
    const price = Number(($('#cost-diesel') || {}).value) || 0;
    const mpg = Number(($('#cost-mpg') || {}).value) || 0;
    const miles = Number(($('#cost-miles') || {}).value) || 0;
    const other = Number(($('#cost-other') || {}).value) || 0;

    const fuelPerMile = price > 0 && mpg > 0 ? price / mpg : null;
    const allIn = fuelPerMile === null ? null : fuelPerMile + other;
    const monthly = fuelPerMile === null ? null : fuelPerMile * miles;

    const cells = [
      [price > 0 ? '$' + price.toFixed(2) : '—', 'Diesel per gallon'],
      [fuelPerMile === null ? '—' : '$' + fuelPerMile.toFixed(2), 'Fuel per mile'],
      [allIn === null ? '—' : '$' + allIn.toFixed(2), 'All-in per mile'],
      [monthly === null ? '—' : '$' + Math.round(monthly).toLocaleString('en-US'), 'Fuel per month'],
    ];

    const out = $('#cost-out');
    if (out) {
      out.innerHTML = cells
        .map(([value, label]) => `<div class="safety-cell"><div class="safety-n">${value}</div><div class="safety-l">${label}</div></div>`)
        .join('');
    }

    saveCostPrefs({ diesel: price || null, mpg, miles, other });
  };

  ['#cost-diesel', '#cost-mpg', '#cost-miles', '#cost-other'].forEach((selector) => {
    const el = $(selector);
    if (el) el.addEventListener('input', update);
  });
  update();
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
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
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

function wireContactForm() {
  const form = $('#contact-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = $('#contact-status');
    const errorEl = $('#contact-error');
    status.textContent = '';
    errorEl.hidden = true;
    const data = new FormData(form);

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: data.get('name') || '',
          email: data.get('email') || '',
          dot: data.get('dot') || '',
          message: data.get('message') || '',
          website: data.get('website') || '',
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not send the message.');
      form.reset();
      status.textContent = body.emailed
        ? 'Message sent. We read every one and reply to the address you gave.'
        : 'Message saved. Email delivery is not configured yet, so it will be picked up from the database.';
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
    }
  });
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
wireContactForm();
loadChips();
