import { Router } from 'express';
import { openApiSpec } from '../openapi/spec.js';

export const openApiRouter = Router();

openApiRouter.get('/', (_req, res) => {
  res.status(200).json(openApiSpec);
});
