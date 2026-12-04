import type { Express } from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { EvaluationRepository, StoredMetricsReport } from '../../src/domain/records.js';
import { createMemoryRepository } from '../../src/repositories/memory.js';

type RunRecord = {
  id: string;
  rankingId: string;
  k: number;
  binaryThreshold: number;
  metricVersion: number;
  metrics: {
    queryCount: number;
    precisionAtK: number | null;
    recallAtK: number | null;
    mrr: number | null;
    ndcgAtK: number | null;
    queries: Array<{
      queryId: string;
      queryText: string;
      precisionAtK: number;
      recallAtK: number | null;
      reciprocalRank: number;
      ndcgAtK: number;
    }>;
  };
};

type ComparedMetric = {
  baseline: number | null;
  candidate: number | null;
  delta: number | null;
};

const METRIC_KEYS = ['precisionAtK', 'recallAtK', 'mrr', 'ndcgAtK'] as const;
const QUERY_METRIC_KEYS = [
  'precisionAtK',
  'recallAtK',
  'reciprocalRank',
  'ndcgAtK',
] as const;

async function createDataset(app: Express, name: string): Promise<string> {
  const response = await request(app).post('/api/datasets').send({ name });
  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

async function createQuery(app: Express, datasetId: string, queryText: string): Promise<string> {
  const response = await request(app)
    .post(`/api/datasets/${datasetId}/queries`)
    .send({ queryText });
  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

async function createRanking(
  app: Express,
  datasetId: string,
  name: string,
): Promise<string> {
  const response = await request(app)
    .post(`/api/datasets/${datasetId}/rankings`)
    .send({ name });
  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

async function setJudgements(
  app: Express,
  queryId: string,
  grades: Array<[string, number]>,
): Promise<void> {
  const response = await request(app)
    .put(`/api/queries/${queryId}/judgements`)
    .send({
      judgements: grades.map(([documentId, relevanceGrade]) => ({
        documentId,
        relevanceGrade,
        reviewer: 'ada',
      })),
    });
  expect(response.status).toBe(200);
}

async function setHits(
  app: Express,
  rankingId: string,
  queryId: string,
  documentIds: string[],
): Promise<void> {
  const response = await request(app)
    .put(`/api/rankings/${rankingId}/queries/${queryId}/hits`)
    .send({
      hits: documentIds.map((documentId, index) => ({
        documentId,
        rank: index + 1,
      })),
    });
  expect(response.status).toBe(200);
}

async function runEvaluation(
  app: Express,
  rankingId: string,
  input: { k: number; binaryThreshold?: number },
): Promise<RunRecord> {
  const response = await request(app).post('/api/evaluations').send({
    rankingId,
    ...input,
  });
  expect(response.status).toBe(201);
  return response.body.data as RunRecord;
}

async function compare(
  app: Express,
  baselineRunId: string,
  candidateRunId: string,
) {
  return request(app).post('/api/comparisons').send({ baselineRunId, candidateRunId });
}

async function seedLabelledDataset(app: Express) {
  const datasetId = await createDataset(app, 'comparison');
  const queryId = await createQuery(app, datasetId, 'postgres indexing');
  await setJudgements(app, queryId, [
    ['a', 3],
    ['b', 2],
    ['c', 1],
    ['d', 0],
  ]);
  const ideal = await createRanking(app, datasetId, 'ideal');
  const reversed = await createRanking(app, datasetId, 'reversed');
  await setHits(app, ideal, queryId, ['a', 'b', 'c']);
  await setHits(app, reversed, queryId, ['c', 'd', 'a']);
  return { datasetId, queryId, ideal, reversed };
}

describe('evaluation comparison', () => {
  let app: Express;
  let repository: EvaluationRepository;

  beforeEach(() => {
    repository = createMemoryRepository();
    app = createApp({ repository, readiness: { check: async () => {} } });
  });

  it('compares compatible runs using their stored metric values', async () => {
    const { datasetId, ideal, reversed } = await seedLabelledDataset(app);
    const baselineRun = await runEvaluation(app, ideal, { k: 3, binaryThreshold: 2 });
    const candidateRun = await runEvaluation(app, reversed, { k: 3, binaryThreshold: 2 });

    const response = await compare(app, baselineRun.id, candidateRun.id);

    expect(response.status).toBe(200);
    const data = response.body.data;

    expect(data.baseline).toMatchObject({
      id: baselineRun.id,
      rankingId: ideal,
      datasetId,
      k: 3,
      binaryThreshold: 2,
      metricVersion: 2,
      queryCount: 1,
    });
    expect(data.candidate).toMatchObject({
      id: candidateRun.id,
      rankingId: reversed,
      datasetId,
      k: 3,
      binaryThreshold: 2,
      metricVersion: 2,
      queryCount: 1,
    });

    for (const key of METRIC_KEYS) {
      const metric = data.metrics[key] as ComparedMetric;
      expect(metric.baseline).toBe(baselineRun.metrics[key]);
      expect(metric.candidate).toBe(candidateRun.metrics[key]);
      expect(metric.delta).toBe(candidateRun.metrics[key]! - baselineRun.metrics[key]!);
    }
    expect(data.metrics.ndcgAtK.delta).toBeLessThan(0);

    expect(data.queries).toHaveLength(1);
    const query = data.queries[0];
    const baselineQuery = baselineRun.metrics.queries[0]!;
    const candidateQuery = candidateRun.metrics.queries[0]!;
    expect(query.queryId).toBe(baselineQuery.queryId);
    expect(query.queryText).toBe('postgres indexing');
    for (const key of QUERY_METRIC_KEYS) {
      const metric = query.metrics[key] as ComparedMetric;
      expect(metric.baseline).toBe(baselineQuery[key]);
      expect(metric.candidate).toBe(candidateQuery[key]);
      expect(metric.delta).toBe(candidateQuery[key]! - baselineQuery[key]!);
    }
    expect(query.metrics.reciprocalRank.delta).toBeLessThan(0);
  });

  it('returns exact zero deltas when a run is compared with itself', async () => {
    const { ideal } = await seedLabelledDataset(app);
    const run = await runEvaluation(app, ideal, { k: 3 });

    const response = await compare(app, run.id, run.id);

    expect(response.status).toBe(200);
    for (const key of METRIC_KEYS) {
      expect(response.body.data.metrics[key]).toEqual({
        baseline: run.metrics[key],
        candidate: run.metrics[key],
        delta: 0,
      });
    }
    for (const key of QUERY_METRIC_KEYS) {
      expect(response.body.data.queries[0].metrics[key]).toEqual({
        baseline: run.metrics.queries[0]![key],
        candidate: run.metrics.queries[0]![key],
        delta: 0,
      });
    }
  });

  it('returns 409 when the runs belong to different datasets', async () => {
    const { ideal } = await seedLabelledDataset(app);
    const baseline = await runEvaluation(app, ideal, { k: 3 });

    const otherDatasetId = await createDataset(app, 'other');
    const otherRankingId = await createRanking(app, otherDatasetId, 'system');
    const candidate = await runEvaluation(app, otherRankingId, { k: 3 });

    const response = await compare(app, baseline.id, candidate.id);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
    expect(response.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'datasetId' }),
    );
  });

  it('returns 409 when k, binaryThreshold, or metricVersion differ', async () => {
    const { ideal } = await seedLabelledDataset(app);
    const baseline = await runEvaluation(app, ideal, { k: 3, binaryThreshold: 2 });

    const differentK = await runEvaluation(app, ideal, { k: 2, binaryThreshold: 2 });
    const differentThreshold = await runEvaluation(app, ideal, {
      k: 3,
      binaryThreshold: 0,
    });
    const v1Run = await repository.createEvaluationRun({
      rankingId: ideal,
      k: 3,
      binaryThreshold: 2,
      metricVersion: 1,
      metrics: baseline.metrics as StoredMetricsReport,
    });
    expect(v1Run).not.toBeNull();

    const kResponse = await compare(app, baseline.id, differentK.id);
    expect(kResponse.status).toBe(409);
    expect(kResponse.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'k' }),
    );

    const thresholdResponse = await compare(app, baseline.id, differentThreshold.id);
    expect(thresholdResponse.status).toBe(409);
    expect(thresholdResponse.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'binaryThreshold' }),
    );

    const versionResponse = await compare(app, baseline.id, v1Run!.id);
    expect(versionResponse.status).toBe(409);
    expect(versionResponse.body.error.details).toContainEqual(
      expect.objectContaining({ path: 'metricVersion' }),
    );
  });

  it('returns 404 for a missing run and 400 for an invalid body', async () => {
    const { ideal } = await seedLabelledDataset(app);
    const run = await runEvaluation(app, ideal, { k: 3 });
    const missingId = '00000000-0000-4000-8000-000000000001';

    const missing = await compare(app, run.id, missingId);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');

    const invalid = await request(app)
      .post('/api/comparisons')
      .send({ baselineRunId: run.id });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('represents null metrics and queries missing from one run explicitly', async () => {
    const datasetId = await createDataset(app, 'empty-then-populated');
    const rankingId = await createRanking(app, datasetId, 'system');
    const emptyRun = await runEvaluation(app, rankingId, { k: 3 });
    expect(emptyRun.metrics.queryCount).toBe(0);

    const queryId = await createQuery(app, datasetId, 'late query');
    await setJudgements(app, queryId, [
      ['a', 2],
      ['b', 0],
    ]);
    await setHits(app, rankingId, queryId, ['a', 'b']);
    const populatedRun = await runEvaluation(app, rankingId, { k: 3 });

    const response = await compare(app, emptyRun.id, populatedRun.id);

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data.baseline.queryCount).toBe(0);
    expect(data.candidate.queryCount).toBe(1);

    for (const key of METRIC_KEYS) {
      expect(data.metrics[key]).toEqual({
        baseline: null,
        candidate: populatedRun.metrics[key],
        delta: null,
      });
    }

    expect(data.queries).toHaveLength(1);
    const query = data.queries[0];
    expect(query.queryId).toBe(queryId);
    expect(query.queryText).toBe('late query');
    for (const key of QUERY_METRIC_KEYS) {
      expect(query.metrics[key]).toEqual({
        baseline: null,
        candidate: populatedRun.metrics.queries[0]![key],
        delta: null,
      });
    }

    const reversed = await compare(app, populatedRun.id, emptyRun.id);
    expect(reversed.status).toBe(200);
    for (const key of METRIC_KEYS) {
      expect(reversed.body.data.metrics[key]).toEqual({
        baseline: populatedRun.metrics[key],
        candidate: null,
        delta: null,
      });
    }
  });

  it('does not recompute metrics when qrels or hits change after a run', async () => {
    const { queryId, ideal, reversed } = await seedLabelledDataset(app);
    const baselineRun = await runEvaluation(app, ideal, { k: 3 });
    const candidateRun = await runEvaluation(app, reversed, { k: 3 });
    const original = await compare(app, baselineRun.id, candidateRun.id);

    await setJudgements(app, queryId, [['a', 0]]);
    await setHits(app, reversed, queryId, ['a']);

    const afterChange = await compare(app, baselineRun.id, candidateRun.id);

    expect(afterChange.status).toBe(200);
    expect(afterChange.body.data).toEqual(original.body.data);
  });
});
