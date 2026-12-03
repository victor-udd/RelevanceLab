import type { Request, Response } from 'express';
import { readValidated } from '../middleware/validate.js';
import type { EvaluationService } from '../services/evaluation.js';
import type {
  AddQueryBody,
  AddQueryParams,
  CreateDatasetBody,
  CreateRankingBody,
  CreateRankingParams,
  DatasetIdParams,
  ListDatasetsQuery,
} from '../validators/evaluation.js';

type Validated<TBody, TParams extends Record<string, string> = Record<string, string>> = {
  body: TBody;
  params: TParams;
};

export function createDatasetController(service: EvaluationService) {
  return {
    async create(req: Request, res: Response) {
      const { body } = readValidated<Validated<CreateDatasetBody>>(req);
      const dataset = await service.createDataset(body);
      res.status(201).json({ success: true, data: dataset, meta: {} });
    },

    async list(req: Request, res: Response) {
      const { query } = readValidated<{ query: ListDatasetsQuery }>(req);
      const page = await service.listDatasets(query);
      res.status(200).json({ success: true, data: page.items, meta: page.meta });
    },

    async get(req: Request, res: Response) {
      const { params } = readValidated<Validated<unknown, DatasetIdParams>>(req);
      const dataset = await service.getDataset(params.id);
      res.status(200).json({ success: true, data: dataset, meta: {} });
    },

    async addQuery(req: Request, res: Response) {
      const { body, params } = readValidated<Validated<AddQueryBody, AddQueryParams>>(req);
      const query = await service.addQuery(params.id, body);
      res.status(201).json({ success: true, data: query, meta: {} });
    },

    async createRanking(req: Request, res: Response) {
      const { body, params } = readValidated<
        Validated<CreateRankingBody, CreateRankingParams>
      >(req);
      const ranking = await service.createRanking(params.id, body);
      res.status(201).json({ success: true, data: ranking, meta: {} });
    },
  };
}
