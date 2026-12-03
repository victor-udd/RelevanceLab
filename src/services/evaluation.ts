import type {
  ComparableEvaluationRun,
  ComparedMetric,
  CursorPosition,
  DatasetDetails,
  DatasetRecord,
  EvaluationComparison,
  EvaluationRepository,
  EvaluationRunRecord,
  EvaluationRunSummary,
  JudgementRecord,
  NewJudgement,
  NewRankingHit,
  PaginatedResponse,
  PaginatedResult,
  QueryComparison,
  QueryRecord,
  RankingHitRecord,
  RankingRecord,
  RunComparisonSide,
} from '../domain/records.js';
import { HttpError } from '../errors/http-error.js';
import { evaluateRankingDataset } from '../metrics/ranking.js';
import { compareUuid, encodeCursor, type CursorResource } from '../pagination/cursor.js';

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
  compareEvaluations(input: {
    baselineRunId: string;
    candidateRunId: string;
  }): Promise<EvaluationComparison>;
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

    async compareEvaluations({ baselineRunId, candidateRunId }) {
      const [baseline, candidate] = await Promise.all([
        repository.getComparableEvaluationRun(baselineRunId),
        repository.getComparableEvaluationRun(candidateRunId),
      ]);
      if (!baseline || !candidate) {
        throw new HttpError(404, 'NOT_FOUND', 'Evaluation run not found');
      }
      assertComparable(baseline, candidate);
      return buildComparison(baseline, candidate);
    },
  };
}

function assertComparable(
  baseline: ComparableEvaluationRun,
  candidate: ComparableEvaluationRun,
) {
  const mismatches: Array<{ path: string; message: string }> = [];
  if (baseline.datasetId !== candidate.datasetId) {
    mismatches.push({ path: 'datasetId', message: 'Runs must belong to the same dataset' });
  }
  if (baseline.k !== candidate.k) {
    mismatches.push({ path: 'k', message: 'Runs must use the same k' });
  }
  if (baseline.binaryThreshold !== candidate.binaryThreshold) {
    mismatches.push({
      path: 'binaryThreshold',
      message: 'Runs must use the same binaryThreshold',
    });
  }
  if (baseline.metricVersion !== candidate.metricVersion) {
    mismatches.push({
      path: 'metricVersion',
      message: 'Runs must use the same metricVersion',
    });
  }
  if (mismatches.length > 0) {
    throw new HttpError(409, 'CONFLICT', 'Evaluation runs are not compatible', mismatches);
  }
}

function buildComparison(
  baseline: ComparableEvaluationRun,
  candidate: ComparableEvaluationRun,
): EvaluationComparison {
  const baselineQueries = new Map(
    baseline.metrics.queries.map((query) => [query.queryId, query]),
  );
  const candidateQueries = new Map(
    candidate.metrics.queries.map((query) => [query.queryId, query]),
  );
  const queryIds = [...new Set([...baselineQueries.keys(), ...candidateQueries.keys()])].sort(
    compareUuid,
  );

  const queries: QueryComparison[] = queryIds.map((queryId) => {
    const baselineQuery = baselineQueries.get(queryId);
    const candidateQuery = candidateQueries.get(queryId);
    return {
      queryId,
      queryText: baselineQuery?.queryText ?? candidateQuery?.queryText ?? '',
      metrics: {
        precisionAtK: compareMetric(
          baselineQuery?.precisionAtK ?? null,
          candidateQuery?.precisionAtK ?? null,
        ),
        recallAtK: compareMetric(
          baselineQuery?.recallAtK ?? null,
          candidateQuery?.recallAtK ?? null,
        ),
        reciprocalRank: compareMetric(
          baselineQuery?.reciprocalRank ?? null,
          candidateQuery?.reciprocalRank ?? null,
        ),
        ndcgAtK: compareMetric(
          baselineQuery?.ndcgAtK ?? null,
          candidateQuery?.ndcgAtK ?? null,
        ),
      },
    };
  });

  return {
    baseline: toComparisonSide(baseline),
    candidate: toComparisonSide(candidate),
    metrics: {
      precisionAtK: compareMetric(baseline.metrics.precisionAtK, candidate.metrics.precisionAtK),
      recallAtK: compareMetric(baseline.metrics.recallAtK, candidate.metrics.recallAtK),
      mrr: compareMetric(baseline.metrics.mrr, candidate.metrics.mrr),
      ndcgAtK: compareMetric(baseline.metrics.ndcgAtK, candidate.metrics.ndcgAtK),
    },
    queries,
  };
}

function toComparisonSide(run: ComparableEvaluationRun): RunComparisonSide {
  return {
    id: run.id,
    rankingId: run.rankingId,
    datasetId: run.datasetId,
    k: run.k,
    binaryThreshold: run.binaryThreshold,
    metricVersion: run.metricVersion,
    createdAt: run.createdAt,
    queryCount: run.metrics.queryCount,
  };
}

function compareMetric(
  baseline: number | null,
  candidate: number | null,
): ComparedMetric {
  return {
    baseline,
    candidate,
    delta: baseline === null || candidate === null ? null : candidate - baseline,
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
