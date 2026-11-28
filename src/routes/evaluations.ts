import { Router } from 'express';
import { createEvaluationController } from '../controllers/evaluations.js';
import { validate } from '../middleware/validate.js';
import { evaluationIdSchema, runEvaluationSchema } from '../validators/evaluation.js';

type EvaluationController = ReturnType<typeof createEvaluationController>;

export function createEvaluationRouter(controller: EvaluationController) {
  const router = Router();
  router.post('/', validate(runEvaluationSchema), controller.create);
  router.get('/:id', validate(evaluationIdSchema), controller.get);
  return router;
}
