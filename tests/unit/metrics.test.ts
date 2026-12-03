import { describe, expect, it } from 'vitest';
import {
  evaluateDataset,
  evaluateQuery,
  evaluateRankingDataset,
  evaluateRankingQuery,
  METRIC_VERSION_V1,
  METRIC_VERSION_V2,
  type RankingQueryInput,
  type ScoredResult,
} from '../../src/metrics/ranking.js';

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

const V2_K = 3;
const V2_THRESHOLD = 2;

function v2Query(overrides: Partial<RankingQueryInput> = {}): RankingQueryInput {
  return {
    id: 'q1',
    queryText: 'query',
    hits: [],
    qrels: [],
    ...overrides,
  };
}

function scoreV2(
  overrides: Partial<RankingQueryInput> = {},
  options: { k: number; binaryThreshold: number } = {
    k: V2_K,
    binaryThreshold: V2_THRESHOLD,
  },
) {
  return evaluateRankingQuery(v2Query(overrides), options);
}

describe('evaluateRankingQuery (metric version 2)', () => {
  it('uses version 2 for new runs', () => {
    expect(METRIC_VERSION_V1).toBe(1);
    expect(METRIC_VERSION_V2).toBe(2);
    const metrics = evaluateRankingDataset([v2Query()], {
      k: V2_K,
      binaryThreshold: V2_THRESHOLD,
    });
    expect(metrics.metricVersion).toBe(2);
  });

  it('scores an ideal retrieved list with no missing qrels as NDCG 1', () => {
    const metrics = scoreV2({
      hits: [
        { documentId: 'a', rank: 1 },
        { documentId: 'b', rank: 2 },
        { documentId: 'c', rank: 3 },
      ],
      qrels: [
        { documentId: 'a', relevanceGrade: 3 },
        { documentId: 'b', relevanceGrade: 2 },
        { documentId: 'c', relevanceGrade: 0 },
      ],
    });

    expect(metrics).toMatchObject({
      resultCount: 3,
      judgedResultCount: 3,
      unjudgedResultCount: 0,
      qrelCount: 3,
      relevantQrelCount: 2,
      relevantCount: 2,
      precisionAtK: 2 / 3,
      recallAtK: 1,
      reciprocalRank: 1,
      ndcgAtK: 1,
      missingQrels: [],
      missingRelevantDocumentIds: [],
    });
    expect(metrics.hits).toEqual([
      { documentId: 'a', rank: 1, relevanceGrade: 3, judged: true },
      { documentId: 'b', rank: 2, relevanceGrade: 2, judged: true },
      { documentId: 'c', rank: 3, relevanceGrade: 0, judged: true },
    ]);
  });

  it('penalises a relevant qrel that was never retrieved', () => {
    const metrics = scoreV2({
      hits: [
        { documentId: 'a', rank: 1 },
        { documentId: 'b', rank: 2 },
      ],
      qrels: [
        { documentId: 'a', relevanceGrade: 3 },
        { documentId: 'b', relevanceGrade: 2 },
        { documentId: 'c', relevanceGrade: 3 },
      ],
    });

    expect(metrics.precisionAtK).toBe(2 / 3);
    expect(metrics.recallAtK).toBe(2 / 3);
    expect(metrics.relevantQrelCount).toBe(3);
    // DCG([3,2]) / IDCG([3,3,2]) includes the unretrieved grade-3 document.
    expect(metrics.ndcgAtK).toBeCloseTo(0.688482449852666, 12);
    expect(metrics.missingQrels).toEqual([{ documentId: 'c', relevanceGrade: 3 }]);
    expect(metrics.missingRelevantDocumentIds).toEqual(['c']);
  });

  it('keeps a short ranking penalty in precision while recall uses qrels', () => {
    const metrics = scoreV2(
      {
        hits: [
          { documentId: 'a', rank: 1 },
          { documentId: 'b', rank: 2 },
        ],
        qrels: [
          { documentId: 'a', relevanceGrade: 3 },
          { documentId: 'b', relevanceGrade: 2 },
          { documentId: 'c', relevanceGrade: 3 },
        ],
      },
      { k: 5, binaryThreshold: V2_THRESHOLD },
    );

    expect(metrics.precisionAtK).toBe(2 / 5);
    expect(metrics.recallAtK).toBe(2 / 3);
    expect(metrics.ndcgAtK).toBeCloseTo(0.688482449852666, 12);
  });

  it('returns recall 0 for an empty list when relevant qrels exist', () => {
    const metrics = scoreV2({
      hits: [],
      qrels: [
        { documentId: 'a', relevanceGrade: 2 },
        { documentId: 'b', relevanceGrade: 3 },
      ],
    });

    expect(metrics).toMatchObject({
      resultCount: 0,
      judgedResultCount: 0,
      precisionAtK: 0,
      recallAtK: 0,
      reciprocalRank: 0,
      ndcgAtK: 0,
      missingRelevantDocumentIds: ['a', 'b'],
    });
    expect(metrics.missingQrels).toEqual([
      { documentId: 'a', relevanceGrade: 2 },
      { documentId: 'b', relevanceGrade: 3 },
    ]);
  });

  it('returns null recall when a query has no qrels', () => {
    const metrics = scoreV2({
      hits: [
        { documentId: 'a', rank: 1 },
        { documentId: 'b', rank: 2 },
      ],
      qrels: [],
    });

    expect(metrics).toMatchObject({
      resultCount: 2,
      judgedResultCount: 0,
      unjudgedResultCount: 2,
      qrelCount: 0,
      relevantQrelCount: 0,
      precisionAtK: 0,
      recallAtK: null,
      reciprocalRank: 0,
      ndcgAtK: 0,
    });
    expect(metrics.hits[0]).toEqual({
      documentId: 'a',
      rank: 1,
      relevanceGrade: null,
      judged: false,
    });
  });

  it('scores unjudged hits as grade 0 and keeps them in a precision slot', () => {
    const metrics = scoreV2(
      {
        hits: [
          { documentId: 'a', rank: 1 },
          { documentId: 'b', rank: 2 },
        ],
        qrels: [{ documentId: 'a', relevanceGrade: 2 }],
      },
      { k: 2, binaryThreshold: V2_THRESHOLD },
    );

    expect(metrics).toMatchObject({
      judgedResultCount: 1,
      unjudgedResultCount: 1,
      precisionAtK: 1 / 2,
      recallAtK: 1,
      reciprocalRank: 1,
      ndcgAtK: 1,
    });
    expect(metrics.hits[1]).toEqual({
      documentId: 'b',
      rank: 2,
      relevanceGrade: null,
      judged: false,
    });
  });

  it('uses all qrels, including unretrieved ones, for the ideal NDCG order', () => {
    const metrics = scoreV2({
      hits: [
        { documentId: 'c', rank: 1 },
        { documentId: 'b', rank: 2 },
        { documentId: 'a', rank: 3 },
      ],
      qrels: [
        { documentId: 'a', relevanceGrade: 3 },
        { documentId: 'b', relevanceGrade: 2 },
        { documentId: 'c', relevanceGrade: 1 },
      ],
    });

    expect(metrics.precisionAtK).toBe(2 / 3);
    expect(metrics.recallAtK).toBe(1);
    expect(metrics.reciprocalRank).toBe(1 / 2);
    // DCG([1,2,3]) / IDCG([3,2,1])
    expect(metrics.ndcgAtK).toBeCloseTo(0.6806060567602009, 12);
  });

  it('makes judged zero grades relevant at threshold 0 and ignores unjudged hits', () => {
    const metrics = scoreV2(
      {
        hits: [
          { documentId: 'unjudged', rank: 1 },
          { documentId: 'zero', rank: 2 },
        ],
        qrels: [{ documentId: 'zero', relevanceGrade: 0 }],
      },
      { k: 2, binaryThreshold: 0 },
    );

    // The judged zero is binary-relevant at threshold 0. The unjudged hit keeps
    // the first precision position and the first reciprocal-rank position, but
    // it is never treated as relevant.
    expect(metrics).toMatchObject({
      resultCount: 2,
      judgedResultCount: 1,
      unjudgedResultCount: 1,
      qrelCount: 1,
      relevantQrelCount: 1,
      relevantCount: 1,
      precisionAtK: 1 / 2,
      recallAtK: 1,
      reciprocalRank: 1 / 2,
      ndcgAtK: 0,
    });
  });

  it('keeps an all-unjudged ranking irrelevant at threshold 0', () => {
    const metrics = scoreV2(
      {
        hits: [
          { documentId: 'a', rank: 1 },
          { documentId: 'b', rank: 2 },
        ],
        qrels: [],
      },
      { k: 2, binaryThreshold: 0 },
    );

    expect(metrics).toMatchObject({
      resultCount: 2,
      judgedResultCount: 0,
      unjudgedResultCount: 2,
      qrelCount: 0,
      relevantQrelCount: 0,
      relevantCount: 0,
      precisionAtK: 0,
      recallAtK: null,
      reciprocalRank: 0,
      ndcgAtK: 0,
    });
  });

  it('macro-averages defined recalls and keeps empty datasets null', () => {
    const metrics = evaluateRankingDataset(
      [
        {
          id: 'ideal',
          queryText: 'ideal',
          hits: [
            { documentId: 'a', rank: 1 },
            { documentId: 'b', rank: 2 },
          ],
          qrels: [
            { documentId: 'a', relevanceGrade: 3 },
            { documentId: 'b', relevanceGrade: 2 },
          ],
        },
        {
          id: 'missing',
          queryText: 'missing',
          hits: [{ documentId: 'a', rank: 1 }],
          qrels: [
            { documentId: 'a', relevanceGrade: 3 },
            { documentId: 'b', relevanceGrade: 2 },
          ],
        },
        {
          id: 'unjudged',
          queryText: 'unjudged',
          hits: [{ documentId: 'a', rank: 1 }],
          qrels: [],
        },
      ],
      { k: 2, binaryThreshold: 2 },
    );

    expect(metrics.metricVersion).toBe(2);
    expect(metrics.queryCount).toBe(3);
    expect(metrics.precisionAtK).toBeCloseTo((1 + 1 / 2 + 0) / 3, 12);
    // Only the first two queries define recall.
    expect(metrics.recallAtK).toBeCloseTo((1 + 1 / 2) / 2, 12);
    expect(metrics.mrr).toBeCloseTo((1 + 1 + 0) / 3, 12);
    expect(metrics.ndcgAtK).toBeCloseTo((1 + 7 / (7 + 3 / Math.log2(3)) + 0) / 3, 12);

    expect(evaluateRankingDataset([], { k: 10, binaryThreshold: 2 })).toMatchObject({
      metricVersion: 2,
      queryCount: 0,
      precisionAtK: null,
      recallAtK: null,
      mrr: null,
      ndcgAtK: null,
    });
  });
});

describe('metric version 2 invariants', () => {
  const random = mulberry32(0x5eed);

  it('keeps every score in range across seeded rankings', () => {
    for (let iteration = 0; iteration < 200; iteration += 1) {
      const documents = ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6'];
      const qrels = documents
        .filter(() => random() < 0.7)
        .map((documentId) => ({
          documentId,
          relevanceGrade: Math.floor(random() * 4),
        }));
      const hitDocuments = documents
        .filter(() => random() < 0.7)
        .sort(() => random() - 0.5);
      const hits = hitDocuments.map((documentId, index) => ({
        documentId,
        rank: index + 1,
      }));
      const k = 1 + Math.floor(random() * 5);
      const binaryThreshold = Math.floor(random() * 4);

      const metrics = evaluateRankingQuery(
        { id: `q${iteration}`, queryText: 'seeded', hits, qrels },
        { k, binaryThreshold },
      );

      expect(metrics.precisionAtK).toBeGreaterThanOrEqual(0);
      expect(metrics.precisionAtK).toBeLessThanOrEqual(1);
      expect(metrics.reciprocalRank).toBeGreaterThanOrEqual(0);
      expect(metrics.reciprocalRank).toBeLessThanOrEqual(1);
      expect(metrics.ndcgAtK).toBeGreaterThanOrEqual(0);
      expect(metrics.ndcgAtK).toBeLessThanOrEqual(1);
      if (metrics.recallAtK !== null) {
        expect(metrics.recallAtK).toBeGreaterThanOrEqual(0);
        expect(metrics.recallAtK).toBeLessThanOrEqual(1);
      }
      expect(metrics.judgedResultCount + metrics.unjudgedResultCount).toBe(
        metrics.resultCount,
      );
      expect(metrics.missingRelevantDocumentIds.length).toBeLessThanOrEqual(
        metrics.relevantQrelCount,
      );
    }
  });

  it('does not decrease NDCG when a higher grade moves earlier', () => {
    for (let iteration = 0; iteration < 100; iteration += 1) {
      const documents = ['d0', 'd1', 'd2', 'd3', 'd4'];
      const qrels = documents.map((documentId) => ({
        documentId,
        relevanceGrade: Math.floor(random() * 4),
      }));
      const gradeOf = new Map(qrels.map((qrel) => [qrel.documentId, qrel.relevanceGrade]));
      const ordered = [...documents].sort(() => random() - 0.5);
      const before = ordered.map((documentId, index) => ({ documentId, rank: index + 1 }));
      const options = { k: 5, binaryThreshold: 2 };
      const beforeScore = evaluateRankingQuery(
        { id: 'q', queryText: 'before', hits: before, qrels },
        options,
      );

      const pair = findEarlierHigherPair(ordered, gradeOf);
      if (!pair) continue;
      const [lowerIndex, higherIndex] = pair;
      const swapped = [...ordered];
      [swapped[lowerIndex], swapped[higherIndex]] = [
        swapped[higherIndex]!,
        swapped[lowerIndex]!,
      ];
      const after = swapped.map((documentId, index) => ({ documentId, rank: index + 1 }));
      const afterScore = evaluateRankingQuery(
        { id: 'q', queryText: 'after', hits: after, qrels },
        options,
      );

      expect(afterScore.ndcgAtK).toBeGreaterThanOrEqual(beforeScore.ndcgAtK - 1e-12);
    }
  });
});

function findEarlierHigherPair(
  ordered: string[],
  gradeOf: Map<string, number>,
): [number, number] | null {
  for (let earlier = 0; earlier < ordered.length; earlier += 1) {
    for (let later = earlier + 1; later < ordered.length; later += 1) {
      if ((gradeOf.get(ordered[earlier]!) ?? 0) < (gradeOf.get(ordered[later]!) ?? 0)) {
        return [earlier, later];
      }
    }
  }
  return null;
}

function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}
