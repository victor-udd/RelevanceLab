-- Milestone 2: separate qrels from rankings and store auditable run snapshots.
--
-- The old model attached a judgement to one SearchResult row, so a query could
-- only ever be scored against a single ranked list. This migration introduces
-- dataset-level qrels, named rankings, and ranking hits, then backfills the
-- existing development data before removing the old tables.

-- CreateTable
CREATE TABLE "Ranking" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "datasetId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Ranking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankingHit" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "rankingId" UUID NOT NULL,
    "queryId" UUID NOT NULL,
    "documentId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,

    CONSTRAINT "RankingHit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Ranking_datasetId_name_key" ON "Ranking"("datasetId", "name");

-- CreateIndex
CREATE INDEX "Ranking_datasetId_createdAt_idx" ON "Ranking"("datasetId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "RankingHit_rankingId_queryId_documentId_key" ON "RankingHit"("rankingId", "queryId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "RankingHit_rankingId_queryId_rank_key" ON "RankingHit"("rankingId", "queryId", "rank");

-- AddForeignKey
ALTER TABLE "Ranking" ADD CONSTRAINT "Ranking_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankingHit" ADD CONSTRAINT "RankingHit_rankingId_fkey" FOREIGN KEY ("rankingId") REFERENCES "Ranking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankingHit" ADD CONSTRAINT "RankingHit_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "Query"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RankingHit" ADD CONSTRAINT "RankingHit_rank_check" CHECK ("rank" >= 1);

-- Backfill: every existing dataset gets one ranking named "initial", and every
-- existing SearchResult row becomes a hit in that ranking.
INSERT INTO "Ranking" ("id", "datasetId", "name", "createdAt")
SELECT gen_random_uuid(), d."id", 'initial', d."createdAt"
FROM "Dataset" d;

INSERT INTO "RankingHit" ("id", "rankingId", "queryId", "documentId", "rank")
SELECT gen_random_uuid(), r."id", sr."queryId", sr."resultId", sr."rank"
FROM "SearchResult" sr
JOIN "Query" q ON q."id" = sr."queryId"
JOIN "Ranking" r ON r."datasetId" = q."datasetId" AND r."name" = 'initial';

-- Judgements become query-level qrels. Build the new table first, copy the
-- (query, document) pairs out of the old hit-bound rows, then replace it.
CREATE TABLE "Judgement_new" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "queryId" UUID NOT NULL,
    "documentId" TEXT NOT NULL,
    "relevanceGrade" INTEGER NOT NULL,
    "reviewer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Judgement_new_pkey" PRIMARY KEY ("id")
);

INSERT INTO "Judgement_new" ("id", "queryId", "documentId", "relevanceGrade", "reviewer", "createdAt")
SELECT j."id", sr."queryId", sr."resultId", j."relevanceGrade", j."reviewer", j."createdAt"
FROM "Judgement" j
JOIN "SearchResult" sr ON sr."id" = j."searchResultId";

DROP TABLE "Judgement";

ALTER TABLE "Judgement_new" RENAME TO "Judgement";
ALTER TABLE "Judgement" RENAME CONSTRAINT "Judgement_new_pkey" TO "Judgement_pkey";
ALTER TABLE "Judgement" RENAME CONSTRAINT "Judgement_new_id_not_null" TO "Judgement_id_not_null";
ALTER TABLE "Judgement" RENAME CONSTRAINT "Judgement_new_queryId_not_null" TO "Judgement_queryId_not_null";
ALTER TABLE "Judgement" RENAME CONSTRAINT "Judgement_new_documentId_not_null" TO "Judgement_documentId_not_null";
ALTER TABLE "Judgement" RENAME CONSTRAINT "Judgement_new_relevanceGrade_not_null" TO "Judgement_relevanceGrade_not_null";
ALTER TABLE "Judgement" RENAME CONSTRAINT "Judgement_new_reviewer_not_null" TO "Judgement_reviewer_not_null";
ALTER TABLE "Judgement" RENAME CONSTRAINT "Judgement_new_createdAt_not_null" TO "Judgement_createdAt_not_null";

CREATE UNIQUE INDEX "Judgement_queryId_documentId_key" ON "Judgement"("queryId", "documentId");
CREATE INDEX "Judgement_queryId_idx" ON "Judgement"("queryId");

ALTER TABLE "Judgement" ADD CONSTRAINT "Judgement_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "Query"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Judgement" ADD CONSTRAINT "Judgement_relevanceGrade_check" CHECK ("relevanceGrade" >= 0 AND "relevanceGrade" <= 3);

-- The ranked list now lives in RankingHit, so the old hit table is obsolete.
DROP TABLE "SearchResult";

-- EvaluationRun points at the ranking and records the metric version. Existing
-- runs keep their frozen metrics and are attached to the backfilled ranking.
ALTER TABLE "EvaluationRun" ADD COLUMN "rankingId" UUID;
ALTER TABLE "EvaluationRun" ADD COLUMN "metricVersion" INTEGER;

UPDATE "EvaluationRun" er
SET "rankingId" = r."id",
    "metricVersion" = COALESCE((er."metrics"->>'metricVersion')::INTEGER, 1)
FROM "Ranking" r
WHERE r."datasetId" = er."datasetId" AND r."name" = 'initial';

ALTER TABLE "EvaluationRun" ALTER COLUMN "rankingId" SET NOT NULL;
ALTER TABLE "EvaluationRun" ALTER COLUMN "metricVersion" SET NOT NULL;

ALTER TABLE "EvaluationRun" DROP CONSTRAINT "EvaluationRun_datasetId_fkey";
DROP INDEX "EvaluationRun_datasetId_createdAt_idx";
ALTER TABLE "EvaluationRun" DROP COLUMN "datasetId";

CREATE INDEX "EvaluationRun_rankingId_createdAt_idx" ON "EvaluationRun"("rankingId", "createdAt");

ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_rankingId_fkey" FOREIGN KEY ("rankingId") REFERENCES "Ranking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_metricVersion_check" CHECK ("metricVersion" >= 1);
