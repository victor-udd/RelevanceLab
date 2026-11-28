# RelevanceLab

RelevanceLab scores a search result list against human relevance judgements. It calculates Precision@K, Recall@K, mean reciprocal rank, and NDCG@K, and it stores each evaluation run.

The service is deterministic. It does not ask a language model whether a result is relevant.

## What it does

1. Create a dataset.
2. Add a query and the candidate results for that query, with ranks.
3. Attach one relevance grade to each result.
4. Run an evaluation at a chosen K.
5. Read the stored query-level and aggregate metrics back by id.

## Stack

- Node.js 22+
- Express 5
- PostgreSQL and Prisma
- Zod for request and environment validation
- Vitest and Supertest
- Pino for logs

## Layout

```text
src/metrics/ranking.ts     pure metric functions
src/services/evaluation.js dataset and run workflow
src/repositories/          in-memory and Prisma persistence
src/routes/                HTTP adapters
prisma/                    schema and migrations
docs/metrics.md            formulas and worked numbers
docs/architecture.md       request path
```

A request passes through Zod, a controller, the evaluation service, and a repository. Metric code never talks to the database. The formula version and the K and threshold used for a run are stored on that run. See [docs/architecture.md](docs/architecture.md) and [docs/metrics.md](docs/metrics.md).

## Configure and run

```bash
npm install
npm run db:start
cp .env.example .env
npx prisma generate
npm run db:deploy
npm run dev
```

`docker compose` publishes Postgres on `127.0.0.1:55433` with trust authentication, for local development only. The API listens on `127.0.0.1:3000` unless `PORT` is set.

## Tests

```bash
npm test
```

Ranking and HTTP tests use the in-memory repository and do not need Postgres. They do not read `.env`.

The Postgres suite runs only when `TEST_DATABASE_URL` points at a disposable database that already has migrations applied. It deletes every row in that database before the test.

```bash
TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55433/relevancelab_test?schema=public npm test
```

## Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Process health |
| GET | `/openapi.json` | OpenAPI document |
| POST | `/api/datasets` | Create a dataset |
| GET | `/api/datasets/:id` | Dataset with queries, results, and judgements |
| POST | `/api/datasets/:id/queries` | Add a query and its results |
| POST | `/api/judgements` | Add relevance grades |
| POST | `/api/evaluations` | Compute and store metrics |
| GET | `/api/evaluations/:id` | Read a stored run |

Successful responses use `{ "success": true, "data": {}, "meta": {} }`. Failures use `{ "success": false, "error": { "code", "message" } }` with a non-200 status.

### Example

```bash
curl -s -X POST http://127.0.0.1:3000/api/datasets \
  -H 'Content-Type: application/json' \
  -d '{"name":"sample"}'

curl -s -X POST http://127.0.0.1:3000/api/datasets/DATASET_ID/queries \
  -H 'Content-Type: application/json' \
  -d '{"queryText":"postgres indexing","results":[{"resultId":"doc-a","rank":1},{"resultId":"doc-b","rank":2}]}'

curl -s -X POST http://127.0.0.1:3000/api/judgements \
  -H 'Content-Type: application/json' \
  -d '{"judgements":[{"searchResultId":"RESULT_UUID","relevanceGrade":3,"reviewer":"ada"}]}'

curl -s -X POST http://127.0.0.1:3000/api/evaluations \
  -H 'Content-Type: application/json' \
  -d '{"datasetId":"DATASET_ID","k":10}'
```

Grades are integers from 0 to 3. `binaryThreshold` defaults to 2. Grades at or above the threshold count as relevant for precision, recall, and MRR. NDCG uses the raw grade. The exact formulas are in [docs/metrics.md](docs/metrics.md).

## Decisions

- Human labels are the only relevance signal. Mixing in a model score would make the numbers impossible to check by hand.
- Precision uses `k` as the denominator, including empty slots, which is the trec_eval convention. A system that returns two good results for K = 10 is not scored as precision 1.
- Recall is null when the query has no relevant result, so those queries do not pull the average toward zero or toward one.
- Unjudged results count as grade 0. Leaving them out of the denominator would reward missing labels.
- Recall can only see results stored for the query. To penalise a miss, the caller includes that document in the result list at the rank the search system gave it, or at a rank outside K if it was not retrieved.
- One judgement per result. A second POST is a 409. Replacing labels would make an old evaluation hard to explain.
- Each run freezes `metricVersion`, `k`, and `binaryThreshold` in the stored JSON.

## Limitations

- There is no authentication or multi-tenant separation.
- There is no endpoint to edit or delete a judgement, query, or dataset.
- The API does not import external qrels files. Labels are created through the judgement endpoint.
- Recall is incomplete unless the caller submits the full known relevant set as results.
- NDCG ties are broken only by the submitted order. Equal grades already share the same gain, so the tie break does not change NDCG.
- The Postgres integration test is skipped unless `TEST_DATABASE_URL` is set, and that URL must point at a database you can wipe.
- The Dockerfile builds the image. Local development runs the API with Node and uses Compose only for Postgres.
