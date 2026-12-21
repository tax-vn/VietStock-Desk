// Cloudflare Workers Entry Point for VietStock Desk
// Serves /api/* via shared Web-Standards handler and static SPA files via env.ASSETS

import { handleApiRequest, type ApiRuntimeEnv } from './api/apiHandler.ts';

interface StaticAssetsBinding {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface WorkerEnv extends ApiRuntimeEnv {
  ASSETS: StaticAssetsBinding;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
