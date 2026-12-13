// The Features page: one scroll-snap slide for every feature listed on the About page.
// The slides are built here so the copy lives in one place and the HTML stays short.
const FEATURES = [
  {
    tag: 'Report',
    title: 'Readiness score',
    text: 'A 0–100 score with a Ready / Needs attention / Action needed grade, so the state of the authority is one number before it is twenty rows.',
  },
  {
    tag: 'Report',
    title: 'Severity-ranked gaps',
    text: 'Critical, warning and upcoming items, each with what is wrong, why it costs money, and the concrete next step.',
  },
  {
    tag: 'Calendar',
    title: 'Twelve-month calendar',
    text: 'Every dated obligation for the next year — insurance renewal, MCS-150, UCR, audit window, CDL and medical expiries — in the order they will hit.',
  },
  {
    tag: 'Drivers',
    title: 'Driver file tracker',
    text: 'CDL, DOT medical card, annual MVR and Clearinghouse annual query per driver, with days remaining.',
  },
  {
    tag: 'Safety',
    title: 'Safety (CSA) review',
    text: "All seven BASICs against FMCSA's alert threshold, with the measured rate, the inspections and violations behind it, and the usual cause and fix for each one.",
  },
  {
    tag: 'Report',
    title: 'Printable snapshot',
    text: 'A one-page PDF-style summary a carrier can hand to a broker, an insurer or a new-entrant auditor.',
  },
  {
    tag: 'Account',
    title: 'Sign in and saved carriers',
    text: 'An account keeps your carriers, entered dates and edits between visits. A password or a one-use email link both work. The FMCSA lookup stays open to anyone.',
  },
  {
    tag: 'Account',
    title: 'Dashboard',
    text: 'Every carrier you keep in one place, with its score, its next deadline and how many items are already closed.',
  },
  {
    tag: 'Calendar',
    title: 'Calendar feed',
    text: 'Subscribe once to a private web address and each dated obligation lands in Google, Apple or Outlook calendar, with a reminder 14 days ahead.',
  },
  {
    tag: 'Report',
    title: 'Done tracking',
    text: 'Mark an item done and the score recalculates at once. Show it again if the situation changes.',
  },
  {
    tag: 'Team',
    title: 'Team seats',
    text: 'Invite a partner, bookkeeper or consultant to the same carrier list, as editor or view-only.',
  },
  {
    tag: 'Team',
    title: 'Monday digest',
    text: 'One email each Monday with the deadlines that moved closer, sent to everyone on the account.',
  },
  {
    tag: 'Records',
    title: 'Export',
    text: 'The full report as CSV or JSON, marked "prepared for" a name, for a broker, insurer or accountant.',
  },
  {
    tag: 'Records',
    title: 'Printable checklists',
    text: 'The driver qualification file and the new-entrant audit file as sheets you can print and tick off.',
  },
  {
    tag: 'Records',
    title: 'Change log',
    text: 'Every date you enter or change is recorded, with who did it and when.',
  },
  {
    tag: 'Calendar',
    title: 'Dated reminders',
    text: 'An email as each deadline comes within 90, 30 and 7 days, once for each deadline.',
  },
  {
    tag: 'Team',
    title: 'One owner per carrier',
    text: 'The first account that checks a carrier owns it, and its dates. A second account can read the report; it changes dates only when the owner invites it.',
  },
  {
    tag: 'Records',
    title: 'Files with the dates',
    text: 'Upload the insurance certificate, medical cards and MVRs to the carrier, up to 1.4 MB each, and keep the proof beside the deadline.',
  },
  {
    tag: 'Filing',
    title: 'Broker status page',
    text: 'A read-only web page with authority, insurance dates and open items that you can send to a broker, an insurer or a shipper.',
  },
  {
    tag: 'Account',
    title: 'Search, sort and what changed',
    text: 'Find a carrier by name or USDOT, sort by the next deadline, and see what moved since your last visit.',
  },
  {
    tag: 'Account',
    title: 'Search by company name',
    text: 'A new carrier knows its name before its USDOT number, so the public census file can be searched by name and gives back the matching numbers.',
  },
  {
    tag: 'Drivers',
    title: 'Driver self-service link',
    text: 'Send one driver a one-use address. They enter their own CDL, medical card, MVR and Clearinghouse dates, and can photograph the card, from a phone.',
  },
  {
    tag: 'Drivers',
    title: 'Driver file meter',
    text: 'Each driver shows the four file items Rigdue can see, from 0/4 to 4/4, with the missing one named.',
  },
  {
    tag: 'Filing',
    title: 'Filing check',
    text: "FMCSA's insurance filing, the insurer on it and the renewal date you entered are compared, and a disagreement is named before the authority pays for it.",
  },
  {
    tag: 'Filing',
    title: 'Insurance filing page',
    text: 'A plain-English guide to financial responsibility, with a working USDOT check of the coverage on file, the required minimum and the BOC-3 agent.',
  },
  {
    tag: 'Rules',
    title: 'Rule review page',
    text: 'Every check with its citation, the date it was last read against the regulation, and what changed. The review date is on each report.',
  },
  {
    tag: 'Records',
    title: 'Audit binder',
    text: 'One printable set — carrier record, open items with the next step, driver dates and the proof on file — in the order an auditor asks.',
  },
  {
    tag: 'Report',
    title: 'Waiting on someone',
    text: 'Park an item on the insurer or an agent, with a date. It stays in the list and in the score, so parking never hides a deadline.',
  },
  {
    tag: 'Account',
    title: 'Password and devices',
    text: 'Change the password while signed in, see the signed-in devices, and sign the others out.',
  },
  {
    tag: 'Records',
    title: 'Download everything',
    text: 'Every carrier, date, driver and file name in one JSON file, so the records are not locked in.',
  },
  {
    tag: 'Rules',
    title: 'Twenty-three cited checks',
    text: 'Each item names its regulation, so nothing here is an unexplained opinion.',
  },
  {
    tag: 'Safety',
    title: 'Real CSA data',
    text: "The measured rate per BASIC, FMCSA's own alert flag, the inspections and violations behind it in plain English, and the defects written up again and again.",
  },
  {
    tag: 'Safety',
    title: 'Trucks and recalls',
    text: "The VINs from the carrier's roadside inspections, decoded, with every open NHTSA safety recall on those make, model and year trucks.",
  },
  {
    tag: 'Report',
    title: 'Tester feedback',
    text: 'Every check has a "Something is wrong here" button, and the audit binder has a note box. What a tester sends is saved, with the page and the check, so a wrong date can be fixed from the report itself.',
  },
  {
    tag: 'Report',
    title: 'Cost per mile',
    text: 'The national diesel price plus your own miles, miles per gallon and other cost, to show fuel cost per mile and the all-in number. Your numbers stay in your browser.',
  },
  {
    tag: 'Data',
    title: 'Real carrier data',
    text: 'Any USDOT number resolves against the FMCSA public census file and the SAFER snapshot — legal name, USDOT status, operating authority, MCS-150 date, and 24 months of roadside inspections and crashes.',
  },
];

const deck = document.getElementById('feat-deck');

if (deck && FEATURES.length) {
  const esc = (value) =>
    String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const pad = (n) => String(n).padStart(2, '0');

  deck.innerHTML = FEATURES.map((feature, i) => {
    const label = `${i + 1} of ${FEATURES.length}: ${esc(feature.title)}`;
    return `<article class="feat-slide" data-index="${pad(i + 1)}" role="group" aria-roledescription="slide" aria-label="${label}">
        <span class="feat-tag">${esc(feature.tag)}</span>
        <h2>${esc(feature.title)}</h2>
        <p>${esc(feature.text)}</p>
        <div class="feat-foot"><span>Live in Rigdue</span><span aria-hidden="true">→</span></div>
      </article>`;
  }).join('');

  const bar = document.getElementById('feat-progress');
  const count = document.getElementById('feat-count');
  const prev = document.getElementById('feat-prev');
  const next = document.getElementById('feat-next');

  const stepSize = () => {
    const first = deck.firstElementChild;
    if (!first) return 0;
    const gap = parseFloat(getComputedStyle(deck).columnGap) || 0;
    return first.getBoundingClientRect().width + gap;
  };

  const update = () => {
    const max = deck.scrollWidth - deck.clientWidth;
    const ratio = max > 0 ? deck.scrollLeft / max : 0;
    const index = Math.min(FEATURES.length, Math.round(deck.scrollLeft / (stepSize() || 1)) + 1);
    if (bar) bar.style.width = `${Math.max(100 / FEATURES.length, ratio * 100).toFixed(2)}%`;
    if (count) count.textContent = `${pad(index)} / ${FEATURES.length}`;
    if (prev) prev.disabled = deck.scrollLeft <= 4;
    if (next) next.disabled = max <= 4 || deck.scrollLeft >= max - 4;
  };

  const move = (direction) => {
    deck.scrollBy({ left: direction * stepSize(), behavior: 'smooth' });
  };

  prev?.addEventListener('click', () => move(-1));
  next?.addEventListener('click', () => move(1));
  deck.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  deck.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      move(1);
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      move(-1);
    }
  });

  update();
}
