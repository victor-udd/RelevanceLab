# Architecture

RelevanceLab is one Node.js process. It accepts datasets, queries, candidate results, and human relevance labels, then computes ranking metrics. Nothing in the scoring path calls a model. The labels are the ground truth.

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

The HTTP layer depends on a repository object. Production uses Prisma. Tests use an in-memory repository, and a separate suite uses Postgres when `DATABASE_URL` is set. Metric functions do not know about HTTP or the database. They take grades and ranks and return numbers.

An evaluation run stores the metric document, including `metricVersion`, `k`, and `binaryThreshold`. Reading an old run returns the numbers computed at the time. It does not recompute them with whatever the code does now.

Judgements are unique per search result. A second label is a conflict. Creating a query and its results is one insert, so a duplicate rank does not leave a partial query.

## What this process does not do

It does not retrieve documents, call a search engine, or decide that a result is relevant. Those systems stay outside. This API only scores lists it is given.
