// The insurance page reads one public record and paints it. No account, no writes.
const $ = (sel) => document.querySelector(sel);

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function usd(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'not published';
  return '$' + Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function fmtDate(iso) {
  if (!iso) return '—';
  const date = new Date(String(iso).slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(date.getTime())) return String(iso).slice(0, 10);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function set(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function show(selector, on) {
  const el = $(selector);
  if (el) el.hidden = !on;
}

function paint(report) {
  const carrier = report.carrier || {};
  const motus = carrier.motus || {};
  const profile = report.profile || {};
  const status = carrier.authorityStatus || 'unknown';

  set('ins-card-name', carrier.dbaName || carrier.legalName || 'Carrier');
  set('ins-card-status', status.replace(/_/g, ' '));
  const badge = $('#ins-card-status');
  if (badge) badge.className = 'ins-status ' + (status === 'active' ? 'ok' : status === 'unknown' ? '' : 'bad');

  set('ins-coverage', motus.coverageOnFile ? usd(motus.coverageOnFile) : 'no filing published');
  set('ins-required', motus.requiredCoverage ? usd(motus.requiredCoverage) : 'not published');
  set('ins-insurer', motus.insurer || 'no insurer on file');
  set('ins-authority', profile.authorityGranted ? fmtDate(profile.authorityGranted) : carrier.authorityTypes || status.replace(/_/g, ' '));
  set('ins-boc3', motus.boc3 ? (motus.boc3.agent || 'on file') : 'not shown');
  set('ins-expiry', profile.insuranceExpiry ? fmtDate(profile.insuranceExpiry) : 'not confirmed');

  const short = (motus.coverageOnFile && motus.requiredCoverage && motus.coverageOnFile < motus.requiredCoverage);
  set(
    'ins-foot',
    report.filingsCheck && report.filingsCheck.length
      ? report.filingsCheck[0].text
      : short
        ? 'The coverage on file is below the amount this authority requires. Ask the insurer to file an endorsement that meets the minimum.'
        : 'This is what FMCSA publishes today. The renewal date is not published, so it is only known once the carrier enters it.',
  );

  const open = $('#ins-open');
  if (open) {
    open.href = '/#check?dot=' + encodeURIComponent(report.dot);
    open.hidden = false;
  }
  show('.ins-card-foot', true);
}

async function check(dot) {
  const errorEl = $('#ins-error');
  const button = $('#ins-form button[type="submit"]');
  errorEl.hidden = true;
  show('.ins-card-foot', true);
  const label = button ? button.textContent : '';
  if (button) {
    button.disabled = true;
    button.textContent = 'Reading the filing…';
  }
  set('ins-foot', 'Reading the FMCSA filing…');

  try {
    const res = await fetch('/api/report/' + encodeURIComponent(dot));
    const body = await res.json();
    if (!res.ok) {
      errorEl.textContent = body.error || 'That lookup did not work.';
      errorEl.hidden = false;
      set('ins-foot', 'No record was found for that USDOT number.');
      return;
    }
    paint(body);
  } catch {
    errorEl.textContent = 'Could not reach the server. Try again.';
    errorEl.hidden = false;
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = label;
    }
  }
}

const form = $('#ins-form');
if (form) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const dot = String($('#ins-dot').value || '').replace(/\D/g, '');
    if (!dot) {
      const errorEl = $('#ins-error');
      errorEl.textContent = 'Enter a USDOT number (digits only).';
      errorEl.hidden = false;
      return;
    }
    check(dot);
  });
}

// A shared link like /insurance?dot=264184 opens the filing straight away.
const preset = new URLSearchParams(window.location.search).get('dot');
if (preset && /^\d+$/.test(preset)) {
  $('#ins-dot').value = preset;
  check(preset);
}
