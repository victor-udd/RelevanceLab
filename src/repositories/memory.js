import { randomUUID } from 'node:crypto';
import { HttpError } from '../errors/http-error.js';

export function createMemoryRepository() {
  const datasets = new Map();
  const queries = new Map();
  const results = new Map();
  const judgements = new Map();
  const runs = new Map();

  return {
    async createDataset({ name, description }) {
      const dataset = {
        id: randomUUID(),
        name,
        description: description ?? null,
        createdAt: new Date(),
      };
      datasets.set(dataset.id, dataset);
      return dataset;
    },

    async getDataset(id) {
      const dataset = datasets.get(id);
      if (!dataset) return null;
      return {
        ...dataset,
        queries: [...queries.values()]
          .filter((query) => query.datasetId === id)
          .sort((left, right) => left.createdAt - right.createdAt)
          .map((query) => ({
            ...query,
            results: resultsForQuery(query.id),
          })),
      };
    },

    async addQuery({ datasetId, queryText, results: incoming }) {
      if (!datasets.has(datasetId)) return null;
      const query = {
        id: randomUUID(),
        datasetId,
        queryText,
        createdAt: new Date(),
      };
      queries.set(query.id, query);
      const stored = incoming.map((result) => {
        const row = {
          id: randomUUID(),
          queryId: query.id,
          resultId: result.resultId,
          rank: result.rank,
          title: result.title ?? null,
          url: result.url ?? null,
          snippet: result.snippet ?? null,
        };
        results.set(row.id, row);
        return { ...row, judgement: null };
      });
      return { ...query, results: stored };
    },

    async addJudgements(items) {
      for (const item of items) {
        if (!results.has(item.searchResultId)) {
          throw new HttpError(404, 'NOT_FOUND', 'Search result not found');
        }
        if (judgements.has(item.searchResultId)) {
          throw new HttpError(
            409,
            'CONFLICT',
            'A judgement already exists for this search result',
          );
        }
      }

      return items.map((item) => {
        const judgement = {
          id: randomUUID(),
          searchResultId: item.searchResultId,
          relevanceGrade: item.relevanceGrade,
          reviewer: item.reviewer,
          createdAt: new Date(),
        };
        judgements.set(item.searchResultId, judgement);
        return judgement;
      });
    },

    async createEvaluationRun({ datasetId, k, binaryThreshold, metrics }) {
      if (!datasets.has(datasetId)) return null;
      const run = {
        id: randomUUID(),
        datasetId,
        k,
        binaryThreshold,
        metrics,
        createdAt: new Date(),
      };
      runs.set(run.id, run);
      return run;
    },

    async getEvaluationRun(id) {
      return runs.get(id) ?? null;
    },
  };

  function resultsForQuery(queryId) {
    return [...results.values()]
      .filter((result) => result.queryId === queryId)
      .sort((left, right) => left.rank - right.rank)
      .map((result) => ({
        ...result,
        judgement: judgements.get(result.id) ?? null,
      }));
  }
}
