import type { Request, Response } from 'express';
import { readValidated } from '../middleware/validate.js';
import type { EvaluationService } from '../services/evaluation.js';
import type { AddJudgementsBody } from '../validators/evaluation.js';

export function createJudgementController(service: EvaluationService) {
  return {
    async create(req: Request, res: Response) {
      const { body } = readValidated<{ body: AddJudgementsBody }>(req);
      const judgements = await service.addJudgements(body.judgements);
      res.status(201).json({ success: true, data: judgements, meta: {} });
    },
  };
}
