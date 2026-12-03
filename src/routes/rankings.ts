import { Router } from 'express';
import { createRankingController } from '../controllers/rankings.js';
import { validate } from '../middleware/validate.js';
import {
  listRankingEvaluationsSchema,
  replaceRankingHitsSchema,
} from '../validators/evaluation.js';

type RankingController = ReturnType<typeof createRankingController>;

export function createRankingRouter(controller: RankingController) {
  const router = Router();
  router.get(
    '/:id/evaluations',
    validate(listRankingEvaluationsSchema),
    controller.listEvaluations,
  );
  router.put('/:id/queries/:queryId/hits', validate(replaceRankingHitsSchema), controller.replaceHits);
  return router;
}
