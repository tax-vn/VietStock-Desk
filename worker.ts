// Cloudflare Workers Entry Point for VietStock Desk
// Serves /api/* via shared Web-Standards handler, static SPA files via env.ASSETS,
// and scheduled Cron Triggers for automated Telegram pre-market / post-market briefings.

import { handleApiRequest, type ApiRuntimeEnv } from './api/apiHandler.ts';
import { runScheduledTelegramBriefing } from './api/telegramCron.ts';

interface StaticAssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface WorkerEnv extends ApiRuntimeEnv {
  ASSETS: StaticAssetsBinding;
}

interface WorkerScheduledController {
  cron: string;
  scheduledTime: number;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(
    controller: WorkerScheduledController,
    env: WorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<void> {
    ctx.waitUntil(
      runScheduledTelegramBriefing(env, controller.cron)
        .then((res) => {
          if (!res.sent) {
            console.log(`[Cron ${controller.cron}] Skipped Telegram briefing (${res.slot}): ${res.reason}`);
          } else {
            console.log(`[Cron ${controller.cron}] Sent Telegram briefing (${res.slot}).`);
          }
        })
        .catch((err) => {
          console.error(`[Cron ${controller.cron}] Telegram briefing failed:`, err);
        })
    );
  },
};
