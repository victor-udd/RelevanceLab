import type { Request, Response } from 'express';
import { Router } from 'express';
import type { ReadinessProbe } from '../domain/readiness.js';
import { logger } from '../logger.js';

export function createReadyRouter(readiness: ReadinessProbe): Router {
  const router = Router();

  router.get('/', async (req: Request, res: Response) => {
    try {
      await readiness.check();
      res.status(200).json({
        success: true,
        data: { status: 'ready', checks: { database: 'ok' } },
        meta: {},
      });
    } catch (err) {
      const errorCode =
        typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code: unknown }).code === 'string'
          ? (err as { code: string }).code
          : undefined;
      logger.warn(
        {
          requestId: req.requestId,
          errName: err instanceof Error ? err.name : 'UnknownError',
          ...(errorCode ? { dbErrorCode: errorCode } : {}),
        },
        'readiness check failed',
      );
      res.status(503).json({
        success: false,
        error: {
          code: 'NOT_READY',
          message: 'Service is not ready',
          requestId: req.requestId,
        },
      });
    }
  });

  return router;
}
