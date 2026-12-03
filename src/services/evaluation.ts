import type {
  CursorPosition,
  DatasetDetails,
  DatasetRecord,
  EvaluationRepository,
  EvaluationRunRecord,
  EvaluationRunSummary,
  JudgementRecord,
  NewJudgement,
  NewRankingHit,
  PaginatedResponse,
  PaginatedResult,
  QueryRecord,
  RankingHitRecord,
  RankingRecord,
} from '../domain/records.js';
import { HttpError } from '../errors/http-error.js';
import { evaluateRankingDataset } from '../metrics/ranking.js';
import { encodeCursor, type CursorResource } from '../pagination/cursor.js';

export type EvaluationService = {
  createDataset(input: { name: string; description?: string }): Promise<DatasetRecord>;
  listDatasets(input: {
    limit: number;
    cursor?: CursorPosition;
  }): Promise<PaginatedResponse<DatasetRecord>>;
  listRankingEvaluations(
    rankingId: string,
    input: { limit: number; cursor?: CursorPosition },
  ): Promise<PaginatedResponse<EvaluationRunSummary>>;
  getDataset(id: string): Promise<DatasetDetails>;
  addQuery(datasetId: string, input: { queryText: string }): Promise<QueryRecord>;
  replaceJudgements(queryId: string, items: NewJudgement[]): Promise<JudgementRecord[]>;
  createRanking(datasetId: string, input: { name: string }): Promise<RankingRecord>;
  replaceRankingHits(
    rankingId: string,
    queryId: string,
    hits: NewRankingHit[],
  ): Promise<RankingHitRecord[]>;
  runEvaluation(input: {
    rankingId: string;
    k: number;
    binaryThreshold: number;
  }): Promise<EvaluationRunRecord>;
  getEvaluation(id: string): Promise<EvaluationRunRecord>;
};

export function createEvaluationService(repository: EvaluationRepository): EvaluationService {
  return {
    async createDataset(input) {
      return repository.createDataset(input);
    },

    async listDatasets({ limit, cursor }) {
      const page = await repository.listDatasets({ limit, after: cursor ?? null });
      return paginate(page, limit, 'datasets');
    },

    async listRankingEvaluations(rankingId, { limit, cursor }) {
      const page = await repository.listEvaluationRuns({
        rankingId,
        limit,
        after: cursor ?? null,
      });
      if (!page) throw new HttpError(404, 'NOT_FOUND', 'Ranking not found');
      return paginate(
        { items: page.items.map(toEvaluationRunSummary), hasMore: page.hasMore },
        limit,
        'evaluation-runs',
      );
    },

    async getDataset(id) {
      const dataset = await repository.getDataset(id);
      if (!dataset) throw new HttpError(404, 'NOT_FOUND', 'Dataset not found');
      return dataset;
    },

    async addQuery(datasetId, input) {
      const query = await repository.addQuery({ datasetId, ...input });
      if (!query) throw new HttpError(404, 'NOT_FOUND', 'Dataset not found');
      return query;
    },

    async replaceJudgements(queryId, items) {
      assertUniqueJudgementDocuments(items);
      return repository.replaceJudgements(queryId, items);
    },

    async createRanking(datasetId, input) {
      const ranking = await repository.createRanking({ datasetId, ...input });
      if (!ranking) throw new HttpError(404, 'NOT_FOUND', 'Dataset not found');
      return ranking;
    },

    async replaceRankingHits(rankingId, queryId, hits) {
      assertUniqueRankingHits(hits);
      assertContiguousRanks(hits);
      return repository.replaceRankingHits({ rankingId, queryId, hits });
    },

    async runEvaluation({ rankingId, k, binaryThreshold }) {
      const snapshot = await repository.loadEvaluationSnapshot(rankingId);
      if (!snapshot) throw new HttpError(404, 'NOT_FOUND', 'Ranking not found');

      const metrics = evaluateRankingDataset(snapshot.queries, { k, binaryThreshold });
      const run = await repository.createEvaluationRun({
        rankingId,
        k,
        binaryThreshold,
        metricVersion: metrics.metricVersion,
        metrics,
      });
      if (!run) throw new HttpError(404, 'NOT_FOUND', 'Ranking not found');
      return run;
    },

    async getEvaluation(id) {
      const run = await repository.getEvaluationRun(id);
      if (!run) throw new HttpError(404, 'NOT_FOUND', 'Evaluation not found');
      return run;
    },
  };
}

function toEvaluationRunSummary(run: EvaluationRunRecord): EvaluationRunSummary {
  return {
    id: run.id,
    rankingId: run.rankingId,
    k: run.k,
    binaryThreshold: run.binaryThreshold,
    metricVersion: run.metricVersion,
    createdAt: run.createdAt,
    metrics: {
      queryCount: run.metrics.queryCount,
      precisionAtK: run.metrics.precisionAtK,
      recallAtK: run.metrics.recallAtK,
      mrr: run.metrics.mrr,
      ndcgAtK: run.metrics.ndcgAtK,
    },
  };
}

function paginate<T extends { id: string; createdAt: Date }>(
  page: PaginatedResult<T>,
  limit: number,
  resource: CursorResource,
): PaginatedResponse<T> {
  const last = page.items[page.items.length - 1];
  return {
    items: page.items,
    meta: {
      limit,
      hasMore: page.hasMore,
      nextCursor:
        page.hasMore && last ? encodeCursor(resource, { createdAt: last.createdAt, id: last.id }) : null,
    },
  };
}

function assertUniqueJudgementDocuments(items: NewJudgement[]) {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.documentId)) {
      throw new HttpError(409, 'CONFLICT', `Duplicate documentId ${item.documentId}`);
    }
    seen.add(item.documentId);
  }
}

function assertUniqueRankingHits(hits: NewRankingHit[]) {
  const ranks = new Set<number>();
  const documents = new Set<string>();
  for (const hit of hits) {
    if (ranks.has(hit.rank)) {
      throw new HttpError(409, 'CONFLICT', `Duplicate rank ${hit.rank}`);
    }
    if (documents.has(hit.documentId)) {
      throw new HttpError(409, 'CONFLICT', `Duplicate documentId ${hit.documentId}`);
    }
    ranks.add(hit.rank);
    documents.add(hit.documentId);
  }
}

function assertContiguousRanks(hits: NewRankingHit[]) {
  const ranks = hits.map((hit) => hit.rank).sort((left, right) => left - right);
  const contiguous = ranks.every((rank, index) => rank === index + 1);
  if (!contiguous) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'The request contains invalid fields',
      [{ path: 'body.hits.rank', message: 'Ranks must be exactly 1..n with no gaps' }],
    );
  }
}
