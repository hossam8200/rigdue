// The Features page: one full-screen slide for every feature listed on the About page.
// Each slide has its own picture. The copy lives here so the HTML stays short.
const FEATURES = [
  {
    tag: 'Report',
    title: 'Readiness score',
    text: 'A 0–100 score with a Ready / Needs attention / Action needed grade, so the state of the authority is one number before it is twenty rows.',
    img: '01-readiness-score',
    alt: 'Rigdue report for Sunrise Logistics LLC: readiness score 89, Ready, with gap counts',
  },
  {
    tag: 'Report',
    title: 'Severity-ranked gaps',
    text: 'Critical, warning and upcoming items, each with what is wrong, why it costs money, and the concrete next step.',
    img: '02-severity-gaps',
    alt: 'Rigdue gap list: medical card and CDL expiry dates with severity and next steps',
  },
  {
    tag: 'Calendar',
    title: 'Twelve-month calendar',
    text: 'Every dated obligation for the next year — insurance renewal, MCS-150, UCR, audit window, CDL and medical expiries — in the order they will hit.',
    img: '03-twelve-month-calendar',
    alt: 'Rigdue 12-month calendar listing dated obligations by month',
  },
  {
    tag: 'Drivers',
    title: 'Driver file tracker',
    text: 'CDL, DOT medical card, annual MVR and Clearinghouse annual query per driver, with days remaining.',
    img: '04-driver-file-tracker',
    alt: 'Rigdue Drivers tab with CDL, medical card, MVR and Clearinghouse dates for two drivers',
  },
  {
    tag: 'Safety',
    title: 'Safety (CSA) review',
    text: "All seven BASICs with the measured rate, FMCSA's own alert flag, the inspections and violations behind it, and the usual cause and fix for each one.",
    img: '05-safety-csa-review',
    alt: 'Rigdue report with the Safety (CSA) tab selected and the inspection totals',
  },
  {
    tag: 'Report',
    title: 'Printable snapshot',
    text: 'A one-page PDF-style summary a carrier can hand to a broker, an insurer or a new-entrant auditor.',
    img: '06-printable-snapshot',
    alt: 'Rigdue report actions with the Download snapshot (PDF) button',
  },
  {
    tag: 'Account',
    title: 'Sign in and saved carriers',
    text: 'An account keeps your carriers, entered dates and edits between visits. A password or a one-use email link signs you in; the link needs email delivery. The FMCSA lookup stays open to anyone.',
    img: '07-sign-in-saved-carriers',
    alt: 'Rigdue sign-in and create-account forms',
  },
  {
    tag: 'Account',
    title: 'Dashboard',
    text: 'Every carrier you keep in one place, with its score, its next deadline and how many items are already closed.',
    img: '08-dashboard',
    alt: 'Rigdue account dashboard showing carriers with scores and next deadlines',
  },
  {
    tag: 'Calendar',
    title: 'Calendar feed',
    text: 'Subscribe once to a private web address and each dated obligation lands in Google, Apple or Outlook calendar, with a reminder 14 days ahead.',
    img: '09-calendar-feed',
    alt: 'Rigdue account page with the private calendar subscription link',
  },
  {
    tag: 'Report',
    title: 'Done tracking',
    text: 'Mark an item done and the score recalculates at once. Show it again if the situation changes.',
    img: '10-done-tracking',
    alt: 'Rigdue gap list with Mark done buttons and one item marked done',
  },
  {
    tag: 'Team',
    title: 'Team seats',
    text: 'Invite a partner, bookkeeper or consultant to the same carrier list, as editor or view-only. The invite arrives by email when the site can send mail.',
    img: '11-team-seats',
    alt: 'Rigdue account page with the Share with your team invite form',
  },
  {
    tag: 'Team',
    title: 'Monday digest',
    text: 'One email each Monday with what is due in the next 30 days for each carrier, sent to every account that turns it on. It needs email delivery to send.',
    img: '12-monday-digest',
    alt: 'Rigdue Monday digest preview for each carrier',
  },
  {
    tag: 'Records',
    title: 'Export',
    text: "The full report as a CSV or JSON file for a broker, an insurer or an accountant. A report opened while signed in is marked \"prepared for\" that account.",
    img: '13-export',
    alt: 'Rigdue account page with the Export CSV button',
  },
  {
    tag: 'Records',
    title: 'Printable checklists',
    text: 'The driver qualification file and the new-entrant audit file as sheets you can print and tick off.',
    img: '14-printable-checklists',
    alt: 'Rigdue printable checklists: driver qualification file and new-entrant audit',
  },
  {
    tag: 'Records',
    title: 'Change log',
    text: 'Every date you enter or change is recorded, with the old value, the new value and the day.',
    img: '15-change-log',
    alt: 'Rigdue recent changes log with old and new values and dates',
  },
  {
    tag: 'Calendar',
    title: 'Dated reminders',
    text: 'An email as each deadline comes within 90, 30 and 7 days, once for each deadline. It needs email delivery to send.',
    img: '16-dated-reminders',
    alt: 'Rigdue Email and data section with the Monday email and reminder toggle',
  },
  {
    tag: 'Team',
    title: 'One owner per carrier',
    text: 'The first account that checks a carrier owns it, and its dates. A second account can read the report; it changes dates only when the owner invites it.',
    img: '17-one-owner-carrier',
    alt: 'Key with a tag on a closed file cabinet',
  },
  {
    tag: 'Records',
    title: 'Files with the dates',
    text: 'Upload the insurance certificate, medical cards and MVRs to the carrier, up to 1.4 MB each and twenty files per carrier, and keep the proof beside the deadline.',
    img: '18-files-with-dates',
    alt: 'Rigdue Files for your carriers upload form and list',
  },
  {
    tag: 'Filing',
    title: 'Broker status page',
    text: 'A read-only web page with authority, insurance dates and open items that you can send to a broker, an insurer or a shipper.',
    img: '19-broker-status-page',
    alt: 'Rigdue Broker link section with a read-only page link',
  },
  {
    tag: 'Account',
    title: 'Search, sort and what changed',
    text: 'Find a carrier by name or USDOT, sort by the next deadline, and see what moved since your last visit.',
    img: '20-search-sort-changed',
    alt: 'Rigdue dashboard with the carrier search box and sort selector',
  },
  {
    tag: 'Account',
    title: 'Search by company name',
    text: 'A new carrier knows its name before its USDOT number, so the public census file can be searched by name and gives back the matching numbers.',
    img: '21-search-by-name',
    alt: 'Rigdue home page with company-name search results for sunrise logistics',
  },
  {
    tag: 'Drivers',
    title: 'Driver self-service link',
    text: 'Send one driver a one-use address. They enter their own CDL, medical card, MVR and Clearinghouse dates, and can attach a photo of the card, from a phone.',
    img: '22-driver-link',
    alt: 'Rigdue driver self-service page for James Carter with date fields and a photo upload',
  },
  {
    tag: 'Drivers',
    title: 'Driver file meter',
    text: 'Each driver shows the four file items Rigdue can see, from 0/4 to 4/4, with the missing one named.',
    img: '23-driver-file-meter',
    alt: 'Rigdue Drivers tab showing the 4/4 file meter for each driver',
  },
  {
    tag: 'Filing',
    title: 'Filing check',
    text: "FMCSA's insurance filing is compared with the insurer and renewal date you entered, and a disagreement is named before it costs the authority.",
    img: '24-file-checks',
    alt: 'Rigdue Your records tab with the FMCSA filing compared with entered dates',
  },
  {
    tag: 'Filing',
    title: 'Insurance filing page',
    text: 'A plain-English guide to financial responsibility, with a working USDOT check of the coverage on file, the required minimum and the BOC-3 agent.',
    img: '25-insurance-filing',
    alt: 'Rigdue insurance filing page showing coverage on file, required minimum and BOC-3 agent',
  },
  {
    tag: 'Rules',
    title: 'Rule review page',
    text: 'Every check with its citation, the date it was last read against the regulation, and what changed since.',
    img: '26-rule-review',
    alt: 'Rigdue rule review page listing checks, sources and last reviewed dates',
  },
  {
    tag: 'Records',
    title: 'Audit binder',
    text: 'One printable set — carrier record, open items with the next step, driver dates and the proof on file — in the order an auditor asks.',
    img: '27-audit-binder',
    alt: 'Rigdue printable audit binder for Sunrise Logistics LLC',
  },
  {
    tag: 'Report',
    title: 'Waiting on someone',
    text: 'Park an item on the insurer or an agent, with a date. It stays in the list and in the score, so parking never hides a deadline.',
    img: '28-waiting-on-someone',
    alt: 'Rigdue gap list with an item marked as waiting on the insurer',
  },
  {
    tag: 'Account',
    title: 'Password and devices',
    text: 'Change the password while signed in, see the signed-in devices, and sign the others out.',
    img: '29-password-devices',
    alt: 'Rigdue Password and devices section with the password form and signed-in device',
  },
  {
    tag: 'Records',
    title: 'Download everything',
    text: 'Every carrier, date, driver and file name in one JSON file, so the records are not locked in.',
    img: '30-download-everything',
    alt: 'Rigdue account page with the Audit binder section and Download everything (JSON) button',
  },
  {
    tag: 'Rules',
    title: 'Twenty-three cited checks',
    text: 'Each item names its source — a regulation or the FMCSA record behind it — so nothing here is an unexplained opinion.',
    img: '31-cited-checks',
    alt: 'Rigdue rule review table of cited checks and sources',
  },
  {
    tag: 'Safety',
    title: 'Real CSA data',
    text: "The measured rate per BASIC, FMCSA's own alert flag, the inspections and violations behind it in plain English, and the defects written up again and again.",
    img: '32-real-csa-data',
    alt: 'Rigdue Safety (CSA) tab showing the measured rate and alert status per BASIC',
  },
  {
    tag: 'Safety',
    title: 'Trucks and recalls',
    text: "The VINs from the carrier's roadside inspections, decoded, with every open NHTSA safety recall on those make, model and year trucks.",
    img: '33-trucks-recalls',
    alt: 'Mechanic inspecting a truck engine with a flashlight',
  },
  {
    tag: 'Report',
    title: 'Tester feedback',
    text: 'Every gap check has a "Something is wrong here" button, and the audit binder has a note box. What a tester sends is saved, with the page and the check, so a wrong date can be fixed from the report itself.',
    img: '34-tester-feedback',
    alt: 'Rigdue feedback form opened on a gap check',
  },
  {
    tag: 'Report',
    title: 'Cost per mile',
    text: 'The national diesel price plus your own miles, miles per gallon and other cost, to show fuel cost per mile and the all-in number. Your numbers stay in your browser.',
    img: '35-cost-per-mile',
    alt: 'Rigdue Cost per mile tab with diesel price and cost fields',
  },
  {
    tag: 'Data',
    title: 'Real carrier data',
    text: 'Any USDOT number resolves against the FMCSA public census file and the SAFER snapshot — legal name, USDOT status, operating authority, MCS-150 date, and 24 months of roadside inspections and crashes.',
    img: '36-real-carrier-data',
    alt: 'Rigdue report header with FMCSA carrier name, USDOT, MC number, state and authority status',
  },
];

// Each slide ends with a link to the exact screen where that feature lives.
// "#check/<tab>" opens that report tab; "#account/<section>" opens that account panel.
const CTA = {
  score: { go: '#check', label: 'Check a carrier' },
  gaps: { go: '#check', label: 'Open the gap list' },
  calendar: { go: '#check/calendar', label: 'Open the 12-month calendar' },
  drivers: { go: '#check/drivers', label: 'Open the driver files' },
  csa: { go: '#check/csa', label: 'Open the Safety (CSA) tab' },
  snapshot: { go: '#check', label: 'Open the printable snapshot' },
  signin: { go: '#account', label: 'Sign in or create an account' },
  dashboard: { go: '#account', label: 'Open your dashboard' },
  calendarFeed: { go: '#account/calendar', label: 'Open the calendar feed' },
  done: { go: '#check', label: 'Mark an item done' },
  team: { go: '#account/team', label: 'Invite your team' },
  digest: { go: '#account/email', label: 'Open the Monday email settings' },
  export: { go: '#account/email', label: 'Open the CSV export' },
  checklists: { go: '#checklists', label: 'Open the printable checklists' },
  changes: { go: '#account/changes', label: 'Open the change log' },
  reminders: { go: '#account/email', label: 'Open the reminder settings' },
  owner: { go: '#account', label: 'Open your account' },
  files: { go: '#account/files', label: 'Upload a file' },
  broker: { go: '#account/broker', label: 'Make a broker link' },
  search: { go: '#account', label: 'Search your carriers' },
  name: { go: '#check', label: 'Search by company name' },
  driverLink: { go: '#check/drivers', label: 'Send a driver link' },
  driverMeter: { go: '#check/drivers', label: 'Open the driver files' },
  filing: { go: '#check/records', label: 'Open the filing check' },
  insurance: { go: '/insurance', label: 'Open the insurance filing page' },
  rules: { go: '#rules', label: 'Open the rule set' },
  binder: { go: '#account/binder', label: 'Open the audit binder' },
  waiting: { go: '#check', label: 'Park an item on someone' },
  password: { go: '#account/password', label: 'Open password and devices' },
  downloadAll: { go: '#account/binder', label: 'Download everything' },
  cited: { go: '#rules', label: 'See all cited checks' },
  csaData: { go: '#check/csa', label: 'Open the Safety (CSA) tab' },
  trucks: { go: '#check/equipment', label: 'Open trucks and recalls' },
  feedback: { go: '#check', label: 'Report a wrong check' },
  cost: { go: '#check/cost', label: 'Open cost per mile' },
  data: { go: '#check', label: 'Check a USDOT number' },
};
// One key per feature, in the same order as FEATURES.
const CTA_KEYS = [
  'score', 'gaps', 'calendar', 'drivers', 'csa', 'snapshot',
  'signin', 'dashboard', 'calendarFeed', 'done', 'team', 'digest',
  'export', 'checklists', 'changes', 'reminders', 'owner', 'files',
  'broker', 'search', 'name', 'driverLink', 'driverMeter', 'filing',
  'insurance', 'rules', 'binder', 'waiting', 'password', 'downloadAll',
  'cited', 'csaData', 'trucks', 'feedback', 'cost', 'data',
];

const deck = document.getElementById('feat-deck');
const topbar = document.querySelector('.topbar');
// The static list in the HTML stays for search engines and for a visitor without JavaScript.
const fallback = document.getElementById('feat-fallback');

if (deck && FEATURES.length) {
  if (fallback) fallback.hidden = true;
  const esc = (value) =>
    String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const pad = (n) => String(n).padStart(2, '0');
  const total = FEATURES.length;
  // On a save-data plan or a very slow line, send only the 800px copy.
  const saveData = (() => {
    const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!c) return false;
    return Boolean(c.saveData) || /(^|-)2g$/.test(String(c.effectiveType || ''));
  })();
  // Small 800px copy for phones, full 1392px copy for wide screens. The browser picks one.
  const media = (slug) =>
    saveData
      ? `src="/img/features/sm/${slug}.jpg"`
      : `src="/img/features/sm/${slug}.jpg" srcset="/img/features/sm/${slug}.jpg 800w, /img/features/${slug}.jpg 1392w" sizes="100vw"`;

  deck.innerHTML = FEATURES.map((feature, i) => {
    const label = `${i + 1} of ${total}: ${esc(feature.title)}`;
    const cta = CTA[CTA_KEYS[i]] || CTA.score;
    const first = i === 0;
    return `<article class="feat-slide" data-index="${pad(i + 1)}" role="group" aria-roledescription="slide" aria-label="${label}">
        <img class="feat-media" ${media(feature.img)} alt="${esc(feature.alt)}" width="1392" height="752" loading="${first ? 'eager' : 'lazy'}"${first ? ' fetchpriority="high"' : ''} decoding="async" />
        <span class="feat-scrim" aria-hidden="true"></span>
        <span class="feat-big" aria-hidden="true">${pad(i + 1)}</span>
        <div class="feat-body">
          <p class="feat-kicker"><span class="feat-tag">${esc(feature.tag)}</span><span class="feat-of">Feature ${pad(i + 1)} / ${total}</span></p>
          <h2>${esc(feature.title)}</h2>
          <p class="feat-text">${esc(feature.text)}</p>
          <div class="feat-foot">
            <p class="feat-note"><span class="feat-live" aria-hidden="true"></span>Live in Rigdue</p>
            <div class="feat-actions">
              <a class="feat-cta" href="${cta.go}">${esc(cta.label)} <span aria-hidden="true">→</span></a>
              <button class="feat-share" type="button" data-share="${pad(i + 1)}" aria-label="Copy the link to feature ${i + 1}: ${esc(feature.title)}">Copy link</button>
            </div>
          </div>
        </div>
      </article>`;
  }).join('');

  const bar = document.getElementById('feat-progress');
  const count = document.getElementById('feat-count');
  const prev = document.getElementById('feat-prev');
  const next = document.getElementById('feat-next');
  const rail = document.getElementById('feat-rail');
  const stage = document.getElementById('feat-stage');
  const menuBtn = document.getElementById('feat-menu-btn');
  const menu = document.getElementById('feat-menu');
  const menuList = document.getElementById('feat-menu-list');
  const menuClose = document.getElementById('feat-menu-close');
  const menuSearch = document.getElementById('feat-menu-search');
  const menuTags = document.getElementById('feat-menu-tags');
  const menuCount = document.getElementById('feat-menu-count');
  const intro = document.getElementById('feat-intro');
  const introStart = document.getElementById('feat-intro-start');
  const live = document.getElementById('feat-live');
  const view = stage?.closest('[id^="view-"]');

  if (rail) {
    rail.innerHTML = FEATURES.map(
      (feature, i) =>
        `<button type="button" tabindex="-1" aria-hidden="true" data-go="${i}" aria-label="Go to ${esc(feature.title)}"></button>`
    ).join('');
  }
  if (menuList) {
    menuList.innerHTML = FEATURES.map(
      (feature, i) =>
        `<li><a href="#features/${pad(i + 1)}" data-go-slide="${i}" data-tag="${esc(feature.tag)}"><span class="feat-menu-num" aria-hidden="true">${pad(i + 1)}</span><span class="feat-menu-tag">${esc(feature.tag)}</span><span class="feat-menu-name">${esc(feature.title)}</span></a></li>`
    ).join('');
  }

  const slides = Array.from(deck.querySelectorAll('.feat-slide'));
  const dots = rail ? Array.from(rail.children) : [];
  const menuItems = menuList ? Array.from(menuList.querySelectorAll('[data-go-slide]')) : [];

  // ---- Menu search and tag filters ----
  const tags = ['All', ...Array.from(new Set(FEATURES.map((f) => f.tag)))];
  let activeTag = 'All';
  if (menuTags) {
    menuTags.innerHTML = tags
      .map(
        (tag) =>
          `<button type="button" class="feat-chip${tag === 'All' ? ' is-on' : ''}" data-tag-filter="${esc(tag)}" aria-pressed="${tag === 'All'}">${esc(tag)}</button>`
      )
      .join('');
  }
  const chipButtons = menuTags ? Array.from(menuTags.querySelectorAll('[data-tag-filter]')) : [];
  const filterMenu = () => {
    const query = (menuSearch?.value || '').trim().toLowerCase();
    let shown = 0;
    menuItems.forEach((item, i) => {
      const f = FEATURES[i];
      const li = item.closest('li');
      const tagOk = activeTag === 'All' || f.tag === activeTag;
      const textOk = !query || `${f.title} ${f.text} ${f.tag}`.toLowerCase().includes(query);
      const on = tagOk && textOk;
      if (li) li.hidden = !on;
      if (on) shown += 1;
    });
    if (menuCount) {
      menuCount.textContent = shown === total ? `All ${total} features` : `${shown} of ${total} features`;
    }
  };
  const resetMenuFilters = () => {
    activeTag = 'All';
    if (menuSearch) menuSearch.value = '';
    chipButtons.forEach((b) => {
      const on = b.dataset.tagFilter === 'All';
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    filterMenu();
  };
  menuSearch?.addEventListener('input', filterMenu);
  menuTags?.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-tag-filter]');
    if (!chip) return;
    activeTag = chip.dataset.tagFilter;
    chipButtons.forEach((b) => {
      const on = b === chip;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    filterMenu();
  });
  filterMenu();

  // The deck fills the screen below the top bar, whatever its height is on this screen.
  // A short screen (a phone in landscape, a small window, a zoomed page) gets the full height it has.
  const fit = () => {
    if (!stage) return;
    const top = Math.round(stage.getBoundingClientRect().top + window.scrollY);
    const viewport = document.documentElement.clientHeight || window.innerHeight;
    const height = Math.max(1, Math.round(viewport - top));
    stage.style.setProperty('--feat-h', `${height}px`);
  };

  const isVisible = () => !view || !view.hidden;

  const currentIndex = () => {
    const height = deck.clientHeight || 1;
    return Math.min(total - 1, Math.max(0, Math.round(deck.scrollTop / height)));
  };

  // "#features/07" opens slide 7. "/features/7" is the share link the Worker gives a preview card.
  const featFromQuery = () => {
    const raw = new URLSearchParams(window.location.search).get('feat') || '';
    if (!/^\d{1,2}$/.test(raw)) return -1;
    const n = Number(raw);
    return n >= 1 && n <= total ? n - 1 : -1;
  };
  const indexFromHash = () => {
    const match = (window.location.hash || '').match(/^#features\/(\d{1,2})$/);
    if (match) {
      const n = Number(match[1]);
      return n >= 1 && n <= total ? n - 1 : -1;
    }
    // A shared link /features/31 opens slide 31. The Worker puts that slide in the preview card.
    const path = (window.location.pathname || '').match(/^\/features\/(\d{1,2})\/?$/);
    if (path) {
      const n = Number(path[1]);
      if (n >= 1 && n <= total) return n - 1;
    }
    const hash = window.location.hash || '';
    if (!hash || hash === '#' || hash === '#features') return featFromQuery();
    return -1;
  };

  const jump = (index, smooth) => {
    const top = Math.max(0, Math.min(total - 1, index)) * deck.clientHeight;
    if (smooth) {
      deck.scrollTo({ top, behavior: 'smooth' });
      return;
    }
    const before = deck.style.scrollBehavior;
    deck.style.scrollBehavior = 'auto';
    deck.scrollTop = top;
    deck.style.scrollBehavior = before;
  };

  // Load the photo of the current slide and its two neighbours. The other 33 wait.
  const warm = (index) => {
    [index - 1, index, index + 1].forEach((i) => {
      const img = slides[i]?.querySelector('img');
      if (img && img.loading === 'lazy') img.loading = 'eager';
    });
  };

  let frame = 0;
  let shown = -1;
  let introDone = false;
  const update = () => {
    frame = 0;
    const index = currentIndex();
    const ratio = (index + 1) / total;
    if (bar) bar.style.width = `${(ratio * 100).toFixed(2)}%`;
    if (count) count.textContent = `${pad(index + 1)} / ${total}`;
    if (prev) {
      prev.disabled = index === 0;
      prev.setAttribute('aria-label', index === 0 ? 'Previous feature' : `Previous feature: ${FEATURES[index - 1].title}`);
    }
    if (next) {
      next.disabled = index === total - 1;
      next.setAttribute(
        'aria-label',
        index === total - 1 ? 'Next feature' : `Next feature: ${FEATURES[index + 1].title}`
      );
    }
    dots.forEach((dot, i) => dot.classList.toggle('is-on', i === index));
    menuItems.forEach((item, i) => {
      item.classList.toggle('is-on', i === index);
      if (i === index) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    });
    // Only the slide on screen can be read and reached by the keyboard.
    slides.forEach((slide, i) => {
      const off = i !== index;
      slide.inert = off;
      slide.setAttribute('aria-hidden', off ? 'true' : 'false');
    });
    if (stage) stage.classList.toggle('is-moved', index > 0);
    if (index > 0 && !introDone) hideIntro();
    if (index === shown) return;
    shown = index;
    warm(index);
    if (live && isVisible()) live.textContent = `Feature ${index + 1} of ${total}: ${FEATURES[index].title}.`;
    if (isVisible()) {
      const want = `#features/${pad(index + 1)}`;
      if (window.location.hash !== want) {
        try {
          window.history.replaceState(null, '', want);
        } catch {
          /* Some sandboxed frames block history changes. The deck still works. */
        }
      }
    }
  };

  const queue = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };

  const move = (direction) => {
    const index = Math.min(total - 1, Math.max(0, currentIndex() + direction));
    deck.scrollTo({ top: index * deck.clientHeight, behavior: 'smooth' });
  };

  // Long jumps (menu, Home, End) land at once. Smooth scrolling across 30 snaps is slow.
  const goTo = (index) => {
    jump(index, false);
  };

  prev?.addEventListener('click', () => move(-1));
  next?.addEventListener('click', () => move(1));
  rail?.addEventListener('click', (event) => {
    const dot = event.target.closest('button[data-go]');
    if (dot) goTo(Number(dot.dataset.go));
  });

  // "Copy link" copies a share address. The "?feat=NN" part lets the Worker put this slide's
  // title and picture in the preview card on WhatsApp, LinkedIn or Slack.
  const shareFlash = (button, text) => {
    const old = button.textContent;
    button.textContent = text;
    button.classList.add('is-done');
    window.setTimeout(() => {
      button.textContent = old;
      button.classList.remove('is-done');
    }, 1800);
  };
  deck.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-share]');
    if (!button) return;
    const n = button.dataset.share;
    const url = `${window.location.origin}/features/${Number(n)}`;
    try {
      await navigator.clipboard.writeText(url);
      shareFlash(button, 'Link copied');
    } catch {
      window.prompt('Copy this link:', url);
    }
    if (live) live.textContent = `Link to feature ${Number(n)} copied.`;
  });

  // The intro veil shows once per visit, until the visitor starts or scrolls.
  const introSeen = () => {
    try {
      return window.sessionStorage.getItem('rigdue-feat-intro') === '1';
    } catch {
      return false;
    }
  };
  const hideIntro = () => {
    if (!intro || introDone) return;
    introDone = true;
    intro.classList.add('is-gone');
    try {
      window.sessionStorage.setItem('rigdue-feat-intro', '1');
    } catch {
      /* Storage is blocked. Hide it for this visit only. */
    }
    window.setTimeout(() => {
      if (intro) intro.hidden = true;
    }, 420);
  };
  const showIntro = () => {
    if (!intro) return;
    if (introSeen() || !isVisible() || currentIndex() > 0) {
      intro.hidden = true;
      introDone = true;
      return;
    }
    introDone = false;
    intro.hidden = false;
    intro.classList.remove('is-gone');
  };
  introStart?.addEventListener('click', () => {
    hideIntro();
    deck.focus({ preventScroll: true });
  });
  // A click anywhere on the veil or a wheel turn also starts the tour.
  intro?.addEventListener('click', (event) => {
    if (event.target === introStart) return;
    hideIntro();
    deck.focus({ preventScroll: true });
  });
  intro?.addEventListener('wheel', hideIntro, { passive: true });

  // The jump menu lists all features in one place, with a search box and tag filters.
  const menuOpen = () => !!menu && !menu.hidden;
  const focusables = () =>
    menu ? Array.from(menu.querySelectorAll('a[href], button:not([disabled]), input:not([disabled])')).filter((el) => el.offsetParent !== null) : [];
  const openMenu = () => {
    if (!menu) return;
    menu.hidden = false;
    menuBtn?.setAttribute('aria-expanded', 'true');
    resetMenuFilters();
    (menuSearch || menuClose || focusables()[0])?.focus();
  };
  const closeMenu = (refocus) => {
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    menuBtn?.setAttribute('aria-expanded', 'false');
    if (refocus) menuBtn?.focus();
  };
  menuBtn?.addEventListener('click', () => (menuOpen() ? closeMenu(true) : openMenu()));
  menuClose?.addEventListener('click', () => closeMenu(true));
  menu?.addEventListener('click', (event) => {
    if (event.target === menu) {
      closeMenu(true);
      return;
    }
    const link = event.target.closest('a[data-go-slide]');
    if (!link) return;
    event.preventDefault();
    const index = Number(link.dataset.goSlide);
    closeMenu(false);
    if (!isVisible()) return;
    jump(index, false);
    deck.focus({ preventScroll: true });
  });
  menu?.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const items = focusables();
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  deck.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', () => {
    fit();
    update();
  });
  window.addEventListener('hashchange', () => {
    if (!isVisible()) return;
    if (!/^#features(\/\d{1,2})?$/.test(window.location.hash)) return;
    const want = indexFromHash();
    if (want >= 0) {
      jump(want, false);
      update();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (!isVisible()) return;
    if (event.key === 'Escape' && menuOpen()) {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (menuOpen()) return;
    const tag = (event.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (event.key === 'ArrowDown' || event.key === 'PageDown') {
      event.preventDefault();
      move(1);
    }
    if (event.key === 'ArrowUp' || event.key === 'PageUp') {
      event.preventDefault();
      move(-1);
    }
    if (event.key === 'Home') {
      event.preventDefault();
      goTo(0);
    }
    if (event.key === 'End') {
      event.preventDefault();
      goTo(total - 1);
    }
  });

  // The view starts hidden, so measure again the moment it is shown.
  if (stage && view && 'MutationObserver' in window) {
    const syncBody = () => document.body.classList.toggle('feat-open', !view.hidden);
    new MutationObserver(() => {
      syncBody();
      if (!view.hidden) {
        fit();
        const want = indexFromHash();
        if (want >= 0) jump(want, false);
        update();
        showIntro();
      } else {
        closeMenu(false);
      }
    }).observe(view, { attributes: true, attributeFilter: ['hidden'] });
    syncBody();
  }
  if (topbar && 'ResizeObserver' in window) new ResizeObserver(fit).observe(topbar);

  fit();
  // A direct load of "#features/31" or "?feat=31" opens slide 31 before the first update writes the hash.
  if (isVisible()) {
    const start = indexFromHash();
    if (start >= 0) jump(start, false);
  }
  update();
  showIntro();
}

// About page: each feature name links to its slide.
if (document.querySelector('#view-about .about-list')) {
  const links = document.querySelectorAll('#view-about .about-list li > b');
  links.forEach((b, i) => {
    if (i >= FEATURES.length) return;
    if (b.querySelector('a')) return;
    const a = document.createElement('a');
    a.href = `#features/${String(i + 1).padStart(2, '0')}`;
    a.textContent = b.textContent.replace(/\.$/, '');
    b.textContent = '';
    b.appendChild(a);
    b.appendChild(document.createTextNode('.'));
  });
}
