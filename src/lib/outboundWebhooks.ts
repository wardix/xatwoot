/**
 * VS-WEBHOOK-002: Outbound Event Webhook Dispatcher
 *
 * Dispatches event payloads to subscribed HTTP endpoints asynchronously.
 * Calculates HMAC SHA-256 signature when secret_token is set.
 */

import { getSubscriptionsForEvent, WebhookSubscription } from "@/db/queries/outboundWebhookQueries.ts";

export interface OutboundEventPayload {
  event: string;
  account_id: number;
  timestamp: string;
  data: Record<string, unknown>;
}

export function generateHMACSignature(payload: string, secret: string): string {
  const hasher = new Bun.CryptoHasher("sha256", secret);
  hasher.update(payload);
  return `sha256=${hasher.digest("hex")}`;
}

export async function sendWebhookRequest(
  subscription: WebhookSubscription,
  eventPayload: OutboundEventPayload
): Promise<{ success: boolean; status?: number; error?: string }> {
  const bodyString = JSON.stringify(eventPayload);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Xatwoot-Outbound-Webhook/1.0",
    "X-Xatwoot-Event": eventPayload.event,
  };

  if (subscription.secret_token) {
    headers["X-Xatwoot-Signature"] = generateHMACSignature(bodyString, subscription.secret_token);
  }

  try {
    const response = await fetch(subscription.url, {
      method: "POST",
      headers,
      body: bodyString,
    });
    return {
      success: response.ok,
      status: response.status,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message ?? "Network error",
    };
  }
}

export async function dispatchOutboundEvent(
  accountId: number,
  event: string,
  data: Record<string, unknown>
): Promise<{ dispatched: number }> {
  const subscriptions = await getSubscriptionsForEvent(accountId, event);
  if (subscriptions.length === 0) return { dispatched: 0 };

  const eventPayload: OutboundEventPayload = {
    event,
    account_id: accountId,
    timestamp: new Date().toISOString(),
    data,
  };

  // Dispatch asynchronously to avoid blocking main thread
  Promise.allSettled(
    subscriptions.map((sub) => sendWebhookRequest(sub, eventPayload))
  ).catch(console.error);

  return { dispatched: subscriptions.length };
}
