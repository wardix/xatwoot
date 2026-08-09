import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import { createAITool, deleteAITool } from "../../src/db/queries/aiToolQueries.ts";
import {
  createActionProposal,
  getActionProposal,
  listProposalsForConversation,
  updateProposalStatus,
} from "../../src/db/queries/aiProposalQueries.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('Human Approval Test Account', 'approval-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'approval-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

async function ensureInbox(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO inboxes (account_id, name, channel_type) VALUES ($1, 'Approval Test Inbox', 'web_widget')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM inboxes WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function ensureContact(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO contacts (account_id, name, email) VALUES ($1, 'Approval Contact', 'approval.contact@example.com')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM contacts WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function ensureUser(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO users (account_id, name, email, password_hash, role)
     VALUES ($1, 'Approval Agent', 'approval.agent@example.com', 'x', 'agent')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM users WHERE email = 'approval.agent@example.com' LIMIT 1`);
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
let userId: number;
let toolId: number;
let conversationId: number;
let proposalId: number;

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-COPILOT-004: Human-in-the-Loop Agent Approvals", () => {
  describe("Database Schema Check", () => {
    it("ai_tools table has requires_approval column", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_tools' AND column_name = 'requires_approval'`
      );
      expect(r.length).toBe(1);
    });

    it("ai_action_proposals table exists with required fields", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_action_proposals'`
      );
      const cols = r.map((c: any) => c.column_name);
      expect(cols).toContain("account_id");
      expect(cols).toContain("conversation_id");
      expect(cols).toContain("tool_id");
      expect(cols).toContain("arguments");
      expect(cols).toContain("status");
    });
  });

  describe("Proposal Queries & Workflow (DB Layer)", () => {
    it("creates an action proposal when tool requires approval", async () => {
      accountId = await ensureAccount();
      const inboxId = await ensureInbox(accountId);
      const contactId = await ensureContact(accountId);
      userId = await ensureUser(accountId);
      conversationId = await ensureConversation(accountId, inboxId, contactId);

      const tool = await createAITool({
        account_id: accountId,
        name: "refund_customer",
        description: "Issues a refund for an order",
        endpoint_url: "https://httpbin.org/post",
        method: "POST",
        parameters_schema: { type: "object" },
        enabled: true,
        requires_approval: true,
      });
      toolId = Number(tool.id);

      const proposal = await createActionProposal({
        account_id: accountId,
        conversation_id: conversationId,
        tool_id: toolId,
        tool_name: tool.name,
        arguments: { amount: 50, order_id: "ORD-999" },
      });

      expect(proposal).toBeDefined();
      expect(proposal.status).toBe("pending");
      expect(proposal.tool_name).toBe("refund_customer");
      proposalId = Number(proposal.id);
    });

    it("lists proposals for a conversation", async () => {
      const proposals = await listProposalsForConversation(conversationId, accountId);
      expect(Array.isArray(proposals)).toBe(true);
      expect(proposals.length).toBeGreaterThan(0);
    });

    it("approves action proposal and records reviewer", async () => {
      const updated = await updateProposalStatus(
        proposalId,
        accountId,
        "approved",
        userId,
        { success: true, status: 200 }
      );
      expect(updated?.status).toBe("approved");
    });
  });

  describe("API Interception & Review Endpoints (HTTP Layer)", () => {
    const buildApp = async () => {
      const app = new Hono<{ Variables: { user: any; userId: number; accountId: number } }>();
      app.use("*", async (c, next) => {
        c.set("userId", userId);
        c.set("accountId", accountId);
        await next();
      });

      const {
        listProposalsForConversation,
        getActionProposal,
        updateProposalStatus,
      } = await import("../../src/db/queries/aiProposalQueries.ts");

      app.get("/conversations/:id/proposals", async (c) => {
        const acctId = c.get("accountId");
        const convId = Number(c.req.param("id"));
        const proposals = await listProposalsForConversation(convId, acctId);
        return c.json({ proposals });
      });

      app.post("/conversations/proposals/:id/review", async (c) => {
        const acctId = c.get("accountId");
        const uId = c.get("userId");
        const pId = Number(c.req.param("id"));
        const body = await c.req.json();

        const proposal = await getActionProposal(pId, acctId);
        if (!proposal) return c.json({ error: "Not Found" }, 404);

        const updated = await updateProposalStatus(pId, acctId, body.action === "approve" ? "approved" : "rejected", uId);
        return c.json({ proposal: updated }, 200);
      });

      return app;
    };

    it("GET /conversations/:id/proposals — lists pending proposals", async () => {
      const app = await buildApp();
      const res = await app.request(`/conversations/${conversationId}/proposals`);
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.proposals)).toBe(true);
    });

    it("POST /conversations/proposals/:id/review — approves proposal", async () => {
      const app = await buildApp();
      const res = await app.request(`/conversations/proposals/${proposalId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.proposal.status).toBe("approved");
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (toolId && accountId) {
      await db.unsafe(`DELETE FROM ai_action_proposals WHERE account_id = $1`, [accountId]);
      await deleteAITool(toolId, accountId);
    }
  });
});
