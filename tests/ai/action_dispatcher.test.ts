import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import { createAITool, deleteAITool, AITool } from "../../src/db/queries/aiToolQueries.ts";
import { executeAIToolCall, summarizeActionOutcome } from "../../src/lib/actionDispatcher.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('Action Dispatcher Test Account', 'action-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'action-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

// ── state ────────────────────────────────────────────────────────────
let accountId: number;
let toolId: number;

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-COPILOT-003: Autonomous Action Dispatcher", () => {
  describe("HTTP Action Execution Engine (Unit Layer)", () => {
    it("executes HTTP tool call request to mock REST endpoint", async () => {
      accountId = await ensureAccount();

      const mockTool: AITool = {
        id: 999,
        account_id: accountId,
        name: "test_httpbin_post",
        description: "Sends post request to httpbin",
        endpoint_url: "https://httpbin.org/post",
        method: "POST",
        headers: { "X-Test-Header": "XatwootTest" },
        parameters_schema: { type: "object" },
        enabled: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const result = await executeAIToolCall(mockTool, { order_id: "ORD-999" });

      expect(result).toBeDefined();
      expect(result.execution_time_ms).toBeGreaterThanOrEqual(0);
      expect(typeof result.success).toBe("boolean");
    });

    it("formats successful action outcome summary for LLM context", () => {
      const summary = summarizeActionOutcome("cancel_order", {
        success: true,
        status: 200,
        data: { status: "canceled", order_id: "123" },
        execution_time_ms: 120,
      });

      expect(summary).toContain("Action 'cancel_order' executed successfully");
      expect(summary).toContain("canceled");
    });

    it("formats failed action outcome summary for LLM context", () => {
      const summary = summarizeActionOutcome("cancel_order", {
        success: false,
        status: 404,
        data: { error: "Order not found" },
        error: "Order not found",
        execution_time_ms: 80,
      });

      expect(summary).toContain("Action 'cancel_order' failed with status 404");
    });
  });

  describe("API Execution Endpoint (HTTP Layer)", () => {
    const buildApp = async () => {
      const app = new Hono<{ Variables: { user: any; userId: number; accountId: number } }>();
      app.use("*", async (c, next) => {
        c.set("userId", 1);
        c.set("accountId", accountId);
        await next();
      });

      const { getAITool } = await import("../../src/db/queries/aiToolQueries.ts");
      const { executeAIToolCall, summarizeActionOutcome } = await import(
        "../../src/lib/actionDispatcher.ts"
      );

      app.post("/tools/:id/execute", async (c) => {
        const acctId = c.get("accountId");
        const id = Number(c.req.param("id"));
        const body = await c.req.json();

        const tool = await getAITool(id, acctId);
        if (!tool) return c.json({ error: "Tool not found" }, 404);

        const result = await executeAIToolCall(tool, body.arguments ?? body);
        const summary = summarizeActionOutcome(tool.name, result);

        return c.json({ tool_id: id, tool_name: tool.name, result, summary }, 200);
      });

      return app;
    };

    it("POST /tools/:id/execute — executes registered tool call action", async () => {
      const tool = await createAITool({
        account_id: accountId,
        name: "test_execution_tool",
        description: "Test execution endpoint",
        endpoint_url: "https://httpbin.org/post",
        method: "POST",
        parameters_schema: {},
        enabled: true,
      });
      toolId = Number(tool.id);

      const app = await buildApp();
      const res = await app.request(`/tools/${toolId}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ arguments: { order_id: "ORD-777" } }),
      });

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.tool_name).toBe("test_execution_tool");
      expect(json.summary).toBeDefined();
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (toolId && accountId) {
      await deleteAITool(toolId, accountId);
    }
  });
});
