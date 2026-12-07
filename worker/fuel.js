// Weekly U.S. No. 2 diesel price, from the Energy Information Administration.
//
// Two paths, chosen by what is configured on the deployment:
//
// 1. EIA_API_KEY set — the v2 API, which is the stable JSON form of the same series:
//    https://api.eia.gov/v2/petroleum/pri/gnd/data/ ... series EMD_EPD2D_PTE_NUS_DPG
//    A free key from https://www.eia.gov/opendata/register.php.
//
// 2. No key — the same series' public weekly page, which needs no account:
//    https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=EMD_EPD2D_PTE_NUS_DPG&f=W
//    The page renders one row per month with a date/value pair per week, so the newest
//    pair is read by label rather than by position in the document.
//
// Either way the result is one number, so it is cached for six hours in the isolate.

const PAGE_URL = 'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=EMD_EPD2D_PTE_NUS_DPG&f=W';
const API_URL = 'https://api.eia.gov/v2/petroleum/pri/gnd/data/';
const SERIES = 'EMD_EPD2D_PTE_NUS_DPG';
const USER_AGENT = 'Rigdue/1.0 (+https://github.com/hossam8200/rigdue)';
const TTL_MS = 6 * 60 * 60 * 1000;

const MONTHS = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
};

let cache = { at: 0, value: null };

async function get(url, accept) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      headers: { accept, 'user-agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!response.ok) {
      console.error('EIA returned', response.status, 'for', url.split('?')[0]);
      return null;
    }
    return await response.text();
  } catch (error) {
    console.error('EIA request failed:', error && error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Reads the newest date/value pair from the weekly table. Each month is one row:
//   <td class='B6'>&nbsp;&nbsp;2026-Nov</td>
//   <td class='B5'>11/30&nbsp;</td><td class='B3'>5.474&nbsp;&nbsp;&nbsp;</td>
function parseWeeklyPage(html) {
  const monthRow = /class='B6'>&nbsp;&nbsp;(\d{4})-(\w{3})<\/td>([\s\S]{0,900}?)(?=<td class='B6'>|<\/tbody>)/g;
  let latest = null;

  for (const row of html.matchAll(monthRow)) {
    const [, year, month, cell] = row;
    const week = /class='B5'>(\d{2})\/(\d{2})&nbsp;<\/td>\s*<td class='B3'>([\d.]+)/g;
    for (const pair of cell.matchAll(week)) {
      const price = Number(pair[3]);
      // Guard against reading the change column or a footnote as a price.
      if (!(price > 1 && price < 15)) continue;
      const mm = MONTHS[month];
      if (!mm) continue;
      latest = { asOf: `${year}-${mm}-${pair[2]}`, usdPerGallon: price };
    }
  }
  return latest;
}

function parseApi(body) {
  try {
    const data = JSON.parse(body);
    const row = data && data.response && data.response.data && data.response.data[0];
    if (!row) return null;
    const price = Number(row.value);
    if (!(price > 1 && price < 15) || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.period))) return null;
    return { asOf: String(row.period), usdPerGallon: price };
  } catch {
    return null;
  }
}

export async function fetchDieselPrice(env) {
  if (cache.value && Date.now() - cache.at < TTL_MS) return cache.value;

  let latest = null;
  const key = env && env.EIA_API_KEY;

  if (key) {
    const query = new URLSearchParams({
      api_key: key,
      frequency: 'weekly',
      'data[0]': 'value',
      'facets[series][]': SERIES,
      'sort[0][column]': 'period',
      'sort[0][direction]': 'desc',
      length: '1',
    });
    const body = await get(`${API_URL}?${query.toString()}`, 'application/json');
    if (body) latest = parseApi(body);
  }

  if (!latest) {
    const html = await get(PAGE_URL, 'text/html');
    if (html) latest = parseWeeklyPage(html);
  }

  if (!latest) return null;

  const ageDays = Math.round((Date.now() - Date.parse(latest.asOf + 'T00:00:00Z')) / 86400000);
  const value = {
    ...latest,
    series: SERIES,
    region: 'U.S. weekly average',
    unit: 'USD per gallon',
    source: 'U.S. Energy Information Administration',
    sourceUrl: 'https://www.eia.gov/petroleum/gasdiesel/',
    stale: !Number.isFinite(ageDays) || ageDays > 10,
    ageDays,
    fetchedAt: new Date().toISOString(),
  };

  cache = { at: Date.now(), value };
  return value;
}
