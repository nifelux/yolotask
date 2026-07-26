// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: auth.ts
// =====================================================================
// Resolves "who is calling this function" from the request's
// Authorization header, and loads their public.users row (role,
// status) so functions can make authorization decisions without each
// one re-implementing the JWT-verify-then-lookup dance.
//
// This is the ONE place a function should determine caller identity —
// never trust a user id passed in the request BODY for anything
// security-relevant (a client could put any id there); always derive
// it from the verified JWT via this module.
// =====================================================================

import { adminClient } from "./supabase-clients.ts";
import { AuthError, ForbiddenError } from "./errors.ts";

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: "earner" | "advertiser" | "admin";
  status: "active" | "suspended";
  /** Populated only when role === 'earner'. */
  earnerProfileId: string | null;
  /** Populated only when role === 'advertiser'. */
  advertiserProfileId: string | null;
}

/**
 * Verifies the request's bearer token against Supabase Auth and loads
 * the matching public.users (+ role profile id) row. Throws AuthError
 * if the token is missing/invalid, or if the account is suspended.
 */
export async function getAuthenticatedUser(req: Request): Promise<AuthenticatedUser> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AuthError("Missing or malformed Authorization header.");
  }
  const token = authHeader.replace("Bearer ", "");

  const admin = adminClient();
  const { data: authData, error: authErr } = await admin.auth.getUser(token);

  if (authErr || !authData.user) {
    throw new AuthError("Invalid or expired session.");
  }

  const { data: userRow, error: userErr } = await admin
    .from("users")
    .select("id, email, role, status")
    .eq("id", authData.user.id)
    .is("deleted_at", null)
    .single();

  if (userErr || !userRow) {
    throw new AuthError("Account not found.");
  }

  if (userRow.status === "suspended") {
    throw new ForbiddenError("This account has been suspended.");
  }

  let earnerProfileId: string | null = null;
  let advertiserProfileId: string | null = null;

  if (userRow.role === "earner") {
    const { data } = await admin
      .from("earner_profiles")
      .select("id")
      .eq("user_id", userRow.id)
      .single();
    earnerProfileId = data?.id ?? null;
  } else if (userRow.role === "advertiser") {
    const { data } = await admin
      .from("advertiser_profiles")
      .select("id")
      .eq("user_id", userRow.id)
      .single();
    advertiserProfileId = data?.id ?? null;
  }

  return {
    id: userRow.id,
    email: userRow.email,
    role: userRow.role,
    status: userRow.status,
    earnerProfileId,
    advertiserProfileId,
  };
}

export function requireRole(user: AuthenticatedUser, role: AuthenticatedUser["role"]): void {
  if (user.role !== role) {
    throw new ForbiddenError(`This action requires a ${role} account.`);
  }
}

export function requireAdmin(user: AuthenticatedUser): void {
  if (user.role !== "admin") {
    throw new ForbiddenError("This action requires an administrator account.");
  }
}

/** Throws if the caller is neither an admin nor the earner identified by earnerProfileId. */
export function requireSelfOrAdmin(user: AuthenticatedUser, earnerProfileId: string): void {
  if (user.role === "admin") return;
  if (user.earnerProfileId === earnerProfileId) return;
  throw new ForbiddenError("You do not have permission to act on this account.");
}
