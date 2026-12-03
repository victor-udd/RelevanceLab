import { Router } from 'express';
import { createDatasetController } from '../controllers/datasets.js';
import { validate } from '../middleware/validate.js';
import {
  addQuerySchema,
  createDatasetSchema,
  createRankingSchema,
  datasetIdSchema,
  listDatasetsSchema,
} from '../validators/evaluation.js';

type DatasetController = ReturnType<typeof createDatasetController>;

export function createDatasetRouter(controller: DatasetController) {
  const router = Router();
  router.post('/', validate(createDatasetSchema), controller.create);
  router.get('/', validate(listDatasetsSchema), controller.list);
  router.get('/:id', validate(datasetIdSchema), controller.get);
  router.post('/:id/queries', validate(addQuerySchema), controller.addQuery);
  router.post('/:id/rankings', validate(createRankingSchema), controller.createRanking);
  return router;
}
