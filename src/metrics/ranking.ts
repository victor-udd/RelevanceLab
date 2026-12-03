/**
 * Ranking metrics for one evaluation run.
 *
 * Version 1 is the original model: a query owns one result list and recall can
 * only see documents that were submitted in that list. It is kept unchanged so
 * the hand-checked fixtures stay meaningful.
 *
 * Version 2 scores a ranking against dataset-level qrels. Recall and the ideal
 * DCG include relevant documents that were never retrieved, which is the
 * information-retrieval definition. New runs use version 2.
 *
 * Binary metrics (Precision@K, Recall@K, MRR) treat a result as relevant when
 * its grade is greater than or equal to `binaryThreshold`. Unjudged hits score
 * grade 0. NDCG uses the raw grade.
 *
 * `metricVersion` is stored with every run. Bump it if a formula changes.
 */
import type {
  EvaluationSnapshotQuery,
  HitSnapshot,
  MetricsReport,
  MetricsReportV2,
  QueryMetrics,
  QueryMetricsV2,
  QrelSnapshot,
  SnapshotQrel,
} from '../domain/records.js';

export const METRIC_VERSION_V1 = 1;
export const METRIC_VERSION_V2 = 2;

export type ScoredResult = {
  resultId: string;
  rank: number;
  relevanceGrade?: number | null;
};

export type QueryScore = {
  resultCount: number;
  judgedResultCount: number;
  relevantCount: number;
  precisionAtK: number;
  recallAtK: number | null;
  reciprocalRank: number;
  ndcgAtK: number;
};

type MetricQuery = {
  id: string;
  queryText: string;
  results: ScoredResult[];
};

export type RankingQueryInput = EvaluationSnapshotQuery;

export function evaluateDataset(
  queries: MetricQuery[],
  options: { k: number; binaryThreshold: number },
): MetricsReport {
  const queryMetrics: QueryMetrics[] = queries.map((query) => ({
    queryId: query.id,
    queryText: query.queryText,
    ...evaluateQuery(query.results, options),
  }));

  return {
    metricVersion: METRIC_VERSION_V1,
    k: options.k,
    binaryThreshold: options.binaryThreshold,
    unjudgedGrade: 0,
    queryCount: queryMetrics.length,
    precisionAtK: mean(queryMetrics.map((query) => query.precisionAtK)),
    recallAtK: mean(queryMetrics.map((query) => query.recallAtK).filter(isNumber)),
    mrr: mean(queryMetrics.map((query) => query.reciprocalRank)),
    ndcgAtK: mean(queryMetrics.map((query) => query.ndcgAtK)),
    queries: queryMetrics,
  };
}

export function evaluateQuery(
  results: ScoredResult[],
  options: { k: number; binaryThreshold: number },
): QueryScore {
  const ordered = [...results].sort(
    (left, right) => left.rank - right.rank || left.resultId.localeCompare(right.resultId),
  );
  const grades = ordered.map((result) =>
    result.relevanceGrade === null || result.relevanceGrade === undefined ? 0 : result.relevanceGrade,
  );
  const judgedResultCount = ordered.filter(
    (result) => result.relevanceGrade !== null && result.relevanceGrade !== undefined,
  ).length;
  const relevant = grades.map((grade) => grade >= options.binaryThreshold);
  const relevantInTop = relevant.slice(0, options.k).filter(Boolean).length;
  const relevantCount = relevant.filter(Boolean).length;
  const firstRelevant = relevant.indexOf(true);

  const topGrades = grades.slice(0, options.k);
  const idealGrades = [...grades].sort((left, right) => right - left).slice(0, options.k);
  const dcg = discountedCumulativeGain(topGrades);
  const idcg = discountedCumulativeGain(idealGrades);

  return {
    resultCount: ordered.length,
    judgedResultCount,
    relevantCount,
    precisionAtK: relevantInTop / options.k,
    recallAtK: relevantCount === 0 ? null : relevantInTop / relevantCount,
    reciprocalRank: firstRelevant === -1 ? 0 : 1 / (firstRelevant + 1),
    ndcgAtK: idcg === 0 ? 0 : dcg / idcg,
  };
}

export function evaluateRankingDataset(
  queries: RankingQueryInput[],
  options: { k: number; binaryThreshold: number },
): MetricsReportV2 {
  const queryMetrics = queries.map((query) => evaluateRankingQuery(query, options));

  return {
    metricVersion: METRIC_VERSION_V2,
    k: options.k,
    binaryThreshold: options.binaryThreshold,
    unjudgedGrade: 0,
    queryCount: queryMetrics.length,
    precisionAtK: mean(queryMetrics.map((query) => query.precisionAtK)),
    recallAtK: mean(queryMetrics.map((query) => query.recallAtK).filter(isNumber)),
    mrr: mean(queryMetrics.map((query) => query.reciprocalRank)),
    ndcgAtK: mean(queryMetrics.map((query) => query.ndcgAtK)),
    queries: queryMetrics,
  };
}

/**
 * Score one query's ranking against all qrels for that query.
 *
 * Recall numerator counts retrieved documents that have a qrel at or above the
 * threshold, so it can never exceed the qrel denominator. An unjudged hit is
 * not in the qrel set, even when `binaryThreshold` is 0; it still scores grade
 * 0 for NDCG and occupies a precision slot.
 */
export function evaluateRankingQuery(
  query: RankingQueryInput,
  options: { k: number; binaryThreshold: number },
): QueryMetricsV2 {
  const ordered = [...query.hits].sort(
    (left, right) => left.rank - right.rank || left.documentId.localeCompare(right.documentId),
  );
  const qrelByDocument = new Map<string, number>();
  for (const qrel of query.qrels) {
    qrelByDocument.set(qrel.documentId, qrel.relevanceGrade);
  }

  const hits: HitSnapshot[] = ordered.map((hit) => {
    const relevanceGrade = qrelByDocument.get(hit.documentId);
    return {
      documentId: hit.documentId,
      rank: hit.rank,
      relevanceGrade: relevanceGrade ?? null,
      judged: relevanceGrade !== undefined,
    };
  });
  const grades = hits.map((hit) => hit.relevanceGrade ?? 0);
  const judgedResultCount = hits.filter((hit) => hit.judged).length;
  const unjudgedResultCount = hits.length - judgedResultCount;

  const relevantQrels = query.qrels.filter(
    (qrel) => qrel.relevanceGrade >= options.binaryThreshold,
  );
  const topHits = hits.slice(0, options.k);
  const relevantInTop = topHits.filter(
    (hit) => (hit.relevanceGrade ?? 0) >= options.binaryThreshold,
  ).length;
  // Recall uses only judged documents. Unjudged hits have no qrel to retrieve,
  // so letting them into the numerator could push recall above 1.
  const relevantQrelsInTop = topHits.filter((hit) => {
    const grade = qrelByDocument.get(hit.documentId);
    return grade !== undefined && grade >= options.binaryThreshold;
  }).length;
  const relevantCount = grades.filter((grade) => grade >= options.binaryThreshold).length;
  const firstRelevant = grades.findIndex((grade) => grade >= options.binaryThreshold);

  const retrievedDocuments = new Set(ordered.map((hit) => hit.documentId));
  const missingQrels: QrelSnapshot[] = query.qrels
    .filter((qrel) => !retrievedDocuments.has(qrel.documentId))
    .map((qrel) => ({
      documentId: qrel.documentId,
      relevanceGrade: qrel.relevanceGrade,
    }))
    .sort((left, right) => left.documentId.localeCompare(right.documentId));
  const missingRelevantDocumentIds = query.qrels
    .filter(
      (qrel) =>
        qrel.relevanceGrade >= options.binaryThreshold &&
        !retrievedDocuments.has(qrel.documentId),
    )
    .map((qrel) => qrel.documentId)
    .sort((left, right) => left.localeCompare(right));

  const dcg = discountedCumulativeGain(grades.slice(0, options.k));
  const idealGrades = allIdealGrades(query.qrels).slice(0, options.k);
  const idcg = discountedCumulativeGain(idealGrades);

  return {
    queryId: query.id,
    queryText: query.queryText,
    resultCount: hits.length,
    judgedResultCount,
    unjudgedResultCount,
    qrelCount: query.qrels.length,
    relevantQrelCount: relevantQrels.length,
    relevantCount,
    precisionAtK: relevantInTop / options.k,
    recallAtK:
      relevantQrels.length === 0 ? null : relevantQrelsInTop / relevantQrels.length,
    reciprocalRank: firstRelevant === -1 ? 0 : 1 / (firstRelevant + 1),
    ndcgAtK: idcg === 0 ? 0 : dcg / idcg,
    hits,
    missingQrels,
    missingRelevantDocumentIds,
  };
}

function allIdealGrades(qrels: SnapshotQrel[]): number[] {
  return qrels
    .map((qrel) => qrel.relevanceGrade)
    .sort((left, right) => right - left);
}

function discountedCumulativeGain(grades: number[]): number {
  return grades.reduce((sum, grade, index) => {
    const gain = 2 ** grade - 1;
    const discount = Math.log2(index + 2);
    return sum + gain / discount;
  }, 0);
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function isNumber(value: number | null): value is number {
  return value !== null;
}
