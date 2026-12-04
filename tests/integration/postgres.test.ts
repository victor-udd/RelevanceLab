import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { EvaluationRepository } from '../../src/domain/records.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('postgres repository', () => {
  let prisma: PrismaClient;
  let repository: EvaluationRepository;
  let app: Express;

  beforeAll(async () => {
    const { createPrismaClient } = await import('../../src/db/prisma.js');
    const { createPrismaRepository } = await import('../../src/repositories/prisma.js');
    const { createApp } = await import('../../src/app.js');
    prisma = createPrismaClient(databaseUrl!);
    await prisma.$connect();
    repository = createPrismaRepository(prisma);
    app = createApp({
      repository,
      readiness: {
        check: async () => {
          await prisma.$queryRawUnsafe('SELECT 1');
        },
      },
    });
  }, 30_000);

  beforeEach(async () => {
    await prisma.evaluationRun.deleteMany();
    await prisma.rankingHit.deleteMany();
    await prisma.ranking.deleteMany();
    await prisma.judgement.deleteMany();
    await prisma.query.deleteMany();
    await prisma.dataset.deleteMany();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  async function seedDatasetWithQuery() {
    const request = (await import('supertest')).default;
    const dataset = await request(app).post('/api/datasets').send({ name: 'db' });
    expect(dataset.status).toBe(201);
    const query = await request(app)
      .post(`/api/datasets/${dataset.body.data.id}/queries`)
      .send({ queryText: 'index' });
    expect(query.status).toBe(201);
    return {
      request,
      datasetId: dataset.body.data.id as string,
      queryId: query.body.data.id as string,
    };
  }

  async function seedRanking(datasetId: string, name = 'system-a') {
    const request = (await import('supertest')).default;
    const ranking = await request(app)
      .post(`/api/datasets/${datasetId}/rankings`)
      .send({ name });
    expect(ranking.status).toBe(201);
    return ranking.body.data.id as string;
  }

  it('persists qrels, rankings, and a reproducible evaluation run', async () => {
    const { request, datasetId, queryId } = await seedDatasetWithQuery();
    const rankingId = await seedRanking(datasetId);

    const judgements = await request(app)
      .put(`/api/queries/${queryId}/judgements`)
      .send({
        judgements: [
          { documentId: 'a', relevanceGrade: 3, reviewer: 'ada' },
          { documentId: 'b', relevanceGrade: 2, reviewer: 'ada' },
          { documentId: 'c', relevanceGrade: 3, reviewer: 'ada' },
        ],
      });
    expect(judgements.status).toBe(200);

    const hits = await request(app)
      .put(`/api/rankings/${rankingId}/queries/${queryId}/hits`)
      .send({
        hits: [
          { documentId: 'a', rank: 1 },
          { documentId: 'b', rank: 2 },
        ],
      });
    expect(hits.status).toBe(200);

    const first = await request(app)
      .post('/api/evaluations')
      .send({ rankingId, k: 2 });
    const second = await request(app)
      .post('/api/evaluations')
      .send({ rankingId, k: 2 });

    expect(first.status).toBe(201);
    expect(first.body.data.metricVersion).toBe(2);
    expect(first.body.data.metrics).toMatchObject({
      metricVersion: 2,
      precisionAtK: 1,
      recallAtK: 2 / 3,
      mrr: 1,
    });
    expect(first.body.data.metrics.queries[0].missingRelevantDocumentIds).toEqual(['c']);
    expect(second.body.data.metrics).toEqual(first.body.data.metrics);

    const persisted = await prisma.evaluationRun.findUnique({
      where: { id: first.body.data.id },
    });
    expect(persisted?.rankingId).toBe(rankingId);
    expect(persisted?.metricVersion).toBe(2);
    const metrics = persisted?.metrics as {
      queries: Array<{ hits: Array<{ documentId: string; relevanceGrade: number | null }> }>;
    };
    expect(metrics.queries[0]?.hits).toEqual([
      { documentId: 'a', rank: 1, relevanceGrade: 3, judged: true },
      { documentId: 'b', rank: 2, relevanceGrade: 2, judged: true },
    ]);
  });

  it('scores two rankings against one shared qrel set', async () => {
    const { request, datasetId, queryId } = await seedDatasetWithQuery();
    const ideal = await seedRanking(datasetId, 'ideal');
    const reversed = await seedRanking(datasetId, 'reversed');

    await request(app)
      .put(`/api/queries/${queryId}/judgements`)
      .send({
        judgements: [
          { documentId: 'a', relevanceGrade: 3, reviewer: 'ada' },
          { documentId: 'b', relevanceGrade: 2, reviewer: 'ada' },
          { documentId: 'c', relevanceGrade: 0, reviewer: 'ada' },
        ],
      });
    await request(app)
      .put(`/api/rankings/${ideal}/queries/${queryId}/hits`)
      .send({
        hits: [
          { documentId: 'a', rank: 1 },
          { documentId: 'b', rank: 2 },
          { documentId: 'c', rank: 3 },
        ],
      });
    await request(app)
      .put(`/api/rankings/${reversed}/queries/${queryId}/hits`)
      .send({
        hits: [
          { documentId: 'c', rank: 1 },
          { documentId: 'b', rank: 2 },
          { documentId: 'a', rank: 3 },
        ],
      });

    const idealRun = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: ideal, k: 3 });
    const reversedRun = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: reversed, k: 3 });

    expect(idealRun.body.data.metrics.ndcgAtK).toBe(1);
    expect(reversedRun.body.data.metrics.ndcgAtK).toBeCloseTo(0.606422698504514, 12);
    expect(reversedRun.body.data.metrics.mrr).toBe(1 / 2);
    expect(await prisma.judgement.count()).toBe(3);
    expect(await prisma.evaluationRun.count()).toBe(2);
  });

  it('keeps a stored run unchanged after qrels and hits change', async () => {
    const { request, datasetId, queryId } = await seedDatasetWithQuery();
    const rankingId = await seedRanking(datasetId);
    await request(app)
      .put(`/api/queries/${queryId}/judgements`)
      .send({
        judgements: [
          { documentId: 'a', relevanceGrade: 3, reviewer: 'ada' },
          { documentId: 'b', relevanceGrade: 0, reviewer: 'ada' },
        ],
      });
    await request(app)
      .put(`/api/rankings/${rankingId}/queries/${queryId}/hits`)
      .send({ hits: [{ documentId: 'a', rank: 1 }, { documentId: 'b', rank: 2 }] });

    const first = await request(app)
      .post('/api/evaluations')
      .send({ rankingId, k: 2 });
    expect(first.status).toBe(201);

    await request(app)
      .put(`/api/queries/${queryId}/judgements`)
      .send({
        judgements: [
          { documentId: 'a', relevanceGrade: 0, reviewer: 'grace' },
          { documentId: 'b', relevanceGrade: 3, reviewer: 'grace' },
        ],
      });
    await request(app)
      .put(`/api/rankings/${rankingId}/queries/${queryId}/hits`)
      .send({ hits: [{ documentId: 'b', rank: 1 }, { documentId: 'a', rank: 2 }] });

    const fetched = await request(app).get(`/api/evaluations/${first.body.data.id}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.metrics).toEqual(first.body.data.metrics);
    expect(fetched.body.data.metrics.queries[0].hits).toEqual([
      { documentId: 'a', rank: 1, relevanceGrade: 3, judged: true },
      { documentId: 'b', rank: 2, relevanceGrade: 0, judged: true },
    ]);
  });

  it('lists datasets with deterministic keyset pagination', async () => {
    const request = (await import('supertest')).default;
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const ids = ['1', '2', '3', '4', '5'].map(
      (suffix) => `00000000-0000-4000-8000-00000000000${suffix}`,
    );
    for (const [index, id] of ids.entries()) {
      await prisma.dataset.create({
        data: { id, name: `page-${index + 1}`, createdAt },
      });
    }

    const expected = [...ids].reverse();
    const seen: string[] = [];
    let cursor: string | null = null;

    do {
      const response = await request(app)
        .get('/api/datasets')
        .query({ limit: 2, ...(cursor === null ? {} : { cursor }) });
      expect(response.status).toBe(200);
      seen.push(...(response.body.data as Array<{ id: string }>).map((dataset) => dataset.id));
      cursor = response.body.meta.nextCursor as string | null;
    } while (cursor !== null);

    expect(seen).toEqual(expected);
  });

  it('lists evaluation runs with deterministic keyset pagination', async () => {
    const { request, datasetId } = await seedDatasetWithQuery();
    const rankingId = await seedRanking(datasetId);
    const otherRankingId = await seedRanking(datasetId, 'system-b');
    const createdAt = new Date('2026-02-01T00:00:00.000Z');
    const ids = ['1', '2', '3', '4', '5'].map(
      (suffix) => `10000000-0000-4000-8000-00000000000${suffix}`,
    );

    for (const [index, id] of ids.entries()) {
      await prisma.evaluationRun.create({
        data: {
          id,
          rankingId,
          k: 2,
          binaryThreshold: 2,
          metricVersion: 2,
          createdAt,
          metrics: {
            metricVersion: 2,
            k: 2,
            binaryThreshold: 2,
            unjudgedGrade: 0,
            queryCount: index,
            precisionAtK: null,
            recallAtK: null,
            mrr: null,
            ndcgAtK: null,
            queries: [],
          },
        },
      });
    }
    await request(app)
      .post('/api/evaluations')
      .send({ rankingId: otherRankingId, k: 2 });

    const expected = [...ids].reverse();
    const seen: string[] = [];
    let cursor: string | null = null;

    do {
      const response = await request(app)
        .get(`/api/rankings/${rankingId}/evaluations`)
        .query({ limit: 2, ...(cursor === null ? {} : { cursor }) });
      expect(response.status).toBe(200);
      const page = response.body.data as Array<{ id: string; rankingId: string }>;
      for (const run of page) {
        expect(run.rankingId).toBe(rankingId);
      }
      seen.push(...page.map((run) => run.id));
      cursor = response.body.meta.nextCursor as string | null;
    } while (cursor !== null);

    expect(seen).toEqual(expected);
  });

  it('compares compatible runs with their stored dataset and metrics', async () => {
    const { request, datasetId, queryId } = await seedDatasetWithQuery();
    const ideal = await seedRanking(datasetId, 'ideal');
    const reversed = await seedRanking(datasetId, 'reversed');
    await request(app)
      .put(`/api/queries/${queryId}/judgements`)
      .send({
        judgements: [
          { documentId: 'a', relevanceGrade: 3, reviewer: 'ada' },
          { documentId: 'b', relevanceGrade: 2, reviewer: 'ada' },
        ],
      });
    await request(app)
      .put(`/api/rankings/${ideal}/queries/${queryId}/hits`)
      .send({ hits: [{ documentId: 'a', rank: 1 }, { documentId: 'b', rank: 2 }] });
    await request(app)
      .put(`/api/rankings/${reversed}/queries/${queryId}/hits`)
      .send({ hits: [{ documentId: 'b', rank: 1 }, { documentId: 'a', rank: 2 }] });

    const baseline = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: ideal, k: 2 });
    const candidate = await request(app)
      .post('/api/evaluations')
      .send({ rankingId: reversed, k: 2 });

    const response = await request(app)
      .post('/api/comparisons')
      .send({ baselineRunId: baseline.body.data.id, candidateRunId: candidate.body.data.id });

    expect(response.status).toBe(200);
    expect(response.body.data.baseline.datasetId).toBe(datasetId);
    expect(response.body.data.candidate.datasetId).toBe(datasetId);
    expect(response.body.data.metrics.ndcgAtK.baseline).toBe(1);
    expect(response.body.data.metrics.ndcgAtK.delta).toBeLessThan(0);
    expect(response.body.data.queries[0].queryId).toBe(queryId);
  });

  it('enforces unique and check constraints in the database', async () => {
    const { datasetId, queryId } = await seedDatasetWithQuery();
    const rankingId = await seedRanking(datasetId);

    await prisma.judgement.create({
      data: { queryId, documentId: 'a', relevanceGrade: 2, reviewer: 'ada' },
    });
    await expect(
      prisma.judgement.create({
        data: { queryId, documentId: 'a', relevanceGrade: 3, reviewer: 'grace' },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.judgement.create({
        data: { queryId, documentId: 'bad-grade', relevanceGrade: 4, reviewer: 'ada' },
      }),
    ).rejects.toThrow();

    await expect(
      prisma.ranking.create({ data: { datasetId, name: 'system-a' } }),
    ).rejects.toThrow();

    await prisma.rankingHit.create({
      data: { rankingId, queryId, documentId: 'a', rank: 1 },
    });
    await expect(
      prisma.rankingHit.create({
        data: { rankingId, queryId, documentId: 'a', rank: 2 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.rankingHit.create({
        data: { rankingId, queryId, documentId: 'b', rank: 1 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.rankingHit.create({
        data: { rankingId, queryId, documentId: 'c', rank: 0 },
      }),
    ).rejects.toThrow();
  });

  it('rolls back a failed judgement batch without partial rows', async () => {
    const { queryId } = await seedDatasetWithQuery();
    await repository.replaceJudgements(queryId, [
      { documentId: 'a', relevanceGrade: 3, reviewer: 'ada' },
      { documentId: 'b', relevanceGrade: 2, reviewer: 'ada' },
    ]);

    await expect(
      repository.replaceJudgements(queryId, [
        { documentId: 'a', relevanceGrade: 1, reviewer: 'grace' },
        { documentId: 'c', relevanceGrade: 9, reviewer: 'grace' },
      ]),
    ).rejects.toThrow();

    const stored = await prisma.judgement.findMany({
      where: { queryId },
      orderBy: { documentId: 'asc' },
    });
    expect(stored.map((row) => [row.documentId, row.relevanceGrade])).toEqual([
      ['a', 3],
      ['b', 2],
    ]);
  });

  it('cascades a dataset delete through qrels, rankings, hits, and runs', async () => {
    const { request, datasetId, queryId } = await seedDatasetWithQuery();
    const rankingId = await seedRanking(datasetId);
    await request(app)
      .put(`/api/queries/${queryId}/judgements`)
      .send({
        judgements: [{ documentId: 'a', relevanceGrade: 2, reviewer: 'ada' }],
      });
    await request(app)
      .put(`/api/rankings/${rankingId}/queries/${queryId}/hits`)
      .send({ hits: [{ documentId: 'a', rank: 1 }] });
    const run = await request(app)
      .post('/api/evaluations')
      .send({ rankingId, k: 1 });
    expect(run.status).toBe(201);

    await prisma.dataset.delete({ where: { id: datasetId } });

    expect(await prisma.query.count()).toBe(0);
    expect(await prisma.judgement.count()).toBe(0);
    expect(await prisma.ranking.count()).toBe(0);
    expect(await prisma.rankingHit.count()).toBe(0);
    expect(await prisma.evaluationRun.count()).toBe(0);
  });
});
