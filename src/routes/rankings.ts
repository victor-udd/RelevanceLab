import { Router } from 'express';
import { createRankingController } from '../controllers/rankings.js';
import { validate } from '../middleware/validate.js';
import { replaceRankingHitsSchema } from '../validators/evaluation.js';

type RankingController = ReturnType<typeof createRankingController>;

export function createRankingRouter(controller: RankingController) {
  const router = Router();
  router.put('/:id/queries/:queryId/hits', validate(replaceRankingHitsSchema), controller.replaceHits);
  return router;
}
