import { Router } from 'express';
import { createJudgementController } from '../controllers/judgements.js';
import { validate } from '../middleware/validate.js';
import { addJudgementsSchema } from '../validators/evaluation.js';

type JudgementController = ReturnType<typeof createJudgementController>;

export function createJudgementRouter(controller: JudgementController) {
  const router = Router();
  router.post('/', validate(addJudgementsSchema), controller.create);
  return router;
}
