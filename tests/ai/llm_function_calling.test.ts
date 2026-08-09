import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import { createAITool, deleteAITool } from "../../src/db/queries/aiToolQueries.ts";
import { evaluateLLMFunctionCall } from "../../src/lib/llmFunctionCalling.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('Function Calling Test Account', 'fncall-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'fncall-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

async function ensureInbox(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO inboxes (account_id, name, channel_type) VALUES ($1, 'FnCall Test Inbox', 'web_widget')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM inboxes WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function ensureContact(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO contacts (account_id, name, email) VALUES ($1, 'FnCall Contact', 'fncall.contact@example.com')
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

async function insertTestMessage(conversationId: number, accountId: number, body: string) {
  const rows = await db.unsafe(
    `INSERT INTO messages (conversation_id, account_id, sender_type, sender_id, body)
     VALUES ($1, $2, 'contact', 1, $3) RETURNING id`,
    [conversationId, accountId, body]
  );
  return Number(rows[0].id);
}

// ── state ────────────────────────────────────────────────────────────
let accountId: number;
let toolId: number;
let conversationId: number;

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-COPILOT-002: LLM Function Calling Engine", () => {
  describe("Evaluation Engine (Unit Layer)", () => {
    it("evaluates plain text response when no tools match", async () => {
      accountId = await ensureAccount();
      const decision = await evaluateLLMFunctionCall(accountId, "Hello, what are your business hours?");
      expect(decision.type).toBe("text_response");
      expect(decision.text).toBe("Hello, what are your business hours?");
    });

    it("intercepts tool call request when user message matches registered tool capability", async () => {
      const tool = await createAITool({
        account_id: accountId,
        name: "cancel_order",
        description: "Cancels an active customer order using order_id",
        endpoint_url: "https://api.example.com/v1/orders/cancel",
        method: "POST",
        parameters_schema: {
          type: "object",
          properties: { order_id: { type: "string" } },
        },
        enabled: true,
      });
      toolId = Number(tool.id);

      const decision = await evaluateLLMFunctionCall(
        accountId,
        "Please cancel my order #ORD-12345"
      );

      expect(decision.type).toBe("tool_call");
      expect(decision.tool_call).toBeDefined();
      expect(decision.tool_call?.tool_name).toBe("cancel_order");
      expect(decision.tool_call?.arguments.order_id).toBe("ORD-12345");
    });
  });

  describe("API Interception Route (HTTP Layer)", () => {
    const buildApp = async () => {
      const app = new Hono<{ Variables: { user: any; userId: number; accountId: number } }>();
      app.use("*", async (c, next) => {
        c.set("userId", 1);
        c.set("accountId", accountId);
        await next();
      });

      const { evaluateLLMFunctionCall } = await import("../../src/lib/llmFunctionCalling.ts");
      const { searchRAGKnowledgeBase } = await import("../../src/db/queries/ragQueries.ts");

      app.post("/conversations/:id/auto-reply", async (c) => {
        const acctId = c.get("accountId");
        const convId = Number(c.req.param("id"));
        const body = await c.req.json();
        const userMsg = body.message ?? "cancel order #ORD-999";

        const decision = await evaluateLLMFunctionCall(acctId, userMsg);
        if (decision.type === "tool_call" && decision.tool_call) {
          return c.json(
            {
              id: 999,
              conversation_id: convId,
              type: "tool_call",
              tool_call: decision.tool_call,
              tool: decision.tool,
            },
            201
          );
        }

        const rag = await searchRAGKnowledgeBase(acctId, userMsg);
        return c.json({ id: 999, conversation_id: convId, type: "text_response", rag_sources: [] }, 201);
      });

      return app;
    };

    it("POST /conversations/:id/auto-reply — returns intercepted tool call decision", async () => {
      const inboxId = await ensureInbox(accountId);
      const contactId = await ensureContact(accountId);
      conversationId = await ensureConversation(accountId, inboxId, contactId);
      await insertTestMessage(conversationId, accountId, "Please cancel order #ORD-8888");

      const app = await buildApp();
      const res = await app.request(`/conversations/${conversationId}/auto-reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Please cancel my order #ORD-8888" }),
      });

      expect(res.status).toBe(201);
      const json: any = await res.json();
      expect(json.type).toBe("tool_call");
      expect(json.tool_call.tool_name).toBe("cancel_order");
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (toolId && accountId) {
      await deleteAITool(toolId, accountId);
    }
  });
});
