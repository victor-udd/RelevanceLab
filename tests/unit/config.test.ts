import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env.js';

describe('loadConfig', () => {
  it('rejects a missing database url', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-postgres database url', () => {
    expect(() => loadConfig({ DATABASE_URL: 'mysql://localhost/relevancelab' })).toThrow(
      /PostgreSQL/,
    );
  });

  it('applies local defaults', () => {
    expect(loadConfig({ DATABASE_URL: 'postgresql://postgres@localhost/relevancelab' })).toMatchObject({
      HOST: '127.0.0.1',
      PORT: 3000,
      NODE_ENV: 'development',
    });
  });
});
