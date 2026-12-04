import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../src/generated/prisma/client.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationUrl = new URL(
  '../../prisma/migrations/20261203210000_normalize_legacy_ranking_ranks/migration.sql',
  import.meta.url,
);

type LegacyHit = {
  rankingId: string;
  queryId: string;
  documentId: string;
  rank: number;
};

const RANKING_A = '00000000-0000-4000-8000-00000000000a';
const RANKING_B = '00000000-0000-4000-8000-00000000000b';
const QUERY_A = '00000000-0000-4000-8000-000000000001';
const QUERY_B = '00000000-0000-4000-8000-000000000002';
const QUERY_C = '00000000-0000-4000-8000-000000000003';

function sqlStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

function ranksFor(rows: LegacyHit[], queryId: string) {
  return rows
    .filter((row) => row.queryId === queryId)
    .sort((left, right) => left.rank - right.rank)
    .map((row) => [row.documentId, row.rank]);
}

describe.skipIf(!databaseUrl)('legacy ranking migration', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    const { createPrismaClient } = await import('../../src/db/prisma.js');
    prisma = createPrismaClient(databaseUrl!);
    await prisma.$connect();
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('renumbers gapped legacy ranks to 1..n without changing order', async () => {
    const schema = `migration_verify_${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
    const migration = await readFile(migrationUrl, 'utf8');
    let rows: LegacyHit[] = [];

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
      await tx.$executeRawUnsafe(`
        CREATE TABLE "RankingHit" (
          "id" UUID NOT NULL DEFAULT gen_random_uuid(),
          "rankingId" UUID NOT NULL,
          "queryId" UUID NOT NULL,
          "documentId" TEXT NOT NULL,
          "rank" INTEGER NOT NULL,
          CONSTRAINT "RankingHit_pkey" PRIMARY KEY ("id"),
          CONSTRAINT "RankingHit_rank_check" CHECK ("rank" >= 1)
        )
      `);
      await tx.$executeRawUnsafe(`
        INSERT INTO "RankingHit" ("rankingId", "queryId", "documentId", "rank") VALUES
          ('${RANKING_A}', '${QUERY_A}', 'c', 7),
          ('${RANKING_A}', '${QUERY_A}', 'a', 1),
          ('${RANKING_A}', '${QUERY_A}', 'b', 3),
          ('${RANKING_A}', '${QUERY_B}', 'y', 5),
          ('${RANKING_A}', '${QUERY_B}', 'x', 2),
          ('${RANKING_B}', '${QUERY_C}', 'n', 2),
          ('${RANKING_B}', '${QUERY_C}', 'm', 2),
          ('${RANKING_B}', '${QUERY_C}', 'o', 5)
      `);

      for (const statement of sqlStatements(migration)) {
        await tx.$executeRawUnsafe(statement);
      }

      rows = await tx.$queryRawUnsafe<LegacyHit[]>(`
        SELECT "rankingId"::text, "queryId"::text, "documentId", "rank"
        FROM "RankingHit"
      `);
    });

    try {
      expect(rows).toHaveLength(8);
      expect(ranksFor(rows, QUERY_A)).toEqual([
        ['a', 1],
        ['b', 2],
        ['c', 3],
      ]);
      expect(ranksFor(rows, QUERY_B)).toEqual([
        ['x', 1],
        ['y', 2],
      ]);
      // A tied legacy rank is resolved deterministically by documentId.
      expect(ranksFor(rows, QUERY_C)).toEqual([
        ['m', 1],
        ['n', 2],
        ['o', 3],
      ]);

      const indexes = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
        'SELECT indexname FROM pg_indexes WHERE schemaname = $1 AND tablename = $2',
        schema,
        'RankingHit',
      );
      expect(indexes.map((index) => index.indexname)).toContain(
        'RankingHit_rankingId_queryId_rank_key',
      );
    } finally {
      await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    }
  });
});
