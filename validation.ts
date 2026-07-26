// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: validation.ts
// =====================================================================
// Small, dependency-free validation helpers. All designed to THROW
// ValidationError on failure, so a function's handler body can be a
// flat sequence of assertions at the top ("fail fast") without a lot
// of if/else branching — withHandler.ts catches ValidationError and
// turns it into a clean 400 response automatically.
// =====================================================================

import { ValidationError } from "./errors.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function parseJsonBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ValidationError("Request body must be valid JSON.");
  }
}

/** Throws if any of `fields` is missing, null, or an empty string on `body`. */
export function requireFields(body: Record<string, unknown>, fields: string[]): void {
  const missing = fields.filter((f) => {
    const v = body[f];
    return v === undefined || v === null || v === "";
  });
  if (missing.length > 0) {
    throw new ValidationError(`Missing required field(s): ${missing.join(", ")}.`);
  }
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export function requireUuid(value: unknown, fieldName: string): string {
  if (!isUuid(value)) {
    throw new ValidationError(`"${fieldName}" must be a valid UUID.`);
  }
  return value;
}

export function isEmail(value: unknown): value is string {
  return typeof value === "string" && EMAIL_RE.test(value);
}

export function requirePositiveNumber(value: unknown, fieldName: string): number {
  const n = typeof value === "number" ? value : Number(value);
  if (typeof value !== "number" && typeof value !== "string") {
    throw new ValidationError(`"${fieldName}" must be a number.`);
  }
  if (!Number.isFinite(n) || n <= 0) {
    throw new ValidationError(`"${fieldName}" must be a positive number.`);
  }
  return n;
}

export function requireOneOf<T extends string>(value: unknown, allowed: readonly T[], fieldName: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new ValidationError(`"${fieldName}" must be one of: ${allowed.join(", ")}.`);
  }
  return value as T;
}

/** Trims and enforces a max length on a required string field. */
export function requireString(value: unknown, fieldName: string, maxLength = 5000): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ValidationError(`"${fieldName}" is required.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ValidationError(`"${fieldName}" must be ${maxLength} characters or fewer.`);
  }
  return trimmed;
}
