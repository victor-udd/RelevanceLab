import { Prisma, PrismaClient } from '@prisma/client';
import type { EvaluationRepository, MetricsReport } from '../domain/records.js';
import { HttpError } from '../errors/http-error.js';

export function createPrismaRepository(prisma: PrismaClient): EvaluationRepository {
  return {
    async createDataset({ name, description }) {
      return prisma.dataset.create({
        data: { name, description: description ?? null },
      });
    },

    async getDataset(id) {
      return prisma.dataset.findUnique({
        where: { id },
        include: {
          queries: {
            orderBy: { createdAt: 'asc' },
            include: {
              results: {
                orderBy: { rank: 'asc' },
                include: { judgement: true },
              },
            },
          },
        },
      });
    },

    async addQuery({ datasetId, queryText, results }) {
      try {
        return await prisma.query.create({
          data: {
            datasetId,
            queryText,
            results: {
              create: results.map((result) => ({
                resultId: result.resultId,
                rank: result.rank,
                title: result.title ?? null,
                url: result.url ?? null,
                snippet: result.snippet ?? null,
              })),
            },
          },
          include: {
            results: {
              orderBy: { rank: 'asc' },
              include: { judgement: true },
            },
          },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
          return null;
        }
        throw mapPrismaError(error);
      }
    },

    async addJudgements(items) {
      try {
        return await prisma.$transaction(async (tx) => {
          const created = [];
          for (const item of items) {
            const result = await tx.searchResult.findUnique({
              where: { id: item.searchResultId },
              select: { id: true },
            });
            if (!result) {
              throw new HttpError(404, 'NOT_FOUND', 'Search result not found');
            }
            const existing = await tx.judgement.findUnique({
              where: { searchResultId: item.searchResultId },
              select: { id: true },
            });
            if (existing) {
              throw new HttpError(
                409,
                'CONFLICT',
                'A judgement already exists for this search result',
              );
            }
            created.push(
              await tx.judgement.create({
                data: {
                  searchResultId: item.searchResultId,
                  relevanceGrade: item.relevanceGrade,
                  reviewer: item.reviewer,
                },
              }),
            );
          }
          return created;
        });
      } catch (error) {
        throw mapPrismaError(error);
      }
    },

    async createEvaluationRun({ datasetId, k, binaryThreshold, metrics }) {
      try {
        const run = await prisma.evaluationRun.create({
          data: { datasetId, k, binaryThreshold, metrics: toJson(metrics) },
        });
        return { ...run, metrics };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
          return null;
        }
        throw mapPrismaError(error);
      }
    },

    async getEvaluationRun(id) {
      const run = await prisma.evaluationRun.findUnique({ where: { id } });
      if (!run) return null;
      return { ...run, metrics: run.metrics as MetricsReport };
    },
  };
}

function toJson(metrics: MetricsReport): Prisma.InputJsonValue {
  return metrics as unknown as Prisma.InputJsonValue;
}

function mapPrismaError(error: unknown): unknown {
  if (error instanceof HttpError) return error;
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    return new HttpError(409, 'CONFLICT', 'Unique constraint failed');
  }
  return error;
}
