-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Dataset" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Dataset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Query" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "datasetId" UUID NOT NULL,
    "queryText" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Query_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchResult" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "queryId" UUID NOT NULL,
    "resultId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "title" TEXT,
    "url" TEXT,
    "snippet" TEXT,

    CONSTRAINT "SearchResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Judgement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "searchResultId" UUID NOT NULL,
    "relevanceGrade" INTEGER NOT NULL,
    "reviewer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Judgement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EvaluationRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "datasetId" UUID NOT NULL,
    "k" INTEGER NOT NULL,
    "binaryThreshold" INTEGER NOT NULL,
    "metrics" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EvaluationRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Query_datasetId_createdAt_idx" ON "Query"("datasetId", "createdAt");

-- CreateIndex
CREATE INDEX "SearchResult_queryId_idx" ON "SearchResult"("queryId");

-- CreateIndex
CREATE UNIQUE INDEX "SearchResult_queryId_rank_key" ON "SearchResult"("queryId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "SearchResult_queryId_resultId_key" ON "SearchResult"("queryId", "resultId");

-- CreateIndex
CREATE UNIQUE INDEX "Judgement_searchResultId_key" ON "Judgement"("searchResultId");

-- CreateIndex
CREATE INDEX "EvaluationRun_datasetId_createdAt_idx" ON "EvaluationRun"("datasetId", "createdAt");

-- AddForeignKey
ALTER TABLE "Query" ADD CONSTRAINT "Query_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SearchResult" ADD CONSTRAINT "SearchResult_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "Query"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Judgement" ADD CONSTRAINT "Judgement_searchResultId_fkey" FOREIGN KEY ("searchResultId") REFERENCES "SearchResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SearchResult" ADD CONSTRAINT "SearchResult_rank_check" CHECK ("rank" >= 1);
ALTER TABLE "Judgement" ADD CONSTRAINT "Judgement_relevanceGrade_check" CHECK ("relevanceGrade" >= 0 AND "relevanceGrade" <= 3);
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_k_check" CHECK ("k" >= 1);
ALTER TABLE "EvaluationRun" ADD CONSTRAINT "EvaluationRun_binaryThreshold_check" CHECK ("binaryThreshold" >= 0 AND "binaryThreshold" <= 3);
