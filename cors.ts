// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: cors.ts
// =====================================================================
// Every Edge Function is called directly from the browser (fetch from
// the vanilla-JS frontend), so every one of them needs CORS headers on
// every response, including preflight OPTIONS requests. Centralized
// here so the policy is set once, not copy-pasted per function.
// =====================================================================

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, PATCH, DELETE, OPTIONS",
};

/**
 * Returns a 204 response for an OPTIONS preflight request, or null if
 * the request isn't a preflight — call this first in every function
 * and `return` its result immediately if it's non-null.
 */
export function handleCorsPreflight(req: Request): Response | null {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  return null;
}
