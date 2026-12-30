import express, { type NextFunction, type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApiRequest } from './api/apiHandler.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const httpServer = http.createServer(app);

  // Read raw text body up to 128KB for /api routes and forward to shared Web-Standards handler
  app.use('/api', express.text({ type: '*/*', limit: '128kb' }));

  app.use('/api', (err: unknown, _req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'Dữ liệu gửi lên vượt quá giới hạn 128KB.' });
      return;
    }
    next(err);
  });

  app.use('/api', async (req: ExpressRequest, res: ExpressResponse) => {
    try {
      const protocol = req.protocol || 'http';
      const host = req.get('host') || `localhost:${PORT}`;
      const fullUrl = `${protocol}://${host}${req.originalUrl}`;

      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        } else {
          headers.set(key, value);
        }
      }

      const method = req.method.toUpperCase();
      const hasBody = method !== 'GET' && method !== 'HEAD';
      const rawBody = typeof req.body === 'string' ? req.body : undefined;

      const webRequest = new Request(fullUrl, {
        method,
        headers,
        body: hasBody && rawBody !== undefined ? rawBody : undefined,
      });

      const webResponse = await handleApiRequest(webRequest, {
        CF_AI_MODEL: process.env.CF_AI_MODEL,
        GROQ_API_KEY: process.env.GROQ_API_KEY,
        GROQ_MODEL: process.env.GROQ_MODEL,
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        ALLOWED_AI_EMAILS: process.env.ALLOWED_AI_EMAILS,
        FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
        TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
        TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
      });

      res.status(webResponse.status);
      webResponse.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      const text = await webResponse.text();
      res.send(text);
    } catch (err) {
      console.error('Unhandled API bridge error:', err);
      res.status(500).json({ error: 'Lỗi máy chủ nội bộ.' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`VietStock Desk server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
