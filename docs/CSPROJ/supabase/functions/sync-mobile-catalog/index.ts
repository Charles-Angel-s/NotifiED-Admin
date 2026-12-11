import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 });

  const dispatchSecret = Deno.env.get('MOBILE_CATALOG_DISPATCH_SECRET');
  const sourceUrl = Deno.env.get('SUPABASE_URL');
  const sourceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const mobileUrl = Deno.env.get('MOBILE_SUPABASE_URL');
  const mobileSecret = Deno.env.get('MOBILE_CATALOG_INGEST_SECRET');
  if (!dispatchSecret || !sourceUrl || !sourceKey || !mobileUrl || !mobileSecret) {
    return Response.json({ error: 'Catalog synchronization is not configured' }, { status: 503 });
  }
  if (request.headers.get('x-catalog-dispatch-secret') !== dispatchSecret) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    if (new URL(sourceUrl).origin === new URL(mobileUrl).origin) {
      return Response.json({ error: 'The catalog destination must be a separate project' }, { status: 503 });
    }
    const options = { auth: { persistSession: false, autoRefreshToken: false } };
    const admin = createClient(sourceUrl, sourceKey, options);
    const { data: snapshot, error: exportError } = await admin.rpc('export_mobile_catalog');
    if (exportError || !snapshot) {
      console.error('Catalog export failed', exportError?.code, exportError?.message);
      return Response.json({ error: 'Catalog export failed' }, { status: 502 });
    }
    const receiver = new URL('/functions/v1/receive-mobile-catalog', mobileUrl);
    const result = await fetch(receiver, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-catalog-ingest-secret': mobileSecret },
      body: JSON.stringify(snapshot),
    });
    if (!result.ok) {
      console.error('Catalog receiver returned', result.status);
      return Response.json({ error: 'Catalog delivery failed' }, { status: 502 });
    }
    return Response.json(await result.json());
  } catch (error) {
    console.error('Catalog synchronization failed', error instanceof Error ? error.name : 'Unknown error');
    return Response.json({ error: 'Catalog synchronization failed' }, { status: 502 });
  }
});
