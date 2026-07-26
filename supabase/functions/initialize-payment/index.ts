// =====================================================================
// YOLOTASK EDGE FUNCTION — initialize-payment
// =====================================================================
// POST body: { purpose: "activation" | "wallet_funding", amount?: number }
//
// - purpose="activation": earner only. Amount is NOT taken from the
//   client — it's read from platform_settings.activation_fee_ngn
--   server-side, so a tampered client request can never activate for
--   less than the real fee. Rejects if already activated.
// - purpose="wallet_funding": advertiser only (per Module 1: earners
//   don't fund their own wallet, only receive earnings into it).
//   Amount comes from the client here since it's the advertiser's own
//   choice of top-up amount, but is still validated as a positive
//   number before being sent to Paystack.
//
// Uses adminClient() throughout — this function IS the trust boundary
// for creating a `deposits` row and talking to Paystack; the client
// never touches either directly.
// =====================================================================

import { withHandler } from "../_shared/with-handler.ts";
import { getAuthenticatedUser, requireRole } from "../_shared/auth.ts";
import { parseJsonBody, requireOneOf, requirePositiveNumber } from "../_shared/validation.ts";
import { adminClient } from "../_shared/supabase-clients.ts";
import { initializeTransaction } from "../_shared/paystack.ts";
import { success } from "../_shared/respond.ts";
import { AppError, ConflictError, fromDatabaseError } from "../_shared/errors.ts";

Deno.serve(withHandler("initialize-payment", async ({ req, logger }) => {
  const user = await getAuthenticatedUser(req);
  const body = await parseJsonBody(req);
  const purpose = requireOneOf(body.purpose, ["activation", "wallet_funding"] as const, "purpose");

  const admin = adminClient();
  let amount: number;

  if (purpose === "activation") {
    requireRole(user, "earner");

    const { data: earnerRow, error: earnerErr } = await admin
      .from("earner_profiles")
      .select("is_activated")
      .eq("id", user.earnerProfileId)
      .single();

    if (earnerErr || !earnerRow) throw fromDatabaseError({ message: "earner profile not found" });
    if (earnerRow.is_activated) throw new ConflictError("Your account is already activated.");

    const { data: settingRow } = await admin
      .from("platform_settings")
      .select("value")
      .eq("key", "activation_fee_ngn")
      .single();

    amount = Number(settingRow?.value ?? 1000);
  } else {
    requireRole(user, "advertiser");
    amount = requirePositiveNumber(body.amount, "amount");
  }

  const reference = `yolotask_${purpose}_${crypto.randomUUID()}`;

  const { error: insertErr } = await admin.from("deposits").insert({
    user_id: user.id,
    amount,
    paystack_reference: reference,
    purpose,
  });

  if (insertErr) throw fromDatabaseError(insertErr);

  try {
    const paystackData = await initializeTransaction({
      email: user.email,
      amountNaira: amount,
      reference,
      metadata: { purpose, user_id: user.id },
    });

    logger.info("Payment initialized", { purpose, reference, amount });

    return success({
      authorization_url: paystackData.authorization_url,
      access_code: paystackData.access_code,
      reference,
      amount,
    });
  } catch (err) {
    // Paystack initialization failed after we already created the
    // deposits row — mark it failed rather than leaving an orphaned
    // 'pending' row with no corresponding Paystack transaction.
    await admin.from("deposits").update({ status: "failed" }).eq("paystack_reference", reference);
    if (err instanceof AppError) throw err;
    throw err;
  }
}));
      
