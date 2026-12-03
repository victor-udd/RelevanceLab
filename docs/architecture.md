# Architecture

RelevanceLab is one Node.js process. It stores datasets, queries, human relevance grades (qrels), and named rankings, then computes ranking metrics. Nothing in the scoring path calls a model. The labels are the ground truth.

```text
HTTP request
    |
Zod validation
    |
Controller
    |
Evaluation service
    |                 |
    |            Ranking metrics (pure functions)
    |
Repository
    |
PostgreSQL
```

The HTTP layer depends on a repository object. Production uses Prisma. Tests use an in-memory repository, and a separate suite uses Postgres when `TEST_DATABASE_URL` is set. Metric functions do not know about HTTP or the database. They receive ordered hits and a qrel map and return numbers.

## Domain model

- `Dataset` groups queries and rankings.
- `Query` belongs to one dataset and holds only the query text.
- `Judgement` is a qrel: a grade for a `(queryId, documentId)` pair. It is not attached to a ranking, so several systems can be scored against the same labels. The pair is unique; replacing a grade updates that row.
- `Ranking` is a named ordered list for one dataset and one system under test. Ranking names are unique within a dataset.
- `RankingHit` is a `(documentId, rank)` pair for one `(ranking, query)`. Ranks are exactly `1..n` with no gaps. Document ids and ranks are unique within that ranking/query. A hit may cite a document with no qrel.
- `EvaluationRun` points at a `Ranking` and freezes `k`, `binaryThreshold`, `metricVersion`, and the metric document.

Deleting a dataset cascades to its queries, qrels, rankings, hits, and runs. Deleting or replacing a qrel does not rewrite an existing run.

## Evaluation transaction

The repository reads the ranking, its hits, and the qrels for the dataset's queries inside one repeatable-read transaction. Those rows become an in-memory snapshot. The service then computes metrics with pure functions and inserts the run. The stored JSON contains, per query:

- each hit's `documentId`, `rank`, `relevanceGrade` or `null`, and whether it was judged;
- every qrel that was not retrieved, with its grade;
- the ids of relevant qrels that were missing from the list.

That snapshot is the audit record. Reading an old run returns the numbers computed at the time and does not recompute them with current qrels, current hits, or current code.

## What this process does not do

It does not retrieve documents, call a search engine, or decide that a result is relevant. Those systems stay outside. This API only scores lists it is given. There is no authentication, no multi-tenancy, and no rate limit; the service binds to loopback in development.

## Metric versions

Version 1 is kept for the original fixtures and old runs. It only sees documents submitted in the query's result list.

Version 2 is used for all new runs. Recall divides by all relevant qrels for the query, including documents the ranking never returned. The NDCG ideal list is built from all qrels, so a relevant document that was never retrieved lowers the score. Unjudged hits occupy a precision position, contribute zero NDCG gain, and are never binary-relevant.

See [metrics.md](metrics.md) for the formulas and worked values.
