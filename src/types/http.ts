declare global {
  namespace Express {
    interface Request {
      requestId: string;
      validated: unknown;
    }
  }
}

export {};
