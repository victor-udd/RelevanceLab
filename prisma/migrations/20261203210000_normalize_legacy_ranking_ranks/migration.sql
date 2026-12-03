-- Milestone 2 correction: normalize legacy RankingHit ranks to 1..n.
--
-- The pre-M2 API allowed non-contiguous ranks, and the qrels/rankings
-- migration copied those ranks unchanged into each dataset's initial ranking.
-- Renumber each (rankingId, queryId) independently while preserving the old
-- rank order. Duplicate old ranks are ordered deterministically by documentId,
-- then id, so the result does not depend on physical row order.
--
-- Drop the rank uniqueness index while renumbering so intermediate updates
-- cannot collide. The migration runs in a transaction, and the index is
-- recreated with its original name and definition before it completes.

DROP INDEX IF EXISTS "RankingHit_rankingId_queryId_rank_key";

WITH ranked AS (
    SELECT
        "id",
        row_number() OVER (
            PARTITION BY "rankingId", "queryId"
            ORDER BY "rank" ASC, "documentId" ASC, "id" ASC
        )::INTEGER AS normalized_rank
    FROM "RankingHit"
)
UPDATE "RankingHit" AS hit
SET "rank" = ranked.normalized_rank
FROM ranked
WHERE hit."id" = ranked."id";

CREATE UNIQUE INDEX "RankingHit_rankingId_queryId_rank_key"
    ON "RankingHit"("rankingId", "queryId", "rank");
