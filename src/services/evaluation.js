import { HttpError } from '../errors/http-error.js';
import { evaluateDataset } from '../metrics/ranking.js';

export function createEvaluationService(repository) {
  return {
    async createDataset(input) {
      return repository.createDataset(input);
    },

    async getDataset(id) {
      const dataset = await repository.getDataset(id);
      if (!dataset) throw new HttpError(404, 'NOT_FOUND', 'Dataset not found');
      return dataset;
    },

    async addQuery(datasetId, input) {
      assertUniqueResults(input.results);
      const query = await repository.addQuery({ datasetId, ...input });
      if (!query) throw new HttpError(404, 'NOT_FOUND', 'Dataset not found');
      return query;
    },

    async addJudgements(items) {
      assertUniqueJudgementTargets(items);
      return repository.addJudgements(items);
    },

    async runEvaluation({ datasetId, k, binaryThreshold }) {
      const dataset = await repository.getDataset(datasetId);
      if (!dataset) throw new HttpError(404, 'NOT_FOUND', 'Dataset not found');
      const metrics = evaluateDataset(
        dataset.queries.map((query) => ({
          id: query.id,
          queryText: query.queryText,
          results: query.results.map((result) => ({
            resultId: result.resultId,
            rank: result.rank,
            relevanceGrade: result.judgement?.relevanceGrade ?? null,
          })),
        })),
        { k, binaryThreshold },
      );
      const run = await repository.createEvaluationRun({
        datasetId,
        k,
        binaryThreshold,
        metrics,
      });
      if (!run) throw new HttpError(404, 'NOT_FOUND', 'Dataset not found');
      return run;
    },

    async getEvaluation(id) {
      const run = await repository.getEvaluationRun(id);
      if (!run) throw new HttpError(404, 'NOT_FOUND', 'Evaluation not found');
      return run;
    },
  };
}

function assertUniqueResults(results) {
  const ranks = new Set();
  const ids = new Set();
  for (const result of results) {
    if (ranks.has(result.rank)) {
      throw new HttpError(409, 'CONFLICT', `Duplicate rank ${result.rank}`);
    }
    if (ids.has(result.resultId)) {
      throw new HttpError(409, 'CONFLICT', `Duplicate resultId ${result.resultId}`);
    }
    ranks.add(result.rank);
    ids.add(result.resultId);
  }
}

function assertUniqueJudgementTargets(items) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.searchResultId)) {
      throw new HttpError(409, 'CONFLICT', 'Duplicate searchResultId in request');
    }
    seen.add(item.searchResultId);
  }
}
