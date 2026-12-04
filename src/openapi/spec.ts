const uuidParameter = (name: string) => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
});

const limitParameter = {
  name: 'limit',
  in: 'query',
  required: false,
  schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
};

const cursorParameter = {
  name: 'cursor',
  in: 'query',
  required: false,
  description:
    'Opaque cursor returned by the same listing endpoint. Cursors are resource-specific and are rejected by other listings.',
  schema: { type: 'string', maxLength: 512 },
};

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const arrayOf = (schema: object) => ({ type: 'array', items: schema });

const envelope = (data: object, meta: object = { type: 'object' }) => ({
  type: 'object',
  required: ['success', 'data', 'meta'],
  properties: {
    success: { type: 'boolean', enum: [true] },
    data,
    meta,
  },
});

const paginatedEnvelope = (item: object) =>
  envelope(arrayOf(item), ref('PaginationMeta'));

const jsonResponse = (description: string, schema: object) => ({
  description,
  content: { 'application/json': { schema } },
});

const errorResponse = (description: string) => jsonResponse(description, ref('Error'));

const jsonBody = (schema: object) => ({
  required: true,
  content: { 'application/json': { schema } },
});

const nullableNumber = { type: 'number', nullable: true };

export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'RelevanceLab',
    version: '0.1.0',
    description:
      'Search relevance evaluation API. Human judgements are query-level ground truth, rankings are submitted per system, and metrics are deterministic. See docs/metrics.md for the version 1 and version 2 formulas.',
  },
  paths: {
    '/health': {
      get: {
        summary: 'Health check',
        responses: {
          200: jsonResponse(
            'Process is up',
            envelope({
              type: 'object',
              required: ['status'],
              properties: { status: { type: 'string', enum: ['ok'] } },
            }),
          ),
        },
      },
    },
    '/ready': {
      get: {
        summary: 'Readiness check',
        responses: {
          200: jsonResponse(
            'Service is ready',
            envelope({
              type: 'object',
              required: ['status', 'checks'],
              properties: {
                status: { type: 'string', enum: ['ready'] },
                checks: {
                  type: 'object',
                  required: ['database'],
                  properties: { database: { type: 'string', enum: ['ok'] } },
                },
              },
            }),
          ),
          503: errorResponse('Service is not ready'),
        },
      },
    },
    '/openapi.json': {
      get: {
        summary: 'This document',
        responses: { 200: { description: 'OpenAPI JSON' } },
      },
    },
    '/api/datasets': {
      get: {
        summary: 'List datasets newest first',
        description:
          'Keyset pagination ordered by createdAt descending, then id descending. Pass meta.nextCursor as cursor to fetch the next page.',
        parameters: [limitParameter, cursorParameter],
        responses: {
          200: jsonResponse('A page of datasets', paginatedEnvelope(ref('Dataset'))),
          400: errorResponse('Invalid limit or cursor'),
        },
      },
      post: {
        summary: 'Create a dataset',
        requestBody: jsonBody({
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 200 },
            description: { type: 'string', minLength: 1, maxLength: 2000 },
          },
        }),
        responses: {
          201: jsonResponse('Dataset created', envelope(ref('Dataset'))),
          400: errorResponse('Invalid body'),
        },
      },
    },
    '/api/datasets/{id}': {
      get: {
        summary: 'Retrieve a dataset with queries, qrels, and ranking names',
        parameters: [uuidParameter('id')],
        responses: {
          200: jsonResponse('Dataset details', envelope(ref('DatasetDetails'))),
          400: errorResponse('Invalid dataset id'),
          404: errorResponse('Dataset not found'),
        },
      },
    },
    '/api/datasets/{id}/queries': {
      post: {
        summary: 'Add a query',
        description: 'Results are submitted through a ranking, not this endpoint.',
        parameters: [uuidParameter('id')],
        requestBody: jsonBody({
          type: 'object',
          required: ['queryText'],
          properties: { queryText: { type: 'string', minLength: 1, maxLength: 1000 } },
        }),
        responses: {
          201: jsonResponse('Query created', envelope(ref('Query'))),
          400: errorResponse('Invalid body or dataset id'),
          404: errorResponse('Dataset not found'),
        },
      },
    },
    '/api/datasets/{id}/rankings': {
      post: {
        summary: 'Create a named ranking for a system under test',
        parameters: [uuidParameter('id')],
        requestBody: jsonBody({
          type: 'object',
          required: ['name'],
          properties: { name: { type: 'string', minLength: 1, maxLength: 200 } },
        }),
        responses: {
          201: jsonResponse('Ranking created', envelope(ref('Ranking'))),
          400: errorResponse('Invalid body or dataset id'),
          404: errorResponse('Dataset not found'),
          409: errorResponse('Duplicate ranking name'),
        },
      },
    },
    '/api/queries/{queryId}/judgements': {
      put: {
        summary: 'Replace the qrels for one query',
        description:
          'A judgement is a (query, document) grade from 0 to 3 and is independent of any ranking. The payload replaces the query qrels; an empty list clears them.',
        parameters: [uuidParameter('queryId')],
        requestBody: jsonBody({
          type: 'object',
          required: ['judgements'],
          properties: {
            judgements: {
              type: 'array',
              maxItems: 500,
              items: {
                type: 'object',
                required: ['documentId', 'relevanceGrade', 'reviewer'],
                properties: {
                  documentId: { type: 'string', minLength: 1, maxLength: 200 },
                  relevanceGrade: { type: 'integer', minimum: 0, maximum: 3 },
                  reviewer: { type: 'string', minLength: 1, maxLength: 200 },
                },
              },
            },
          },
        }),
        responses: {
          200: jsonResponse('Qrels stored', envelope(ref('JudgementsResult'))),
          400: errorResponse('Invalid grade, body, or query id'),
          404: errorResponse('Query not found'),
          409: errorResponse('Duplicate document in request'),
        },
      },
    },
    '/api/rankings/{id}/queries/{queryId}/hits': {
      put: {
        summary: 'Replace one query result list in a ranking',
        description:
          'Ranks must be exactly 1..n with no gaps. Duplicate documents or ranks are rejected. A hit may cite a document with no judgement.',
        parameters: [uuidParameter('id'), uuidParameter('queryId')],
        requestBody: jsonBody({
          type: 'object',
          required: ['hits'],
          properties: {
            hits: {
              type: 'array',
              maxItems: 200,
              items: {
                type: 'object',
                required: ['documentId', 'rank'],
                properties: {
                  documentId: { type: 'string', minLength: 1, maxLength: 200 },
                  rank: { type: 'integer', minimum: 1, maximum: 100000 },
                },
              },
            },
          },
        }),
        responses: {
          200: jsonResponse('Hits stored', envelope(ref('RankingHitsResult'))),
          400: errorResponse('Invalid ids, body, or non-contiguous ranks'),
          404: errorResponse('Ranking or query not found'),
          409: errorResponse('Duplicate document or rank'),
        },
      },
    },
    '/api/rankings/{id}/evaluations': {
      get: {
        summary: 'List stored evaluation runs for a ranking newest first',
        description:
          'Keyset pagination ordered by createdAt descending, then id descending. Items are run summaries; use GET /api/evaluations/{id} for the full frozen snapshot.',
        parameters: [uuidParameter('id'), limitParameter, cursorParameter],
        responses: {
          200: jsonResponse(
            'A page of evaluation run summaries',
            paginatedEnvelope(ref('EvaluationRunSummary')),
          ),
          400: errorResponse('Invalid ranking id, limit, or cursor'),
          404: errorResponse('Ranking not found'),
        },
      },
    },
    '/api/evaluations': {
      post: {
        summary: 'Run and store an evaluation of one ranking',
        description:
          'binaryThreshold defaults to 2. Metric version 2 counts relevant qrels that were never retrieved in recall and the ideal DCG. The run stores the hit and qrel snapshot used.',
        requestBody: jsonBody({
          type: 'object',
          required: ['rankingId', 'k'],
          properties: {
            rankingId: { type: 'string', format: 'uuid' },
            k: { type: 'integer', minimum: 1, maximum: 1000 },
            binaryThreshold: { type: 'integer', minimum: 0, maximum: 3, default: 2 },
          },
        }),
        responses: {
          201: jsonResponse('Evaluation run', envelope(ref('EvaluationRun'))),
          400: errorResponse('Invalid body'),
          404: errorResponse('Ranking not found'),
        },
      },
    },
    '/api/evaluations/{id}': {
      get: {
        summary: 'Retrieve a stored evaluation run unchanged',
        parameters: [uuidParameter('id')],
        responses: {
          200: jsonResponse('Evaluation run', envelope(ref('EvaluationRun'))),
          400: errorResponse('Invalid evaluation id'),
          404: errorResponse('Evaluation run not found'),
        },
      },
    },
    '/api/comparisons': {
      post: {
        summary: 'Compare two stored evaluation runs',
        description:
          'Both runs must share the same dataset, k, binaryThreshold, and metricVersion. Metrics are read from the stored runs and are never recomputed. Deltas are candidate minus baseline; a delta is null when either value is null. Queries missing from one run appear once with null values on that side.',
        requestBody: jsonBody(ref('ComparisonRequest')),
        responses: {
          200: jsonResponse('Comparison result', envelope(ref('EvaluationComparison'))),
          400: errorResponse('Invalid body'),
          404: errorResponse('Baseline or candidate run not found'),
          409: errorResponse('Runs are not compatible'),
        },
      },
    },
  },
  components: {
    schemas: {
      Error: {
        type: 'object',
        required: ['success', 'error'],
        properties: {
          success: { type: 'boolean', enum: [false] },
          error: ref('ErrorDetail'),
        },
      },
      ErrorDetail: {
        type: 'object',
        required: ['code', 'message', 'requestId'],
        properties: {
          code: { type: 'string' },
          message: { type: 'string' },
          details: arrayOf(ref('FieldError')),
          requestId: { type: 'string' },
        },
      },
      FieldError: {
        type: 'object',
        required: ['path', 'message'],
        properties: {
          path: { type: 'string' },
          message: { type: 'string' },
        },
      },
      PaginationMeta: {
        type: 'object',
        required: ['limit', 'hasMore', 'nextCursor'],
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 50 },
          hasMore: { type: 'boolean' },
          nextCursor: { type: 'string', nullable: true },
        },
      },
      Dataset: {
        type: 'object',
        required: ['id', 'name', 'description', 'createdAt'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string' },
          description: { type: 'string', nullable: true },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Query: {
        type: 'object',
        required: ['id', 'datasetId', 'queryText', 'createdAt'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          datasetId: { type: 'string', format: 'uuid' },
          queryText: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Judgement: {
        type: 'object',
        required: ['id', 'queryId', 'documentId', 'relevanceGrade', 'reviewer', 'createdAt'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          queryId: { type: 'string', format: 'uuid' },
          documentId: { type: 'string' },
          relevanceGrade: { type: 'integer', minimum: 0, maximum: 3 },
          reviewer: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      Ranking: {
        type: 'object',
        required: ['id', 'datasetId', 'name', 'createdAt'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          datasetId: { type: 'string', format: 'uuid' },
          name: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      RankingHit: {
        type: 'object',
        required: ['id', 'rankingId', 'queryId', 'documentId', 'rank'],
        properties: {
          id: { type: 'string', format: 'uuid' },
          rankingId: { type: 'string', format: 'uuid' },
          queryId: { type: 'string', format: 'uuid' },
          documentId: { type: 'string' },
          rank: { type: 'integer', minimum: 1 },
        },
      },
      QueryDetails: {
        allOf: [
          ref('Query'),
          {
            type: 'object',
            required: ['qrels', 'qrelCount'],
            properties: {
              qrels: arrayOf(ref('Judgement')),
              qrelCount: { type: 'integer', minimum: 0 },
            },
          },
        ],
      },
      DatasetDetails: {
        allOf: [
          ref('Dataset'),
          {
            type: 'object',
            required: ['queries', 'rankings'],
            properties: {
              queries: arrayOf(ref('QueryDetails')),
              rankings: arrayOf(ref('Ranking')),
            },
          },
        ],
      },
      JudgementsResult: {
        type: 'object',
        required: ['queryId', 'judgements'],
        properties: {
          queryId: { type: 'string', format: 'uuid' },
          judgements: arrayOf(ref('Judgement')),
        },
      },
      RankingHitsResult: {
        type: 'object',
        required: ['rankingId', 'queryId', 'hits'],
        properties: {
          rankingId: { type: 'string', format: 'uuid' },
          queryId: { type: 'string', format: 'uuid' },
          hits: arrayOf(ref('RankingHit')),
        },
      },
      HitSnapshot: {
        type: 'object',
        required: ['documentId', 'rank', 'relevanceGrade', 'judged'],
        properties: {
          documentId: { type: 'string' },
          rank: { type: 'integer', minimum: 1 },
          relevanceGrade: nullableNumber,
          judged: { type: 'boolean' },
        },
      },
      QrelSnapshot: {
        type: 'object',
        required: ['documentId', 'relevanceGrade'],
        properties: {
          documentId: { type: 'string' },
          relevanceGrade: { type: 'integer', minimum: 0, maximum: 3 },
        },
      },
      QueryMetrics: {
        type: 'object',
        required: [
          'queryId',
          'queryText',
          'resultCount',
          'judgedResultCount',
          'relevantCount',
          'precisionAtK',
          'recallAtK',
          'reciprocalRank',
          'ndcgAtK',
        ],
        properties: {
          queryId: { type: 'string', format: 'uuid' },
          queryText: { type: 'string' },
          resultCount: { type: 'integer', minimum: 0 },
          judgedResultCount: { type: 'integer', minimum: 0 },
          relevantCount: { type: 'integer', minimum: 0 },
          precisionAtK: { type: 'number' },
          recallAtK: nullableNumber,
          reciprocalRank: { type: 'number' },
          ndcgAtK: { type: 'number' },
        },
      },
      QueryMetricsV2: {
        allOf: [
          ref('QueryMetrics'),
          {
            type: 'object',
            required: [
              'unjudgedResultCount',
              'qrelCount',
              'relevantQrelCount',
              'hits',
              'missingQrels',
              'missingRelevantDocumentIds',
            ],
            properties: {
              unjudgedResultCount: { type: 'integer', minimum: 0 },
              qrelCount: { type: 'integer', minimum: 0 },
              relevantQrelCount: { type: 'integer', minimum: 0 },
              hits: arrayOf(ref('HitSnapshot')),
              missingQrels: arrayOf(ref('QrelSnapshot')),
              missingRelevantDocumentIds: arrayOf({ type: 'string' }),
            },
          },
        ],
      },
      MetricsReport: {
        type: 'object',
        required: [
          'metricVersion',
          'k',
          'binaryThreshold',
          'unjudgedGrade',
          'queryCount',
          'precisionAtK',
          'recallAtK',
          'mrr',
          'ndcgAtK',
          'queries',
        ],
        properties: {
          metricVersion: { type: 'integer', enum: [1, 2] },
          k: { type: 'integer', minimum: 1 },
          binaryThreshold: { type: 'integer', minimum: 0, maximum: 3 },
          unjudgedGrade: { type: 'integer', minimum: 0 },
          queryCount: { type: 'integer', minimum: 0 },
          precisionAtK: nullableNumber,
          recallAtK: nullableNumber,
          mrr: nullableNumber,
          ndcgAtK: nullableNumber,
          queries: {
            type: 'array',
            items: { anyOf: [ref('QueryMetrics'), ref('QueryMetricsV2')] },
          },
        },
      },
      EvaluationRun: {
        type: 'object',
        required: [
          'id',
          'rankingId',
          'k',
          'binaryThreshold',
          'metricVersion',
          'metrics',
          'createdAt',
        ],
        properties: {
          id: { type: 'string', format: 'uuid' },
          rankingId: { type: 'string', format: 'uuid' },
          k: { type: 'integer', minimum: 1 },
          binaryThreshold: { type: 'integer', minimum: 0, maximum: 3 },
          metricVersion: { type: 'integer', enum: [1, 2] },
          metrics: ref('MetricsReport'),
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      EvaluationRunSummary: {
        type: 'object',
        required: [
          'id',
          'rankingId',
          'k',
          'binaryThreshold',
          'metricVersion',
          'createdAt',
          'metrics',
        ],
        properties: {
          id: { type: 'string', format: 'uuid' },
          rankingId: { type: 'string', format: 'uuid' },
          k: { type: 'integer', minimum: 1 },
          binaryThreshold: { type: 'integer', minimum: 0, maximum: 3 },
          metricVersion: { type: 'integer', enum: [1, 2] },
          createdAt: { type: 'string', format: 'date-time' },
          metrics: {
            type: 'object',
            required: ['queryCount', 'precisionAtK', 'recallAtK', 'mrr', 'ndcgAtK'],
            properties: {
              queryCount: { type: 'integer', minimum: 0 },
              precisionAtK: nullableNumber,
              recallAtK: nullableNumber,
              mrr: nullableNumber,
              ndcgAtK: nullableNumber,
            },
          },
        },
      },
      RunComparisonSide: {
        type: 'object',
        required: [
          'id',
          'rankingId',
          'datasetId',
          'k',
          'binaryThreshold',
          'metricVersion',
          'createdAt',
          'queryCount',
        ],
        properties: {
          id: { type: 'string', format: 'uuid' },
          rankingId: { type: 'string', format: 'uuid' },
          datasetId: { type: 'string', format: 'uuid' },
          k: { type: 'integer', minimum: 1 },
          binaryThreshold: { type: 'integer', minimum: 0, maximum: 3 },
          metricVersion: { type: 'integer', enum: [1, 2] },
          createdAt: { type: 'string', format: 'date-time' },
          queryCount: { type: 'integer', minimum: 0 },
        },
      },
      ComparedMetric: {
        type: 'object',
        required: ['baseline', 'candidate', 'delta'],
        properties: {
          baseline: nullableNumber,
          candidate: nullableNumber,
          delta: nullableNumber,
        },
      },
      ComparisonMetrics: {
        type: 'object',
        required: ['precisionAtK', 'recallAtK', 'mrr', 'ndcgAtK'],
        properties: {
          precisionAtK: ref('ComparedMetric'),
          recallAtK: ref('ComparedMetric'),
          mrr: ref('ComparedMetric'),
          ndcgAtK: ref('ComparedMetric'),
        },
      },
      QueryComparison: {
        type: 'object',
        required: ['queryId', 'queryText', 'metrics'],
        properties: {
          queryId: { type: 'string', format: 'uuid' },
          queryText: { type: 'string' },
          metrics: {
            type: 'object',
            required: ['precisionAtK', 'recallAtK', 'reciprocalRank', 'ndcgAtK'],
            properties: {
              precisionAtK: ref('ComparedMetric'),
              recallAtK: ref('ComparedMetric'),
              reciprocalRank: ref('ComparedMetric'),
              ndcgAtK: ref('ComparedMetric'),
            },
          },
        },
      },
      EvaluationComparison: {
        type: 'object',
        required: ['baseline', 'candidate', 'metrics', 'queries'],
        properties: {
          baseline: ref('RunComparisonSide'),
          candidate: ref('RunComparisonSide'),
          metrics: ref('ComparisonMetrics'),
          queries: arrayOf(ref('QueryComparison')),
        },
      },
      ComparisonRequest: {
        type: 'object',
        required: ['baselineRunId', 'candidateRunId'],
        properties: {
          baselineRunId: { type: 'string', format: 'uuid' },
          candidateRunId: { type: 'string', format: 'uuid' },
        },
      },
    },
  },
};
