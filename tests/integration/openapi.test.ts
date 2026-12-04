import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { openApiSpec } from '../../src/openapi/spec.js';
import { createMemoryRepository } from '../../src/repositories/memory.js';

type RouteMethods = Record<string, boolean>;

type Layer = {
  route?: { path: string; methods: RouteMethods };
  rawPath?: string;
  handle?: { stack?: Layer[] };
};

type Operation = {
  responses?: Record<string, unknown>;
  parameters?: Array<{ name?: string; in?: string; required?: boolean }>;
  requestBody?: unknown;
};

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace']);

function normalizePath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function joinPaths(base: string, path: string): string {
  if (path === '/') return base;
  return `${base.replace(/\/$/, '')}${path}`;
}

function collectRegisteredOperations(app: Express): string[] {
  const stack = (app as unknown as { router: { stack: Layer[] } }).router.stack;
  const operations = new Set<string>();

  const add = (path: string, methods: RouteMethods) => {
    for (const method of Object.keys(methods)) {
      if (HTTP_METHODS.has(method)) {
        operations.add(`${method.toUpperCase()} ${normalizePath(path)}`);
      }
    }
  };

  for (const layer of stack) {
    if (layer.route) {
      add(layer.route.path, layer.route.methods);
      continue;
    }
    const base = layer.rawPath;
    const nested = layer.handle?.stack;
    if (!base || !nested) continue;
    for (const child of nested) {
      if (child.route) add(joinPaths(base, child.route.path), child.route.methods);
    }
  }

  return [...operations].sort();
}

function documentedPaths(): Record<string, Record<string, Operation>> {
  return openApiSpec.paths as unknown as Record<string, Record<string, Operation>>;
}

function documentedOperations(): string[] {
  const operations: string[] = [];
  for (const [path, item] of Object.entries(documentedPaths())) {
    for (const method of Object.keys(item)) {
      if (HTTP_METHODS.has(method)) operations.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return operations.sort();
}

function operation(path: string, method: string): Operation {
  return documentedPaths()[path]![method]!;
}

function pathParameterNames(path: string): string[] {
  return [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]!);
}

type ResponseSchema = {
  $ref?: string;
  properties?: { data?: { $ref?: string } };
};

function responseSchema(operationValue: Operation, status: string): ResponseSchema {
  const response = operationValue.responses?.[status] as
    | { content?: { 'application/json'?: { schema?: ResponseSchema } } }
    | undefined;
  return response?.content?.['application/json']?.schema ?? {};
}

describe('OpenAPI contract', () => {
  it('documents every registered route and nothing else', () => {
    const app = createApp({ repository: createMemoryRepository(), readiness: { check: async () => {} } });

    expect(documentedOperations()).toEqual(collectRegisteredOperations(app));
  });

  it('serves the same document at /openapi.json', async () => {
    const app = createApp({ repository: createMemoryRepository(), readiness: { check: async () => {} } });
    const response = await request(app).get('/openapi.json');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(openApiSpec);
  });

  it('gives every operation responses, schemas, and declared path parameters', () => {
    for (const [path, item] of Object.entries(documentedPaths())) {
      for (const [method, operationValue] of Object.entries(item)) {
        if (!HTTP_METHODS.has(method)) continue;
        const label = `${method.toUpperCase()} ${path}`;
        const responses = operationValue.responses ?? {};
        expect(Object.keys(responses).length, label).toBeGreaterThan(0);

        const parameters = operationValue.parameters ?? [];
        for (const name of pathParameterNames(path)) {
          expect(
            parameters.some(
              (parameter) =>
                parameter.name === name && parameter.in === 'path' && parameter.required === true,
            ),
            `${label} declares ${name}`,
          ).toBe(true);
        }

        for (const status of Object.keys(responses)) {
          if (/^[45]/.test(status)) {
            expect(responseSchema(operationValue, status).$ref, `${label} ${status}`).toBe(
              '#/components/schemas/Error',
            );
          }
        }
      }
    }
  });

  it('documents bodies for write operations and cursor parameters for listings', () => {
    const writePaths = [
      '/api/datasets',
      '/api/datasets/{id}/queries',
      '/api/datasets/{id}/rankings',
      '/api/queries/{queryId}/judgements',
      '/api/rankings/{id}/queries/{queryId}/hits',
      '/api/evaluations',
      '/api/comparisons',
    ];
    for (const path of writePaths) {
      const write = documentedPaths()[path]!.post ?? documentedPaths()[path]!.put;
      expect(write?.requestBody, path).toBeDefined();
    }

    for (const path of ['/api/datasets', '/api/rankings/{id}/evaluations']) {
      const parameters = operation(path, 'get').parameters ?? [];
      const expected =
        path === '/api/rankings/{id}/evaluations'
          ? ['cursor', 'id', 'limit']
          : ['cursor', 'limit'];
      expect(parameters.map((parameter) => parameter.name).sort(), path).toEqual(expected);
    }
  });

  it('documents comparison success, validation, not-found, and conflict responses', () => {
    const comparison = operation('/api/comparisons', 'post');

    expect(Object.keys(comparison.responses ?? {}).sort()).toEqual([
      '200',
      '400',
      '404',
      '409',
    ]);
    expect(responseSchema(comparison, '200').properties?.data?.$ref).toBe(
      '#/components/schemas/EvaluationComparison',
    );
  });

  it('does not document routes or behavior that are not live', () => {
    expect(documentedPaths()).not.toHaveProperty('/api/datasets/{id}/delete');
  });
});
