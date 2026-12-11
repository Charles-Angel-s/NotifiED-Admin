import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });

  const secret = Deno.env.get('MOBILE_CATALOG_INGEST_SECRET');
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!secret || !url || !serviceKey) {
    return Response.json({ error: 'Catalog import is not configured' }, { status: 503 });
  }
  if (request.headers.get('x-catalog-ingest-secret') !== secret) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let snapshot: unknown;
  try {
    snapshot = await request.json();
  } catch {
    return Response.json({ error: 'Invalid catalog JSON' }, { status: 400 });
  }

  const mobile = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await mobile.rpc('apply_mobile_catalog', { p_snapshot: snapshot });
  if (error) {
    console.error('Catalog import failed', error.code, error.message);
    return Response.json({ error: 'Catalog import failed' }, { status: 502 });
  }
  return Response.json({ applied: data === true });
});
