import type { Request, Response } from 'express';
import { readValidated } from '../middleware/validate.js';
import type { EvaluationService } from '../services/evaluation.js';
import type {
  ListRankingEvaluationsParams,
  ListRankingEvaluationsQuery,
  ReplaceRankingHitsBody,
  ReplaceRankingHitsParams,
} from '../validators/evaluation.js';

export function createRankingController(service: EvaluationService) {
  return {
    async listEvaluations(req: Request, res: Response) {
      const { params, query } = readValidated<{
        params: ListRankingEvaluationsParams;
        query: ListRankingEvaluationsQuery;
      }>(req);
      const page = await service.listRankingEvaluations(params.id, query);
      res.status(200).json({ success: true, data: page.items, meta: page.meta });
    },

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
