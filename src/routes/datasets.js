import { Router } from 'express';
import {
  addQuerySchema,
  createDatasetSchema,
  datasetIdSchema,
} from '../validators/evaluation.js';
import { validate } from '../middleware/validate.js';

export function createDatasetRouter(controller) {
  const router = Router();
  router.post('/', validate(createDatasetSchema), controller.create);
  router.get('/:id', validate(datasetIdSchema), controller.get);
  router.post('/:id/queries', validate(addQuerySchema), controller.addQuery);
  return router;
}
