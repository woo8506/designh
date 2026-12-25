/**
 * designh click counter (Cloudflare Worker + KV binding CLICKS)
 * POST /click?id=<id>  -> 48h hourly bucket +1 (TTL 172800s)
 * GET  /counts         -> { "<id>": <count last 48h> }
 * GET  /health         -> { ok: true }
 */
const ALLOWED_ORIGIN = 'https://woo8506.github.io';
const ID_RE = /^[a-z0-9-]{1,80}$/;
const TTL_SECONDS = 172800;
const HOUR_MS = 3600000;
const WINDOW_MS = 48 * HOUR_MS;

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin === ALLOWED_ORIGIN ? origin : ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign(
      { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      headers || {}
    ),
  });
}

function utcHour(ms) {
  return new Date(ms).toISOString().slice(0, 13).replace(/[-T]/g, '');
}

function parseHour(hh) {
  return Date.parse(
    hh.slice(0, 4) + '-' + hh.slice(4, 6) + '-' + hh.slice(6, 8) + 'T' + hh.slice(8, 10) + ':00:00Z'
  );
}

async function recordClick(env, id) {
  const key = 'c:' + utcHour(Date.now()) + ':' + id;
  const prev = parseInt((await env.CLICKS.get(key)) || '0', 10) || 0;
  const count = prev + 1;
  await env.CLICKS.put(key, String(count), { expirationTtl: TTL_SECONDS });
  return count;
}

async function readCounts(env) {
  const now = Date.now();
  const cutoff = Math.floor((now - WINDOW_MS) / HOUR_MS) * HOUR_MS;
  const keys = [];
  let cursor;
  do {
    const page = await env.CLICKS.list({ prefix: 'c:', cursor });
    for (const k of page.keys) {
      const parts = k.name.split(':');
      if (parts.length !== 3) continue;
      const t = parseHour(parts[1]);
      if (!Number.isFinite(t) || t < cutoff || t > now + HOUR_MS) continue;
      keys.push({ name: k.name, id: parts[2] });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);

  const counts = {};
  const values = await Promise.all(keys.map((k) => env.CLICKS.get(k.name)));
  keys.forEach((k, i) => {
    const n = parseInt(values[i] || '0', 10) || 0;
    counts[k.id] = (counts[k.id] || 0) + n;
  });
  return counts;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const headers = cors(origin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (url.pathname === '/health' && request.method === 'GET') {
      return json({ ok: true }, 200, headers);
    }

    if (url.pathname === '/counts' && request.method === 'GET') {
      try {
        return json(await readCounts(env), 200, headers);
      } catch (err) {
        return json({ error: 'kv_error' }, 500, headers);
      }
    }

    if (url.pathname === '/click' && request.method === 'POST') {
      const referer = request.headers.get('Referer') || '';
      const allowed =
        !origin || origin === ALLOWED_ORIGIN || referer.indexOf(ALLOWED_ORIGIN + '/') === 0;
      if (!allowed) return json({ error: 'forbidden' }, 403, headers);

      let id = url.searchParams.get('id');
      if (!id) {
        try {
          const body = await request.json();
          id = body && typeof body.id === 'string' ? body.id : null;
        } catch (err) {
          id = null;
        }
      }
      if (!id || !ID_RE.test(id)) return json({ error: 'invalid_id' }, 400, headers);

      try {
        const count = await recordClick(env, id);
        return json({ ok: true, id, count }, 200, headers);
      } catch (err) {
        return json({ error: 'kv_error' }, 500, headers);
      }
    }

    return json({ error: 'not_found' }, 404, headers);
  },
};
