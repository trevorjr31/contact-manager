import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from 'typebox';
import { described } from '../http/schema-docs.js';

const READY_TIMEOUT_MS = 2_000;

const LiveSchema = Type.Object({ status: Type.Literal('ok') });
const ReadySchema = Type.Object({
  status: Type.Union([Type.Literal('ready'), Type.Literal('unavailable')]),
  checks: Type.Object({ mongo: Type.Union([Type.Literal('ok'), Type.Literal('fail')]) }),
});

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Two probes, because they answer different questions:
 *  - live:  "is the process working?" A failure means restart it. No dependencies are checked,
 *           so a database outage doesn't make the orchestrator restart every instance.
 *  - ready: "should this instance get traffic?" It pings MongoDB. A failure only removes the
 *           instance from the load balancer until it recovers.
 * During shutdown Fastify answers 503 to new requests (`return503OnClosing`), so readiness fails
 * on its own and the instance stops receiving traffic while in-flight requests finish.
 */
export const healthRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get(
    '/health',
    {
      schema: {
        tags: ['health'],
        summary: 'Liveness probe',
        response: { 200: described(LiveSchema, 'The process is up') },
      },
    },
    async () => ({ status: 'ok' as const }),
  );

  app.get(
    '/health/ready',
    {
      schema: {
        tags: ['health'],
        summary: 'Readiness probe (checks MongoDB)',
        response: {
          200: described(ReadySchema, 'Ready for traffic'),
          503: described(ReadySchema, 'A dependency is unavailable'),
        },
      },
    },
    async (req, reply) => {
      try {
        await withTimeout(app.mongo.db.command({ ping: 1 }), READY_TIMEOUT_MS);
        return { status: 'ready' as const, checks: { mongo: 'ok' as const } };
      } catch (err) {
        req.log.warn({ err }, 'readiness check failed: mongo');
        return reply.code(503).send({ status: 'unavailable', checks: { mongo: 'fail' } });
      }
    },
  );
};
