// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: supabase-clients.ts
// =====================================================================
// Two distinct client factories, deliberately kept separate:
//
//   adminClient()  — service-role key. Bypasses RLS entirely. This is
//                    what every function uses to call the
//                    SECURITY DEFINER / service-role-only RPCs built
//                    across Migrations 004–018 (wallet_credit,
//                    approve_task_submission, admin_* functions, etc.)
//                    and to read/write tables directly when the
//                    function itself IS the trusted boundary (e.g.
//                    verify-payment confirming a Paystack transaction).
//
//   userClient(req) — anon key + the CALLER's own JWT (forwarded from
//                    the Authorization header). Subject to RLS exactly
--                    like a direct client call would be. Used when a
--                    function should act strictly as the calling user
--                    — e.g. calling one of the six self-service RPCs
--                    Migration 014 opened up (submit_task_proof,
--                    claim_daily_checkin, etc.) — rather than the
--                    function silently having more power than the
--                    user who invoked it.
//
// Defaulting to adminClient() "because it's easier" is exactly the
// mistake this separation exists to prevent — every function should
// consciously pick one, and that choice should be documented in the
// function's own header comment.
// =====================================================================

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { env } from "./config.ts";
import { AuthError } from "./errors.ts";

let cachedAdminClient: SupabaseClient | null = null;

/** Service-role client. Bypasses RLS. Use only when the function itself is the trust boundary. */
export function adminClient(): SupabaseClient {
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cachedAdminClient;
}

/**
 * Per-request client authenticated as the calling user, subject to
 * RLS. Throws AuthError if the request has no valid Authorization
 * header — call this only in functions that require a logged-in
 * caller (nearly all of them; public/landing-page functions are the
 * exception).
 */
export function userClient(req: Request): SupabaseClient {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AuthError("Missing or malformed Authorization header.");
  }

  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
