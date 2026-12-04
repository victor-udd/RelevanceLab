import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createMemoryRepository } from '../../src/repositories/memory.js';

type DatasetSummary = {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
};

type PageMeta = {
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
};

type RunSummary = {
  id: string;
  rankingId: string;
  k: number;
  binaryThreshold: number;
  metricVersion: number;
  createdAt: string;
  metrics: {
    queryCount: number;
    precisionAtK: number | null;
    recallAtK: number | null;
    mrr: number | null;
    ndcgAtK: number | null;
  };
};

async function createDataset(app: Express, name: string): Promise<DatasetSummary> {
  const response = await request(app).post('/api/datasets').send({ name });
  expect(response.status).toBe(201);
  return response.body.data as DatasetSummary;
}

function compareDatasets(left: DatasetSummary, right: DatasetSummary): number {
  const time = Date.parse(right.createdAt) - Date.parse(left.createdAt);
  if (time !== 0) return time;
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}

async function createRanking(app: Express, datasetId: string, name: string): Promise<string> {
  const response = await request(app)
    .post(`/api/datasets/${datasetId}/rankings`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

async function createRun(app: Express, rankingId: string): Promise<RunSummary> {
  const response = await request(app).post('/api/evaluations').send({ rankingId, k: 2 });
  expect(response.status).toBe(201);
  return response.body.data as RunSummary;
}

function compareRuns(left: RunSummary, right: RunSummary): number {
  const time = Date.parse(right.createdAt) - Date.parse(left.createdAt);
  if (time !== 0) return time;
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}

function forgeCursor(resource: string): string {
  return Buffer.from(
    JSON.stringify({
      v: 1,
      resource,
      createdAt: '2026-12-03T21:00:00.000Z',
      id: '00000000-0000-4000-8000-000000000001',
    }),
    'utf8',
  ).toString('base64url');
}

describe('dataset listing', () => {
  let app: Express;

  beforeEach(() => {
    app = createApp({ repository: createMemoryRepository(), readiness: { check: async () => {} } });
  });

  it('returns an empty page with consistent metadata', async () => {
    const response = await request(app).get('/api/datasets');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: [],
      meta: { limit: 20, hasMore: false, nextCursor: null },
    });
  });

  it('pages newest first without duplicates or gaps', async () => {
    const created: DatasetSummary[] = [];
    for (let index = 0; index < 5; index += 1) {
      created.push(await createDataset(app, `dataset-${index}`));
    }
    const expected = [...created].sort(compareDatasets).map((dataset) => dataset.id);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pageCount = 0;

    do {
      const response = await request(app)
        .get('/api/datasets')
        .query({ limit: 2, ...(cursor === null ? {} : { cursor }) });
      expect(response.status).toBe(200);

      const page = response.body.data as DatasetSummary[];
      const meta = response.body.meta as PageMeta;
      seen.push(...page.map((dataset) => dataset.id));
      pageCount += 1;
      cursor = meta.nextCursor;

      if (cursor !== null) {
        expect(meta.hasMore).toBe(true);
      }
    } while (cursor !== null);

    expect(seen).toEqual(expected);
    expect(new Set(seen).size).toBe(expected.length);
    expect(pageCount).toBe(3);
  });

  it('honours the limit bounds and default', async () => {
    const response = await request(app).get('/api/datasets').query({ limit: 50 });
    expect(response.status).toBe(200);
    expect(response.body.meta.limit).toBe(50);

    for (const limit of ['0', '51', 'not-a-number']) {
      const invalid = await request(app).get('/api/datasets').query({ limit });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('rejects malformed and cross-endpoint cursors', async () => {
    const malformed = await request(app).get('/api/datasets').query({ cursor: 'not-a-cursor' });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');
    expect(malformed.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'query.cursor' }),
    );

    const foreign = await request(app)
      .get('/api/datasets')
      .query({ cursor: forgeCursor('evaluation-runs') });
    expect(foreign.status).toBe(400);
    expect(foreign.body.error.details).toContainEqual(
      expect.objectContaining({
        path: 'query.cursor',
        message: 'Cursor was issued by a different listing endpoint',
      }),
    );
  });
});

describe('evaluation run listing', () => {
  let app: Express;

  beforeEach(() => {
    app = createApp({ repository: createMemoryRepository(), readiness: { check: async () => {} } });
  });

  it('returns an empty page for a ranking without runs', async () => {
    const dataset = await createDataset(app, 'empty');
    const rankingId = await createRanking(app, dataset.id, 'system-a');

    const response = await request(app).get(`/api/rankings/${rankingId}/evaluations`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      data: [],
      meta: { limit: 20, hasMore: false, nextCursor: null },
    });
  });

  it('returns 404 for an unknown ranking', async () => {
    const response = await request(app).get(
      '/api/rankings/00000000-0000-4000-8000-000000000001/evaluations',
    );

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('pages newest first within one ranking without duplicates or gaps', async () => {
    const dataset = await createDataset(app, 'runs');
    const rankingId = await createRanking(app, dataset.id, 'system-a');
    const otherRankingId = await createRanking(app, dataset.id, 'system-b');

    const created: RunSummary[] = [];
    for (let index = 0; index < 5; index += 1) {
      created.push(await createRun(app, rankingId));
    }
    await createRun(app, otherRankingId);

    const expected = [...created].sort(compareRuns).map((run) => run.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    let pageCount = 0;

    do {
      const response = await request(app)
        .get(`/api/rankings/${rankingId}/evaluations`)
        .query({ limit: 2, ...(cursor === null ? {} : { cursor }) });
      expect(response.status).toBe(200);

      const page = response.body.data as RunSummary[];
      const meta = response.body.meta as PageMeta;
      for (const run of page) {
        expect(run.rankingId).toBe(rankingId);
        expect(Object.keys(run.metrics).sort()).toEqual([
          'mrr',
          'ndcgAtK',
          'precisionAtK',
          'queryCount',
          'recallAtK',
        ]);
        expect(run.metrics.queryCount).toBe(0);
        expect(run).not.toHaveProperty('metrics.queries');
      }
      seen.push(...page.map((run) => run.id));
      pageCount += 1;
      cursor = meta.nextCursor;
    } while (cursor !== null);

    expect(seen).toEqual(expected);
    expect(new Set(seen).size).toBe(expected.length);
    expect(pageCount).toBe(3);
  });

  it('rejects invalid ranking ids, limits, and cross-endpoint cursors', async () => {
    const invalidId = await request(app).get('/api/rankings/not-a-uuid/evaluations');
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const dataset = await createDataset(app, 'invalid');
    const rankingId = await createRanking(app, dataset.id, 'system-a');

    const invalidLimit = await request(app)
      .get(`/api/rankings/${rankingId}/evaluations`)
      .query({ limit: 0 });
    expect(invalidLimit.status).toBe(400);
    expect(invalidLimit.body.error.code).toBe('VALIDATION_ERROR');

    const foreign = await request(app)
      .get(`/api/rankings/${rankingId}/evaluations`)
      .query({ cursor: forgeCursor('datasets') });
    expect(foreign.status).toBe(400);
    expect(foreign.body.error.details).toContainEqual(
      expect.objectContaining({
        path: 'query.cursor',
        message: 'Cursor was issued by a different listing endpoint',
      }),
    );
  });
});
