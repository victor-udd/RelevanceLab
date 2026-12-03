import { z } from 'zod';
import { cursorSchema } from '../pagination/cursor.js';

const paginationLimitSchema = z.coerce.number().int().min(1).max(50).default(20);

const judgementSchema = z.object({
  documentId: z.string().trim().min(1).max(200),
  relevanceGrade: z.number().int().min(0).max(3),
  reviewer: z.string().trim().min(1).max(200),
});

const rankingHitSchema = z.object({
  documentId: z.string().trim().min(1).max(200),
  rank: z.number().int().min(1).max(100000),
});

export const createDatasetSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(2000).optional(),
  }),
});

export const listDatasetsSchema = z.object({
  query: z.object({
    limit: paginationLimitSchema,
    cursor: cursorSchema('datasets').optional(),
  }),
});

export const listRankingEvaluationsSchema = z.object({
  params: z.object({
    id: z.uuid(),
  }),
  query: z.object({
    limit: paginationLimitSchema,
    cursor: cursorSchema('evaluation-runs').optional(),
  }),
});

export const datasetIdSchema = z.object({
  params: z.object({
    id: z.uuid(),
  }),
});

export const addQuerySchema = z.object({
  params: z.object({
    id: z.uuid(),
  }),
  body: z.object({
    queryText: z.string().trim().min(1).max(1000),
  }),
});

export const replaceJudgementsSchema = z.object({
  params: z.object({
    queryId: z.uuid(),
  }),
  body: z.object({
    judgements: z.array(judgementSchema).max(500),
  }),
});

export const createRankingSchema = z.object({
  params: z.object({
    id: z.uuid(),
  }),
  body: z.object({
    name: z.string().trim().min(1).max(200),
  }),
});

export const replaceRankingHitsSchema = z.object({
  params: z.object({
    id: z.uuid(),
    queryId: z.uuid(),
  }),
  body: z.object({
    hits: z.array(rankingHitSchema).max(200),
  }),
});

export const runEvaluationSchema = z.object({
  body: z.object({
    rankingId: z.uuid(),
    k: z.number().int().min(1).max(1000),
    binaryThreshold: z.number().int().min(0).max(3).default(2),
  }),
});

export const evaluationIdSchema = z.object({
  params: z.object({
    id: z.uuid(),
  }),
});

export const compareEvaluationsSchema = z.object({
  body: z.object({
    baselineRunId: z.uuid(),
    candidateRunId: z.uuid(),
  }),
});

export type CreateDatasetBody = z.infer<typeof createDatasetSchema>['body'];
export type ListDatasetsQuery = z.infer<typeof listDatasetsSchema>['query'];
export type ListRankingEvaluationsParams = z.infer<
  typeof listRankingEvaluationsSchema
>['params'];
export type ListRankingEvaluationsQuery = z.infer<
  typeof listRankingEvaluationsSchema
>['query'];
export type DatasetIdParams = z.infer<typeof datasetIdSchema>['params'];
export type AddQueryBody = z.infer<typeof addQuerySchema>['body'];
export type AddQueryParams = z.infer<typeof addQuerySchema>['params'];
export type ReplaceJudgementsBody = z.infer<typeof replaceJudgementsSchema>['body'];
export type ReplaceJudgementsParams = z.infer<typeof replaceJudgementsSchema>['params'];
export type CreateRankingBody = z.infer<typeof createRankingSchema>['body'];
export type CreateRankingParams = z.infer<typeof createRankingSchema>['params'];
export type ReplaceRankingHitsBody = z.infer<typeof replaceRankingHitsSchema>['body'];
export type ReplaceRankingHitsParams = z.infer<typeof replaceRankingHitsSchema>['params'];
export type RunEvaluationBody = z.infer<typeof runEvaluationSchema>['body'];
export type EvaluationIdParams = z.infer<typeof evaluationIdSchema>['params'];
export type CompareEvaluationsBody = z.infer<typeof compareEvaluationsSchema>['body'];
