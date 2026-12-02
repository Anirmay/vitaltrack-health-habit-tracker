export interface Env {
  APP_URL: string;
  CRON_SECRET: string;
}

async function triggerDispatch(env: Env): Promise<Response> {
  const endpoint = `${env.APP_URL.replace(/\/$/, '')}/api/cron/dispatch-notifications?window=5`;

  // Up to 2 attempts to gracefully handle Render free-tier cold start wakeups
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 50_000);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'x-cron-secret': env.CRON_SECRET,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (resp.ok || resp.status < 500) {
        return resp;
      }
      lastErr = new Error(`Upstream returned ${resp.status}`);
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }

    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 3_000));
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Failed to reach VitalTrack cron endpoint');
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      triggerDispatch(env)
        .then(async (res) => {
          const text = await res.text();
          console.log(`[vitaltrack-cron] status=${res.status} body=${text}`);
        })
        .catch((err) => {
          console.error('[vitaltrack-cron] Dispatch error:', err);
        }),
    );
  },

  async fetch(_request: Request, env: Env): Promise<Response> {
    return new Response(
      JSON.stringify({
        service: 'vitaltrack-cron-dispatcher',
        schedule: '* * * * *',
        target: env.APP_URL,
      }),
      { headers: { 'Content-Type': 'application/json' } },
    );
  },
};
