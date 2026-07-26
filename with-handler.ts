// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: with-handler.ts
// =====================================================================
// The standard entry-point wrapper for every Edge Function. Handles
// the boilerplate every function needs identically — CORS preflight,
// request-id generation, request/response logging with duration, and
// converting any thrown error into the right HTTP response — so each
// function's own file only contains its actual business logic.
//
// Usage (in a function's index.ts):
//
//   import { withHandler } from "../_shared/with-handler.ts";
//
//   Deno.serve(withHandler("claim-daily-checkin", async ({ req, logger }) => {
//     const user = await getAuthenticatedUser(req);
//     requireRole(user, "earner");
//     ... business logic ...
//     return success({ streak: 5 });
//   }));
// =====================================================================

import { handleCorsPreflight } from "./cors.ts";
import { createLogger, newRequestId, type Logger } from "./logger.ts";
import { AppError } from "./errors.ts";
import { unexpectedFailure, failure } from "./respond.ts";

export interface HandlerContext {
  req: Request;
  logger: Logger;
  requestId: string;
}

export type Handler = (ctx: HandlerContext) => Promise<Response>;

export function withHandler(functionName: string, handler: Handler): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const preflight = handleCorsPreflight(req);
    if (preflight) return preflight;

    const requestId = newRequestId();
    const logger = createLogger(functionName, requestId);
    const startedAt = Date.now();

    logger.info("Request received", { method: req.method, url: req.url });

    try {
      const response = await handler({ req, logger, requestId });
      logger.info("Request completed", { status: response.status, durationMs: Date.now() - startedAt });
      return response;
    } catch (err) {
      if (err instanceof AppError) {
        logger.warn("Request failed (handled)", {
          code: err.code,
          status: err.statusCode,
          message: err.publicMessage,
          durationMs: Date.now() - startedAt,
        });
        return failure(err);
      }
      // Anything not thrown as an AppError is treated as unexpected —
      // logged in full, reported to the client generically.
      return unexpectedFailure(err, logger);
    }
  };
}
