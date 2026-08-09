import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";

// ── helpers ─────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email)
     VALUES ('Campaign Test Account', 'campaign-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return rows[0].id as number;
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'campaign-test@example.com' LIMIT 1`);
  if (r.length) return r[0].id as number;
  const fallback = await db.unsafe(`SELECT id FROM accounts LIMIT 1`);
  return fallback[0].id as number;
}

let accountId: number;
let campaignId: number;
let audienceContactId: number;

// ── tests ────────────────────────────────────────────────────────

describe("VS-CAMPAIGN-001: Proactive Outbound Campaigns", () => {
  describe("Database schema", () => {
    it("campaigns table exists", async () => {
      const r = await db.unsafe(
        `SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_name = 'campaigns'
        ) AS exists`
      );
      expect(r[0].exists).toBe(true);
    });

    it("campaign_audiences table exists", async () => {
      const r = await db.unsafe(
        `SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_name = 'campaign_audiences'
        ) AS exists`
      );
      expect(r[0].exists).toBe(true);
    });
  });

  describe("POST /api/v1/campaigns — create campaign", () => {
    it("creates a new draft campaign", async () => {
      accountId = await ensureAccount();

      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request("/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: accountId,
          name: "Test Blast Campaign",
          message: "Hello! This is a test outbound message.",
          channel_type: "web_widget",
        }),
      });

      expect(res.status).toBe(201);
      const json: any = await res.json();
      expect(json.campaign).toBeDefined();
      expect(json.campaign.name).toBe("Test Blast Campaign");
      expect(json.campaign.status).toBe("draft");
      expect(json.campaign.channel_type).toBe("web_widget");
      campaignId = Number(json.campaign.id);
    });

    it("rejects missing required fields", async () => {
      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request("/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: accountId, name: "No message" }),
      });

      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/v1/campaigns — list campaigns", () => {
    it("returns list of campaigns for account", async () => {
      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns?account_id=${accountId}`);
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.campaigns)).toBe(true);
      expect(json.campaigns.length).toBeGreaterThan(0);
    });

    it("returns 400 when account_id is missing", async () => {
      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request("/campaigns");
      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/v1/campaigns/:id — get single campaign", () => {
    it("returns a single campaign", async () => {
      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns/${campaignId}?account_id=${accountId}`);
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Number(json.campaign.id)).toBe(campaignId);
    });

    it("returns 404 for unknown campaign", async () => {
      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns/9999999?account_id=${accountId}`);
      expect(res.status).toBe(404);
    });
  });

  describe("PATCH /api/v1/campaigns/:id — update campaign", () => {
    it("updates campaign name and status", async () => {
      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns/${campaignId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: accountId,
          name: "Updated Campaign Name",
          status: "scheduled",
        }),
      });

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.campaign.name).toBe("Updated Campaign Name");
      expect(json.campaign.status).toBe("scheduled");
    });
  });

  describe("POST /api/v1/campaigns/:id/audiences — add audience", () => {
    it("adds contacts to campaign audience", async () => {
      // Ensure a contact exists
      const contactRows = await db.unsafe(
        `INSERT INTO contacts (account_id, name, email)
         VALUES ($1, 'Campaign Tester', 'campaign.tester@example.com')
         ON CONFLICT DO NOTHING RETURNING id`,
        [accountId]
      );
      if (contactRows.length) {
        audienceContactId = contactRows[0].id as number;
      } else {
        const cr = await db.unsafe(`SELECT id FROM contacts WHERE account_id = $1 LIMIT 1`, [accountId]);
        audienceContactId = cr[0].id as number;
      }

      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns/${campaignId}/audiences`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact_ids: [audienceContactId] }),
      });

      expect(res.status).toBe(201);
      const json: any = await res.json();
      expect(Array.isArray(json.audiences)).toBe(true);
    });
  });

  describe("GET /api/v1/campaigns/:id/audiences — get audiences", () => {
    it("returns campaign audiences with contact details", async () => {
      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns/${campaignId}/audiences`);
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.audiences)).toBe(true);
      expect(json.audiences.length).toBeGreaterThan(0);
      expect(json.audiences[0].status).toBe("pending");
    });
  });

  describe("POST /api/v1/campaigns/:id/dispatch — dispatch campaign", () => {
    it("starts campaign dispatch and marks it running", async () => {
      // Reset to draft so dispatch can proceed
      await db.unsafe(
        `UPDATE campaigns SET status = 'draft' WHERE id = $1`,
        [campaignId]
      );
      // Reset audience to pending
      await db.unsafe(
        `UPDATE campaign_audiences SET status = 'pending' WHERE campaign_id = $1`,
        [campaignId]
      );

      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns/${campaignId}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: accountId }),
      });

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.message).toContain("dispatch started");
      expect(json.campaign_id).toEqual(campaignId);
    });

    it("rejects dispatch if campaign is already running", async () => {
      // Force status to running
      await db.unsafe(
        `UPDATE campaigns SET status = 'running' WHERE id = $1`,
        [campaignId]
      );

      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns/${campaignId}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: accountId }),
      });

      expect(res.status).toBe(409);
    });
  });

  describe("DELETE /api/v1/campaigns/:id — delete campaign", () => {
    it("deletes a campaign", async () => {
      // Create a new campaign to delete
      const { createCampaign } = await import("../../src/db/queries/campaignQueries.ts");
      const campaign = await createCampaign({
        account_id: accountId,
        name: "To Be Deleted",
        message: "Delete me",
      });

      const campaigns = await import("../../src/routes/api/v1/campaigns.ts");
      const app = new Hono();
      app.route("/campaigns", campaigns.default);

      const res = await app.request(`/campaigns/${campaign.id}?account_id=${accountId}`, {
        method: "DELETE",
      });

      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
    });
  });

  // ── cleanup ──────────────────────────────────────────────────
  afterAll(async () => {
    if (campaignId) {
      await db.unsafe(`DELETE FROM campaign_audiences WHERE campaign_id = $1`, [campaignId]);
      await db.unsafe(`DELETE FROM campaigns WHERE id = $1`, [campaignId]);
    }
  });
});
