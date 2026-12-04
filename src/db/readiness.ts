import type { PrismaClient } from '../generated/prisma/client.js';
import type { ReadinessProbe } from '../domain/readiness.js';

// NOTE: The timeout below is an application-level deadline for the probe result.
// It does not cancel the underlying database query/connection work; the in-flight
// operation may continue until the driver finishes, but the request outcome is 503.
export function createPrismaReadiness(
  prisma: PrismaClient,
  { timeoutMs = 2000 }: { timeoutMs?: number } = {},
): ReadinessProbe {
  return {
    async check(): Promise<void> {
      const query = prisma.$queryRawUnsafe('SELECT 1');
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          query,
          new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(() => reject(new Error('READINESS_TIMEOUT')), timeoutMs);
          }),
        ]);
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
      }
    },
  };
}
