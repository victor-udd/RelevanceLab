import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { HttpError } from '../errors/http-error.js';

type RequestParts = {
  body?: unknown;
  params?: unknown;
  query?: unknown;
};

export function validate<T extends RequestParts>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.safeParse({
      body: req.body,
      params: req.params,
      query: req.query,
    });
    if (!parsed.success) {
      next(
        new HttpError(
          400,
          'VALIDATION_ERROR',
          'The request contains invalid fields',
          parsed.error.issues.map((issue) => ({
            path: issue.path.map(String).join('.'),
            message: issue.message,
          })),
        ),
      );
      return;
    }
    req.validated = parsed.data;
    next();
  };
}

export function readValidated<T>(req: Request): T {
  return req.validated as T;
}
