import { createClient } from 'npm:@supabase/supabase-js@2';

type PushJob = {
  id: number;
  student_id: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  attempts: number;
};
type PushToken = { student_id: string; expo_push_token: string };
type Ticket = { status: 'ok' | 'error'; message?: string; details?: { error?: string } };

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  const expectedSecret = Deno.env.get('PUSH_DISPATCH_SECRET');
  const suppliedSecret = request.headers.get('x-push-dispatch-secret');
  if (!expectedSecret || suppliedSecret !== expectedSecret) return response({ error: 'Unauthorized' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Push dispatch requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
    return response({ error: 'Push dispatch is not configured.' }, 503);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: jobs, error: claimError } = await supabase.rpc('claim_push_notification_jobs', { p_limit: 100 });
  if (claimError) {
    console.error('Could not claim push jobs:', claimError.message);
    return response({ error: 'Could not claim push jobs.' }, 503);
  }

  const claimedJobs = (jobs ?? []) as PushJob[];
  if (!claimedJobs.length) return response({ processed: 0 });

  const studentIds = [...new Set(claimedJobs.map((job) => job.student_id))];
  const { data: tokens, error: tokensError } = await supabase
    .from('student_push_tokens')
    .select('student_id,expo_push_token')
    .in('student_id', studentIds);
  if (tokensError) {
    await Promise.all(claimedJobs.map((job) => finish(supabase, job.id, false, 'Could not load device tokens.')));
    console.error('Could not load push tokens:', tokensError.message);
    return response({ error: 'Could not load device tokens.' }, 503);
  }

  const tokensByStudent = new Map<string, PushToken[]>();
  for (const token of (tokens ?? []) as PushToken[]) {
    const list = tokensByStudent.get(token.student_id) ?? [];
    list.push(token);
    tokensByStudent.set(token.student_id, list);
  }

  const delivery = new Map<number, { succeeded: boolean; errors: string[] }>();
  const messages: Array<{ job: PushJob; token: PushToken; message: Record<string, unknown> }> = [];
  for (const job of claimedJobs) {
    delivery.set(job.id, { succeeded: false, errors: [] });
    for (const token of tokensByStudent.get(job.student_id) ?? []) {
      messages.push({
        job,
        token,
        message: {
          to: token.expo_push_token,
          title: job.title,
          body: job.body,
          data: { ...job.payload, notificationId: String(job.id) },
          sound: 'default',
          priority: 'high',
          channelId: 'campus-updates',
        },
      });
    }
  }

  // A user who has no active device token has opted out or removed the app.
  for (const job of claimedJobs) {
    if (!tokensByStudent.has(job.student_id)) delivery.get(job.id)!.succeeded = true;
  }

  for (let offset = 0; offset < messages.length; offset += 100) {
    const batch = messages.slice(offset, offset + 100);
    try {
      const pushResponse = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(batch.map((item) => item.message)),
      });
      const pushResult = await pushResponse.json();
      if (!pushResponse.ok || !Array.isArray(pushResult.data)) {
        throw new Error(`Expo Push Service returned HTTP ${pushResponse.status}.`);
      }

      for (let index = 0; index < batch.length; index += 1) {
        const item = batch[index];
        const ticket = pushResult.data[index] as Ticket | undefined;
        const result = delivery.get(item.job.id)!;
        if (ticket?.status === 'ok') {
          result.succeeded = true;
          continue;
        }

        const errorCode = ticket?.details?.error ?? 'PushTicketError';
        result.errors.push(ticket?.message ?? errorCode);
        if (errorCode === 'DeviceNotRegistered') {
          await supabase.from('student_push_tokens').delete()
            .eq('student_id', item.job.student_id)
            .eq('expo_push_token', item.token.expo_push_token);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not reach Expo Push Service.';
      for (const item of batch) delivery.get(item.job.id)!.errors.push(message);
    }
  }

  await Promise.all(claimedJobs.map((job) => {
    const result = delivery.get(job.id)!;
    return finish(supabase, job.id, result.succeeded, result.errors.join('; ') || undefined);
  }));

  return response({
    processed: claimedJobs.length,
    delivered: [...delivery.values()].filter((item) => item.succeeded).length,
  });
});

async function finish(client: ReturnType<typeof createClient>, id: number, success: boolean, error?: string) {
  const { error: finishError } = await client.rpc('finish_push_notification_job', {
    p_id: id,
    p_success: success,
    p_error: error ?? null,
  });
  if (finishError) console.error(`Could not finish push job ${id}:`, finishError.message);
}
