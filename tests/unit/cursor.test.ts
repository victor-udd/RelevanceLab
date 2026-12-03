import { describe, expect, it } from 'vitest';
import {
  compareCursorPositions,
  compareUuid,
  cursorSchema,
  encodeCursor,
} from '../../src/pagination/cursor.js';

describe('cursor pagination helpers', () => {
  it('round-trips a cursor through its resource-specific schema', () => {
    const position = {
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      id: '00000000-0000-4000-8000-000000000001',
    };
    const encoded = encodeCursor('datasets', position);
    const parsed = cursorSchema('datasets').safeParse(encoded);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.createdAt.toISOString()).toBe('2026-12-03T21:00:00.000Z');
      expect(parsed.data.id).toBe(position.id);
    }
  });

  it('rejects a cursor produced by a different listing endpoint', () => {
    const encoded = encodeCursor('evaluation-runs', {
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      id: '00000000-0000-4000-8000-000000000001',
    });
    const parsed = cursorSchema('datasets').safeParse(encoded);

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toBe(
        'Cursor was issued by a different listing endpoint',
      );
    }
  });

  it('compares UUIDs deterministically without locale rules', () => {
    const lower = '00000000-0000-4000-8000-00000000000a';
    const upper = '00000000-0000-4000-8000-00000000000b';

    expect(compareUuid(lower, upper)).toBe(-1);
    expect(compareUuid(upper, lower)).toBe(1);
    expect(compareUuid(lower, lower)).toBe(0);
  });

  it('orders positions by createdAt first and id second', () => {
    const earlier = {
      createdAt: new Date('2026-12-03T20:00:00.000Z'),
      id: '00000000-0000-4000-8000-00000000000f',
    };
    const later = {
      createdAt: new Date('2026-12-03T21:00:00.000Z'),
      id: '00000000-0000-4000-8000-000000000001',
    };
    const sameTimeLowerId = { ...later, id: '00000000-0000-4000-8000-000000000001' };
    const sameTimeHigherId = { ...later, id: '00000000-0000-4000-8000-000000000002' };

    expect(compareCursorPositions(earlier, later)).toBeLessThan(0);
    expect(compareCursorPositions(sameTimeLowerId, sameTimeHigherId)).toBeLessThan(0);
  });
});
