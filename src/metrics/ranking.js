/**
 * Ranking metrics for one evaluation run.
 *
 * Binary metrics (Precision@K, Recall@K, MRR) treat a result as relevant when
 * its grade is greater than or equal to `binaryThreshold`. Unjudged results
 * are graded 0.
 *
 * NDCG@K uses the raw grade. Gain is `2^grade - 1`. The discount at 1-based
 * position i is `log2(i + 1)`. Results are ordered by ascending `rank`, then
 * position in that list is what the metrics use.
 *
 * Recall's denominator is the number of stored results for the query at or
 * above the threshold. Relevant documents that were never submitted are invisible.
 * When that count is zero, recall is null rather than zero.
 *
 * Precision's denominator is always K. Positions with no result count as
 * not relevant.
 *
 * metricVersion is stored with every run. Bump it if a formula changes.
 */
export const METRIC_VERSION = 1;

export function evaluateDataset(queries, { k, binaryThreshold }) {
  const queryMetrics = queries.map((query) => ({
    queryId: query.id,
    queryText: query.queryText,
    ...evaluateQuery(query.results, { k, binaryThreshold }),
  }));

  return {
    metricVersion: METRIC_VERSION,
    k,
    binaryThreshold,
    unjudgedGrade: 0,
    queryCount: queryMetrics.length,
    precisionAtK: mean(queryMetrics.map((query) => query.precisionAtK)),
    recallAtK: mean(
      queryMetrics.map((query) => query.recallAtK).filter((value) => value !== null),
    ),
    mrr: mean(queryMetrics.map((query) => query.reciprocalRank)),
    ndcgAtK: mean(queryMetrics.map((query) => query.ndcgAtK)),
    queries: queryMetrics,
  };
}

export function evaluateQuery(results, { k, binaryThreshold }) {
  const ordered = [...results].sort(
    (left, right) => left.rank - right.rank || left.resultId.localeCompare(right.resultId),
  );
  const grades = ordered.map((result) =>
    result.relevanceGrade === null || result.relevanceGrade === undefined
      ? 0
      : result.relevanceGrade,
  );
  const judgedResultCount = ordered.filter(
    (result) => result.relevanceGrade !== null && result.relevanceGrade !== undefined,
  ).length;
  const relevant = grades.map((grade) => grade >= binaryThreshold);
  const relevantInTop = relevant.slice(0, k).filter(Boolean).length;
  const relevantCount = relevant.filter(Boolean).length;
  const firstRelevant = relevant.indexOf(true);

  const topGrades = grades.slice(0, k);
  const idealGrades = [...grades].sort((left, right) => right - left).slice(0, k);
  const dcg = discountedCumulativeGain(topGrades);
  const idcg = discountedCumulativeGain(idealGrades);

  return {
    resultCount: ordered.length,
    judgedResultCount,
    relevantCount,
    precisionAtK: relevantInTop / k,
    recallAtK: relevantCount === 0 ? null : relevantInTop / relevantCount,
    reciprocalRank: firstRelevant === -1 ? 0 : 1 / (firstRelevant + 1),
    ndcgAtK: idcg === 0 ? 0 : dcg / idcg,
  };
}

function discountedCumulativeGain(grades) {
  return grades.reduce((sum, grade, index) => {
    const gain = 2 ** grade - 1;
    const discount = Math.log2(index + 2);
    return sum + gain / discount;
  }, 0);
}

function mean(values) {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
