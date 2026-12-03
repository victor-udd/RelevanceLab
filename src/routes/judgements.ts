import { Router } from 'express';
import { createJudgementController } from '../controllers/judgements.js';
import { validate } from '../middleware/validate.js';
import { replaceJudgementsSchema } from '../validators/evaluation.js';

type JudgementController = ReturnType<typeof createJudgementController>;

export function createJudgementRouter(controller: JudgementController) {
  const router = Router();
  router.put('/:queryId/judgements', validate(replaceJudgementsSchema), controller.replace);
  return router;
}
