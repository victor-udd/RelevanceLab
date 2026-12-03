import { Router } from 'express';
import { createEvaluationController } from '../controllers/evaluations.js';
import { validate } from '../middleware/validate.js';
import { compareEvaluationsSchema } from '../validators/evaluation.js';

type EvaluationController = ReturnType<typeof createEvaluationController>;

export function createComparisonRouter(controller: EvaluationController) {
  const router = Router();
  router.post('/', validate(compareEvaluationsSchema), controller.compare);
  return router;
}
