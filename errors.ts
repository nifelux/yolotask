// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: errors.ts
// =====================================================================
// A small typed error hierarchy so every Edge Function can `throw` a
// specific, meaningful error and have response.ts (see respond.ts)
// map it to the right HTTP status automatically, instead of every
// function hand-rolling its own try/catch/status-code logic.
//
// Convention: application code throws these. Anything else that
// escapes (a raw Postgres error, a network failure calling Paystack,
// a bug) is caught by withHandler.ts and treated as an unexpected
// 500 — logged in full server-side, but never leaked to the client
// verbatim (see respond.ts for why).
// =====================================================================

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  /** Safe to send to the client as-is. */
  readonly publicMessage: string;

  constructor(publicMessage: string, statusCode: number, code: string) {
    super(publicMessage);
    this.name = new.target.name;
    this.publicMessage = publicMessage;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400, "validation_error");
  }
}

export class AuthError extends AppError {
  constructor(message = "Authentication required.") {
    super(message, 401, "auth_error");
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super(message, 403, "forbidden");
  }
}

export class NotFoundError extends AppError {
  constructor(message = "The requested resource was not found.") {
    super(message, 404, "not_found");
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 409, "conflict");
  }
}

export class RateLimitError extends AppError {
  constructor(message = "Too many requests. Please try again shortly.") {
    super(message, 429, "rate_limited");
  }
}

/**
 * Wraps a Postgres/PostgREST error (from a Supabase client call) into
 * an AppError with a reasonable status code, so callers don't have to
 * inspect `error.code` themselves in every function. Database error
 * messages are logged in full server-side but NOT passed through to
 * the client verbatim — Postgres errors can leak schema/internal
 * details, so the public-facing message stays generic.
 */
export function fromDatabaseError(error: { message: string; code?: string }): AppError {
  // Postgres unique_violation
  if (error.code === "23505") {
    return new ConflictError("This action conflicts with an existing record.");
  }
  // Postgres check_violation / foreign_key_violation / not_null_violation
  if (error.code === "23514" || error.code === "23503" || error.code === "23502") {
    return new ValidationError("The request could not be processed due to invalid data.");
  }
  return new AppError("Something went wrong processing your request.", 500, "internal_error");
}
