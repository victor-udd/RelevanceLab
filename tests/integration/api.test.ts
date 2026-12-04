import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createMemoryRepository } from '../../src/repositories/memory.js';

type JudgementInput = {
  documentId: string;
  relevanceGrade: number;
  reviewer?: string;
};

type HitInput = {
  documentId: string;
  rank: number;
};

async function createDataset(app: Express, name = 'sample') {
  const response = await request(app).post('/api/datasets').send({ name });
  expect(response.status).toBe(201);
  return response.body.data as { id: string };
}

async function addQuery(app: Express, datasetId: string, queryText = 'query') {
  const response = await request(app)
    .post(`/api/datasets/${datasetId}/queries`)
    .send({ queryText });
  expect(response.status).toBe(201);
  return response.body.data as { id: string };
}

async function createRanking(app: Express, datasetId: string, name = 'system-a') {
  const response = await request(app)
    .post(`/api/datasets/${datasetId}/rankings`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data as { id: string; name: string };
}

async function putJudgements(
  app: Express,
  queryId: string,
  judgements: JudgementInput[],
) {
  return request(app)
    .put(`/api/queries/${queryId}/judgements`)
    .send({
      judgements: judgements.map((item) => ({
        documentId: item.documentId,
        relevanceGrade: item.relevanceGrade,
        reviewer: item.reviewer ?? 'ada',
      })),
    });
}

async function putHits(app: Express, rankingId: string, queryId: string, hits: HitInput[]) {
  return request(app)
    .put(`/api/rankings/${rankingId}/queries/${queryId}/hits`)
    .send({ hits });
}

describe('RelevanceLab API', () => {
  let app: Express;

  beforeEach(() => {
    app = createApp({ repository: createMemoryRepository(), readiness: { check: async () => {} } });
  });

  it('reports health', async () => {
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: { status: 'ok' }, meta: {} });
  });

  it('evaluates a ranking against qrels and stores an auditable snapshot', async () => {
    const dataset = await createDataset(app);
    const query = await addQuery(app, dataset.id, 'postgres indexing');
    const ranking = await createRanking(app, dataset.id);

    const judgements = await putJudgements(app, query.id, [
      { documentId: 'doc-a', relevanceGrade: 3 },
      { documentId: 'doc-b', relevanceGrade: 2 },
      { documentId: 'doc-c', relevanceGrade: 0 },
      { documentId: 'doc-z', relevanceGrade: 3 },
    ]);
    expect(judgements.status).toBe(200);
    expect(judgements.body.data.judgements).toHaveLength(4);

    const hits = await putHits(app, ranking.id, query.id, [
      { documentId: 'doc-a', rank: 1 },
      { documentId: 'doc-b', rank: 2 },
      { documentId: 'doc-c', rank: 3 },
    ]);
    expect(hits.status).toBe(200);

    const created = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: ranking.id, k: 3 });
    expect(created.status).toBe(201);
    expect(created.body.data.binaryThreshold).toBe(2);
    expect(created.body.data.metricVersion).toBe(2);
    expect(created.body.data.metrics).toMatchObject({
      metricVersion: 2,
      precisionAtK: 2 / 3,
      recallAtK: 2 / 3,
      mrr: 1,
    });
    expect(created.body.data.metrics.ndcgAtK).toBeCloseTo(0.688482449852666, 12);

    const [querySnapshot] = created.body.data.metrics.queries;
    expect(querySnapshot.hits).toEqual([
      { documentId: 'doc-a', rank: 1, relevanceGrade: 3, judged: true },
      { documentId: 'doc-b', rank: 2, relevanceGrade: 2, judged: true },
      { documentId: 'doc-c', rank: 3, relevanceGrade: 0, judged: true },
    ]);
    expect(querySnapshot.missingRelevantDocumentIds).toEqual(['doc-z']);
    expect(querySnapshot.missingQrels).toEqual([
      { documentId: 'doc-z', relevanceGrade: 3 },
    ]);

    const fetched = await request(app).get(`/api/evaluations/${created.body.data.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.metrics).toEqual(created.body.data.metrics);

    const stored = await request(app).get(`/api/datasets/${dataset.id}`);
    expect(stored.status).toBe(200);
    expect(stored.body.data.queries[0].qrelCount).toBe(4);
    expect(stored.body.data.queries[0].qrels).toHaveLength(4);
    expect(stored.body.data.queries[0].results).toBeUndefined();
    expect(stored.body.data.rankings).toMatchObject([{ id: ranking.id, name: 'system-a' }]);
  });

  it('scores several rankings against the same qrels', async () => {
    const dataset = await createDataset(app);
    const query = await addQuery(app, dataset.id);
    await putJudgements(app, query.id, [
      { documentId: 'a', relevanceGrade: 3 },
      { documentId: 'b', relevanceGrade: 2 },
      { documentId: 'c', relevanceGrade: 0 },
    ]);

    const ideal = await createRanking(app, dataset.id, 'ideal');
    const reversed = await createRanking(app, dataset.id, 'reversed');
    await putHits(app, ideal.id, query.id, [
      { documentId: 'a', rank: 1 },
      { documentId: 'b', rank: 2 },
      { documentId: 'c', rank: 3 },
    ]);
    await putHits(app, reversed.id, query.id, [
      { documentId: 'c', rank: 1 },
      { documentId: 'b', rank: 2 },
      { documentId: 'a', rank: 3 },
    ]);

    const idealRun = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: ideal.id, k: 3 });
    const reversedRun = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: reversed.id, k: 3 });

    expect(idealRun.status).toBe(201);
    expect(reversedRun.status).toBe(201);
    expect(idealRun.body.data.metrics).toMatchObject({
      precisionAtK: 2 / 3,
      recallAtK: 1,
      mrr: 1,
      ndcgAtK: 1,
    });
    expect(reversedRun.body.data.metrics).toMatchObject({
      precisionAtK: 2 / 3,
      recallAtK: 1,
      mrr: 1 / 2,
    });
    expect(reversedRun.body.data.metrics.ndcgAtK).toBeCloseTo(0.606422698504514, 12);

    const stored = await request(app).get(`/api/datasets/${dataset.id}`);
    expect(stored.body.data.queries[0].qrelCount).toBe(3);
    expect(stored.body.data.rankings).toHaveLength(2);
  });

  it('does not change a stored run after qrels or hits are replaced', async () => {
    const dataset = await createDataset(app);
    const query = await addQuery(app, dataset.id);
    const ranking = await createRanking(app, dataset.id);
    await putJudgements(app, query.id, [
      { documentId: 'a', relevanceGrade: 3 },
      { documentId: 'b', relevanceGrade: 0 },
    ]);
    await putHits(app, ranking.id, query.id, [
      { documentId: 'a', rank: 1 },
      { documentId: 'b', rank: 2 },
    ]);

    const first = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: ranking.id, k: 2 });
    expect(first.status).toBe(201);
    const firstMetrics = first.body.data.metrics;

    await putJudgements(app, query.id, [
      { documentId: 'a', relevanceGrade: 0 },
      { documentId: 'b', relevanceGrade: 3, reviewer: 'grace' },
    ]);
    await putHits(app, ranking.id, query.id, [
      { documentId: 'b', rank: 1 },
      { documentId: 'a', rank: 2 },
    ]);

    const fetched = await request(app).get(`/api/evaluations/${first.body.data.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.metrics).toEqual(firstMetrics);
    expect(fetched.body.data.metrics.queries[0].hits).toEqual([
      { documentId: 'a', rank: 1, relevanceGrade: 3, judged: true },
      { documentId: 'b', rank: 2, relevanceGrade: 0, judged: true },
    ]);

    const second = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: ranking.id, k: 2 });
    expect(second.status).toBe(201);
    expect(second.body.data.metrics.precisionAtK).toBe(1 / 2);
    expect(second.body.data.metrics.mrr).toBe(1);
  });

  it('replaces qrels idempotently and can clear a ranking list', async () => {
    const dataset = await createDataset(app);
    const query = await addQuery(app, dataset.id);
    const ranking = await createRanking(app, dataset.id);

    await putJudgements(app, query.id, [
      { documentId: 'a', relevanceGrade: 3 },
      { documentId: 'b', relevanceGrade: 1 },
    ]);
    const replaced = await putJudgements(app, query.id, [
      { documentId: 'a', relevanceGrade: 3 },
    ]);
    expect(replaced.status).toBe(200);
    expect(replaced.body.data.judgements).toHaveLength(1);

    const stored = await request(app).get(`/api/datasets/${dataset.id}`);
    expect(stored.body.data.queries[0].qrelCount).toBe(1);
    expect(stored.body.data.queries[0].qrels[0].documentId).toBe('a');

    await putHits(app, ranking.id, query.id, [{ documentId: 'a', rank: 1 }]);
    const cleared = await putHits(app, ranking.id, query.id, []);
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.hits).toEqual([]);

    const clearedQrels = await putJudgements(app, query.id, []);
    expect(clearedQrels.status).toBe(200);
    expect(clearedQrels.body.data.judgements).toEqual([]);
  });

  it('rejects invalid datasets, grades, duplicates, ranks, and unknown records', async () => {
    const invalidDataset = await request(app).post('/api/datasets').send({});
    expect(invalidDataset.status).toBe(400);
    expect(invalidDataset.body.error.code).toBe('VALIDATION_ERROR');

    const missingDataset = await request(app).get(
      '/api/datasets/00000000-0000-4000-8000-000000000000',
    );
    expect(missingDataset.status).toBe(404);

    const dataset = await createDataset(app, 'edges');
    const otherDataset = await createDataset(app, 'other');
    const query = await addQuery(app, dataset.id);
    const otherQuery = await addQuery(app, otherDataset.id);
    const ranking = await createRanking(app, dataset.id);

    const badGrade = await putJudgements(app, query.id, [
      { documentId: 'a', relevanceGrade: 4 },
    ]);
    expect(badGrade.status).toBe(400);
    expect(badGrade.body.error.code).toBe('VALIDATION_ERROR');

    const duplicateQrel = await putJudgements(app, query.id, [
      { documentId: 'a', relevanceGrade: 2 },
      { documentId: 'a', relevanceGrade: 3 },
    ]);
    expect(duplicateQrel.status).toBe(409);
    expect(duplicateQrel.body.error.code).toBe('CONFLICT');

    const unknownQuery = await putJudgements(
      app,
      '00000000-0000-4000-8000-000000000000',
      [{ documentId: 'a', relevanceGrade: 2 }],
    );
    expect(unknownQuery.status).toBe(404);

    const duplicateRanking = await request(app)
      .post(`/api/datasets/${dataset.id}/rankings`)
      .send({ name: 'system-a' });
    expect(duplicateRanking.status).toBe(409);
    expect(duplicateRanking.body.error.code).toBe('CONFLICT');

    const unknownDatasetRanking = await request(app)
      .post('/api/datasets/00000000-0000-4000-8000-000000000000/rankings')
      .send({ name: 'system-a' });
    expect(unknownDatasetRanking.status).toBe(404);

    const duplicateRank = await putHits(app, ranking.id, query.id, [
      { documentId: 'a', rank: 1 },
      { documentId: 'b', rank: 1 },
    ]);
    expect(duplicateRank.status).toBe(409);

    const duplicateHit = await putHits(app, ranking.id, query.id, [
      { documentId: 'a', rank: 1 },
      { documentId: 'a', rank: 2 },
    ]);
    expect(duplicateHit.status).toBe(409);

    const gap = await putHits(app, ranking.id, query.id, [
      { documentId: 'a', rank: 1 },
      { documentId: 'b', rank: 3 },
    ]);
    expect(gap.status).toBe(400);
    expect(gap.body.error.code).toBe('VALIDATION_ERROR');
    expect(gap.body.error.details).toEqual([
      { path: 'body.hits.rank', message: 'Ranks must be exactly 1..n with no gaps' },
    ]);

    const unknownRanking = await putHits(
      app,
      '00000000-0000-4000-8000-000000000000',
      query.id,
      [{ documentId: 'a', rank: 1 }],
    );
    expect(unknownRanking.status).toBe(404);

    const foreignQuery = await putHits(app, ranking.id, otherQuery.id, [
      { documentId: 'a', rank: 1 },
    ]);
    expect(foreignQuery.status).toBe(404);

    const unknownEvaluationRanking = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: '00000000-0000-4000-8000-000000000000', k: 2 });
    expect(unknownEvaluationRanking.status).toBe(404);

    const oldJudgementRoute = await request(app)
      .post('/api/judgements')
      .send({ judgements: [{ searchResultId: 'x', relevanceGrade: 1, reviewer: 'ada' }] });
    expect(oldJudgementRoute.status).toBe(404);

    const missingEvaluation = await request(app).get(
      '/api/evaluations/00000000-0000-4000-8000-000000000000',
    );
    expect(missingEvaluation.status).toBe(404);
    expect(missingEvaluation.body.success).toBe(false);
  });

  it('evaluates an empty ranking without inventing relevance', async () => {
    const dataset = await createDataset(app, 'none');
    await addQuery(app, dataset.id, 'nothing indexed');
    const ranking = await createRanking(app, dataset.id);

    const run = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: ranking.id, k: 10, binaryThreshold: 2 });
    expect(run.status).toBe(201);
    expect(run.body.data.metrics).toMatchObject({
      metricVersion: 2,
      queryCount: 1,
    });
    expect(run.body.data.metrics.queries[0]).toMatchObject({
      resultCount: 0,
      judgedResultCount: 0,
      qrelCount: 0,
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
    const failing = createApp({ repository, readiness: { check: async () => {} } });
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
