import { Router } from 'express';
import { evaluationIdSchema, runEvaluationSchema } from '../validators/evaluation.js';
import { validate } from '../middleware/validate.js';

export function createEvaluationRouter(controller) {
  const router = Router();
  router.post('/', validate(runEvaluationSchema), controller.create);
  router.get('/:id', validate(evaluationIdSchema), controller.get);
  return router;
}
