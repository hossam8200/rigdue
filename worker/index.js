import { getStore } from './store.js';
import { buildReport } from './rules.js';
import { fetchCarrierFromFmcsa } from './fmcsa.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

async function handleApi(request, env, url) {
  const path = url.pathname.replace(/\/+$/, '');

  if (path === '/api/health') {
    const store = await getStore(env);
    return json({
      ok: true,
      store: store.kind,
      fmcsa: true,
      fmcsaSource: env.FMCSA_WEBKEY ? 'qc-mobile' : 'fmcsa-public',
      safer: true,
    });
  }

  if (path === '/api/carriers' && request.method === 'GET') {
    const store = await getStore(env);
    const carriers = await store.listCarriers();
    return json({ carriers });
  }

  const match = path.match(/^\/api\/report\/([^/]+)$/);
  if (match && request.method === 'GET') {
    const dot = decodeURIComponent(match[1]).replace(/\D/g, '');
    if (!dot) return json({ error: 'Enter a USDOT number (digits only).' }, 400);

    const store = await getStore(env);
    let record = await store.getCarrier(dot);

    if (!record) {
      record = await fetchCarrierFromFmcsa(dot, env);
      // Real lookups are kept, so the carrier list fills with actual carriers instead of demos.
      if (record && store.saveCarrier) {
        try {
          await store.saveCarrier(record);
        } catch (error) {
          console.error('Could not save carrier', dot, error && error.message);
        }
      }
    }

    if (!record) {
      return json(
        {
          error: 'No record found for USDOT ' + dot,
          hint: 'That number is not in the FMCSA public census feed or the SAFER snapshot. Check the USDOT number (digits only, no MC prefix).',
        },
        404,
      );
    }

    const report = buildReport(record);
    report.dataSource = record.live || record.carrier.source || 'fmcsa-public';
    report.checkedAt = record.carrier.checked_at || new Date().toISOString();
    if (record.carrier.safety) report.safety = record.carrier.safety;
    return json(report);
  }

  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (error) {
        console.error('API error:', error && error.stack);
        return json({ error: 'Unexpected server error' }, 500);
      }
    }

    const asset = await env.ASSETS.fetch(request);
    if (asset.status === 404 && request.method === 'GET') {
      const fallback = await env.ASSETS.fetch(new Request(new URL('/', url.origin), request));
      if (fallback.status === 200) return fallback;
    }
    return asset;
  },
};
