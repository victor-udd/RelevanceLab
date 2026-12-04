import { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type {
  EvaluationRepository,
  JudgementRecord,
  StoredMetricsReport,
} from '../domain/records.js';
import { HttpError } from '../errors/http-error.js';

export function createPrismaRepository(prisma: PrismaClient): EvaluationRepository {
  return {
    async createDataset({ name, description }) {
      return prisma.dataset.create({
        data: { name, description: description ?? null },
      });
    },

    async listDatasets({ limit, after }) {
      const rows = await prisma.dataset.findMany({
        ...(after
          ? {
              where: {
                OR: [
                  { createdAt: { lt: after.createdAt } },
                  { createdAt: after.createdAt, id: { lt: after.id } },
                ],
              },
            }
          : {}),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      return {
        items: rows.slice(0, limit),
        hasMore: rows.length > limit,
      };
    },

    async getDataset(id) {
      const dataset = await prisma.dataset.findUnique({
        where: { id },
        include: {
          queries: {
            orderBy: { createdAt: 'asc' },
            include: { judgements: { orderBy: { documentId: 'asc' } } },
          },
          rankings: { orderBy: { createdAt: 'asc' } },
        },
      });
      if (!dataset) return null;
      const { queries, rankings, ...record } = dataset;
      return {
        ...record,
        queries: queries.map(({ judgements, ...query }) => ({
          ...query,
          qrels: judgements,
          qrelCount: judgements.length,
        })),
        rankings,
      };
    },

    async addQuery({ datasetId, queryText }) {
      try {
        return await prisma.query.create({ data: { datasetId, queryText } });
      } catch (error) {
        if (isKnownError(error, 'P2003')) return null;
        throw mapPrismaError(error);
      }
    },

    async replaceJudgements(queryId, items) {
      try {
        return await prisma.$transaction(async (tx) => {
          const query = await tx.query.findUnique({
            where: { id: queryId },
            select: { id: true },
          });
          if (!query) {
            throw new HttpError(404, 'NOT_FOUND', 'Query not found');
          }

          if (items.length === 0) {
            await tx.judgement.deleteMany({ where: { queryId } });
            return [] satisfies JudgementRecord[];
          }

          await tx.judgement.deleteMany({
            where: {
              queryId,
              documentId: { notIn: items.map((item) => item.documentId) },
            },
          });

          const stored: JudgementRecord[] = [];
          for (const item of items) {
            stored.push(
              await tx.judgement.upsert({
                where: {
                  queryId_documentId: { queryId, documentId: item.documentId },
                },
                update: {
                  relevanceGrade: item.relevanceGrade,
                  reviewer: item.reviewer,
                },
                create: {
                  queryId,
                  documentId: item.documentId,
                  relevanceGrade: item.relevanceGrade,
                  reviewer: item.reviewer,
                },
              }),
            );
          }
          return stored;
        });
      } catch (error) {
        throw mapPrismaError(error);
      }
    },

    async createRanking({ datasetId, name }) {
      try {
        return await prisma.ranking.create({ data: { datasetId, name } });
      } catch (error) {
        if (isKnownError(error, 'P2002')) {
          throw new HttpError(
            409,
            'CONFLICT',
            'A ranking with this name already exists in the dataset',
          );
        }
        if (isKnownError(error, 'P2003')) return null;
        throw mapPrismaError(error);
      }
    },

    async replaceRankingHits({ rankingId, queryId, hits }) {
      try {
        return await prisma.$transaction(async (tx) => {
          const ranking = await tx.ranking.findUnique({
            where: { id: rankingId },
            select: { id: true, datasetId: true },
          });
          if (!ranking) {
            throw new HttpError(404, 'NOT_FOUND', 'Ranking not found');
          }
          const query = await tx.query.findFirst({
            where: { id: queryId, datasetId: ranking.datasetId },
            select: { id: true },
          });
          if (!query) {
            throw new HttpError(404, 'NOT_FOUND', 'Query not found in the ranking dataset');
          }

          await tx.rankingHit.deleteMany({ where: { rankingId, queryId } });
          if (hits.length > 0) {
            await tx.rankingHit.createMany({
              data: hits.map((hit) => ({
                rankingId,
                queryId,
                documentId: hit.documentId,
                rank: hit.rank,
              })),
            });
          }
          return tx.rankingHit.findMany({
            where: { rankingId, queryId },
            orderBy: { rank: 'asc' },
          });
        });
      } catch (error) {
        throw mapPrismaError(error);
      }
    },

    async loadEvaluationSnapshot(rankingId) {
      return prisma.$transaction(
        async (tx) => {
          const ranking = await tx.ranking.findUnique({
            where: { id: rankingId },
            select: { id: true, datasetId: true, name: true, createdAt: true },
          });
          if (!ranking) return null;

          const queries = await tx.query.findMany({
            where: { datasetId: ranking.datasetId },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              queryText: true,
              judgements: {
                select: { documentId: true, relevanceGrade: true },
              },
              rankingHits: {
                where: { rankingId },
                orderBy: { rank: 'asc' },
                select: { documentId: true, rank: true },
              },
            },
          });

          return {
            ranking,
            queries: queries.map((query) => ({
              id: query.id,
              queryText: query.queryText,
              hits: query.rankingHits.map((hit) => ({
                documentId: hit.documentId,
                rank: hit.rank,
              })),
              qrels: query.judgements.map((qrel) => ({
                documentId: qrel.documentId,
                relevanceGrade: qrel.relevanceGrade,
              })),
            })),
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    },

    async createEvaluationRun({ rankingId, k, binaryThreshold, metricVersion, metrics }) {
      try {
        const run = await prisma.evaluationRun.create({
          data: {
            rankingId,
            k,
            binaryThreshold,
            metricVersion,
            metrics: toJson(metrics),
          },
        });
        return { ...run, metrics: run.metrics as StoredMetricsReport };
      } catch (error) {
        if (isKnownError(error, 'P2003')) return null;
        throw mapPrismaError(error);
      }
    },

    async listEvaluationRuns({ rankingId, limit, after }) {
      const ranking = await prisma.ranking.findUnique({
        where: { id: rankingId },
        select: { id: true },
      });
      if (!ranking) return null;

      const rows = await prisma.evaluationRun.findMany({
        where: {
          rankingId,
          ...(after
            ? {
                OR: [
                  { createdAt: { lt: after.createdAt } },
                  { createdAt: after.createdAt, id: { lt: after.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      return {
        items: rows.slice(0, limit).map((run) => ({
          ...run,
          metrics: run.metrics as StoredMetricsReport,
        })),
        hasMore: rows.length > limit,
      };
    },

    async getEvaluationRun(id) {
      const run = await prisma.evaluationRun.findUnique({ where: { id } });
      if (!run) return null;
      return { ...run, metrics: run.metrics as StoredMetricsReport };
    },

    async getComparableEvaluationRun(id) {
      const run = await prisma.evaluationRun.findUnique({
        where: { id },
        include: { ranking: { select: { datasetId: true } } },
      });
      if (!run) return null;
      const { ranking, ...record } = run;
      return {
        ...record,
        metrics: record.metrics as StoredMetricsReport,
        datasetId: ranking.datasetId,
      };
    },
  };
}

function isKnownError(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

function toJson(metrics: StoredMetricsReport): Prisma.InputJsonValue {
  return metrics as unknown as Prisma.InputJsonValue;
}

function mapPrismaError(error: unknown): unknown {
  if (error instanceof HttpError) return error;
  if (isKnownError(error, 'P2002')) {
    return new HttpError(409, 'CONFLICT', 'Unique constraint failed');
  }
  return error;
}
