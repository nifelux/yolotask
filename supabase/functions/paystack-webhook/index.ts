// =====================================================================
// YOLOTASK EDGE FUNCTION — paystack-webhook
// =====================================================================
// Server-to-server callback from Paystack, NOT a user request — this
// function deliberately does NOT call getAuthenticatedUser(). Instead
// of a user JWT, trust is established by verifying the
// `x-paystack-signature` header against the raw request body using
// the Paystack secret key (see _shared/paystack.ts).
//
// This is the AUTHORITATIVE payment confirmation, distinct from
// verify-payment (which is a client-triggered fast path for UI
// responsiveness). A payment gets finalized here even if the paying
// user never comes back to the app after paying — closing the browser
// tab right after a successful Paystack payment must not leave their
// activation/wallet-funding unprocessed.
//
// IMPORTANT — raw body handling: the signature is computed over the
// exact bytes Paystack sent. This function reads req.text() FIRST and
// verifies against that raw string, only parsing it as JSON after
// signature verification passes. Parsing to JSON and re-serializing
// before checking the signature would very likely produce a different
// byte sequence (key order, whitespace) and fail verification even
// for a genuine, unmodified webhook.
//
// Configure this function's URL as the webhook endpoint in the
// Paystack dashboard. Paystack retries failed webhook deliveries
// (non-2xx responses) automatically — letting real errors surface as
// non-200 here (rather than always returning 200) is intentional, so
// a transient failure (e.g. a momentary DB hiccup) gets retried by
// Paystack instead of silently dropping the event.
// =====================================================================

import { withHandler } from "../_shared/with-handler.ts";
import { adminClient } from "../_shared/supabase-clients.ts";
import { verifyWebhookSignature } from "../_shared/paystack.ts";
import { finalizeSuccessfulDeposit, markDepositFailed } from "../_shared/payment-processing.ts";
import { success } from "../_shared/respond.ts";
import { AuthError, ValidationError } from "../_shared/errors.ts";

interface PaystackWebhookPayload {
  event: string;
  data: {
    reference?: string;
    status?: string;
  };
}

Deno.serve(withHandler("paystack-webhook", async ({ req, logger }) => {
  const rawBody = await req.text();
  const signatureHeader = req.headers.get("x-paystack-signature");

  const isValid = await verifyWebhookSignature(rawBody, signatureHeader);
  if (!isValid) {
    logger.warn("Rejected webhook with invalid or missing signature");
    throw new AuthError("Invalid webhook signature.");
  }

  let payload: PaystackWebhookPayload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new ValidationError("Webhook payload is not valid JSON.");
  }

  logger.info("Webhook received", { event: payload.event, reference: payload.data?.reference });

  const admin = adminClient();

  switch (payload.event) {
    case "charge.success": {
      const reference = payload.data?.reference;
      if (!reference) throw new ValidationError("Webhook payload missing data.reference.");
      await finalizeSuccessfulDeposit(admin, reference, logger);
      break;
    }
    case "charge.failed": {
      const reference = payload.data?.reference;
      if (reference) await markDepositFailed(admin, reference);
      break;
    }
    default:
      // Any other event type (transfer events, subscription events,
      // etc.) — acknowledge and ignore. Not every Paystack event is
      // relevant to YOLOTASK's current feature set.
      logger.info("Ignoring unhandled webhook event type", { event: payload.event });
  }

  return success({ received: true });
}));
      
