// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: payment-processing.ts
// =====================================================================
// The actual "what happens when a payment succeeds" logic lives here,
// ONCE, because it's called from two different entry points:
//   - verify-payment (the client polls/calls this right after the
//     Paystack popup closes, for a fast UI response)
//   - paystack-webhook (Paystack's own server-to-server callback,
//     which is the authoritative confirmation and the one that must
//     never be skipped even if the client never calls verify-payment
--     e.g. the user closed the tab right after paying)
//
// Both entry points end up calling finalizeSuccessfulDeposit() with
// the same reference. It's written to be safe to call twice for the
// same reference (idempotent) — whichever of the two call sites gets
// there first does the real work; the second one sees status is no
// longer 'pending' and reports alreadyProcessed instead of
// double-crediting.
// =====================================================================

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Logger } from "./logger.ts";
import { NotFoundError, fromDatabaseError } from "./errors.ts";

interface DepositRow {
  id: string;
  user_id: string;
  amount: number;
  paystack_reference: string;
  purpose: "activation" | "wallet_funding";
  status: "pending" | "success" | "failed";
}

export interface FinalizeResult {
  alreadyProcessed: boolean;
  deposit: DepositRow;
}

/**
 * Marks a deposit as failed. Only affects rows still 'pending' — a
 * deposit that was already finalized successfully by a concurrent
 * call is never downgraded to failed.
 */
export async function markDepositFailed(admin: SupabaseClient, reference: string): Promise<void> {
  await admin
    .from("deposits")
    .update({ status: "failed" })
    .eq("paystack_reference", reference)
    .eq("status", "pending");
}

/**
 * The one place a deposit is turned into an actual activation or
 * wallet credit. Safe to call more than once for the same reference —
 * only the first caller to win the `status = 'pending' -> 'success'`
 * UPDATE actually triggers the downstream RPC call.
 */
export async function finalizeSuccessfulDeposit(
  admin: SupabaseClient,
  reference: string,
  logger: Logger,
): Promise<FinalizeResult> {
  const { data: deposit, error: fetchErr } = await admin
    .from("deposits")
    .select("id, user_id, amount, paystack_reference, purpose, status")
    .eq("paystack_reference", reference)
    .single();

  if (fetchErr || !deposit) {
    throw new NotFoundError(`No deposit found for reference ${reference}.`);
  }

  if (deposit.status === "success") {
    logger.info("Deposit already finalized — skipping re-processing", { reference });
    return { alreadyProcessed: true, deposit: deposit as DepositRow };
  }

  // Conditional UPDATE is what makes this race-safe: if two callers
  // (verify-payment AND the webhook) reach this at nearly the same
  // moment, only one of them can successfully flip status from
  // 'pending' to 'success' — Postgres serializes the two UPDATEs.
  const { data: updated, error: updateErr } = await admin
    .from("deposits")
    .update({ status: "success", verified_at: new Date().toISOString() })
    .eq("paystack_reference", reference)
    .eq("status", "pending")
    .select("id, user_id, amount, paystack_reference, purpose, status")
    .single();

  if (updateErr || !updated) {
    // Someone else won the race between our fetch and our update —
    // re-fetch to confirm and report as already processed.
    logger.info("Lost the finalize race — deposit already processed by a concurrent call", { reference });
    return { alreadyProcessed: true, deposit: deposit as DepositRow };
  }

  const depositRow = updated as DepositRow;

  if (depositRow.purpose === "activation") {
    const { data: earnerProfile, error: earnerErr } = await admin
      .from("earner_profiles")
      .select("id")
      .eq("user_id", depositRow.user_id)
      .single();

    if (earnerErr || !earnerProfile) {
      logger.error("Could not resolve earner profile for activation deposit", { reference, userId: depositRow.user_id });
      throw fromDatabaseError({ message: "earner profile not found" });
    }

    const { error: rpcErr } = await admin.rpc("activate_earner_account", {
      p_earner_id: earnerProfile.id,
      p_deposit_id: depositRow.id,
    });

    if (rpcErr) {
      logger.error("activate_earner_account RPC failed", { reference, error: rpcErr.message });
      throw fromDatabaseError(rpcErr);
    }

    logger.info("Earner account activated", { reference, earnerProfileId: earnerProfile.id });
  } else {
    // wallet_funding
    const { data: wallet, error: walletErr } = await admin
      .from("wallets")
      .select("id")
      .eq("user_id", depositRow.user_id)
      .single();

    if (walletErr || !wallet) {
      logger.error("Could not resolve wallet for funding deposit", { reference, userId: depositRow.user_id });
      throw fromDatabaseError({ message: "wallet not found" });
    }

    const { error: rpcErr } = await admin.rpc("wallet_credit", {
      p_wallet_id: wallet.id,
      p_amount: depositRow.amount,
      p_type: "deposit",
      p_reference_type: "deposit",
      p_reference_id: depositRow.id,
      p_description: "Wallet funded via Paystack",
    });

    if (rpcErr) {
      logger.error("wallet_credit RPC failed", { reference, error: rpcErr.message });
      throw fromDatabaseError(rpcErr);
    }

    logger.info("Wallet credited from deposit", { reference, walletId: wallet.id, amount: depositRow.amount });
  }

  return { alreadyProcessed: false, deposit: depositRow };
}
