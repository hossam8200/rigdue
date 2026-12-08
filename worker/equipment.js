// Equipment and open recalls, from two NHTSA services that need no key.
//
//   vPIC      https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/<VIN>?format=json
//             a VIN decoded to make, model, model year, body class, GVWR and brake system
//   Recalls   https://api.nhtsa.gov/recalls/recallsByVehicle?make=&model=&modelYear=
//             every safety campaign NHTSA has for that make, model and year
//
// The VINs come from the carrier's own roadside inspections (see sms.js), so the truck list
// builds itself out of data FMCSA already publishes. A recall is a maintenance obligation,
// not an FMCSA compliance item, so it is reported in its own tab and never changes the score.
//
// Responses are cached per isolate: a VIN's decode never changes, and a campaign list
// changes a few times a year at most.

const VPIC = 'https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues';
const RECALLS = 'https://api.nhtsa.gov/recalls/recallsByVehicle';
const USER_AGENT = 'Rigdue/1.0 (+https://github.com/hossam8200/rigdue)';

const DECODE_TTL = 24 * 60 * 60 * 1000;
const RECALL_TTL = 6 * 60 * 60 * 1000;

const decodeCache = new Map();
const recallCache = new Map();

// 17 characters, no I, O or Q.
export const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;

function cached(map, key, ttl) {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > ttl) {
    map.delete(key);
    return null;
  }
  return hit.value;
}

function remember(map, key, value) {
  // Keep the maps from growing without bound in a long-lived isolate.
  if (map.size > 400) map.clear();
  map.set(key, { at: Date.now(), value });
}

async function getJson(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': USER_AGENT },
      signal: controller.signal,
    });
    if (!response.ok) {
      console.error('NHTSA returned', response.status, 'for', url.split('?')[0]);
      return null;
    }
    return await response.json();
  } catch (error) {
    console.error('NHTSA request failed:', error && error.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// NHTSA text sometimes carries escaped markup and entities; it is shown as plain text.
function clean(value, max = 320) {
  if (!value) return null;
  const text = String(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return null;
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

function short(value) {
  const text = clean(value);
  return text === null ? null : text;
}

export async function decodeVin(vin) {
  const key = String(vin || '').trim().toUpperCase();
  if (!VIN_RE.test(key)) return { error: 'A VIN is 17 characters and never contains I, O or Q.' };

  const hit = cached(decodeCache, key, DECODE_TTL);
  if (hit) return hit;

  const body = await getJson(`${VPIC}/${encodeURIComponent(key)}?format=json`);
  const row = body && Array.isArray(body.Results) ? body.Results[0] : null;
  if (!row) return { error: 'NHTSA could not decode that VIN.' };

  const year = Number(String(row.ModelYear || '').trim());
  const value = {
    vin: key,
    make: short(row.Make),
    model: short(row.Model),
    year: Number.isFinite(year) && year > 1900 ? year : null,
    vehicleType: short(row.VehicleType),
    bodyClass: short(row.BodyClass),
    gvwr: short(row.GrossVehicleWeightRatingFrom),
    brake: short(row.BrakeSystemType),
    fuel: short(row.FuelTypePrimary),
    engine: [short(row.DisplacementL) ? short(row.DisplacementL) + 'L' : null, short(row.EngineCylinders) ? short(row.EngineCylinders) + '-cyl' : null]
      .filter(Boolean)
      .join(' ') || null,
    plantCountry: short(row.PlantCountry),
  };

  remember(decodeCache, key, value);
  return value;
}

// NHTSA prints campaign dates day-first ("19/12/2019"), so they are converted to ISO rather
// than shown as an ambiguous slash date.
function isoFromDmy(value) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value || '').trim());
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export async function fetchRecalls(make, model, year) {
  if (!make || !year) return [];
  const query = new URLSearchParams({
    make: String(make).toUpperCase(),
    model: String(model || '').toUpperCase(),
    modelYear: String(year),
  });
  const key = `${make}|${model}|${year}`.toUpperCase();

  const hit = cached(recallCache, key, RECALL_TTL);
  if (hit) return hit;

  const body = await getJson(`${RECALLS}?${query.toString()}`);
  if (!body || !Array.isArray(body.results)) return [];

  const value = body.results.map((row) => ({
    campaign: row.NHTSACampaignNumber || null,
    component: short(row.Component),
    date: isoFromDmy(row.ReportReceivedDate),
    summary: clean(row.Summary),
    remedy: clean(row.Remedy),
    parkIt: row.parkIt === true,
    parkOutside: row.parkOutSide === true,
  }));

  remember(recallCache, key, value);
  return value;
}

// Decode every VIN, then ask NHTSA once per distinct make/model/year, which keeps a fleet of
// six identical tractors to a single recall request.
export async function buildEquipment(vins, { limit = 8 } = {}) {
  const list = (vins || [])
    .filter((row) => VIN_RE.test(String(row.vin || '').trim().toUpperCase()))
    .slice(0, limit);

  if (!list.length) {
    return {
      checkedAt: new Date().toISOString(),
      trucks: [],
      totalRecalls: 0,
      note: 'FMCSA has no VIN on file for this carrier, usually because there are no roadside inspections yet. Check a VIN below.',
    };
  }

  const decoded = await Promise.all(list.map((row) => decodeVin(row.vin)));

  const groups = new Map();
  for (const truck of decoded) {
    if (!truck || truck.error || !truck.make) continue;
    const key = [truck.make, truck.model, truck.year].join('|').toUpperCase();
    if (!groups.has(key)) groups.set(key, { make: truck.make, model: truck.model, year: truck.year });
  }

  const recallLists = await Promise.all([...groups.values()].map((g) => fetchRecalls(g.make, g.model, g.year)));
  const byGroupKey = new Map();
  [...groups.entries()].forEach(([key, group], index) => {
    byGroupKey.set(key, recallLists[index] || []);
  });

  const trucks = list.map((row, index) => {
    const truck = decoded[index];
    if (!truck || truck.error) {
      return { vin: row.vin, inspections: row.inspections || null, error: truck ? truck.error : 'Could not decode this VIN.' };
    }
    const recalls = byGroupKey.get([truck.make, truck.model, truck.year].join('|').toUpperCase()) || [];
    return { ...truck, inspections: row.inspections || null, recallCount: recalls.length, recalls };
  });

  const totalRecalls = trucks.reduce((sum, truck) => sum + (truck.recallCount || 0), 0);

  return {
    checkedAt: new Date().toISOString(),
    trucks,
    totalRecalls,
    note: null,
    source: 'NHTSA vPIC and the NHTSA recall database',
  };
}

// A single VIN the carrier types in — a new truck, or one FMCSA has never seen at a scale.
export async function lookupVin(vin) {
  const decoded = await decodeVin(vin);
  if (decoded.error) return { error: decoded.error };
  const recalls = await fetchRecalls(decoded.make, decoded.model, decoded.year);
  return { ...decoded, recallCount: recalls.length, recalls };
}
