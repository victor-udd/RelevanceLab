import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createMemoryRepository } from '../../src/repositories/memory.js';

describe('readiness endpoint', () => {
  it('returns 200 when the readiness probe succeeds', async () => {
    const check = vi.fn().mockResolvedValue(undefined);
    const app = createApp({
      repository: createMemoryRepository(),
      readiness: { check },
    });

    const response = await request(app).get('/ready');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: { status: 'ready', checks: { database: 'ok' } },
      meta: {},
    });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('returns 503 with generic error when the probe fails and never leaks details', async () => {
    const app = createApp({
      repository: createMemoryRepository(),
      readiness: {
        check: async () => {
          throw new Error('connect ECONNREFUSED postgresql://user:secret@db.internal:5432/app');
        },
      },
    });

    const response = await request(app).get('/ready');
    const bodyText = JSON.stringify(response.body);

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: 'NOT_READY',
        message: 'Service is not ready',
        requestId: expect.any(String),
      },
    });
    expect(bodyText).not.toContain('postgresql');
    expect(bodyText).not.toContain('secret');
    expect(bodyText).not.toContain('db.internal');
  });

  it('keeps /health independent while /ready reports failure', async () => {
    const app = createApp({
      repository: createMemoryRepository(),
      readiness: {
        check: async () => {
          throw new Error('db down');
        },
      },
    });

    const health = await request(app).get('/health');
    const ready = await request(app).get('/ready');

    expect(health.status).toBe(200);
    expect(health.body).toEqual({ success: true, data: { status: 'ok' }, meta: {} });
    expect(ready.status).toBe(503);
    expect(ready.body.error.code).toBe('NOT_READY');
  });

  it('checks readiness on each request', async () => {
    const check = vi.fn().mockResolvedValue(undefined);
    const app = createApp({
      repository: createMemoryRepository(),
      readiness: { check },
    });

    await request(app).get('/ready');
    await request(app).get('/ready');

    expect(check).toHaveBeenCalledTimes(2);
  });
});
