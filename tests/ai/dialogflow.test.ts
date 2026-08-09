import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import {
  upsertDialogflowConfig,
  getDialogflowConfig,
  listDialogflowConfigs,
  toggleDialogflowConfig,
  deleteDialogflowConfig,
} from "../../src/db/queries/dialogflowQueries.ts";
import { buildInteractiveMessage } from "../../src/lib/dialogflow.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('Dialogflow Test Account', 'dialogflow-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'dialogflow-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

async function ensureInbox(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO inboxes (account_id, name, channel_type) VALUES ($1, 'Dialogflow Test Inbox', 'web_widget')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM inboxes WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function ensureContact(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO contacts (account_id, name, email) VALUES ($1, 'DF Contact', 'df.contact@example.com')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM contacts WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function ensureConversation(accountId: number, inboxId: number, contactId: number) {
  const rows = await db.unsafe(
    `INSERT INTO conversations (account_id, inbox_id, contact_id, display_id, priority)
     VALUES ($1, $2, $3, floor(random()*999999)::int, 'low') RETURNING id`,
    [accountId, inboxId, contactId]
  );
  return Number(rows[0].id);
}

// ── state ────────────────────────────────────────────────────────────
let accountId: number;
let inboxId: number;
let conversationId: number;

const mockCredentials = {
  type: "service_account",
  project_id: "test-dialogflow-project",
  private_key_id: "key123",
  private_key: "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC...\n-----END PRIVATE KEY-----\n",
  client_email: "dialogflow-sa@test-dialogflow-project.iam.gserviceaccount.com",
};

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-AI-003: Dialogflow Integration & Interactive Chatbots", () => {
  describe("Database Schema & Column Checks", () => {
    it("messages table supports content_type and content_attributes", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'messages'`
      );
      const cols = r.map((c: any) => c.column_name);
      expect(cols).toContain("content_type");
      expect(cols).toContain("content_attributes");
    });

    it("dialogflow_configs table exists with required fields", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'dialogflow_configs'`
      );
      const cols = r.map((c: any) => c.column_name);
      expect(cols).toContain("account_id");
      expect(cols).toContain("inbox_id");
      expect(cols).toContain("project_id");
      expect(cols).toContain("credentials");
      expect(cols).toContain("agent_type");
      expect(cols).toContain("handoff_intent");
    });
  });

  describe("Dialogflow Queries (DB Layer)", () => {
    it("upserts and retrieves Dialogflow config", async () => {
      accountId = await ensureAccount();
      inboxId = await ensureInbox(accountId);

      const config = await upsertDialogflowConfig({
        account_id: accountId,
        inbox_id: inboxId,
        project_id: "test-dialogflow-project",
        credentials: mockCredentials,
        agent_type: "es",
        handoff_intent: "handoff",
        enabled: true,
      });

      expect(config).toBeDefined();
      expect(config.project_id).toBe("test-dialogflow-project");
      expect(config.enabled).toBe(true);

      const retrieved = await getDialogflowConfig(accountId, inboxId);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.project_id).toBe("test-dialogflow-project");
    });

    it("lists configs for account", async () => {
      const configs = await listDialogflowConfigs(accountId);
      expect(Array.isArray(configs)).toBe(true);
      expect(configs.length).toBeGreaterThan(0);
    });

    it("toggles enabled status", async () => {
      const updated = await toggleDialogflowConfig(accountId, inboxId, false);
      expect(updated?.enabled).toBe(false);
      await toggleDialogflowConfig(accountId, inboxId, true);
    });
  });

  describe("Interactive Message Payload Builder", () => {
    it("builds plain text message payload", () => {
      const msg = buildInteractiveMessage({ text: "Hello there!" });
      expect(msg.content_type).toBe("text");
      expect(msg.body).toBe("Hello there!");
    });

    it("builds quick replies / buttons message payload", () => {
      const msg = buildInteractiveMessage({
        buttons: [{ title: "Option 1", payload: "opt_1" }],
      });
      expect(msg.content_type).toBe("buttons");
      expect((msg.content_attributes as any).items.length).toBe(1);
    });

    it("builds card message payload", () => {
      const msg = buildInteractiveMessage({
        card: { title: "Card Title", subtitle: "Sub" },
      });
      expect(msg.content_type).toBe("cards");
      expect(msg.body).toBe("Card Title");
    });
  });

  describe("API Routes (HTTP Layer)", () => {
    const buildApp = async () => {
      const app = new Hono<{ Variables: { user: any; userId: number; accountId: number } }>();
      app.use("*", async (c, next) => {
        c.set("userId", 1);
        c.set("accountId", accountId);
        c.set("user", { id: 1, account_id: accountId, role: "admin" });
        await next();
      });

      const {
        listDialogflowConfigs,
        upsertDialogflowConfig,
        toggleDialogflowConfig,
        deleteDialogflowConfig,
      } = await import("../../src/db/queries/dialogflowQueries.ts");

      app.get("/conversations/dialogflow/configs", async (c) => {
        const acctId = c.get("accountId");
        const configs = await listDialogflowConfigs(acctId);
        return c.json({ configs });
      });

      app.post("/conversations/dialogflow/configs", async (c) => {
        const acctId = c.get("accountId");
        const body = await c.req.json();
        const cfg = await upsertDialogflowConfig({
          account_id: acctId,
          inbox_id: Number(body.inbox_id),
          project_id: body.credentials.project_id,
          credentials: body.credentials,
          agent_type: body.agent_type ?? "es",
          handoff_intent: body.handoff_intent ?? "handoff",
        });
        return c.json({ config: cfg }, 201);
      });

      app.patch("/conversations/dialogflow/configs/:inbox_id/toggle", async (c) => {
        const acctId = c.get("accountId");
        const inbId = Number(c.req.param("inbox_id"));
        const body = await c.req.json();
        const cfg = await toggleDialogflowConfig(acctId, inbId, Boolean(body.enabled));
        return c.json({ config: cfg });
      });

      app.delete("/conversations/dialogflow/configs/:inbox_id", async (c) => {
        const acctId = c.get("accountId");
        const inbId = Number(c.req.param("inbox_id"));
        const deleted = await deleteDialogflowConfig(acctId, inbId);
        return c.json({ success: deleted });
      });

      return app;
    };

    it("GET /conversations/dialogflow/configs — lists configs", async () => {
      const app = await buildApp();
      const res = await app.request("/conversations/dialogflow/configs");
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.configs)).toBe(true);
    });

    it("POST /conversations/dialogflow/configs — upserts config", async () => {
      const app = await buildApp();
      const res = await app.request("/conversations/dialogflow/configs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inbox_id: inboxId,
          credentials: mockCredentials,
          agent_type: "es",
          handoff_intent: "human.handoff",
        }),
      });
      expect(res.status).toBe(201);
      const json: any = await res.json();
      expect(json.config.handoff_intent).toBe("human.handoff");
    });

    it("PATCH /conversations/dialogflow/configs/:inbox_id/toggle — toggles config", async () => {
      const app = await buildApp();
      const res = await app.request(`/conversations/dialogflow/configs/${inboxId}/toggle`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.config.enabled).toBe(false);
    });

    it("DELETE /conversations/dialogflow/configs/:inbox_id — deletes config", async () => {
      const app = await buildApp();
      const res = await app.request(`/conversations/dialogflow/configs/${inboxId}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (inboxId && accountId) {
      await deleteDialogflowConfig(accountId, inboxId);
    }
  });
});
