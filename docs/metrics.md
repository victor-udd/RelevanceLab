# Metrics

RelevanceLab stores the metric parameters with every evaluation run (`metricVersion`, `k`, `binaryThreshold`). A later code change does not rewrite old runs.

`metricVersion` is `1`.

## Grades

| Grade | Meaning |
| --- | --- |
| 0 | Not relevant |
| 1 | Slightly relevant |
| 2 | Relevant |
| 3 | Highly relevant |

A result with no judgement is scored as grade 0. The run records `unjudgedGrade: 0`.

## Binary relevance

Precision@K, Recall@K, and MRR use one threshold. The default is 2, so grades 2 and 3 are relevant and grades 0 and 1 are not. Callers can set `binaryThreshold` from 0 to 3 on the evaluation request. NDCG does not use this threshold.

## Ordering

Results are sorted by ascending `rank`. Metrics then use the 1-based position in that sorted list. Rank values do not have to be contiguous. Duplicate ranks in one query are rejected.

## Precision@K

```text
precision@k = (number of top-k results with grade >= threshold) / k
```

The denominator is always `k`. If the query has fewer than `k` results, the missing positions count as not relevant.

## Recall@K

```text
recall@k = (number of top-k relevant results) / (number of relevant results stored for the query)
```

The denominator is the relevant results that were submitted for that query. A relevant document that was never sent to the API is not in the denominator. When the query has no relevant result, recall is `null`, not `0`.

The dataset recall is the mean of the query recalls that are not `null`. If every query has a null recall, the aggregate is `null`.

## Mean reciprocal rank

For one query, reciprocal rank is `1 / position` of the first result at or above the threshold. It is `0` when no result is relevant. MRR is the mean of those values across queries, including zeros.

## NDCG@K

Gain for a grade `g` is `2^g - 1`. At 1-based position `i` the discount is `log2(i + 1)`.

```text
DCG@k  = sum over i in 1..min(k, result count) of gain(grade_i) / log2(i + 1)
IDCG@k = DCG@k of the same grades sorted from highest to lowest
NDCG@k = DCG@k / IDCG@k
```

When IDCG is 0, NDCG is 0. An ideal ordering scores 1. Positions past the result list are omitted from both DCG and IDCG, so a short list that is already in ideal order still scores 1. That is separate from precision, which does penalise a short list.

## Worked values

Threshold 2. K = 3 unless noted.

Grades `[3, 2, 0]` are already ideal:

- Precision@3 = 2/3
- Recall@3 = 1
- Reciprocal rank = 1
- NDCG@3 = 1

The same grades ordered `[0, 2, 3]`:

- NDCG@3 = 0.606422698504514

Grades `[0, 1, 3]`:

- Precision@3 = 1/3
- Recall@3 = 1
- Reciprocal rank = 1/3
- NDCG@3 = 0.5413402936435214

Grades `[3, 2]` with K = 5:

- Precision@5 = 2/5
- Recall@5 = 1
- NDCG@5 = 1

Grades `[0, 1]` with K = 2:

- Precision, recall, and reciprocal rank treat the query as having no relevant result (`recall` is null)
- NDCG@2 = 0.6309297535714575, because grade 1 still has gain

## Aggregation

Precision, MRR, and NDCG are macro-averages over every query. An empty dataset returns `null` for each aggregate. Recall averages only queries whose recall is defined.
