import { logger } from '../logger.js';

export function notFound(req, res) {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: 'Route not found',
      requestId: req.requestId,
    },
  });
}

export function errorHandler(err, req, res, _next) {
  const malformedJson = err.type === 'entity.parse.failed';
  const status = malformedJson ? 400 : Number.isInteger(err.status) ? err.status : 500;
  const code = malformedJson
    ? 'VALIDATION_ERROR'
    : typeof err.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(err.code)
      ? err.code
      : status >= 500
        ? 'INTERNAL_ERROR'
        : 'REQUEST_ERROR';
  const message =
    status >= 500
      ? 'Internal server error'
      : malformedJson
        ? 'Request body must be valid JSON'
        : err.message;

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
      ...(Array.isArray(err.details) ? { details: err.details } : {}),
      requestId: req.requestId,
    },
  });
}
