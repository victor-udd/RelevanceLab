# Metrics

RelevanceLab stores the metric parameters with every evaluation run (`metricVersion`, `k`, `binaryThreshold`). A later code change does not rewrite old runs.

`metricVersion` is `2` for every new run. Version `1` is retained so the original hand-checked fixtures and old runs stay meaningful.

## Grades

| Grade | Meaning |
| --- | --- |
| 0 | Not relevant |
| 1 | Slightly relevant |
| 2 | Relevant |
| 3 | Highly relevant |

A qrel is a grade for one `(query, document)` pair. It is independent of any ranking, so two rankings of the same dataset are scored against the same labels.

A hit with no qrel is unjudged. The run marks every hit with `judged: true` or `judged: false`; `judgedResultCount` counts judged hits only, while `unjudgedResultCount` counts unjudged hits separately. An unjudged hit has `relevanceGrade: null`, occupies a Precision@K position, and contributes gain 0 to NDCG@K.

## Binary relevance

Precision@K, Recall@K, and MRR use one threshold. The default is 2, so grades 2 and 3 are relevant and grades 0 and 1 are not. Callers can set `binaryThreshold` from 0 to 3 on the evaluation request. NDCG does not use this threshold.

Version 2 makes every judged grade relevant at threshold 0, including explicit zeros. Unjudged hits are never binary-relevant: they do not count in the Precision@K numerator, in MRR, or in the Recall@K numerator or denominator. They still occupy a Precision@K position and contribute zero gain to NDCG@K. Version 1 keeps its original behavior, where an unjudged result defaults to grade 0 and can therefore cross threshold 0.

## Ordering

Version 2 rankings store contiguous ranks `1..n`; the API rejects gaps. Metrics sort by ascending rank and use the 1-based position in that list. Because ranks are contiguous, position and rank are the same number.

Version 1 accepted gaps. Its fixtures sort by rank and use position, so a stored rank of 5 could be treated as position 1.

## Precision@K

Version 2:

```text
precision@k = (number of top-k judged hits with grade >= threshold) / k
```

Version 1 keeps its original formula, which defaults an unjudged result to grade 0:

```text
precision@k = (number of top-k results with grade >= threshold) / k
```

In both versions the denominator is always `k`. If the ranking has fewer than `k` hits, the missing positions count as not relevant. An empty list scores 0. In version 2 an unjudged hit occupies a top-k position but never counts as relevant.

## Recall@K

Version 1 denominator is the relevant results submitted for the query. A relevant document that was never sent to the API is invisible. When the query has no relevant submitted result, recall is `null`, not `0`.

Version 2 denominator is every qrel for the query at or above the threshold, including documents the ranking never returned:

```text
recall@k = (retrieved qrels in the top k with grade >= threshold)
           / (all qrels for the query with grade >= threshold)
```

When the query has no relevant qrel, recall is `null`, not `0`. The numerator only counts judged documents, so recall can never exceed 1.

The dataset recall is the mean of the query recalls that are not `null`. If every query has a null recall, the aggregate is `null`.

## Mean reciprocal rank

In version 2, reciprocal rank is `1 / position` of the first judged hit at or above the threshold. Unjudged hits never match. It is `0` when no judged hit is relevant. MRR is the mean of those values across queries, including zeros. Both versions use the first relevant hit anywhere in the list, not only the top K; version 1 keeps its original default-grade behavior for unjudged results.

## NDCG@K

Gain for a grade `g` is `2^g - 1`. At 1-based position `i` the discount is `log2(i + 1)`.

```text
DCG@k  = sum over i in 1..min(k, hit count) of gain(grade_i) / log2(i + 1)
```

Version 1 builds the ideal list from the grades that were submitted in the result list:

```text
IDCG@k = DCG@k of the submitted grades sorted from highest to lowest
```

Version 2 builds the ideal list from all qrels for the query, including unretrieved documents:

```text
IDCG@k = DCG@k of all qrel grades sorted from highest to lowest, truncated to k
```

Retrieved unjudged documents contribute gain 0 and are not in the ideal list. When IDCG is 0, NDCG is 0. An ideal retrieved order with no missing relevant documents scores 1.

## Version 1 versus version 2

| Case | Version 1 | Version 2 |
| --- | --- | --- |
| Qrels | Attached to one result row | Independent `(query, document)` grades |
| Rankings per query | One | Many, named |
| Recall denominator | Relevant submitted results | All relevant qrels |
| IDCG | Submitted grades only | All qrels, including unretrieved |
| Ranks | Gaps allowed | Contiguous `1..n` enforced |
| Snapshot | Aggregate numbers only | Hits, grades, and missing qrels |
| New runs | No | Yes |

Version 2 is the correct information-retrieval definition. Version 1 is kept only as a regression fixture and for old stored runs.

## Worked values

Threshold 2 and K = 3 unless noted. Qrels are the ground truth; the ranking is the list under test.

### All qrels retrieved

Qrels `a=3, b=2, c=0`; ranking `[a, b, c]`:

- Precision@3 = 2/3
- Recall@3 = 1 in both versions
- Reciprocal rank = 1
- NDCG@3 = 1 in both versions

### Relevant qrel never retrieved

Qrels `a=3, b=2, c=3`; ranking `[a, b]` with K = 3:

- Version 1 (only sees `a` and `b`): Precision@3 = 2/3, Recall@3 = 1, Reciprocal rank = 1, NDCG@3 = 1
- Version 2: Precision@3 = 2/3, Recall@3 = 2/3, Reciprocal rank = 1, NDCG@3 = 0.688482449852666

The version 2 NDCG uses `DCG([3, 2]) = 7 + 3/log2(3)` over `IDCG([3, 3, 2]) = 7 + 7/log2(3) + 3/2`.

### Short list

Qrels `a=3, b=2, c=3`; ranking `[a, b]` with K = 5:

- Precision@5 = 2/5
- Recall@5 = 2/3 in version 2
- NDCG@5 = 0.688482449852666 in version 2

The short list is penalised by precision, not by NDCG, because NDCG's ideal list is also truncated to the same K.

### Grades below the binary threshold

Qrels `a=0, b=1`; ranking `[a, b]` with K = 2:

- Precision, recall, and reciprocal rank treat the query as having no relevant qrel (`recall` is `null`)
- NDCG@2 = 0.6309297535714575, because grade 1 still has gain

### Order matters

Qrels `a=3, b=2, c=1`; ranking `[c, b, a]`:

- Precision@3 = 2/3
- Recall@3 = 1
- Reciprocal rank = 1/2
- NDCG@3 = 0.6806060567602009

## Aggregation

Precision, MRR, and NDCG are macro-averages over every query. An empty dataset returns `null` for each aggregate. Recall averages only queries whose recall is defined.

## Snapshot

Each version 2 run stores, per query:

- `hits`: `documentId`, `rank`, `relevanceGrade` or `null`, and `judged`;
- `judgedResultCount` and `unjudgedResultCount`, which partition the hits;
- `missingQrels`: every qrel not retrieved, with its grade;
- `missingRelevantDocumentIds`: the unretrieved qrels at or above the threshold.

Together with the metric parameters, that is enough to explain the stored numbers without reading the current qrels or ranking.
