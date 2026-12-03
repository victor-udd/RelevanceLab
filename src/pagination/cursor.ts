import { z } from 'zod';
import type { CursorPosition } from '../domain/records.js';

export const CURSOR_VERSION = 1;

export type CursorResource = 'datasets' | 'evaluation-runs';

const cursorPayloadSchema = z.object({
  v: z.literal(CURSOR_VERSION),
  resource: z.enum(['datasets', 'evaluation-runs']),
  createdAt: z.iso.datetime(),
  id: z.uuid(),
});

export function encodeCursor(resource: CursorResource, position: CursorPosition): string {
  return Buffer.from(
    JSON.stringify({
      v: CURSOR_VERSION,
      resource,
      createdAt: position.createdAt.toISOString(),
      id: position.id,
    }),
    'utf8',
  ).toString('base64url');
}

export function cursorSchema(resource: CursorResource) {
  return z
    .string()
    .max(512)
    .transform((value, ctx): CursorPosition => {
      let decoded: unknown;
      try {
        decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
        return z.NEVER;
      }

      const parsed = cursorPayloadSchema.safeParse(decoded);
      if (!parsed.success) {
        ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
        return z.NEVER;
      }

      if (parsed.data.resource !== resource) {
        ctx.addIssue({
          code: 'custom',
          message: 'Cursor was issued by a different listing endpoint',
        });
        return z.NEVER;
      }

      return { createdAt: new Date(parsed.data.createdAt), id: parsed.data.id };
    });
}

/**
 * Compare canonical UUID strings without locale or collation rules.
 * Canonical UUID text has fixed-width lowercase hex digits, so this ordering
 * matches PostgreSQL's UUID byte ordering.
 */
export function compareUuid(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

export function compareCursorPositions(left: CursorPosition, right: CursorPosition): number {
  const time = left.createdAt.getTime() - right.createdAt.getTime();
  if (time !== 0) return time;
  return compareUuid(left.id, right.id);
}
