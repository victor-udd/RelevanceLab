import { randomUUID } from 'node:crypto';
import type {
  DatasetRecord,
  EvaluationRepository,
  EvaluationRunRecord,
  EvaluationSnapshot,
  JudgementRecord,
  QueryRecord,
  RankingHitRecord,
  RankingRecord,
  StoredMetricsReport,
} from '../domain/records.js';
import { HttpError } from '../errors/http-error.js';
import { compareCursorPositions } from '../pagination/cursor.js';

const KEY_SEPARATOR = '\u0000';

function judgementKey(queryId: string, documentId: string): string {
  return `${queryId}${KEY_SEPARATOR}${documentId}`;
}

function hitKey(rankingId: string, queryId: string, documentId: string): string {
  return `${rankingId}${KEY_SEPARATOR}${queryId}${KEY_SEPARATOR}${documentId}`;
}

export function createMemoryRepository(): EvaluationRepository {
  const datasets = new Map<string, DatasetRecord>();
  const queries = new Map<string, QueryRecord>();
  const judgements = new Map<string, JudgementRecord>();
  const rankings = new Map<string, RankingRecord>();
  const hits = new Map<string, RankingHitRecord>();
  const runs = new Map<string, EvaluationRunRecord>();

  function qrelsForQuery(queryId: string): JudgementRecord[] {
    return [...judgements.values()]
      .filter((judgement) => judgement.queryId === queryId)
      .sort((left, right) => left.documentId.localeCompare(right.documentId));
  }

  function hitsForQuery(rankingId: string, queryId: string): RankingHitRecord[] {
    return [...hits.values()]
      .filter((hit) => hit.rankingId === rankingId && hit.queryId === queryId)
      .sort((left, right) => left.rank - right.rank);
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

    async listDatasets({ limit, after }) {
      const rows = [...datasets.values()]
        .filter((dataset) => !after || compareCursorPositions(dataset, after) < 0)
        .sort((left, right) => -compareCursorPositions(left, right));
      return {
        items: rows.slice(0, limit),
        hasMore: rows.length > limit,
      };
    },

    async getDataset(id) {
      const dataset = datasets.get(id);
      if (!dataset) return null;
      const datasetQueries = [...queries.values()]
        .filter((query) => query.datasetId === id)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
        .map((query) => {
          const qrels = qrelsForQuery(query.id);
          return { ...query, qrels, qrelCount: qrels.length };
        });
      const datasetRankings = [...rankings.values()]
        .filter((ranking) => ranking.datasetId === id)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
      return { ...dataset, queries: datasetQueries, rankings: datasetRankings };
    },

    async addQuery({ datasetId, queryText }) {
      if (!datasets.has(datasetId)) return null;
      const query: QueryRecord = {
        id: randomUUID(),
        datasetId,
        queryText,
        createdAt: new Date(),
      };
      queries.set(query.id, query);
      return query;
    },

    async replaceJudgements(queryId, items) {
      if (!queries.has(queryId)) {
        throw new HttpError(404, 'NOT_FOUND', 'Query not found');
      }

      const keep = new Set(items.map((item) => item.documentId));
      for (const [key, judgement] of judgements) {
        if (judgement.queryId === queryId && !keep.has(judgement.documentId)) {
          judgements.delete(key);
        }
      }

      return items.map((item) => {
        const key = judgementKey(queryId, item.documentId);
        const existing = judgements.get(key);
        const judgement: JudgementRecord = existing
          ? {
              ...existing,
              relevanceGrade: item.relevanceGrade,
              reviewer: item.reviewer,
            }
          : {
              id: randomUUID(),
              queryId,
              documentId: item.documentId,
              relevanceGrade: item.relevanceGrade,
              reviewer: item.reviewer,
              createdAt: new Date(),
            };
        judgements.set(key, judgement);
        return judgement;
      });
    },

    async createRanking({ datasetId, name }) {
      if (!datasets.has(datasetId)) return null;
      const duplicate = [...rankings.values()].some(
        (ranking) => ranking.datasetId === datasetId && ranking.name === name,
      );
      if (duplicate) {
        throw new HttpError(
          409,
          'CONFLICT',
          'A ranking with this name already exists in the dataset',
        );
      }
      const ranking: RankingRecord = {
        id: randomUUID(),
        datasetId,
        name,
        createdAt: new Date(),
      };
      rankings.set(ranking.id, ranking);
      return ranking;
    },

    async replaceRankingHits({ rankingId, queryId, hits: incoming }) {
      const ranking = rankings.get(rankingId);
      if (!ranking) {
        throw new HttpError(404, 'NOT_FOUND', 'Ranking not found');
      }
      const query = queries.get(queryId);
      if (!query || query.datasetId !== ranking.datasetId) {
        throw new HttpError(404, 'NOT_FOUND', 'Query not found in the ranking dataset');
      }

      for (const [key, hit] of hits) {
        if (hit.rankingId === rankingId && hit.queryId === queryId) {
          hits.delete(key);
        }
      }

      return incoming.map((item) => {
        const hit: RankingHitRecord = {
          id: randomUUID(),
          rankingId,
          queryId,
          documentId: item.documentId,
          rank: item.rank,
        };
        hits.set(hitKey(rankingId, queryId, item.documentId), hit);
        return hit;
      });
    },

    async loadEvaluationSnapshot(rankingId): Promise<EvaluationSnapshot | null> {
      const ranking = rankings.get(rankingId);
      if (!ranking) return null;
      const datasetQueries = [...queries.values()]
        .filter((query) => query.datasetId === ranking.datasetId)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime())
        .map((query) => ({
          id: query.id,
          queryText: query.queryText,
          hits: hitsForQuery(rankingId, query.id).map((hit) => ({
            documentId: hit.documentId,
            rank: hit.rank,
          })),
          qrels: qrelsForQuery(query.id).map((qrel) => ({
            documentId: qrel.documentId,
            relevanceGrade: qrel.relevanceGrade,
          })),
        }));
      return { ranking, queries: datasetQueries };
    },

    async createEvaluationRun({ rankingId, k, binaryThreshold, metricVersion, metrics }) {
      if (!rankings.has(rankingId)) return null;
      const run: EvaluationRunRecord = {
        id: randomUUID(),
        rankingId,
        k,
        binaryThreshold,
        metricVersion,
        metrics: metrics as StoredMetricsReport,
        createdAt: new Date(),
      };
      runs.set(run.id, run);
      return run;
    },

    async listEvaluationRuns({ rankingId, limit, after }) {
      if (!rankings.has(rankingId)) return null;
      const rows = [...runs.values()]
        .filter((run) => run.rankingId === rankingId)
        .filter((run) => !after || compareCursorPositions(run, after) < 0)
        .sort((left, right) => -compareCursorPositions(left, right));
      return {
        items: rows.slice(0, limit),
        hasMore: rows.length > limit,
      };
    },

    async getEvaluationRun(id) {
      return runs.get(id) ?? null;
    },

    async getComparableEvaluationRun(id) {
      const run = runs.get(id);
      if (!run) return null;
      const ranking = rankings.get(run.rankingId);
      if (!ranking) return null;
      return { ...run, datasetId: ranking.datasetId };
    },
  };
}
