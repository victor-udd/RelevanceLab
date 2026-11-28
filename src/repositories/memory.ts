import { randomUUID } from 'node:crypto';
import type {
  DatasetRecord,
  EvaluationRepository,
  EvaluationRunRecord,
  JudgementRecord,
  NewResult,
  QueryRecord,
  SearchResultRecord,
} from '../domain/records.js';
import { HttpError } from '../errors/http-error.js';

type StoredQuery = {
  id: string;
  datasetId: string;
  queryText: string;
  createdAt: Date;
};

type StoredResult = Omit<SearchResultRecord, 'judgement'>;

export function createMemoryRepository(): EvaluationRepository {
  const datasets = new Map<string, DatasetRecord>();
  const queries = new Map<string, StoredQuery>();
  const results = new Map<string, StoredResult>();
  const judgements = new Map<string, JudgementRecord>();
  const runs = new Map<string, EvaluationRunRecord>();

  function resultsForQuery(queryId: string): SearchResultRecord[] {
    return [...results.values()]
      .filter((result) => result.queryId === queryId)
      .sort((left, right) => left.rank - right.rank)
      .map((result) => ({
        ...result,
        judgement: judgements.get(result.id) ?? null,
      }));
  }

  return {
    async createDataset({ name, description }) {
      const dataset: DatasetRecord = {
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
      const datasetQueries: QueryRecord[] = [...queries.values()]
        .filter((query) => query.datasetId === id)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
        .map((query) => ({
          ...query,
          results: resultsForQuery(query.id),
        }));
      return { ...dataset, queries: datasetQueries };
    },

    async addQuery({ datasetId, queryText, results: incoming }) {
      if (!datasets.has(datasetId)) return null;
      const query: StoredQuery = {
        id: randomUUID(),
        datasetId,
        queryText,
        createdAt: new Date(),
      };
      queries.set(query.id, query);
      const stored = incoming.map((result) => storeResult(query.id, result));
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
        const judgement: JudgementRecord = {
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
      const run: EvaluationRunRecord = {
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

  function storeResult(queryId: string, result: NewResult): SearchResultRecord {
    const row: StoredResult = {
      id: randomUUID(),
      queryId,
      resultId: result.resultId,
      rank: result.rank,
      title: result.title ?? null,
      url: result.url ?? null,
      snippet: result.snippet ?? null,
    };
    results.set(row.id, row);
    return { ...row, judgement: null };
  }
}
