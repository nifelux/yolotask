// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: respond.ts
// =====================================================================
// Every Edge Function returns the same envelope shape, so the
// frontend's fetch wrapper (services/*.service.js) can handle any
// function's response identically:
//
//   success: { success: true, data: <whatever the function returns> }
//   failure: { success: false, error: { code, message } }
//
// AppError.publicMessage is what reaches the client. Anything else
// (a raw thrown Error, a Postgres error object) is logged in full but
// reported to the client as a generic message — internal details
// (table names, constraint names, stack traces) should never reach
// the browser.
// =====================================================================

import { corsHeaders } from "./cors.ts";
import { AppError } from "./errors.ts";
import type { Logger } from "./logger.ts";

export function success<T>(data: T, status = 200): Response {
  return new Response(
    JSON.stringify({ success: true, data }),
    { status, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}

export function failure(error: AppError): Response {
  return new Response(
    JSON.stringify({ success: false, error: { code: error.code, message: error.publicMessage } }),
    { status: error.statusCode, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}

/**
 * Catch-all for anything that wasn't thrown as an AppError. Logs the
 * real error server-side (full message + stack when available) and
 * returns a generic 500 to the client.
 */
export function unexpectedFailure(err: unknown, logger: Logger): Response {
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;
  logger.error("Unhandled error", { message, stack });

  return new Response(
    JSON.stringify({
      success: false,
      error: { code: "internal_error", message: "Something went wrong. Please try again." },
    }),
    { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}
