export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'RelevanceLab',
    version: '0.1.0',
    description:
      'Search relevance evaluation API. Human judgements are the ground truth. Metrics are deterministic. See docs/metrics.md for formulas.',
  },
  paths: {
    '/health': {
      get: {
        summary: 'Health check',
        responses: { 200: { description: 'Process is up' } },
      },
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
        summary: 'Retrieve a dataset with queries, results, and judgements',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'Dataset' }, 404: { description: 'Not found' } },
      },
    },
    '/api/datasets/{id}/queries': {
      post: {
        summary: 'Add a query and its candidate results',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          201: { description: 'Query created' },
          400: { description: 'Invalid body' },
          404: { description: 'Dataset not found' },
          409: { description: 'Duplicate rank or resultId' },
        },
      },
    },
    '/api/judgements': {
      post: {
        summary: 'Add relevance labels',
        description:
          'Grades are integers 0 through 3. A second label for the same search result is rejected.',
        responses: {
          201: { description: 'Judgements stored' },
          400: { description: 'Invalid grade or body' },
          404: { description: 'Search result not found' },
          409: { description: 'Duplicate judgement' },
        },
      },
    },
    '/api/evaluations': {
      post: {
        summary: 'Run an evaluation',
        description:
          'binaryThreshold defaults to 2. Grades at or above the threshold are relevant for Precision, Recall, and MRR. NDCG uses the raw grade.',
        responses: { 201: { description: 'Evaluation run' }, 404: { description: 'Dataset not found' } },
      },
    },
    '/api/evaluations/{id}': {
      get: {
        summary: 'Retrieve a stored evaluation',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: { 200: { description: 'Evaluation run' }, 404: { description: 'Not found' } },
      },
    },
    '/openapi.json': {
      get: { summary: 'This document', responses: { 200: { description: 'OpenAPI JSON' } } },
    },
  },
};
