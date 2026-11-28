import { Router } from 'express';
import { addJudgementsSchema } from '../validators/evaluation.js';
import { validate } from '../middleware/validate.js';

export function createJudgementRouter(controller) {
  const router = Router();
  router.post('/', validate(addJudgementsSchema), controller.create);
  return router;
}
