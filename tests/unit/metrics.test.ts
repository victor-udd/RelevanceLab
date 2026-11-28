import { describe, expect, it } from 'vitest';
import { evaluateDataset, evaluateQuery, type ScoredResult } from '../../src/metrics/ranking.js';

const K = 3;
const THRESHOLD = 2;

function query(results: ScoredResult[]) {
  return evaluateQuery(results, { k: K, binaryThreshold: THRESHOLD });
}

describe('evaluateQuery', () => {
  it('returns zeros and a null recall when there are no results', () => {
    expect(query([])).toMatchObject({
      resultCount: 0,
      judgedResultCount: 0,
      relevantCount: 0,
      precisionAtK: 0,
      recallAtK: null,
      reciprocalRank: 0,
      ndcgAtK: 0,
    });
  });

  it('treats every judged result as irrelevant when none meet the threshold', () => {
    const metrics = evaluateQuery(
      [
        { resultId: 'a', rank: 1, relevanceGrade: 0 },
        { resultId: 'b', rank: 2, relevanceGrade: 1 },
      ],
      { k: 2, binaryThreshold: THRESHOLD },
    );

    expect(metrics).toMatchObject({
      judgedResultCount: 2,
      relevantCount: 0,
      precisionAtK: 0,
      recallAtK: null,
      reciprocalRank: 0,
    });
    // Grade 1 is below the binary threshold, and it still earns NDCG gain.
    // DCG = 0 + (2^1 - 1) / log2(3) = 0.6309297535714575. IDCG = 1.
    expect(metrics.ndcgAtK).toBeCloseTo(0.6309297535714575, 12);
  });

  it('gives reciprocal rank 1 when the first result is relevant', () => {
    const metrics = evaluateQuery(
      [
        { resultId: 'a', rank: 1, relevanceGrade: 3 },
        { resultId: 'b', rank: 2, relevanceGrade: 0 },
      ],
      { k: 2, binaryThreshold: THRESHOLD },
    );

    expect(metrics).toMatchObject({
      precisionAtK: 1 / 2,
      recallAtK: 1,
      reciprocalRank: 1,
    });
  });

  it('uses the list position of the first relevant result when it is third', () => {
    const metrics = query([
      { resultId: 'a', rank: 1, relevanceGrade: 0 },
      { resultId: 'b', rank: 2, relevanceGrade: 1 },
      { resultId: 'c', rank: 3, relevanceGrade: 3 },
    ]);

    expect(metrics).toMatchObject({
      precisionAtK: 1 / 3,
      recallAtK: 1,
      reciprocalRank: 1 / 3,
      relevantCount: 1,
    });
    // DCG = 0 + 1/log2(3) + 7/log2(4); IDCG for [3,1,0].
    expect(metrics.ndcgAtK).toBeCloseTo(0.5413402936435214, 12);
  });

  it('counts more than one relevant result in precision and recall', () => {
    const metrics = query([
      { resultId: 'a', rank: 1, relevanceGrade: 3 },
      { resultId: 'b', rank: 2, relevanceGrade: 0 },
      { resultId: 'c', rank: 3, relevanceGrade: 2 },
      { resultId: 'd', rank: 4, relevanceGrade: 1 },
    ]);

    expect(metrics).toMatchObject({
      precisionAtK: 2 / 3,
      recallAtK: 1,
      reciprocalRank: 1,
      relevantCount: 2,
    });
  });

  it('scores an ideal ranking of tied grades as NDCG 1', () => {
    const metrics = query([
      { resultId: 'a', rank: 1, relevanceGrade: 3 },
      { resultId: 'b', rank: 2, relevanceGrade: 3 },
      { resultId: 'c', rank: 3, relevanceGrade: 0 },
    ]);

    expect(metrics.ndcgAtK).toBe(1);
    expect(metrics.precisionAtK).toBe(2 / 3);
  });

  it('gives a worse ranking a lower NDCG than the ideal order of the same grades', () => {
    const ideal = query([
      { resultId: 'a', rank: 1, relevanceGrade: 3 },
      { resultId: 'b', rank: 2, relevanceGrade: 2 },
      { resultId: 'c', rank: 3, relevanceGrade: 0 },
    ]);
    const worse = query([
      { resultId: 'a', rank: 1, relevanceGrade: 0 },
      { resultId: 'b', rank: 2, relevanceGrade: 2 },
      { resultId: 'c', rank: 3, relevanceGrade: 3 },
    ]);

    expect(ideal.ndcgAtK).toBe(1);
    // DCG(0,2,3) / DCG(3,2,0) = 0.606422698504514
    expect(worse.ndcgAtK).toBeCloseTo(0.606422698504514, 12);
    expect(worse.ndcgAtK).toBeLessThan(ideal.ndcgAtK);
  });

  it('keeps K as the precision denominator when fewer results were returned', () => {
    const metrics = evaluateQuery(
      [
        { resultId: 'a', rank: 1, relevanceGrade: 3 },
        { resultId: 'b', rank: 2, relevanceGrade: 2 },
      ],
      { k: 5, binaryThreshold: THRESHOLD },
    );

    expect(metrics).toMatchObject({
      precisionAtK: 2 / 5,
      recallAtK: 1,
      reciprocalRank: 1,
      ndcgAtK: 1,
    });
  });

  it('treats a query with no judgements as grade 0', () => {
    const metrics = query([
      { resultId: 'a', rank: 1, relevanceGrade: null },
      { resultId: 'b', rank: 2, relevanceGrade: null },
    ]);

    expect(metrics).toMatchObject({
      judgedResultCount: 0,
      relevantCount: 0,
      precisionAtK: 0,
      recallAtK: null,
      reciprocalRank: 0,
      ndcgAtK: 0,
    });
  });

  it('orders by rank before scoring when ranks are not contiguous', () => {
    const metrics = query([
      { resultId: 'c', rank: 30, relevanceGrade: 3 },
      { resultId: 'a', rank: 10, relevanceGrade: 0 },
      { resultId: 'b', rank: 20, relevanceGrade: 0 },
    ]);

    expect(metrics.reciprocalRank).toBe(1 / 3);
    expect(metrics.precisionAtK).toBe(1 / 3);
  });
});

describe('evaluateDataset', () => {
  it('macro-averages query metrics and omits null recalls', () => {
    const metrics = evaluateDataset(
      [
        {
          id: 'q1',
          queryText: 'ideal',
          results: [
            { resultId: 'a', rank: 1, relevanceGrade: 3 },
            { resultId: 'b', rank: 2, relevanceGrade: 2 },
            { resultId: 'c', rank: 3, relevanceGrade: 0 },
          ],
        },
        {
          id: 'q2',
          queryText: 'late hit',
          results: [
            { resultId: 'a', rank: 1, relevanceGrade: 0 },
            { resultId: 'b', rank: 2, relevanceGrade: 1 },
            { resultId: 'c', rank: 3, relevanceGrade: 3 },
          ],
        },
        {
          id: 'q3',
          queryText: 'unjudged',
          results: [{ resultId: 'a', rank: 1, relevanceGrade: null }],
        },
      ],
      { k: K, binaryThreshold: THRESHOLD },
    );

    expect(metrics.queryCount).toBe(3);
    expect(metrics.metricVersion).toBe(1);
    // Precision: (2/3 + 1/3 + 0) / 3
    expect(metrics.precisionAtK).toBeCloseTo(1 / 3, 12);
    // Recall ignores the unjudged query: (1 + 1) / 2
    expect(metrics.recallAtK).toBe(1);
    // MRR: (1 + 1/3 + 0) / 3
    expect(metrics.mrr).toBeCloseTo(4 / 9, 12);
    // NDCG: (1 + 0.5413402936435214 + 0) / 3
    expect(metrics.ndcgAtK).toBeCloseTo(0.5137800978811738, 12);
  });

  it('returns null aggregates for a dataset with no queries', () => {
    expect(evaluateDataset([], { k: 10, binaryThreshold: 2 })).toMatchObject({
      queryCount: 0,
      precisionAtK: null,
      recallAtK: null,
      mrr: null,
      ndcgAtK: null,
    });
  });
});
