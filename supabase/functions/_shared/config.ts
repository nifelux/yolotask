// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: config.ts
// =====================================================================
// Central place to read environment variables. Every Edge Function
// should import `env` from here instead of calling Deno.env.get()
// directly, so a missing variable fails loudly and consistently at
// the point of first use, with one clear error message, rather than
// producing a confusing downstream null-reference somewhere else.
// =====================================================================

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value || value.trim() === "") {
    throw new Error(
      `[config] Missing required environment variable: ${name}. ` +
        `Set it in the Supabase project's Edge Function secrets.`,
    );
  }
  return value;
}

function optional(name: string, fallback: string): string {
  const value = Deno.env.get(name);
  return value && value.trim() !== "" ? value : fallback;
}

// Lazily-evaluated so a function that doesn't need Paystack (say)
// doesn't fail to even boot if PAYSTACK_SECRET_KEY isn't set in an
// environment that doesn't need it (e.g. local unit tests for a
// notification-only function). Each getter throws only when read.
export const env = {
  get supabaseUrl(): string {
    return required("SUPABASE_URL");
  },
  get supabaseAnonKey(): string {
    return required("SUPABASE_ANON_KEY");
  },
  get supabaseServiceRoleKey(): string {
    return required("SUPABASE_SERVICE_ROLE_KEY");
  },
  get paystackSecretKey(): string {
    return required("PAYSTACK_SECRET_KEY");
  },
  get paystackWebhookSecret(): string {
    // Paystack signs webhooks with the same secret key by default;
    // kept as a distinct variable in case a separate webhook signing
    // secret is ever configured on the Paystack dashboard.
    return optional("PAYSTACK_WEBHOOK_SECRET", this.paystackSecretKey);
  },
  get environment(): "development" | "staging" | "production" {
    const value = optional("YOLOTASK_ENV", "development");
    if (value === "development" || value === "staging" || value === "production") {
      return value;
    }
    return "development";
  },
  get isProduction(): boolean {
    return this.environment === "production";
  },
};
