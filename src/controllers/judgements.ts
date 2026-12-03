import type { Request, Response } from 'express';
import { readValidated } from '../middleware/validate.js';
import type { EvaluationService } from '../services/evaluation.js';
import type {
  ReplaceJudgementsBody,
  ReplaceJudgementsParams,
} from '../validators/evaluation.js';

export function createJudgementController(service: EvaluationService) {
  return {
    async replace(req: Request, res: Response) {
      const { body, params } = readValidated<{
        body: ReplaceJudgementsBody;
        params: ReplaceJudgementsParams;
      }>(req);
      const judgements = await service.replaceJudgements(params.queryId, body.judgements);
      res.status(200).json({
        success: true,
        data: { queryId: params.queryId, judgements },
        meta: {},
      });
    },
  };
}
