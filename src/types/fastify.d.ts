import type { AuthSession } from '../auth/service.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthSession;
  }
}
