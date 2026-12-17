const $ = (sel) => document.querySelector(sel);

const state = { report: null, carriers: [], dashboard: [], fuel: undefined };
// The session is an HttpOnly cookie, so the page only ever learns who is signed in.
const authState = { user: null };
// The safety tables are read after the report is on screen, so this tracks the one lookup in
// flight and which carrier it belongs to.
const safetyState = { dot: null, loading: false };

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
  // The recall lookup costs an NHTSA round trip per truck, so it runs when the tab is
  // opened rather than during the carrier lookup.
  if (name === 'equipment' && state.report) loadEquipment(state.report.dot);
}

function renderReport(report, { scroll = true } = {}) {
  state.report = report;
  // A different carrier means the truck list has to be looked up again.
  if (equipmentState.dot !== report.dot) {
    equipmentState.dot = null;
    equipmentState.data = null;
    equipmentState.error = null;
    equipmentState.loading = false;
  }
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
    authState.user ? 'prepared for ' + authState.user.email : null,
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
  paintEquipment();
  renderCost(report);

  paintReportNotice(report);

  // The binder is a signed-in, owner-only page: it carries the uploaded proof, which a stranger
  // who looked the carrier up must not reach.
  const binder = $('#binder-link');
  if (binder) {
    const allowed = Boolean(authState.user) && !report.locked;
    binder.hidden = !allowed;
    if (allowed) binder.href = '/api/carrier/' + encodeURIComponent(report.dot) + '/binder';
  }
  const binderNote = $('#binder-note');
  if (binderNote) {
    binderNote.hidden = !(authState.user && !report.locked);
    binderNote.textContent =
      'The binder adds the driver dates and the files you uploaded to the report, in the order an auditor asks for them.';
  }

  $('#report').hidden = false;
  // A slide link such as "#check/drivers" asked for one tab. Open it on the first report.
  if (pendingTab) selectTab(pendingTab);
  if (scroll) $('#report').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Two things a returning account should see before the gap list: what moved since the last
// look, and whether this account may change anything at all.
function paintReportNotice(report) {
  const el = $('#report-notice');
  if (!el) return;
  const bits = [];
  if (report.locked) {
    bits.push(`<p class="notice-line"><b>Read-only record.</b> ${esc(report.lockedNote || '')}</p>`);
  }
  const since = report.sinceLastVisit;
  if (since) {
    const delta = Number(since.scoreDelta) || 0;
    const parts = [
      delta === 0
        ? 'Score unchanged since ' + fmtDate(String(since.at || '').slice(0, 10)) + '.'
        : `Score ${delta > 0 ? 'up' : 'down'} ${Math.abs(delta)} point${Math.abs(delta) === 1 ? '' : 's'} since ${fmtDate(
            String(since.at || '').slice(0, 10),
          )}.`,
    ];
    if (since.added && since.added.length) parts.push('New: ' + since.added.map((a) => a.title).join('; ') + '.');
    if (since.closed && since.closed.length) {
      parts.push(`${since.closed.length} item${since.closed.length === 1 ? '' : 's'} no longer listed.`);
    }
    bits.push(`<p class="notice-line"><b>Since your last visit.</b> ${esc(parts.join(' '))}</p>`);
  }
  el.innerHTML = bits.join('');
  el.hidden = !bits.length;
}

function renderGaps(report) {
  if (!report.gaps.length) {
    const doneNote = report.doneCount
      ? `<p class="muted small">${report.doneCount} item${report.doneCount === 1 ? '' : 's'} marked done. <button class="text-link" type="button" id="show-done">Show them again</button></p>`
      : '';
    $('#panel-overview').innerHTML =
      '<div class="empty">Nothing overdue and nothing due in the next 12 months. That is rare — check the calendar anyway.</div>' +
      doneNote;
    wireDoneControls(report);
    return;
  }

  $('#panel-overview').innerHTML =
    report.gaps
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
        ${
          g.wait
            ? `<span class="wait-tag">Waiting on ${esc(g.wait.note)}${g.wait.until ? ' to ' + fmtDate(g.wait.until) : ''}</span>`
            : ''
        }
        <span class="source">${esc(g.source)}</span>
        ${authState.user ? `<button class="btn tiny done-btn" type="button" data-done="${esc(g.key)}">Mark done</button>` : ''}
        ${
          authState.user
            ? `<button class="text-link small" type="button" data-wait="${esc(g.key)}">${g.wait ? 'Change' : 'Waiting on…'}</button>`
            : ''
        }
        ${g.wait && authState.user ? `<button class="text-link small" type="button" data-unwait="${esc(g.key)}">Clear</button>` : ''}
        <button class="text-link small problem-btn" type="button" data-problem="${esc(g.key)}" data-problem-title="${esc(g.title)}">Something is wrong here</button>
      </div>
    </article>`,
      )
      .join('') +
    (report.doneCount
      ? `<p class="muted small done-note">${report.doneCount} item${report.doneCount === 1 ? '' : 's'} marked done on this account. <button class="text-link" type="button" id="show-done">Show them again</button></p>`
      : '');

  wireDoneControls(report);
}

// A tester can say a single check is wrong without leaving the report. The note goes to the
// feedback table; the email is optional and only used to answer them.
function wireProblemButtons(report) {
  document.querySelectorAll('#panel-overview [data-problem]').forEach((button) => {
    button.addEventListener('click', () => toggleProblemForm(button, report));
  });
}

function toggleProblemForm(button, report) {
  const card = button.closest('.gap');
  if (!card) return;
  const open = card.querySelector('.problem-form');
  if (open) {
    open.remove();
    return;
  }

  const form = document.createElement('form');
  form.className = 'problem-form';
  form.innerHTML = `
    <label class="field"><span class="field-label">What is wrong with this check?</span>
      <textarea name="note" rows="3" maxlength="1200" required placeholder="For example: this date is wrong, or this item does not apply to me."></textarea></label>
    <label class="field"><span class="field-label">Your email (optional, so we can reply)</span>
      <input type="email" name="email" maxlength="120" value="${esc((authState.user && authState.user.email) || '')}" /></label>
    <div class="problem-actions">
      <button class="btn primary" type="submit">Send</button>
      <button class="text-link" type="button" data-cancel>Cancel</button>
      <span class="problem-status small" role="status"></span>
    </div>`;

  form.querySelector('[data-cancel]').addEventListener('click', () => form.remove());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = form.querySelector('.problem-status');
    const note = form.querySelector('[name="note"]').value.trim();
    const email = form.querySelector('[name="email"]').value.trim();
    if (note.length < 3) {
      status.textContent = 'Please write a few words.';
      return;
    }
    status.textContent = 'Sending…';
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          page: 'report',
          dot: report.dot,
          itemKey: button.dataset.problem,
          itemTitle: button.dataset.problemTitle,
          note,
          email,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not send that.');
      form.querySelector('textarea').value = '';
      status.textContent = 'Thank you. Saved.';
    } catch (err) {
      status.textContent = err.message;
    }
  });

  card.appendChild(form);
  form.querySelector('textarea').focus();
}

function wireDoneControls(report) {
  wireProblemButtons(report);
  document.querySelectorAll('#panel-overview [data-done]').forEach((button) => {
    button.addEventListener('click', () => setDone(button.dataset.done, true));
  });
  document.querySelectorAll('#panel-overview [data-wait]').forEach((button) => {
    button.addEventListener('click', () => setWait(button.dataset.wait, report));
  });
  document.querySelectorAll('#panel-overview [data-unwait]').forEach((button) => {
    button.addEventListener('click', () => clearWait(button.dataset.unwait));
  });
  const show = $('#show-done');
  if (show) {
    show.addEventListener('click', async () => {
      const keys = report.doneKeys || [];
      await Promise.all(
        keys.map((key) =>
          fetch('/api/carrier/' + encodeURIComponent(report.dot) + '/done/' + encodeURIComponent(key), { method: 'DELETE' }),
        ),
      );
      loadReport(report.dot);
    });
  }
}

// Park an item on a person or a company. The item stays in the list and in the score: parking is
// how a carrier records "the insurer has it" without pretending the deadline is closed.
async function setWait(key, report) {
  if (!state.report) return;
  const current = (report.gaps.find((g) => g.key === key) || {}).wait || {};
  const note = window.prompt('Who or what are you waiting on? For example: the insurer, the agent, the state.', current.note || '');
  if (note === null) return;
  if (!note.trim()) {
    await clearWait(key);
    return;
  }
  const until = window.prompt('Until which date? Use 2027-03-01, or leave this empty.', current.until || '');
  if (until === null) return;
  try {
    const res = await fetch(
      '/api/carrier/' + encodeURIComponent(state.report.dot) + '/wait/' + encodeURIComponent(key),
      { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ note: note.trim(), until: until.trim() || null }) },
    );
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not park that item.');
    renderReport(body, { scroll: false });
    selectTab('overview');
  } catch (err) {
    alert(err.message);
  }
}

async function clearWait(key) {
  if (!state.report) return;
  try {
    const res = await fetch(
      '/api/carrier/' + encodeURIComponent(state.report.dot) + '/wait/' + encodeURIComponent(key),
      { method: 'DELETE' },
    );
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not clear that.');
    renderReport(body, { scroll: false });
    selectTab('overview');
  } catch (err) {
    alert(err.message);
  }
}

async function setDone(key, on) {
  if (!state.report) return;
  try {
    const res = await fetch(
      '/api/carrier/' + encodeURIComponent(state.report.dot) + '/done/' + encodeURIComponent(key),
      { method: on ? 'PUT' : 'DELETE' },
    );
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not save that.');
    renderReport(body, { scroll: false });
    selectTab('overview');
    loadDashboard();
  } catch (err) {
    const errorEl = $('#error');
    errorEl.textContent = err.message;
    errorEl.hidden = false;
  }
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

// FMCSA's filing next to the carrier's own dates. A disagreement is worth more than either one
// alone, so it is shown above the form rather than buried in the gap list.
function filingsCheckBlock(report) {
  const items = report.filingsCheck || [];
  if (!items.length) return '';
  const label = { warning: 'Check this', info: 'Note', unknown: 'Unknown' };
  return `
    <div class="safety-block filings-check">
      <p class="eyebrow">FMCSA's filing against your records</p>
      <ul class="about-list">${items
        .map((item) => `<li class="check-${esc(item.level)}"><b>${esc(label[item.level] || 'Note')}:</b> ${esc(item.text)}</li>`)
        .join('')}</ul>
    </div>`;
}

function renderRecords(report) {
  const p = report.profile || {};
  const missing = report.unverified || [];

  $('#panel-records').innerHTML = `
    <form id="records-form" class="records-form" autocomplete="off">
      ${filingsCheckBlock(report)}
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
          <tr><th>Driver</th><th>CDL</th><th>Medical card</th><th>Last MVR</th><th>Clearinghouse</th><th>File</th><th></th></tr>
        </thead>
        <tbody>${report.drivers
          .map(
            (d) => `
          <tr>
            <td>${esc(d.name)}${
              d.dq && d.dq.missing.length
                ? `<br /><span class="muted small">Missing: ${esc(d.dq.missing.join(', '))}</span>`
                : ''
            }</td>
            ${dateCell(d.cdlExpiry, d.cdlDays, 30)}
            ${dateCell(d.medCardExpiry, d.medDays, 30)}
            ${agoCell(d.mvrDays, 365)}
            ${agoCell(d.clearinghouseDays, 365)}
            <td class="num"><span class="pill ${d.dq && d.dq.percent >= 100 ? 'ok' : d.dq && d.dq.percent >= 50 ? 'soon' : 'late'}">${
              d.dq ? d.dq.done + '/' + d.dq.total : '—'
            }</span></td>
            <td class="actions-cell">
              ${d.id ? `<button class="btn ghost tiny" type="button" data-driver-link="${esc(d.id)}">Send link</button>` : ''}
              <button class="btn ghost tiny" type="button" data-driver-id="${esc(d.id)}">Remove</button>
            </td>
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
      <p class="muted small">
        Dates only. Rigdue does not store licence numbers or test results. <b>Send link</b> makes a one-use address so
        the driver can enter their own dates from a phone, or photograph the medical card. It lasts 7 days and stops
        after the driver saves.
      </p>
    </form>`;

  wireDriverForm();

  document.querySelectorAll('[data-driver-link]').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const res = await fetch(
          '/api/carrier/' + encodeURIComponent(state.report.dot) + '/drivers/' + encodeURIComponent(button.dataset.driverLink) + '/link',
          { method: 'POST' },
        );
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Could not make the link.');
        try {
          await navigator.clipboard.writeText(body.url);
          alert('Link for ' + body.driver + ' copied. Send it to the driver. It works once and lasts ' + body.days + ' days.');
        } catch {
          window.prompt('Send this link to ' + body.driver + '. It works once and lasts ' + body.days + ' days:', body.url);
        }
      } catch (err) {
        alert(err.message);
      } finally {
        button.disabled = false;
      }
    });
  });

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

// The SMS snapshot: measured rate per BASIC, FMCSA's own alert flag, and the rows behind it.
function renderSmsStrip(sms) {
  const t = sms && sms.totals;
  if (!t) return '';
  const cells = [
    [t.inspections ?? '—', 'Inspections, 24 months'],
    [t.vehicleOosRate === null || t.vehicleOosRate === undefined ? '—' : t.vehicleOosRate + '%', 'Vehicle out-of-service rate'],
    [t.vehicleOos ?? '—', 'Vehicle out of service'],
    [t.driverOos ?? '—', 'Driver out of service'],
    [sms.alertCount ? String(sms.alertCount) : '0', 'BASIC alerts'],
  ];
  return `
    <div class="safety-block">
      <p class="eyebrow">Safety measurement from FMCSA</p>
      <div class="safety-strip">
        ${cells
          .map(([value, label]) => `<div class="safety-cell"><div class="safety-n">${esc(value)}</div><div class="safety-l">${esc(label)}</div></div>`)
          .join('')}
      </div>
    </div>`;
}

function renderCsa(report) {
  const sms = report.sms;
  const smsBasics = (sms && sms.basics) || [];
  const byKey = new Map(smsBasics.map((b) => [b.key, b]));

  const rows = report.basics
    .map((b) => {
      const s = byKey.get(b.key) || null;
      const measure = s && s.measure !== null && s.measure !== undefined ? s.measure : null;
      const withViolations = s && s.withViolations !== null && s.withViolations !== undefined ? s.withViolations : null;
      const alert = Boolean(s && s.alert);
      const pct = b.percentile === null || b.percentile === undefined ? null : b.percentile;

      const badge = alert
        ? '<span class="badge-alert">FMCSA alert</span>'
        : pct === null
          ? '<span class="basic-pct">no alert</span>'
          : `<span class="basic-pct">${pct}</span>`;

      return `
      <div class="basic ${b.over || alert ? 'over' : ''}">
        <div class="basic-head">
          <h3>${esc(b.label)}</h3>
          ${badge}
        </div>
        <p class="measure">
          ${measure === null ? 'No measured rate published for this carrier' : 'Measure <b>' + esc(measure) + '</b>'}
          ${withViolations ? '· from ' + esc(withViolations) + ' inspection' + (withViolations === 1 ? '' : 's') + ' with violations' : ''}
        </p>
        <p class="meaning">${esc(b.meaning)}</p>
        <p class="fix">If it moves: ${esc(b.fix)}</p>
      </div>`;
    })
    .join('');

  const crashes = sms && sms.crashes ? sms.crashes : null;
  const crashBlock = crashes
    ? `
    <div class="basic ${crashes.fatalities ? 'over' : ''}">
      <div class="basic-head">
        <h3>Crash Indicator</h3>
        <span class="basic-pct">${crashes.total} reportable</span>
      </div>
      <p class="measure">
        ${crashes.truncated ? 'At least ' : ''}${crashes.total} reportable crash${crashes.total === 1 ? '' : 'es'} in the window ·
        ${crashes.fatalities} fatalit${crashes.fatalities === 1 ? 'y' : 'ies'} ·
        ${crashes.injuries} injur${crashes.injuries === 1 ? 'y' : 'ies'} ·
        ${crashes.towAway} tow-away
      </p>
      ${
        crashes.recent && crashes.recent.length
          ? `<ul class="about-list recall-list">${crashes.recent
              .map(
                (c) =>
                  `<li>${fmtDate(c.date)} in ${esc(c.state || '—')} — ${esc(c.weather || 'weather not recorded')}, ${esc(
                    c.road || 'road surface not recorded',
                  )}${c.citation ? ', citation issued' : ''}${c.hazmat ? ', hazmat released' : ''}</li>`,
              )
              .join('')}</ul>`
          : ''
      }
    </div>`
    : '';

  const recent = sms && sms.recent ? sms.recent : [];
  const inspectionBlock = recent.length
    ? `
    <div class="safety-block">
      <p class="eyebrow">Recent roadside inspections</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>State</th><th>Inspection</th><th>What was written</th><th>OOS</th></tr></thead>
          <tbody>${recent
            .map(
              (row) => `
            <tr>
              <td>${fmtDate(row.date)}</td>
              <td>${esc(row.state || '—')}</td>
              <td>${esc(row.level || '—')}</td>
              <td class="viol-cell">${
                row.violations && row.violations.length
                  ? row.violations
                      .map((v) => `<b title="${esc(v.code || '')}">${esc(v.code || '—')}</b> ${esc(v.desc || v.basic || '')}`)
                      .join('<br>')
                  : '<span class="muted">No violations</span>'
              }</td>
              <td class="num">${row.oos ? '<span class="pill late">out</span>' : '<span class="pill ok">no</span>'}</td>
            </tr>`,
            )
            .join('')}</tbody>
        </table>
      </div>
      ${sms.truncated ? '<p class="muted small">Showing the most recent inspections; this carrier has more than the lookup reads at once.</p>' : ''}
    </div>`
    : '';

  const repeat = sms && sms.repeat ? sms.repeat.filter((r) => r.count >= 2) : [];
  const repeatBlock = repeat.length
    ? `
    <div class="safety-block">
      <p class="eyebrow">What keeps coming back</p>
      <ul class="about-list recall-list">
        ${repeat
          .map(
            (r) =>
              `<li><b>${esc(r.code || '—')}</b> ×${esc(r.count)}${r.oosCount ? ', ' + esc(r.oosCount) + ' out of service' : ''} — ${esc(
                r.desc || r.basic || '',
              )}${r.lastDate ? ' <span class="muted">(last ' + fmtDate(r.lastDate) + ')</span>' : ''}</li>`,
          )
          .join('')}
      </ul>
      <p class="muted small">The same defect three or more times is the cheapest thing to fix and the one an auditor reads first.</p>
    </div>`
    : '';

  // The report paints before the four SMS tables answer, so an absent snapshot is "still
  // reading" until the page learns otherwise — never "no safety record".
  const pending = !sms && report.safetyPending;
  const failed = !sms && report.safetyError;
  const empty = !sms || !sms.available || !sms.totals;
  const status = pending
    ? '<div class="empty">Reading this carrier’s FMCSA Safety Measurement System record — inspections, violations and crashes take a few seconds, and the readiness score may move once they land. Everything else on this report is already up.</div>'
    : failed
      ? '<div class="empty">FMCSA did not answer the safety lookup just now. The rest of the report is up; reload to try this tab again.</div>'
      : empty
        ? '<div class="empty">FMCSA has no SMS record for this carrier yet, usually because there are no roadside inspections in the 24-month window.</div>'
        : rows + crashBlock;

  $('#panel-csa').innerHTML =
    renderSafetyStrip(report) +
    renderSmsStrip(sms) +
    status +
    inspectionBlock +
    repeatBlock +
    `<p class="muted" style="font-size:12px">Measures, alert flags and the inspections behind them come from the FMCSA Safety Measurement System published as open data. FMCSA does not publish the percentile rank for anonymous queries, so this tab shows the measure and FMCSA's own alert rather than a rank it would have to invent.</p>`;
}

// ---------------------------------------------------------------- equipment

const equipmentState = { dot: null, data: null, loading: false, error: null };

async function loadEquipment(dot) {
  if (equipmentState.dot === dot && (equipmentState.data || equipmentState.loading)) return;
  equipmentState.dot = dot;
  equipmentState.data = null;
  equipmentState.error = null;
  equipmentState.loading = true;
  paintEquipment();

  try {
    const res = await fetch('/api/equipment/' + encodeURIComponent(dot));
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not load the truck list.');
    equipmentState.data = body;
  } catch (err) {
    equipmentState.error = err.message;
  }
  equipmentState.loading = false;
  paintEquipment();
}

function recallList(recalls) {
  if (!recalls || !recalls.length) return '<p class="muted small">No open recall for this make, model and year.</p>';
  return `<ul class="about-list recall-list">${recalls
    .map(
      (r) =>
        `<li><b>${esc(r.component || 'Recall')}</b>${r.campaign ? ' · ' + esc(r.campaign) : ''}${
          r.date ? ' · ' + fmtDate(r.date) : ''
        }${r.summary ? '<br><span class="muted">' + esc(r.summary) + '</span>' : ''}${
          r.remedy ? '<br><span class="muted">Fix: ' + esc(r.remedy) + '</span>' : ''
        }</li>`,
    )
    .join('')}</ul>`;
}

function paintEquipment() {
  const panel = $('#panel-equipment');
  if (!panel) return;
  const data = equipmentState.data;

  let body = '';
  if (equipmentState.loading) {
    body = '<div class="empty">Reading the VINs from this carrier’s inspections and asking NHTSA for open recalls…</div>';
  } else if (equipmentState.error) {
    body = '<div class="empty">' + esc(equipmentState.error) + '</div>';
  } else if (data) {
    const trucks = data.trucks || [];
    const summary = `
      <div class="safety-block">
        <p class="eyebrow">Equipment from FMCSA inspection records</p>
        <div class="safety-strip">
          <div class="safety-cell"><div class="safety-n">${trucks.length}</div><div class="safety-l">Trucks decoded</div></div>
          <div class="safety-cell"><div class="safety-n">${data.totalRecalls || 0}</div><div class="safety-l">Open recalls</div></div>
          <div class="safety-cell"><div class="safety-n">${trucks.filter((t) => t.recallCount).length}</div><div class="safety-l">Trucks affected</div></div>
        </div>
      </div>`;

    const list = trucks.length
      ? trucks
          .map((t) => {
            if (t.error) {
              return `<div class="basic"><div class="basic-head"><h3>${esc(t.vin)}</h3><span class="basic-pct">not decoded</span></div><p class="meaning">${esc(t.error)}</p></div>`;
            }
            const title = [t.year || '', t.make || '', t.model || ''].filter(Boolean).join(' ') || t.vin;
            const facts = [
              t.vehicleType || null,
              t.bodyClass || null,
              t.gvwr ? 'GVWR ' + t.gvwr : null,
              t.brake ? t.brake + ' brakes' : null,
              t.engine || null,
              t.inspections ? t.inspections + ' inspection' + (t.inspections === 1 ? '' : 's') : null,
            ]
              .filter(Boolean)
              .join(' · ');
            return `
            <div class="basic ${t.recallCount ? 'over' : ''}">
              <div class="basic-head">
                <h3>${esc(title)}</h3>
                <span class="${t.recallCount ? 'badge-alert' : 'basic-pct'}">${t.recallCount ? t.recallCount + ' recall' + (t.recallCount === 1 ? '' : 's') : 'no recalls'}</span>
              </div>
              <p class="measure">VIN ${esc(t.vin)}${facts ? ' · ' + esc(facts) : ''}</p>
              ${recallList(t.recalls)}
            </div>`;
          })
          .join('')
      : '';

    body =
      summary +
      list +
      (data.note ? '<p class="muted small">' + esc(data.note) + '</p>' : '') +
      '<p class="muted small">Recalls are a maintenance obligation, not an FMCSA compliance item, so they never change the readiness score.</p>';
  }

  panel.innerHTML = `
    ${body}
    <form id="vin-form" class="records-form" autocomplete="off">
      <h3 class="form-title">Check any VIN</h3>
      <p class="muted small form-intro">A truck FMCSA has never seen at a scale will not appear above. Decode it here and check its recalls.</p>
      <div class="form-grid">
        <label class="field"><span class="field-label">VIN</span><input name="vin" maxlength="17" placeholder="17 characters" spellcheck="false" /></label>
      </div>
      <div class="records-actions">
        <button class="btn primary" type="submit">Decode and check recalls</button>
        <span class="muted small" id="vin-status"></span>
        <p class="form-error" id="vin-error" hidden></p>
      </div>
    </form>
    <div id="vin-result"></div>`;

  wireVinForm();
}

function wireVinForm() {
  const form = $('#vin-form');
  if (!form) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorEl = $('#vin-error');
    const statusEl = $('#vin-status');
    const out = $('#vin-result');
    errorEl.hidden = true;
    if (out) out.innerHTML = '';
    if (statusEl) statusEl.textContent = 'Looking it up…';

    const vin = String(new FormData(form).get('vin') || '').trim().toUpperCase();
    try {
      const res = await fetch('/api/vin?vin=' + encodeURIComponent(vin));
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not decode that VIN.');
      if (statusEl) statusEl.textContent = '';
      if (out) {
        out.innerHTML = `
          <div class="basic ${body.recallCount ? 'over' : ''}">
            <div class="basic-head">
              <h3>${esc([body.year || '', body.make || '', body.model || ''].filter(Boolean).join(' ') || body.vin)}</h3>
              <span class="${body.recallCount ? 'badge-alert' : 'basic-pct'}">${body.recallCount ? body.recallCount + ' recall' + (body.recallCount === 1 ? '' : 's') : 'no recalls'}</span>
            </div>
            <p class="measure">VIN ${esc(body.vin)}${body.engine ? ' · ' + esc(body.engine) : ''}${body.brake ? ' · ' + esc(body.brake) + ' brakes' : ''}</p>
            ${recallList(body.recalls)}
          </div>`;
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = '';
      errorEl.textContent = err.message;
      errorEl.hidden = false;
    }
  });
}

// The safety half of the report, requested once the page has painted. It returns the whole
// report again (the score depends on FMCSA's BASIC alerts), so the page simply repaints.
async function loadSafety(dot) {
  if (safetyState.loading && safetyState.dot === dot) return;
  safetyState.dot = dot;
  safetyState.loading = true;
  try {
    const res = await fetch('/api/carrier/' + encodeURIComponent(dot) + '/safety');
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Safety lookup failed');
    // The reader may have looked up a different carrier while this was in flight.
    if (state.report && state.report.dot === dot) renderReport(body, { scroll: false });
  } catch (err) {
    if (state.report && state.report.dot === dot) {
      state.report.safetyError = true;
      renderCsa(state.report);
    }
  } finally {
    safetyState.loading = false;
  }
}

async function loadReport(dot) {
  const errorEl = $('#error');
  errorEl.hidden = true;

  // A first lookup reads the FMCSA census, MOTUS and SAFER; the SMS tables are requested after
  // the report renders, so the button says what is happening rather than looking dead.
  const button = $('#lookup button[type="submit"]');
  const label = button ? button.textContent : '';
  if (button) {
    button.disabled = true;
    button.textContent = 'Checking…';
  }

  try {
    const res = await fetch('/api/report/' + encodeURIComponent(dot));
    const body = await res.json();
    if (!res.ok) {
      errorEl.textContent = body.error + (body.hint ? ' — ' + body.hint : '');
      errorEl.hidden = false;
      return;
    }
    renderReport(body);
    if (body.safetyPending) loadSafety(body.dot);
    // The lookup just joined this account's list, so the chips and the account panel move.
    if (authState.user) {
      loadChips();
      loadDashboard();
    }
  } catch (err) {
    errorEl.textContent = 'Could not reach the server. Try again.';
    errorEl.hidden = false;
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = label;
    }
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
    const label = authState.user ? 'Your carriers:' : 'Carriers you have checked:';
    $('#chips').innerHTML = html ? `<span class="chips-label">${label}</span>` + html : '';
    $('#chips')
      .querySelectorAll('.chip')
      .forEach((chip) => chip.addEventListener('click', () => {
        $('#dot').value = chip.dataset.dot;
        loadReport(chip.dataset.dot);
      }));
  } catch {
    $('#chips').innerHTML = '';
  }
  paintAccountCarriers();
}

// ---------- accounts ----------

async function loadAuth() {
  try {
    const res = await fetch('/api/auth/me');
    const body = await res.json();
    authState.user = res.ok ? body.user || null : null;
  } catch {
    authState.user = null;
  }
  paintAccount();

  if (authState.user) {
    // A team invite opened before signing in is accepted now, once there is an account to link.
    const pending = (() => {
      try {
        return sessionStorage.getItem('rigdue-invite');
      } catch {
        return null;
      }
    })();
    if (pending) {
      try {
        sessionStorage.removeItem('rigdue-invite');
      } catch {
        /* private mode */
      }
      try {
        await fetch('/api/team/accept', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token: pending }),
        });
      } catch {
        /* the notice below still explains what to do */
      }
    }
    await loadAccount();
  }
  await loadChips();
}

function notice(text) {
  const box = $('#account-notice');
  if (!box) return;
  $('#account-notice-text').textContent = text || '';
  box.hidden = !text;
}

function roleLabel(role) {
  return role === 'viewer' ? 'view only' : 'editor';
}

function paintDashboard(rows) {
  state.dashboard = rows || [];
  paintCarrierSelects();
  drawDashboard();
}

function drawDashboard() {
  const el = $('#account-dashboard');
  if (!el) return;
  const query = (($('#dash-search') && $('#dash-search').value) || '').trim().toLowerCase();
  const sort = ($('#dash-sort') && $('#dash-sort').value) || 'next';
  let rows = state.dashboard.filter(
    (r) => !query || String(r.legalName || '').toLowerCase().includes(query) || String(r.dot).includes(query),
  );
  const byNext = (r) => (r.next && Number.isFinite(r.next.daysLeft) ? r.next.daysLeft : Infinity);
  if (sort === 'score') rows = rows.slice().sort((a, b) => a.score - b.score);
  else if (sort === 'name') rows = rows.slice().sort((a, b) => String(a.legalName).localeCompare(String(b.legalName)));
  else rows = rows.slice().sort((a, b) => byNext(a) - byNext(b));

  if (!rows.length) {
    el.innerHTML = state.dashboard.length
      ? '<div class="empty">No carrier matches that search.</div>'
      : '<div class="empty">No carriers yet. Check a USDOT number and it appears here.</div>';
    return;
  }
  el.innerHTML = rows
    .map(
      (r) => `
    <article class="dash-card">
      <div class="dash-score ${esc(r.grade)}">${r.score}</div>
      <div class="dash-body">
        <h3>${esc(r.legalName)}</h3>
        <p class="muted small">USDOT ${esc(r.dot)} · ${esc(r.gradeLabel)} · ${esc(roleLabel(r.role))}${
          r.doneCount ? ' · ' + r.doneCount + ' done' : ''
        }</p>
        <p class="small">${
          r.next
            ? esc(r.next.title) + ' — ' + fmtDate(r.next.dueDate) + ' (' + dayLabel(r.next.daysLeft) + ')'
            : 'Nothing due in the next 12 months.'
        }</p>
      </div>
      <button class="btn ghost" type="button" data-open="${esc(r.dot)}">Open</button>
    </article>`,
    )
    .join('');
  el.querySelectorAll('[data-open]').forEach((button) => {
    button.addEventListener('click', () => {
      window.location.hash = '#check';
      $('#dot').value = button.dataset.open;
      loadReport(button.dataset.open);
    });
  });
}

function paintTeam(data) {
  const el = $('#team-list');
  if (!el) return;
  const members = (data && data.members) || [];
  const invites = (data && data.invites) || [];
  const rows = [
    ...members.map(
      (m) => `<li>${esc(m.email)} <span class="muted small">${esc(m.role || 'editor')}</span>
        <button class="text-link" type="button" data-remove="${esc(m.userId)}">Remove</button></li>`,
    ),
    ...invites.map(
      (i) => `<li>${esc(i.email)} <span class="muted small">invited · ${esc(i.role || 'editor')}</span></li>`,
    ),
  ];
  el.innerHTML = rows.length ? rows.join('') : '<li class="muted small">Only you so far.</li>';
  el.querySelectorAll('[data-remove]').forEach((button) => {
    button.addEventListener('click', async () => {
      await fetch('/api/team/remove', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ userId: Number(button.dataset.remove) }),
      });
      await loadAccount();
    });
  });
}

function paintSessions(sessions) {
  const list = $('#session-list');
  if (!list) return;
  const rows = sessions || [];
  const countEl = $('#session-count');
  if (countEl) {
    countEl.textContent =
      rows.length + ' signed-in device' + (rows.length === 1 ? '' : 's') + '. A device is signed out when its session ends.';
  }
  list.innerHTML = rows.length
    ? rows
        .map(
          (s) => `<li>Signed in ${esc(String(s.createdAt || '').slice(0, 10) || 'earlier')}
            <span class="muted small">until ${esc(String(s.expiresAt || '').slice(0, 10))}</span></li>`,
        )
        .join('')
    : '<li class="muted small">No sessions recorded.</li>';
}

// The carrier pickers in the files, binder and broker panels follow the same list as the dashboard.
function paintCarrierSelects() {
  const rows = state.dashboard || [];
  for (const id of ['#document-carrier', '#share-carrier', '#binder-carrier']) {
    const select = $(id);
    if (!select) continue;
    const keep = select.value;
    select.innerHTML = rows.length
      ? rows
          .map((r) => `<option value="${esc(r.dot)}">${esc(r.legalName)} · ${esc(r.dot)}</option>`)
          .join('')
      : '<option value="">No carriers yet</option>';
    if (keep && rows.some((r) => String(r.dot) === keep)) select.value = keep;
  }
}

function paintChanges(changes) {
  const el = $('#change-list');
  if (!el) return;
  el.innerHTML = changes.length
    ? changes
        .map(
          (c) => `<li><b>${esc(c.field.replace(/_/g, ' '))}</b> on USDOT ${esc(c.dot)}: ${esc(c.oldValue ?? 'empty')} → ${esc(
            c.newValue ?? 'empty',
          )} <span class="muted small">${esc(String(c.createdAt || '').slice(0, 10))}</span></li>`,
        )
        .join('')
    : '<li class="muted small">No changes recorded yet.</li>';
}

async function loadDashboard() {
  if (!authState.user) return;
  try {
    const res = await fetch('/api/dashboard');
    const body = await res.json();
    paintDashboard(body.carriers || []);
  } catch {
    /* keep the last cards */
  }
}

async function loadAccount() {
  if (!authState.user) return;
  try {
    const [dash, team, changes, cal, sessions] = await Promise.all([
      fetch('/api/dashboard').then((r) => r.json()),
      fetch('/api/team').then((r) => r.json()),
      fetch('/api/account/changes').then((r) => r.json()),
      fetch('/api/account/calendar').then((r) => r.json()),
      fetch('/api/account/sessions').then((r) => r.json()),
    ]);
    paintDashboard(dash.carriers || []);
    paintTeam(team);
    paintChanges(changes.changes || []);
    paintSessions(sessions.sessions || []);

    const url = cal.url || '';
    const urlEl = $('#calendar-url');
    if (urlEl) urlEl.textContent = url || 'Not created yet.';
    const copy = $('#calendar-copy');
    if (copy) copy.dataset.url = url;

    const first = (dash.carriers || [])[0];
    const exportLink = $('#export-link');
    if (exportLink && first) {
      exportLink.href = '/api/export/' + encodeURIComponent(first.dot) + '.csv';
      exportLink.hidden = false;
      exportLink.title = 'Export USDOT ' + first.dot;
    }

    const toggle = $('#digest-toggle');
    if (toggle) toggle.checked = authState.user.digest !== false;

    const verified = $('#account-verified');
    if (verified) {
      verified.innerHTML = authState.user.verified
        ? 'Email confirmed.'
        : 'Email not confirmed. <button class="text-link" type="button" id="verify-send">Send a confirmation link</button>';
    }

    const mail = $('#mail-status');
    if (mail) {
      mail.textContent = authState.user.mail
        ? 'Email delivery is on for this deployment.'
        : 'Email delivery is not configured on this deployment yet, so no message leaves the site.';
    }

    await Promise.all([loadDocuments(), loadShare()]);
    // The panels are filled now (carrier pickers, file list). A deep link scrolls once more.
    scrollToAccountSection();
  } catch {
    /* the panel keeps what it had */
  }
}

function fileSize(bytes) {
  if (!Number.isFinite(Number(bytes))) return '';
  const n = Number(bytes);
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

async function loadDocuments() {
  const select = $('#document-carrier');
  const list = $('#document-list');
  if (!select || !list) return;
  const dot = select.value;
  if (!dot) {
    list.innerHTML = '<li class="muted small">No carriers yet.</li>';
    return;
  }
  try {
    const res = await fetch('/api/carrier/' + encodeURIComponent(dot) + '/documents');
    const body = await res.json();
    const docs = body.documents || [];
    list.innerHTML = docs.length
      ? docs
          .map(
            (d) => `<li><a class="text-link" href="/api/documents/${encodeURIComponent(d.id)}" target="_blank" rel="noopener">${esc(
              d.name,
            )}</a> <span class="muted small">${esc(fileSize(d.size))} · ${esc(String(d.createdAt || '').slice(0, 10))}</span>
            <button class="text-link" type="button" data-doc-delete="${esc(d.id)}">Delete</button></li>`,
          )
          .join('')
      : '<li class="muted small">No files for this carrier yet.</li>';
    list.querySelectorAll('[data-doc-delete]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        await fetch('/api/documents/' + encodeURIComponent(button.dataset.docDelete), { method: 'DELETE' });
        await loadDocuments();
      });
    });
  } catch {
    list.innerHTML = '<li class="muted small">Could not read the files just now.</li>';
  }
}

function shareUrlEl() {
  return $('#share-url');
}

async function loadShare() {
  const select = $('#share-carrier');
  const urlEl = shareUrlEl();
  if (!select || !urlEl) return;
  const dot = select.value;
  const open = $('#share-open');
  if (!dot) {
    urlEl.textContent = 'No carriers yet.';
    if (open) open.hidden = true;
    return;
  }
  try {
    const res = await fetch('/api/account/share?dot=' + encodeURIComponent(dot));
    const body = await res.json();
    const url = res.ok ? body.url || '' : '';
    urlEl.textContent = url || 'No link yet. Make one to publish this carrier.';
    if (open) {
      open.hidden = !url;
      if (url) open.href = url;
    }
  } catch {
    urlEl.textContent = 'Could not read the link just now.';
  }
}

async function makeShareUrl(rotate) {
  const select = $('#share-carrier');
  if (!select || !select.value) return;
  const res = await fetch('/api/account/share', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ dot: select.value, rotate: Boolean(rotate) }),
  });
  const body = await res.json();
  if (!res.ok) {
    notice(body.error || 'Could not make the link.');
    return;
  }
  const urlEl = shareUrlEl();
  if (urlEl) urlEl.textContent = body.url || '';
  const open = $('#share-open');
  if (open && body.url) {
    open.href = body.url;
    open.hidden = false;
  }
  notice(rotate ? 'New link made. The old one stops working.' : 'Broker link ready.');
}

// The links in the hash: a password reset, an email confirmation, a team invitation.
function authHash() {
  const match = window.location.hash.match(/^#(reset|verify|invite|login)=(.+)$/);
  if (!match) return null;
  return { kind: match[1], token: decodeURIComponent(match[2]) };
}

async function handleAuthHash() {
  const info = authHash();
  if (!info) return;

  if (info.kind === 'reset') {
    const form = $('#reset-form');
    if (form) form.hidden = false;
    form.dataset.token = info.token;
    const signedOut = $('#account-signed-out');
    if (signedOut) signedOut.hidden = true;
    return;
  }

  if (info.kind === 'login') {
    const res = await fetch('/api/auth/login-link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: info.token }),
    });
    const body = await res.json();
    history.replaceState(null, '', '#account');
    if (!body.ok && !body.user) {
      notice(body.error || 'That sign-in link did not work.');
      return;
    }
    await loadAuth();
    notice('Signed in. Your carriers are below.');
    return;
  }

  if (info.kind === 'verify') {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: info.token }),
    });
    const body = await res.json();
    notice(body.ok ? 'Email confirmed. Thank you.' : body.error);
    history.replaceState(null, '', '#account');
    if (body.ok) loadAuth();
    return;
  }

  if (!authState.user) {
    try {
      sessionStorage.setItem('rigdue-invite', info.token);
    } catch {
      /* private mode: the link can be opened again after signing in */
    }
    notice('Sign in or create an account with the invited address. The carriers appear right after that.');
    return;
  }

  const res = await fetch('/api/team/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: info.token }),
  });
  const body = await res.json();
  notice(body.ok ? `Invitation accepted: ${body.carriers} carriers added as ${body.role}.` : body.error);
  history.replaceState(null, '', '#account');
  if (body.ok) loadAuth();
}

function paintAccount() {
  const user = authState.user;
  const nav = $('#nav-account');
  if (nav) nav.textContent = user ? 'My account' : 'Sign in';
  const signedOut = $('#account-signed-out');
  const signedIn = $('#account-signed-in');
  if (signedOut) signedOut.hidden = Boolean(user);
  if (signedIn) signedIn.hidden = !user;
  if (!user) return;
  // A sign-in that came from "#account/team" should still land on that panel.
  window.setTimeout(scrollToAccountSection, 120);
  $('#account-email').textContent = user.email;
  const since = user.createdAt ? String(user.createdAt).slice(0, 10) : '';
  $('#account-since').textContent = since ? 'Member since ' + fmtDate(since) : '';
}

function paintAccountCarriers() {
  const list = $('#account-carriers');
  if (!list) return;
  if (!state.carriers.length) {
    list.innerHTML = '<li class="muted small">No carriers yet. Check a USDOT number and it appears here.</li>';
    return;
  }
  list.innerHTML = state.carriers
    .map((c) => `<li><button class="text-link" type="button" data-dot="${esc(c.dot)}">${esc(c.legalName)} · ${esc(c.dot)}</button></li>`)
    .join('');
  list.querySelectorAll('button[data-dot]').forEach((button) => {
    button.addEventListener('click', () => {
      window.location.hash = '#check';
      $('#dot').value = button.dataset.dot;
      loadReport(button.dataset.dot);
    });
  });
}

async function submitAuth(form, path) {
  const errorEl = form.querySelector('.form-error');
  const button = form.querySelector('button[type="submit"]');
  errorEl.hidden = true;
  const data = new FormData(form);
  const password = String(data.get('password') || '');

  if (path === '/api/auth/register' && password !== String(data.get('confirm') || '')) {
    errorEl.textContent = 'The two passwords are different.';
    errorEl.hidden = false;
    return;
  }

  button.disabled = true;
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: data.get('email') || '', password }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not sign in.');
    form.reset();
    await loadAuth();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.hidden = false;
  } finally {
    button.disabled = false;
  }
}

function wireAuth() {
  const loginForm = $('#login-form');
  const registerForm = $('#register-form');
  if (loginForm) {
    loginForm.addEventListener('submit', (event) => {
      event.preventDefault();
      submitAuth(loginForm, '/api/auth/login');
    });
  }
  if (registerForm) {
    registerForm.addEventListener('submit', (event) => {
      event.preventDefault();
      submitAuth(registerForm, '/api/auth/register');
    });
  }
  const logout = $('#logout-btn');
  if (logout) {
    logout.addEventListener('click', async () => {
      logout.disabled = true;
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
      } catch {
        /* the cookie is cleared server-side when it can be; the panel refreshes below */
      }
      await loadAuth();
      logout.disabled = false;
    });
  }

  const forgot = $('#forgot-btn');
  if (forgot) {
    forgot.addEventListener('click', async () => {
      const field = $('#login-form [name="email"]');
      const email = (field && field.value) || window.prompt('Which email address should the reset link go to?');
      if (!email) return;
      forgot.disabled = true;
      try {
        const res = await fetch('/api/auth/forgot', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const body = await res.json();
        notice(
          body.emailed
            ? 'If that address has an account, a reset link is on its way. It works once and lasts an hour.'
            : 'If that address has an account, a reset link was created. Email delivery is not configured on this deployment yet.',
        );
      } catch {
        notice('Could not reach the server. Try again.');
      } finally {
        forgot.disabled = false;
      }
    });
  }

  const resetForm = $('#reset-form');
  if (resetForm) {
    resetForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = resetForm.querySelector('.form-error');
      const data = new FormData(resetForm);
      errorEl.hidden = true;
      if (String(data.get('password') || '') !== String(data.get('confirm') || '')) {
        errorEl.textContent = 'The two passwords are different.';
        errorEl.hidden = false;
        return;
      }
      try {
        const res = await fetch('/api/auth/reset', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token: resetForm.dataset.token, password: data.get('password') }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Could not save the password.');
        resetForm.reset();
        resetForm.hidden = true;
        history.replaceState(null, '', '#account');
        notice('Password saved. Sign in with the new one.');
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      }
    });
  }

  const teamForm = $('#team-form');
  if (teamForm) {
    teamForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = new FormData(teamForm);
      const status = $('#team-status');
      status.textContent = 'Sending…';
      try {
        const res = await fetch('/api/team/invite', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: data.get('email'), role: data.get('role') }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Could not send the invite.');
        teamForm.reset();
        status.textContent = body.emailed
          ? 'Invitation sent.'
          : 'Invitation ready: ' + body.link + ' — send it yourself, because email is not configured yet.';
        await loadAccount();
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }

  const copy = $('#calendar-copy');
  if (copy) {
    copy.addEventListener('click', async () => {
      const url = copy.dataset.url || '';
      try {
        await navigator.clipboard.writeText(url);
        copy.textContent = 'Copied';
        setTimeout(() => (copy.textContent = 'Copy link'), 1500);
      } catch {
        window.prompt('Copy this link:', url);
      }
    });
  }

  const rotate = $('#calendar-rotate');
  if (rotate) {
    rotate.addEventListener('click', async () => {
      rotate.disabled = true;
      try {
        const res = await fetch('/api/account/calendar', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ rotate: true }),
        });
        const body = await res.json();
        const urlEl = $('#calendar-url');
        if (urlEl) urlEl.textContent = body.url || '';
        if (copy) copy.dataset.url = body.url || '';
        notice('New calendar link made. The old link stops working.');
      } finally {
        rotate.disabled = false;
      }
    });
  }

  const loginLink = $('#login-link-btn');
  if (loginLink) {
    loginLink.addEventListener('click', async () => {
      const field = $('#login-form [name="email"]');
      const email = (field && field.value || '').trim();
      if (!email) {
        notice('Type your email address in the sign-in form first.');
        return;
      }
      loginLink.disabled = true;
      try {
        const res = await fetch('/api/auth/link', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const body = await res.json();
        notice(
          body.emailed
            ? 'If that address has an account, a sign-in link is on its way. It works once and lasts 15 minutes.'
            : 'If that address has an account, a sign-in link was created. Email delivery is not configured on this deployment yet.',
        );
      } catch {
        notice('Could not reach the server. Try again.');
      } finally {
        loginLink.disabled = false;
      }
    });
  }

  const search = $('#dash-search');
  if (search) search.addEventListener('input', drawDashboard);
  const sort = $('#dash-sort');
  if (sort) sort.addEventListener('change', drawDashboard);

  const docSelect = $('#document-carrier');
  if (docSelect) docSelect.addEventListener('change', loadDocuments);
  const shareSelect = $('#share-carrier');
  if (shareSelect) shareSelect.addEventListener('change', loadShare);

  const docForm = $('#document-form');
  if (docForm) {
    docForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = $('#document-error');
      const status = $('#document-status');
      errorEl.hidden = true;
      status.textContent = '';
      const data = new FormData(docForm);
      const file = data.get('file');
      const dot = String(data.get('dot') || '');
      const name = String(data.get('name') || '').trim();
      if (!file || !file.size || !dot) {
        errorEl.textContent = 'Choose a carrier and a file.';
        errorEl.hidden = false;
        return;
      }
      try {
        const encoded = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read that file.'));
          reader.readAsDataURL(file);
        });
        const res = await fetch('/api/carrier/' + encodeURIComponent(dot) + '/documents', {
          method: 'POST',
          headers: writeHeaders({ 'content-type': 'application/json' }),
          body: JSON.stringify({ name: name || file.name, mime: file.type, data: encoded }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Could not upload the file.');
        docForm.reset();
        if (docSelect) docSelect.value = dot;
        status.textContent = 'Uploaded. It is listed below.';
        await loadDocuments();
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      }
    });
  }

  const shareCreate = $('#share-create');
  if (shareCreate) shareCreate.addEventListener('click', () => makeShareUrl(false));
  const shareRotate = $('#share-rotate');
  if (shareRotate) shareRotate.addEventListener('click', () => makeShareUrl(true));
  const shareCopy = $('#share-copy');
  if (shareCopy) {
    shareCopy.addEventListener('click', async () => {
      const urlEl = shareUrlEl();
      const url = (urlEl && urlEl.textContent) || '';
      if (!url || !url.startsWith('http')) {
        notice('Make the link first.');
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
        notice('Broker link copied.');
      } catch {
        window.prompt('Copy this link:', url);
      }
    });
  }

  const testEmail = $('#test-email');
  if (testEmail) {
    testEmail.addEventListener('click', async () => {
      testEmail.disabled = true;
      try {
        const res = await fetch('/api/account/test-email', { method: 'POST' });
        const body = await res.json();
        notice(
          body.sent
            ? 'Test email sent. Check your inbox, and the spam folder.'
            : 'No email was sent: the deployment has no mail key set yet.',
        );
      } catch {
        notice('Could not reach the server.');
      } finally {
        testEmail.disabled = false;
      }
    });
  }

  const toggle = $('#digest-toggle');
  if (toggle) {
    toggle.addEventListener('change', async () => {
      await fetch('/api/account/digest', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ on: toggle.checked }),
      });
      if (authState.user) authState.user.digest = toggle.checked;
    });
  }

  const preview = $('#digest-preview');
  if (preview) {
    preview.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/digest/preview');
        const body = await res.json();
        const note = $('#digest-note');
        if (note) note.textContent = body.subject ? body.subject + '\n\n' + body.text : 'Nothing to send yet.';
      } catch {
        /* leave the note */
      }
    });
  }

  const passwordForm = $('#password-form');
  if (passwordForm) {
    passwordForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = $('#password-error');
      errorEl.hidden = true;
      const data = new FormData(passwordForm);
      if (String(data.get('next') || '') !== String(data.get('confirm') || '')) {
        errorEl.textContent = 'The two new passwords are different.';
        errorEl.hidden = false;
        return;
      }
      const button = passwordForm.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        const res = await fetch('/api/account/password', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ current: data.get('current'), next: data.get('next') }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Could not save the password.');
        passwordForm.reset();
        notice('Password saved. The other devices are signed out.');
        await loadAccount();
      } catch (err) {
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      } finally {
        button.disabled = false;
      }
    });
  }

  const revoke = $('#session-revoke');
  if (revoke) {
    revoke.addEventListener('click', async () => {
      revoke.disabled = true;
      try {
        const res = await fetch('/api/account/sessions', { method: 'POST' });
        const body = await res.json();
        notice(
          body.removed
            ? body.removed + ' other device' + (body.removed === 1 ? ' was' : 's were') + ' signed out.'
            : 'No other device was signed in.',
        );
        await loadAccount();
      } catch {
        notice('Could not reach the server.');
      } finally {
        revoke.disabled = false;
      }
    });
  }

  const binderOpen = $('#binder-open');
  if (binderOpen) {
    binderOpen.addEventListener('click', () => {
      const select = $('#binder-carrier');
      if (!select || !select.value) {
        notice('Check a carrier first, then the binder has something to print.');
        return;
      }
      window.open('/api/carrier/' + encodeURIComponent(select.value) + '/binder', '_blank', 'noopener');
    });
  }

  document.addEventListener('click', async (event) => {
    const verify = event.target.closest && event.target.closest('#verify-send');
    if (!verify) return;
    verify.disabled = true;
    try {
      const res = await fetch('/api/auth/verify/send', { method: 'POST' });
      const body = await res.json();
      notice(
        body.emailed
          ? 'Confirmation link sent. It lasts an hour.'
          : 'A confirmation link was created. Email delivery is not configured on this deployment yet.',
      );
    } catch {
      notice('Could not reach the server.');
    }
    verify.disabled = false;
  });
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
const printSheets = $('#print-sheets');
if (printSheets) printSheets.addEventListener('click', () => window.print());

// A company name is easier to remember than a USDOT number, and a new carrier may not have one
// on the door yet. The results are the real records, so a click just runs the normal lookup.
function wireNameSearch() {
  const form = $('#name-search');
  const results = $('#name-results');
  if (!form || !results) return;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = ($('#company-name').value || '').trim();
    if (name.length < 3) {
      results.hidden = false;
      results.innerHTML = '<p class="muted small">Type at least three letters of the company name.</p>';
      return;
    }
    results.hidden = false;
    results.innerHTML = '<p class="muted small">Searching the FMCSA census…</p>';
    try {
      const res = await fetch('/api/search?name=' + encodeURIComponent(name));
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'That search did not work.');
      const rows = body.results || [];
      results.innerHTML = rows.length
        ? rows
            .map(
              (r) => `<button class="chip name-chip" type="button" data-name-dot="${esc(r.dot)}">
                ${esc(r.legalName)} · ${esc(r.dot)}${r.state ? ' · ' + esc(r.state) : ''}${
                  r.powerUnits ? ' · ' + esc(r.powerUnits) + ' units' : ''
                }</button>`,
            )
            .join('')
        : '<p class="muted small">No carrier matches that name. Try fewer words, or the USDOT number.</p>';
      results.querySelectorAll('[data-name-dot]').forEach((chip) => {
        chip.addEventListener('click', () => {
          $('#dot').value = chip.dataset.nameDot;
          results.hidden = true;
          loadReport(chip.dataset.nameDot);
        });
      });
    } catch (err) {
      results.innerHTML = '<p class="muted small">' + esc(err.message) + '</p>';
    }
  });
}

// The rule set and its review date, from the same module that scores the report.
async function loadRules() {
  const body = $('#rules-body');
  if (!body || body.dataset.loaded) return;
  try {
    const data = await fetch('/api/rules').then((r) => r.json());
    body.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>Check</th><th>Source</th><th>Last reviewed</th></tr></thead>
      <tbody>${(data.rules || [])
        .map(
          (r) => `<tr><td>${esc(r.title)}</td><td class="muted small">${esc(r.source)}</td><td>${fmtDate(r.reviewed)}</td></tr>`,
        )
        .join('')}</tbody></table></div>`;
    const changes = $('#rules-changes');
    if (changes) {
      changes.innerHTML = (data.changes || [])
        .map((c) => `<li><b>${fmtDate(c.date)}</b> — ${esc(c.text)}</li>`)
        .join('');
    }
    const reviewed = $('#rules-reviewed');
    if (reviewed) {
      reviewed.textContent = 'The whole set was last read against the regulation on ' + fmtDate(data.reviewed) + '.';
    }
    body.dataset.loaded = '1';
  } catch {
    body.innerHTML = '<p class="muted">Could not read the rule set just now.</p>';
  }
}

// Top-level views: the compliance check, the product page and the team page. The hash is the
// source of truth, so /#about and /#about-us can be linked to directly.
const VIEWS = {
  app: 'view-app',
  about: 'view-about',
  aboutus: 'view-aboutus',
  features: 'view-features',
  account: 'view-account',
  checklists: 'view-checklists',
  rules: 'view-rules',
};
const VIEW_HASH = {
  app: '#check',
  about: '#about',
  aboutus: '#about-us',
  features: '#features',
  account: '#account',
  checklists: '#checklists',
  rules: '#rules',
};

// Report tabs and account panels that a feature slide can link straight to.
const REPORT_TABS = ['overview', 'calendar', 'records', 'drivers', 'csa', 'equipment', 'cost'];
const ACCOUNT_SECTIONS = ['calendar', 'team', 'email', 'files', 'broker', 'binder', 'password', 'changes'];
let pendingTab = null;

function currentView() {
  const hash = window.location.hash;
  if (hash === '#about') return 'about';
  if (hash === '#about-us') return 'aboutus';
  if (/^#checklists(\/(driver|audit))?$/.test(hash)) return 'checklists';
  if (hash === '#rules') return 'rules';
  if (hash === '#account' || /^#account\/[a-z]+$/.test(hash) || /^#(reset|verify|invite|login)=/.test(hash)) return 'account';
  if (hash === '#features' || /^#features\/\d{1,2}$/.test(hash)) return 'features';
  // A share link like /features/31 (the Worker puts that slide in the preview card) opens the tour.
  // An explicit hash (for example #rules from the menu) still wins over the path.
  if (!hash && /^\/features\/\d{1,2}\/?$/.test(window.location.pathname)) return 'features';
  const feat = new URLSearchParams(window.location.search).get('feat');
  if (!hash && /^\d{1,2}$/.test(feat || '')) return 'features';
  return 'app';
}

// The slide button for an account panel lands on that panel, not the top of a long page.
function scrollToAccountSection() {
  const match = window.location.hash.match(/^#account\/([a-z]+)$/);
  if (!match || !ACCOUNT_SECTIONS.includes(match[1])) return;
  const el = document.getElementById('sec-' + match[1]);
  if (!el || el.offsetParent === null) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 78;
  window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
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

  const hash = window.location.hash;
  const tabMatch = hash.match(/^#check\/([a-z]+)$/);
  const tab = tabMatch && REPORT_TABS.includes(tabMatch[1]) ? tabMatch[1] : null;
  let landsOnTarget = false;

  // "#check/drivers" opens that report tab. Before a carrier is looked up, the tab is remembered
  // and opens as soon as the report appears.
  if (view === 'app') {
    pendingTab = tab;
    if (tab && state.report) {
      const report = $('#report');
      if (report && !report.hidden) {
        selectTab(tab);
        const top = report.getBoundingClientRect().top + window.scrollY - 78;
        window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
        landsOnTarget = true;
      }
    }
  }

  // "#account/files" opens the account view, scrolled to that panel once it paints.
  if (view === 'account' && /^#account\/[a-z]+$/.test(hash)) {
    const el = document.getElementById('sec-' + hash.split('/')[1]);
    if (el && el.offsetParent !== null) landsOnTarget = true;
    window.setTimeout(scrollToAccountSection, 80);
    window.setTimeout(scrollToAccountSection, 420);
  }

  if (view === 'rules') loadRules();
  if (window.__rigdueRouted && !landsOnTarget) window.scrollTo({ top: 0, behavior: 'smooth' });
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
  window.addEventListener('hashchange', () => {
    applyRoute();
    openDeepLink();
  });
  applyRoute();
}

// Links in the digest, the reminders and the calendar use /#check?dot=264184. Without this the
// link would open the app and stop at an empty lookup box.
function openDeepLink() {
  const match = window.location.hash.match(/^#check\?dot=(\d+)$/);
  if (!match) return;
  if (state.report && String(state.report.dot) === match[1]) return;
  $('#dot').value = match[1];
  loadReport(match[1]);
}

wireTabs();
wireNav();
wireContactForm();
wireNameSearch();
wireAuth();
loadAuth()
  .then(handleAuthHash)
  .then(openDeepLink);
