import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  base: { service: 'relevancelab' },
  redact: {
    paths: ['DATABASE_URL', 'req.headers.authorization', 'req.headers.cookie'],
    censor: '[REDACTED]',
  },
});
