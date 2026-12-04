import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import type { EvaluationRepository } from './domain/records.js';
import type { ReadinessProbe } from './domain/readiness.js';
import { createDatasetController } from './controllers/datasets.js';
import { createEvaluationController } from './controllers/evaluations.js';
import { createJudgementController } from './controllers/judgements.js';
import { createRankingController } from './controllers/rankings.js';
import { errorHandler, notFound } from './middleware/error.js';
import { requestId } from './middleware/request-id.js';
import { requestLogger } from './middleware/request-logger.js';
import { createComparisonRouter } from './routes/comparisons.js';
import { createDatasetRouter } from './routes/datasets.js';
import { createEvaluationRouter } from './routes/evaluations.js';
import { healthRouter } from './routes/health.js';
import { createJudgementRouter } from './routes/judgements.js';
import { openApiRouter } from './routes/openapi.js';
import { createRankingRouter } from './routes/rankings.js';
import { createReadyRouter } from './routes/ready.js';
import { createEvaluationService } from './services/evaluation.js';

export function createApp({
  repository,
  readiness,
}: {
  repository: EvaluationRepository;
  readiness: ReadinessProbe;
}) {
  const service = createEvaluationService(repository);
  const app = express();

  app.disable('x-powered-by');
  app.use(requestId);
  app.use(requestLogger);
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.use('/health', healthRouter);
  app.use('/ready', createReadyRouter(readiness));
  app.use('/openapi.json', openApiRouter);
  app.use('/api/datasets', createDatasetRouter(createDatasetController(service)));
  app.use('/api/queries', createJudgementRouter(createJudgementController(service)));
  app.use('/api/rankings', createRankingRouter(createRankingController(service)));
  const evaluationController = createEvaluationController(service);
  app.use('/api/evaluations', createEvaluationRouter(evaluationController));
  app.use('/api/comparisons', createComparisonRouter(evaluationController));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
