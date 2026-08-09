import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import {
  createAITool,
  getAITool,
  getAIToolByName,
  listAITools,
  updateAITool,
  deleteAITool,
} from "../../src/db/queries/aiToolQueries.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('AI Tool Registry Test Account', 'aitool-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'aitool-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

// ── state ────────────────────────────────────────────────────────────
let accountId: number;
let toolId: number;

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-COPILOT-001: AI Tool Registry (Capabilities Database)", () => {
  describe("Database Schema Check", () => {
    it("ai_tools table exists with required fields", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_tools'`
      );
      const cols = r.map((c: any) => c.column_name);
      expect(cols).toContain("account_id");
      expect(cols).toContain("name");
      expect(cols).toContain("description");
      expect(cols).toContain("endpoint_url");
      expect(cols).toContain("method");
      expect(cols).toContain("parameters_schema");
      expect(cols).toContain("enabled");
    });
  });

  describe("AI Tool Queries (DB Layer)", () => {
    it("registers a new AI tool", async () => {
      accountId = await ensureAccount();

      const tool = await createAITool({
        account_id: accountId,
        name: "cancel_order_test",
        description: "Cancels an order given an order_id",
        endpoint_url: "https://api.example.com/v1/orders/cancel",
        method: "POST",
        headers: { Authorization: "Bearer test_token" },
        parameters_schema: {
          type: "object",
          properties: { order_id: { type: "string" } },
          required: ["order_id"],
        },
        enabled: true,
      });

      expect(tool).toBeDefined();
      expect(tool.name).toBe("cancel_order_test");
      expect(tool.method).toBe("POST");
      expect(tool.enabled).toBe(true);
      toolId = Number(tool.id);
    });

    it("fetches AI tool by ID", async () => {
      const tool = await getAITool(toolId, accountId);
      expect(tool).not.toBeNull();
      expect(Number(tool?.id)).toBe(toolId);
    });

    it("fetches active AI tool by name (multi-tenant scoped)", async () => {
      const tool = await getAIToolByName("cancel_order_test", accountId);
      expect(tool).not.toBeNull();
      expect(tool?.name).toBe("cancel_order_test");
    });

    it("lists all AI tools for account", async () => {
      const tools = await listAITools(accountId);
      expect(Array.isArray(tools)).toBe(true);
      expect(tools.length).toBeGreaterThan(0);
    });

    it("updates AI tool definition and toggles status", async () => {
      const updated = await updateAITool(toolId, accountId, {
        description: "Updated description for test",
        enabled: false,
      });
      expect(updated?.description).toBe("Updated description for test");
      expect(updated?.enabled).toBe(false);

      // Re-enable
      await updateAITool(toolId, accountId, { enabled: true });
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

      const {
        listAITools,
        createAITool,
        getAITool,
        updateAITool,
        deleteAITool,
      } = await import("../../src/db/queries/aiToolQueries.ts");

      app.get("/tools", async (c) => {
        const acctId = c.get("accountId");
        const tools = await listAITools(acctId);
        return c.json({ tools });
      });

      app.post("/tools", async (c) => {
        const acctId = c.get("accountId");
        const body = await c.req.json();
        const tool = await createAITool({
          account_id: acctId,
          name: body.name,
          description: body.description,
          endpoint_url: body.endpoint_url,
          method: body.method,
          parameters_schema: body.parameters_schema ?? {},
        });
        return c.json({ tool }, 201);
      });

      app.get("/tools/:id", async (c) => {
        const acctId = c.get("accountId");
        const id = Number(c.req.param("id"));
        const tool = await getAITool(id, acctId);
        return tool ? c.json({ tool }) : c.json({ error: "Not Found" }, 404);
      });

      app.patch("/tools/:id", async (c) => {
        const acctId = c.get("accountId");
        const id = Number(c.req.param("id"));
        const body = await c.req.json();
        const tool = await updateAITool(id, acctId, body);
        return tool ? c.json({ tool }) : c.json({ error: "Not Found" }, 404);
      });

      app.delete("/tools/:id", async (c) => {
        const acctId = c.get("accountId");
        const id = Number(c.req.param("id"));
        const deleted = await deleteAITool(id, acctId);
        return deleted ? c.json({ success: true }) : c.json({ error: "Not Found" }, 404);
      });

      return app;
    };

    it("GET /tools — lists AI tools", async () => {
      const app = await buildApp();
      const res = await app.request("/tools");
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.tools)).toBe(true);
    });

    it("POST /tools — registers new tool", async () => {
      const app = await buildApp();
      const res = await app.request("/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "check_status_test",
          description: "Check order status",
          endpoint_url: "https://api.example.com/v1/orders/status",
          method: "GET",
          parameters_schema: { type: "object" },
        }),
      });
      expect(res.status).toBe(201);
      const json: any = await res.json();
      expect(json.tool.name).toBe("check_status_test");

      // Cleanup
      const id = Number(json.tool.id);
      await deleteAITool(id, accountId);
    });

    it("PATCH /tools/:id — updates tool", async () => {
      const app = await buildApp();
      const res = await app.request(`/tools/${toolId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.tool.enabled).toBe(false);
    });

    it("DELETE /tools/:id — deletes tool", async () => {
      const app = await buildApp();
      const res = await app.request(`/tools/${toolId}`, {
        method: "DELETE",
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (toolId && accountId) {
      await deleteAITool(toolId, accountId);
    }
  });
});
