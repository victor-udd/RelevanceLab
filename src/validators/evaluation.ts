import { z } from 'zod';

const resultSchema = z.object({
  resultId: z.string().trim().min(1).max(200),
  rank: z.number().int().min(1).max(100000),
  title: z.string().trim().min(1).max(500).optional(),
  url: z.string().trim().min(1).max(2000).optional(),
  snippet: z.string().trim().min(1).max(4000).optional(),
});

export const createDatasetSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().min(1).max(2000).optional(),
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
    results: z.array(resultSchema).max(200),
  }),
});

export const addJudgementsSchema = z.object({
  body: z.object({
    judgements: z
      .array(
        z.object({
          searchResultId: z.uuid(),
          relevanceGrade: z.number().int().min(0).max(3),
          reviewer: z.string().trim().min(1).max(200),
        }),
      )
      .min(1)
      .max(500),
  }),
});

export const runEvaluationSchema = z.object({
  body: z.object({
    datasetId: z.uuid(),
    k: z.number().int().min(1).max(1000),
    binaryThreshold: z.number().int().min(0).max(3).default(2),
  }),
});

export const evaluationIdSchema = z.object({
  params: z.object({
    id: z.uuid(),
  }),
});

export type CreateDatasetBody = z.infer<typeof createDatasetSchema>['body'];
export type DatasetIdParams = z.infer<typeof datasetIdSchema>['params'];
export type AddQueryBody = z.infer<typeof addQuerySchema>['body'];
export type AddQueryParams = z.infer<typeof addQuerySchema>['params'];
export type AddJudgementsBody = z.infer<typeof addJudgementsSchema>['body'];
export type RunEvaluationBody = z.infer<typeof runEvaluationSchema>['body'];
export type EvaluationIdParams = z.infer<typeof evaluationIdSchema>['params'];
