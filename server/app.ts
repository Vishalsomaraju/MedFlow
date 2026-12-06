import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express, type Request, type Response } from 'express';
import { loadServerConfig, type ServerConfig } from './config';
import {
  createCorsMiddleware,
  createHelmetMiddleware,
  createRateLimiter,
  jsonPayloadLimiter,
  safeErrorHandler,
} from './middleware/security';
import { createExplanationsRouter } from './routes/explanations';
import { ExplanationCache } from './services/explanationCache';
import {
  type AuditLogger,
  createExplanationService,
} from './services/explanationService';
import type { GeminiTransport } from './services/geminiClient';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');

export interface CreateAppOptions {
  readonly config?: Partial<ServerConfig>;
  readonly geminiTransport?: GeminiTransport | null;
  readonly cache?: ExplanationCache;
  readonly auditLog?: AuditLogger;
  readonly forceThrowOnHealth?: boolean;
}

/**
 * Creates the thin Express 5 application for MedFlow.
 * Recomputes scenario facts server-side; Gemini is optional and non-authoritative.
 */
export function createApp(options: CreateAppOptions = {}): Express {
  const baseConfig = loadServerConfig();
  const config: ServerConfig = { ...baseConfig, ...options.config };

  const app = express();
  app.set('trust proxy', config.trustProxy);

  app.use(createHelmetMiddleware());
  app.use(createCorsMiddleware(config.allowedOrigins));
  app.use(jsonPayloadLimiter);

  app.get('/api/health', (_req: Request, res: Response) => {
    if (options.forceThrowOnHealth) {
      throw new Error('Synthetic fault for safe error test');
    }
    res.status(200).json({
      status: 'ok',
      service: 'medflow-api',
      mode: 'simulation',
    });
  });

  const generateExplanation = createExplanationService({
    config,
    cache: options.cache,
    geminiTransport: options.geminiTransport,
    auditLog: options.auditLog,
  });

  app.use('/api/explanations', createRateLimiter(config.rateLimitMax, config.rateLimitWindowMs));
  app.use('/api', createExplanationsRouter(generateExplanation));

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not Found' });
  });

  app.use(express.static(DIST_DIR));
  app.get('*splat', (_req: Request, res: Response) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'), (err) => {
      if (err) {
        res.status(200).type('text/plain').send('MedFlow API running. Build frontend with npm run build.');
      }
    });
  });

  app.use(safeErrorHandler);
  return app;
}
