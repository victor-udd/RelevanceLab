import type { NextFunction, Request, Response } from 'express';
import { logger } from '../logger.js';

export function notFound(req: Request, res: Response) {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found',
      requestId: req.requestId,
    },
  });
}

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction) {
  void next;
  const error = readError(err);
  const malformedJson = error.type === 'entity.parse.failed';
  const status = malformedJson ? 400 : Number.isInteger(error.status) ? error.status : 500;
  const code = malformedJson
    ? 'VALIDATION_ERROR'
    : typeof error.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(error.code)
      ? error.code
      : status >= 500
        ? 'INTERNAL_ERROR'
        : 'REQUEST_ERROR';
  const message =
    status >= 500
      ? 'Internal server error'
      : malformedJson
        ? 'Request body must be valid JSON'
        : error.message;

  if (status >= 500) {
    logger.error({ err, requestId: req.requestId }, 'request failed');
  } else {
    logger.warn({ requestId: req.requestId, code }, 'request rejected');
  }

  res.status(status).json({
    success: false,
    error: {
      code,
      message,
      ...(Array.isArray(error.details) ? { details: error.details } : {}),
      requestId: req.requestId,
    },
  });
}

function readError(err: unknown): {
  type?: string;
  status: number;
  code?: string;
  message: string;
  details?: unknown;
} {
  if (typeof err !== 'object' || err === null) {
    return { status: 500, message: 'Internal server error' };
  }
  const record = err as Record<string, unknown>;
  return {
    ...(typeof record.type === 'string' ? { type: record.type } : {}),
    status: typeof record.status === 'number' ? record.status : 500,
    ...(typeof record.code === 'string' ? { code: record.code } : {}),
    message: typeof record.message === 'string' ? record.message : 'Internal server error',
    ...(record.details !== undefined ? { details: record.details } : {}),
  };
}
