import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import {
  createWebhookSubscription,
  getWebhookSubscription,
  listWebhookSubscriptions,
  updateWebhookSubscription,
  deleteWebhookSubscription,
  getSubscriptionsForEvent,
} from "../../src/db/queries/outboundWebhookQueries.ts";
import { generateHMACSignature, dispatchOutboundEvent } from "../../src/lib/outboundWebhooks.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('Outbound Webhook Test Account', 'outbound-webhook-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'outbound-webhook-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

// ── state ────────────────────────────────────────────────────────────
let accountId: number;
let subscriptionId: number;

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-WEBHOOK-002: Outbound Event Subscriptions (Webhooks)", () => {
  describe("Database Schema Check", () => {
    it("webhook_subscriptions table exists with required fields", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'webhook_subscriptions'`
      );
      const cols = r.map((c: any) => c.column_name);
      expect(cols).toContain("account_id");
      expect(cols).toContain("url");
      expect(cols).toContain("subscriptions");
      expect(cols).toContain("secret_token");
      expect(cols).toContain("enabled");
    });
  });

  describe("Outbound Webhook Queries (DB Layer)", () => {
    it("creates an outbound webhook subscription", async () => {
      accountId = await ensureAccount();

      const sub = await createWebhookSubscription({
        account_id: accountId,
        url: "https://example.com/webhooks/listener",
        subscriptions: ["message.created", "conversation.resolved"],
        secret_token: "secret_12345",
        enabled: true,
      });

      expect(sub).toBeDefined();
      expect(sub.url).toBe("https://example.com/webhooks/listener");
      expect(sub.subscriptions).toContain("message.created");
      expect(sub.secret_token).toBe("secret_12345");
      subscriptionId = Number(sub.id);
    });

    it("gets subscription by ID", async () => {
      const sub = await getWebhookSubscription(subscriptionId, accountId);
      expect(sub).not.toBeNull();
      expect(Number(sub?.id)).toBe(subscriptionId);
    });

    it("lists subscriptions for account", async () => {
      const subs = await listWebhookSubscriptions(accountId);
      expect(Array.isArray(subs)).toBe(true);
      expect(subs.length).toBeGreaterThan(0);
    });

    it("gets subscriptions for specific event", async () => {
      const subsMsg = await getSubscriptionsForEvent(accountId, "message.created");
      expect(subsMsg.length).toBeGreaterThan(0);

      const subsUnsub = await getSubscriptionsForEvent(accountId, "nonexistent.event");
      expect(subsUnsub.length).toBe(0);
    });

    it("updates subscription", async () => {
      const updated = await updateWebhookSubscription(subscriptionId, accountId, {
        enabled: false,
      });
      expect(updated?.enabled).toBe(false);

      // Re-enable
      await updateWebhookSubscription(subscriptionId, accountId, { enabled: true });
    });
  });

  describe("HMAC Signature Generation & Event Dispatcher", () => {
    it("generates correct HMAC SHA-256 signature", () => {
      const payload = JSON.stringify({ event: "message.created", test: true });
      const secret = "my_secret_token";
      const sig = generateHMACSignature(payload, secret);
      expect(sig).toMatch(/^sha256=[a-f0-9]{64}$/);
    });

    it("dispatches outbound event to matching subscribers", async () => {
      const res = await dispatchOutboundEvent(accountId, "message.created", {
        message_id: 100,
        content: "Hello Outbound Webhook",
      });
      expect(res.dispatched).toBeGreaterThan(0);
    });
  });

  describe("API Routes (HTTP Layer)", () => {
    const buildApp = async () => {
      const app = new Hono<{ Variables: { user: any; userId: number; accountId: number } }>();
      app.use("*", async (c, next) => {
        c.set("userId", 1);
        c.set("accountId", accountId);
        await next();
      });

      const { webhookRoutes } = await import("../../src/routes/api/v1/webhooks.ts");
      app.route("/webhooks", webhookRoutes);
      return app;
    };

    it("GET /webhooks/subscriptions — lists subscriptions", async () => {
      const app = await buildApp();
      const res = await app.request(`/webhooks/subscriptions?account_id=${accountId}`);
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.subscriptions)).toBe(true);
    });

    it("POST /webhooks/subscriptions — creates subscription", async () => {
      const app = await buildApp();
      const res = await app.request("/webhooks/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: accountId,
          url: "https://httpbin.org/post",
          subscriptions: ["contact.created"],
        }),
      });
      expect(res.status).toBe(201);
      const json: any = await res.json();
      expect(json.subscription.url).toBe("https://httpbin.org/post");

      // Cleanup temp sub
      const subId = Number(json.subscription.id);
      await deleteWebhookSubscription(subId, accountId);
    });

    it("PATCH /webhooks/subscriptions/:id — updates subscription", async () => {
      const app = await buildApp();
      const res = await app.request(`/webhooks/subscriptions/${subscriptionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: accountId,
          enabled: false,
        }),
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.subscription.enabled).toBe(false);
    });

    it("DELETE /webhooks/subscriptions/:id — deletes subscription", async () => {
      const app = await buildApp();
      const res = await app.request(`/webhooks/subscriptions/${subscriptionId}?account_id=${accountId}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (subscriptionId && accountId) {
      await deleteWebhookSubscription(subscriptionId, accountId);
    }
  });
});
