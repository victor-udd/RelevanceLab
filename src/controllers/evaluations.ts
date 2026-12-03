import type { Request, Response } from 'express';
import { readValidated } from '../middleware/validate.js';
import type { EvaluationService } from '../services/evaluation.js';
import type {
  CompareEvaluationsBody,
  EvaluationIdParams,
  RunEvaluationBody,
} from '../validators/evaluation.js';

export function createEvaluationController(service: EvaluationService) {
  return {
    async create(req: Request, res: Response) {
      const { body } = readValidated<{ body: RunEvaluationBody }>(req);
      const run = await service.runEvaluation(body);
      res.status(201).json({ success: true, data: run, meta: {} });
    },

    async get(req: Request, res: Response) {
      const { params } = readValidated<{ params: EvaluationIdParams }>(req);
      const run = await service.getEvaluation(params.id);
      res.status(200).json({ success: true, data: run, meta: {} });
    },

    async compare(req: Request, res: Response) {
      const { body } = readValidated<{ body: CompareEvaluationsBody }>(req);
      const comparison = await service.compareEvaluations(body);
      res.status(200).json({ success: true, data: comparison, meta: {} });
    },
  };
}
