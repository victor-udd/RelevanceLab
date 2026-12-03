import type { Request, Response } from 'express';
import { readValidated } from '../middleware/validate.js';
import type { EvaluationService } from '../services/evaluation.js';
import type {
  ReplaceRankingHitsBody,
  ReplaceRankingHitsParams,
} from '../validators/evaluation.js';

export function createRankingController(service: EvaluationService) {
  return {
    async replaceHits(req: Request, res: Response) {
      const { body, params } = readValidated<{
        body: ReplaceRankingHitsBody;
        params: ReplaceRankingHitsParams;
      }>(req);
      const hits = await service.replaceRankingHits(params.id, params.queryId, body.hits);
      res.status(200).json({
        success: true,
        data: { rankingId: params.id, queryId: params.queryId, hits },
        meta: {},
      });
    },
  };
}
