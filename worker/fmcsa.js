// Live FMCSA adapter. Dormant until an FMCSA_WEBKEY secret is set on the deployment.
// The QCMobile API is free, but it requires a developer account created with Login.gov.
// Docs: https://mobile.fmcsa.dot.gov/QCDevsite/docs/qcApi

const ENDPOINT = 'https://mobile.fmcsa.dot.gov/qc/services/carriers';

function authorityStatus(carrier) {
  if (carrier.outOfService === 'Y') return 'out_of_service';
  if (carrier.allowToOperate === 'N') return 'inactive';
  return 'active';
}

export function mapFmcsaCarrier(carrier) {
  return {
    dot: String(carrier.dotNumber ?? ''),
    legal_name: carrier.legalName || 'Unknown carrier',
    dba_name: carrier.dbaName || null,
    state: carrier.phyState || carrier.carrierOperation?.carrierOperationDesc || null,
    authority_status: authorityStatus(carrier),
    authority_types: (carrier.docketNumbers || []).map((d) => d.prefix).join(',') || null,
    authority_granted: null,
    power_units: Number(carrier.totalPowerUnits ?? 0) || 0,
    mcs150_date: carrier.mcs150Date ? String(carrier.mcs150Date).slice(0, 10) : null,
    ucr_year: null,
    insurance_expiry: null,
    insurance_carrier: null,
    boc3_on_file: 1,
    safety_rating: carrier.safetyRating || 'None',
    irp_year: null,
    random_pool_pct: null,
  };
}

export async function fetchCarrierFromFmcsa(dot, env) {
  const key = env && env.FMCSA_WEBKEY;
  if (!key) return null;
  try {
    const url = `${ENDPOINT}/${encodeURIComponent(dot)}?webKey=${encodeURIComponent(key)}`;
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    if (!response.ok) return null;
    const body = await response.json();
    const carrier = body?.content?.carrier;
    if (!carrier) return null;
    return { carrier: mapFmcsaCarrier(carrier), drivers: [], basics: [] };
  } catch (error) {
    console.error('FMCSA lookup failed:', error && error.message);
    return null;
  }
}
