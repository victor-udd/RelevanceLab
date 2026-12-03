const uuidParameter = (name: string) => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'string', format: 'uuid' },
});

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
        responses: { 200: { description: 'Process is up' } },
      },
    },
    '/openapi.json': {
      get: { summary: 'This document', responses: { 200: { description: 'OpenAPI JSON' } } },
    },
    '/api/datasets': {
      post: {
        summary: 'Create a dataset',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                },
              },
            },
          },
        },
        responses: { 201: { description: 'Dataset created' }, 400: { description: 'Invalid body' } },
      },
    },
    '/api/datasets/{id}': {
      get: {
        summary: 'Retrieve a dataset with queries, qrels, and ranking names',
        parameters: [uuidParameter('id')],
        responses: { 200: { description: 'Dataset' }, 404: { description: 'Not found' } },
      },
    },
    '/api/datasets/{id}/queries': {
      post: {
        summary: 'Add a query',
        description: 'Results are submitted through a ranking, not this endpoint.',
        parameters: [uuidParameter('id')],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['queryText'],
                properties: { queryText: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          201: { description: 'Query created' },
          400: { description: 'Invalid body' },
          404: { description: 'Dataset not found' },
        },
      },
    },
    '/api/datasets/{id}/rankings': {
      post: {
        summary: 'Create a named ranking for a system under test',
        parameters: [uuidParameter('id')],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: { name: { type: 'string' } },
              },
            },
          },
        },
        responses: {
          201: { description: 'Ranking created' },
          400: { description: 'Invalid body' },
          404: { description: 'Dataset not found' },
          409: { description: 'Duplicate ranking name' },
        },
      },
    },
    '/api/queries/{queryId}/judgements': {
      put: {
        summary: 'Replace the qrels for one query',
        description:
          'A judgement is a (query, document) grade from 0 to 3 and is independent of any ranking. The payload replaces the query qrels; an empty list clears them.',
        parameters: [uuidParameter('queryId')],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['judgements'],
                properties: {
                  judgements: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['documentId', 'relevanceGrade', 'reviewer'],
                      properties: {
                        documentId: { type: 'string' },
                        relevanceGrade: { type: 'integer', minimum: 0, maximum: 3 },
                        reviewer: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Qrels stored' },
          400: { description: 'Invalid grade or body' },
          404: { description: 'Query not found' },
          409: { description: 'Duplicate document in request' },
        },
      },
    },
    '/api/rankings/{id}/queries/{queryId}/hits': {
      put: {
        summary: 'Replace one query result list in a ranking',
        description:
          'Ranks must be exactly 1..n with no gaps. Duplicate documents or ranks are rejected. A hit may cite a document with no judgement.',
        parameters: [uuidParameter('id'), uuidParameter('queryId')],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['hits'],
                properties: {
                  hits: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['documentId', 'rank'],
                      properties: {
                        documentId: { type: 'string' },
                        rank: { type: 'integer', minimum: 1 },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Hits stored' },
          400: { description: 'Invalid or non-contiguous ranks' },
          404: { description: 'Ranking or query not found' },
          409: { description: 'Duplicate document or rank' },
        },
      },
    },
    '/api/evaluations': {
      post: {
        summary: 'Run and store an evaluation of one ranking',
        description:
          'binaryThreshold defaults to 2. Metric version 2 counts relevant qrels that were never retrieved in recall and the ideal DCG. The run stores the hit and qrel snapshot used.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['rankingId', 'k'],
                properties: {
                  rankingId: { type: 'string', format: 'uuid' },
                  k: { type: 'integer', minimum: 1, maximum: 1000 },
                  binaryThreshold: { type: 'integer', minimum: 0, maximum: 3, default: 2 },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'Evaluation run' },
          400: { description: 'Invalid body' },
          404: { description: 'Ranking not found' },
        },
      },
    },
    '/api/evaluations/{id}': {
      get: {
        summary: 'Retrieve a stored evaluation run unchanged',
        parameters: [uuidParameter('id')],
        responses: { 200: { description: 'Evaluation run' }, 404: { description: 'Not found' } },
      },
    },
  },
};
