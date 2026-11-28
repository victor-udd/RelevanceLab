import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createMemoryRepository } from '../../src/repositories/memory.js';

async function label(app: Express, searchResultId: string, relevanceGrade: number, reviewer = 'ada') {
  const response = await request(app)
    .post('/api/judgements')
    .send({ judgements: [{ searchResultId, relevanceGrade, reviewer }] });
  expect(response.status).toBe(201);
  return response.body.data[0];
}

describe('RelevanceLab API', () => {
  let app: Express;

  beforeEach(() => {
    app = createApp({ repository: createMemoryRepository() });
  });

  it('reports health', async () => {
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: { status: 'ok' }, meta: {} });
  });

  it('evaluates a labelled dataset and returns the stored run', async () => {
    const dataset = await request(app)
      .post('/api/datasets')
      .send({ name: 'sample', description: 'hand checked' });
    expect(dataset.status).toBe(201);

    const query = await request(app)
      .post(`/api/datasets/${dataset.body.data.id}/queries`)
      .send({
        queryText: 'postgres indexing',
        results: [
          { resultId: 'doc-a', rank: 1, title: 'A' },
          { resultId: 'doc-b', rank: 2, title: 'B' },
          { resultId: 'doc-c', rank: 3, title: 'C' },
        ],
      });
    expect(query.status).toBe(201);

    const [first, second, third] = query.body.data.results;
    await label(app, first.id, 3);
    await label(app, second.id, 2);
    await label(app, third.id, 0);

    const created = await request(app)
      .post('/api/evaluations')
      .send({ datasetId: dataset.body.data.id, k: 3 });
    expect(created.status).toBe(201);
    expect(created.body.data.binaryThreshold).toBe(2);
    expect(created.body.data.metrics).toMatchObject({
      metricVersion: 1,
      precisionAtK: 2 / 3,
      recallAtK: 1,
      mrr: 1,
      ndcgAtK: 1,
    });

    const fetched = await request(app).get(`/api/evaluations/${created.body.data.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.metrics.precisionAtK).toBe(2 / 3);

    const stored = await request(app).get(`/api/datasets/${dataset.body.data.id}`);
    expect(stored.status).toBe(200);
    expect(stored.body.data.queries).toHaveLength(1);
    expect(stored.body.data.queries[0].results[0].judgement.relevanceGrade).toBe(3);
  });

  it('rejects invalid datasets, grades, duplicates, and unknown records', async () => {
    const invalidDataset = await request(app).post('/api/datasets').send({});
    expect(invalidDataset.status).toBe(400);
    expect(invalidDataset.body.error.code).toBe('VALIDATION_ERROR');

    const missingDataset = await request(app).get(
      '/api/datasets/00000000-0000-4000-8000-000000000000',
    );
    expect(missingDataset.status).toBe(404);

    const dataset = await request(app).post('/api/datasets').send({ name: 'edges' });
    const query = await request(app)
      .post(`/api/datasets/${dataset.body.data.id}/queries`)
      .send({
        queryText: 'empty judgements',
        results: [{ resultId: 'only', rank: 1 }],
      });
    const searchResultId = query.body.data.results[0].id;

    const badGrade = await request(app)
      .post('/api/judgements')
      .send({ judgements: [{ searchResultId, relevanceGrade: 4, reviewer: 'ada' }] });
    expect(badGrade.status).toBe(400);
    expect(badGrade.body.error.code).toBe('VALIDATION_ERROR');

    await label(app, searchResultId, 2);
    const duplicate = await request(app)
      .post('/api/judgements')
      .send({ judgements: [{ searchResultId, relevanceGrade: 3, reviewer: 'grace' }] });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('CONFLICT');

    const unknownResult = await request(app)
      .post('/api/judgements')
      .send({
        judgements: [
          {
            searchResultId: '00000000-0000-4000-8000-000000000000',
            relevanceGrade: 1,
            reviewer: 'ada',
          },
        ],
      });
    expect(unknownResult.status).toBe(404);

    const duplicateRank = await request(app)
      .post(`/api/datasets/${dataset.body.data.id}/queries`)
      .send({
        queryText: 'dup',
        results: [
          { resultId: 'a', rank: 1 },
          { resultId: 'b', rank: 1 },
        ],
      });
    expect(duplicateRank.status).toBe(409);

    const missingEvaluation = await request(app).get(
      '/api/evaluations/00000000-0000-4000-8000-000000000000',
    );
    expect(missingEvaluation.status).toBe(404);
    expect(missingEvaluation.body.success).toBe(false);
  });

  it('accepts a query with no results and does not invent relevance', async () => {
    const dataset = await request(app).post('/api/datasets').send({ name: 'none' });
    const query = await request(app)
      .post(`/api/datasets/${dataset.body.data.id}/queries`)
      .send({ queryText: 'nothing indexed', results: [] });
    expect(query.status).toBe(201);

    const run = await request(app)
      .post('/api/evaluations')
      .send({ datasetId: dataset.body.data.id, k: 10, binaryThreshold: 2 });
    expect(run.status).toBe(201);
    expect(run.body.data.metrics.queries[0]).toMatchObject({
      precisionAtK: 0,
      recallAtK: null,
      reciprocalRank: 0,
      ndcgAtK: 0,
    });
  });

  it('hides internal failure details', async () => {
    const repository = createMemoryRepository();
    repository.createDataset = async () => {
      throw new Error('connect ECONNREFUSED password=super-secret');
    };
    const failing = createApp({ repository });
    const response = await request(failing).post('/api/datasets').send({ name: 'x' });

    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
    expect(JSON.stringify(response.body)).not.toContain('super-secret');
    expect(JSON.stringify(response.body)).not.toContain('ECONNREFUSED');
  });

  it('rejects malformed JSON', async () => {
    const response = await request(app)
      .post('/api/datasets')
      .set('Content-Type', 'application/json')
      .send('{');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});
