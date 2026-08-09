import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import {
  getConversationVolumeTrends,
  getAgentPerformanceMetrics,
  getBusyHoursHeatmap,
} from "../../src/db/queries/analyticsQueries.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('Visual Analytics Test Account', 'analytics-vis-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'analytics-vis-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

async function ensureInbox(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO inboxes (account_id, name, channel_type) VALUES ($1, 'Analytics Inbox', 'web_widget')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM inboxes WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function ensureContact(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO contacts (account_id, name, email) VALUES ($1, 'Analytics Contact', 'analytics.contact@example.com')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM contacts WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function seedConversations(accountId: number, inboxId: number, contactId: number) {
  await db.unsafe(
    `INSERT INTO conversations (account_id, inbox_id, contact_id, display_id, priority, status, created_at)
     VALUES
       ($1, $2, $3, floor(random()*999999)::int, 'low', 'open', NOW() - INTERVAL '2 days'),
       ($1, $2, $3, floor(random()*999999)::int, 'high', 'resolved', NOW() - INTERVAL '1 day'),
       ($1, $2, $3, floor(random()*999999)::int, 'medium', 'open', NOW())`,
    [accountId, inboxId, contactId]
  );
}

// ── state ────────────────────────────────────────────────────────────
let accountId: number;

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-ANALYTICS-003: Advanced Visual Analytics Dashboards", () => {
  describe("DB Aggregation Queries", () => {
    it("fetches conversation volume trends", async () => {
      accountId = await ensureAccount();
      const inboxId = await ensureInbox(accountId);
      const contactId = await ensureContact(accountId);
      await seedConversations(accountId, inboxId, contactId);

      const trends = await getConversationVolumeTrends(accountId);
      expect(Array.isArray(trends)).toBe(true);
      expect(trends.length).toBeGreaterThan(0);
      expect(trends[0].total).toBeDefined();
    });

    it("fetches agent performance metrics", async () => {
      const agents = await getAgentPerformanceMetrics(accountId);
      expect(Array.isArray(agents)).toBe(true);
    });

    it("fetches busy hours heatmap data", async () => {
      const heatmap = await getBusyHoursHeatmap(accountId);
      expect(Array.isArray(heatmap)).toBe(true);
      expect(heatmap.length).toBeGreaterThan(0);
      expect(heatmap[0].day_of_week).toBeDefined();
      expect(heatmap[0].hour_of_day).toBeDefined();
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
        getConversationVolumeTrends,
        getAgentPerformanceMetrics,
        getBusyHoursHeatmap,
      } = await import("../../src/db/queries/analyticsQueries.ts");

      app.get("/analytics/trends", async (c) => {
        const acctId = c.get("accountId");
        const trends = await getConversationVolumeTrends(acctId);
        return c.json({ trends });
      });

      app.get("/analytics/agents", async (c) => {
        const acctId = c.get("accountId");
        const agents = await getAgentPerformanceMetrics(acctId);
        return c.json({ agents });
      });

      app.get("/analytics/busy-hours", async (c) => {
        const acctId = c.get("accountId");
        const heatmap = await getBusyHoursHeatmap(acctId);
        return c.json({ heatmap });
      });

      return app;
    };

    it("GET /analytics/trends — returns volume trends", async () => {
      const app = await buildApp();
      const res = await app.request("/analytics/trends");
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.trends)).toBe(true);
    });

    it("GET /analytics/agents — returns agent performance", async () => {
      const app = await buildApp();
      const res = await app.request("/analytics/agents");
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.agents)).toBe(true);
    });

    it("GET /analytics/busy-hours — returns busy hours heatmap", async () => {
      const app = await buildApp();
      const res = await app.request("/analytics/busy-hours");
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.heatmap)).toBe(true);
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (accountId) {
      await db.unsafe(`DELETE FROM conversations WHERE account_id = $1`, [accountId]);
    }
  });
});
