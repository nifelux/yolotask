// =====================================================================
// YOLOTASK EDGE FUNCTIONS — Shared: paystack.ts
// =====================================================================
// Thin wrapper around Paystack's REST API. No business logic here —
// initialize-payment.ts and payment-processing.ts decide what to DO
// with these results; this file only knows how to talk to Paystack.
// =====================================================================

import { env } from "./config.ts";
import { AppError } from "./errors.ts";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

interface PaystackInitializeResponse {
  status: boolean;
  message: string;
  data: {
    authorization_url: string;
    access_code: string;
    reference: string;
  };
}

interface PaystackVerifyResponse {
  status: boolean;
  message: string;
  data: {
    status: "success" | "failed" | "abandoned";
    reference: string;
    amount: number; // kobo
    currency: string;
    paid_at: string | null;
    metadata: Record<string, unknown>;
  };
}

async function paystackFetch<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${PAYSTACK_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.paystackSecretKey}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  const body = await res.json();

  if (!res.ok) {
    throw new AppError(
      "We couldn't reach the payment provider. Please try again.",
      502,
      "paystack_unreachable",
    );
  }

  return body as T;
}

/** ₦ amounts throughout this schema are stored as whole Naira; Paystack expects kobo (×100). */
export function nairaToKobo(amountNaira: number): number {
  return Math.round(amountNaira * 100);
}

export function koboToNaira(amountKobo: number): number {
  return Math.round(amountKobo) / 100;
}

export async function initializeTransaction(params: {
  email: string;
  amountNaira: number;
  reference: string;
  metadata: Record<string, unknown>;
  callbackUrl?: string;
}): Promise<PaystackInitializeResponse["data"]> {
  const result = await paystackFetch<PaystackInitializeResponse>("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email: params.email,
      amount: nairaToKobo(params.amountNaira),
      reference: params.reference,
      metadata: params.metadata,
      callback_url: params.callbackUrl,
    }),
  });

  if (!result.status) {
    throw new AppError(`Payment initialization failed: ${result.message}`, 502, "paystack_init_failed");
  }

  return result.data;
}

export async function verifyTransaction(reference: string): Promise<PaystackVerifyResponse["data"]> {
  const result = await paystackFetch<PaystackVerifyResponse>(
    `/transaction/verify/${encodeURIComponent(reference)}`,
    { method: "GET" },
  );

  if (!result.status) {
    throw new AppError(`Payment verification failed: ${result.message}`, 502, "paystack_verify_failed");
  }

  return result.data;
}

/**
 * Verifies the `x-paystack-signature` header against the raw request
 * body using HMAC-SHA512 with the Paystack secret key, per Paystack's
 * documented webhook security model. MUST be called with the raw,
 * unparsed body text — computing the HMAC over a re-serialized JSON
 * object will not match, since key order/whitespace can differ from
 * what Paystack originally sent.
 */
export async function verifyWebhookSignature(rawBody: string, signatureHeader: string | null): Promise<boolean> {
  if (!signatureHeader) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.paystackWebhookSecret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );

  const signatureBuffer = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const computedHex = Array.from(new Uint8Array(signatureBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return timingSafeEqual(computedHex, signatureHeader);
}

/** Constant-time string comparison — avoids leaking signature-match timing information. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
