import type { PrismaClient } from '@prisma/client';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('postgres repository', () => {
  let prisma: PrismaClient;
  let app: Express;

  beforeAll(async () => {
    const { PrismaClient } = await import('@prisma/client');
    const { createPrismaRepository } = await import('../../src/repositories/prisma.js');
    const { createApp } = await import('../../src/app.js');
    prisma = new PrismaClient({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    await prisma.judgement.deleteMany();
    await prisma.searchResult.deleteMany();
    await prisma.evaluationRun.deleteMany();
    await prisma.query.deleteMany();
    await prisma.dataset.deleteMany();
    app = createApp({ repository: createPrismaRepository(prisma) });
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('persists a dataset, judgements, and a reproducible evaluation', async () => {
    const request = (await import('supertest')).default;
    const dataset = await request(app).post('/api/datasets').send({ name: 'db' });
    expect(dataset.status).toBe(201);

    const query = await request(app)
      .post(`/api/datasets/${dataset.body.data.id}/queries`)
      .send({
        queryText: 'index',
        results: [
          { resultId: 'a', rank: 1 },
          { resultId: 'b', rank: 2 },
        ],
      });
    expect(query.status).toBe(201);

    const judgements = await request(app)
      .post('/api/judgements')
      .send({
        judgements: [
          { searchResultId: query.body.data.results[0].id, relevanceGrade: 3, reviewer: 'ada' },
          { searchResultId: query.body.data.results[1].id, relevanceGrade: 0, reviewer: 'ada' },
        ],
      });
    expect(judgements.status).toBe(201);

    const first = await request(app)
      .post('/api/evaluations')
      .send({ datasetId: dataset.body.data.id, k: 2 });
    const second = await request(app)
      .post('/api/evaluations')
      .send({ datasetId: dataset.body.data.id, k: 2 });

    expect(first.status).toBe(201);
    expect(first.body.data.metrics.precisionAtK).toBe(1 / 2);
    expect(first.body.data.metrics.recallAtK).toBe(1);
    expect(first.body.data.metrics.mrr).toBe(1);
    expect(first.body.data.metrics.ndcgAtK).toBe(1);
    expect(second.body.data.metrics).toEqual(first.body.data.metrics);

    const duplicate = await request(app)
      .post('/api/judgements')
      .send({
        judgements: [
          { searchResultId: query.body.data.results[0].id, relevanceGrade: 1, reviewer: 'ada' },
        ],
      });
    expect(duplicate.status).toBe(409);
  });
});
