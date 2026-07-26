// =====================================================================
// YOLOTASK EDGE FUNCTION — verify-payment
// =====================================================================
// POST body: { reference: string }
//
// Called by the client immediately after the Paystack payment popup
// closes, for a fast "you're activated!" / "wallet funded!" response
// without waiting on the webhook's network round-trip. This is NOT
// the only place a payment gets confirmed, though — see
// paystack-webhook, which is the authoritative confirmation that
// fires even if the user closes the tab before this function is ever
// called. Both call the same finalizeSuccessfulDeposit(), so whichever
// gets there first does the real work.
// =====================================================================

import { withHandler } from "../_shared/with-handler.ts";
import { getAuthenticatedUser } from "../_shared/auth.ts";
import { parseJsonBody, requireFields, requireString } from "../_shared/validation.ts";
import { adminClient } from "../_shared/supabase-clients.ts";
import { verifyTransaction, koboToNaira } from "../_shared/paystack.ts";
import { finalizeSuccessfulDeposit, markDepositFailed } from "../_shared/payment-processing.ts";
import { success } from "../_shared/respond.ts";
import { AppError, ForbiddenError, NotFoundError } from "../_shared/errors.ts";

const AMOUNT_TOLERANCE_NAIRA = 0.5; // guards against float rounding, not a meaningful bypass margin

Deno.serve(withHandler("verify-payment", async ({ req, logger }) => {
  const user = await getAuthenticatedUser(req);
  const body = await parseJsonBody(req);
  requireFields(body, ["reference"]);
  const reference = requireString(body.reference, "reference", 200);

  const admin = adminClient();

  const { data: deposit, error: fetchErr } = await admin
    .from("deposits")
    .select("id, user_id, amount, purpose, status")
    .eq("paystack_reference", reference)
    .single();

  if (fetchErr || !deposit) throw new NotFoundError("Payment record not found.");
  if (deposit.user_id !== user.id && user.role !== "admin") {
    throw new ForbiddenError("You do not have permission to verify this payment.");
  }

  if (deposit.status === "success") {
    return success({ verified: true, alreadyProcessed: true, purpose: deposit.purpose });
  }

  const paystackData = await verifyTransaction(reference);

  if (paystackData.status !== "success") {
    await markDepositFailed(admin, reference);
    logger.warn("Paystack verification returned non-success", { reference, status: paystackData.status });
    throw new AppError("This payment was not successful.", 402, "payment_not_successful");
  }

  const paidNaira = koboToNaira(paystackData.amount);
  if (Math.abs(paidNaira - Number(deposit.amount)) > AMOUNT_TOLERANCE_NAIRA) {
    logger.error("Payment amount mismatch — refusing to finalize", {
      reference,
      expected: deposit.amount,
      paid: paidNaira,
    });
    throw new AppError(
      "The amount paid does not match the expected amount. This payment has not been applied — please contact support.",
      409,
      "amount_mismatch",
    );
  }

  const result = await finalizeSuccessfulDeposit(admin, reference, logger);

  return success({
    verified: true,
    alreadyProcessed: result.alreadyProcessed,
    purpose: result.deposit.purpose,
    amount: result.deposit.amount,
  });
}));
    
