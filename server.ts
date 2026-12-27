import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { ensureDefaultAdmin } from './server/bootstrap.ts';
import { initRealtimeServer } from './server/realtime.ts';
import { createApiRouter } from './server/routes/api.ts';

export async function createMeridianApp() {
  await ensureDefaultAdmin();

  const app = express();
  const httpServer = http.createServer(app);

  app.set('trust proxy', 1);
  app.use(cookieParser());

  // LiveKit webhook requires raw text body before JSON parsing
  app.use('/api/v1/webhooks/livekit', (req, _res, next) => next());
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'dmeetly-api', timestamp: new Date().toISOString() });
  });

  app.use('/api/v1', createApiRouter());

  initRealtimeServer(httpServer);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return { app, httpServer };
}

const isMain = process.argv[1]?.endsWith('server.ts') || process.argv[1]?.endsWith('server.js');
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  createMeridianApp()
    .then(({ httpServer }) => {
      httpServer.listen(port, '0.0.0.0', () => {
        console.log(`DMeetly server listening on http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start DMeetly server:', err);
      process.exit(1);
    });
}
