import { Hono } from "hono";
import {
  createCampaign,
  listCampaigns,
  getCampaign,
  updateCampaign,
  deleteCampaign,
  addAudiences,
  getAudiences,
  dispatchCampaign,
} from "@/db/queries/campaignQueries.ts";


const campaigns = new Hono();

// List campaigns for account
campaigns.get("/", async (c) => {
  const account_id = Number(c.req.query("account_id"));
  if (!account_id) return c.json({ error: "account_id required" }, 400);
  const data = await listCampaigns(account_id);
  return c.json({ campaigns: data });
});

// Create campaign
campaigns.post("/", async (c) => {
  const body = await c.req.json();
  const { account_id, name, message, channel_type, inbox_id, scheduled_at, created_by } = body;
  if (!account_id || !name || !message) {
    return c.json({ error: "account_id, name, and message are required" }, 400);
  }
  const campaign = await createCampaign({ account_id, name, message, channel_type, inbox_id, scheduled_at, created_by });
  return c.json({ campaign }, 201);
});

// Get single campaign
campaigns.get("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const account_id = Number(c.req.query("account_id"));
  if (!account_id) return c.json({ error: "account_id required" }, 400);
  const campaign = await getCampaign(id, account_id);
  if (!campaign) return c.json({ error: "Campaign not found" }, 404);
  return c.json({ campaign });
});

// Update campaign
campaigns.patch("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.json();
  const { account_id, ...updates } = body;
  if (!account_id) return c.json({ error: "account_id required" }, 400);
  const campaign = await updateCampaign(id, account_id, updates);
  if (!campaign) return c.json({ error: "Campaign not found" }, 404);
  return c.json({ campaign });
});

// Delete campaign
campaigns.delete("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const account_id = Number(c.req.query("account_id"));
  if (!account_id) return c.json({ error: "account_id required" }, 400);
  const deleted = await deleteCampaign(id, account_id);
  if (!deleted) return c.json({ error: "Campaign not found" }, 404);
  return c.json({ success: true });
});

// ── Audience management ──────────────────────────────────────

// Get audiences for campaign
campaigns.get("/:id/audiences", async (c) => {
  const campaign_id = Number(c.req.param("id"));
  const audiences = await getAudiences(campaign_id);
  return c.json({ audiences });
});

// Add contacts to campaign audience
campaigns.post("/:id/audiences", async (c) => {
  const campaign_id = Number(c.req.param("id"));
  const body = await c.req.json();
  const contact_ids: number[] = body.contact_ids ?? [];
  if (!Array.isArray(contact_ids) || contact_ids.length === 0) {
    return c.json({ error: "contact_ids (array) required" }, 400);
  }
  const audiences = await addAudiences(campaign_id, contact_ids);
  return c.json({ audiences }, 201);
});

// ── Dispatch (fire campaign) ─────────────────────────────────

campaigns.post("/:id/dispatch", async (c) => {
  const id = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => ({}));
  const account_id = Number(body.account_id ?? c.req.query("account_id"));
  if (!account_id) return c.json({ error: "account_id required" }, 400);

  const campaign = await getCampaign(id, account_id);
  if (!campaign) return c.json({ error: "Campaign not found" }, 404);
  if (campaign.status === "running") return c.json({ error: "Campaign already running" }, 409);

  // Fire and forget — dispatch runs in background
  dispatchCampaign(id, account_id).catch(console.error);

  return c.json({ message: "Campaign dispatch started", campaign_id: id });
});

export default campaigns;
