import { db } from "../client.ts";

export type CampaignStatus = "draft" | "scheduled" | "running" | "completed" | "paused";
export type ChannelType = "web_widget" | "whatsapp" | "email";
export type AudienceStatus = "pending" | "sent" | "delivered" | "read" | "failed";

export interface Campaign {
  id: number;
  account_id: number;
  name: string;
  message: string;
  channel_type: ChannelType;
  inbox_id: number | null;
  status: CampaignStatus;
  scheduled_at: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

export interface CampaignAudience {
  id: number;
  campaign_id: number;
  contact_id: number;
  status: AudienceStatus;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  created_at: string;
}

// ── Campaign CRUD ──────────────────────────────────────────────

export async function createCampaign(data: {
  account_id: number;
  name: string;
  message: string;
  channel_type?: ChannelType;
  inbox_id?: number;
  scheduled_at?: string;
  created_by?: number;
}): Promise<Campaign> {
  const result = await db.unsafe(
    `INSERT INTO campaigns
       (account_id, name, message, channel_type, inbox_id, scheduled_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      data.account_id,
      data.name,
      data.message,
      data.channel_type ?? "web_widget",
      data.inbox_id ?? null,
      data.scheduled_at ?? null,
      data.created_by ?? null,
    ]
  );
  return result[0] as Campaign;
}

export async function listCampaigns(account_id: number): Promise<Campaign[]> {
  const result = await db.unsafe(
    `SELECT * FROM campaigns WHERE account_id = $1 ORDER BY created_at DESC`,
    [account_id]
  );
  return result as Campaign[];
}

export async function getCampaign(id: number, account_id: number): Promise<Campaign | null> {
  const result = await db.unsafe(
    `SELECT * FROM campaigns WHERE id = $1 AND account_id = $2`,
    [id, account_id]
  );
  return (result[0] as Campaign) ?? null;
}

export async function updateCampaign(
  id: number,
  account_id: number,
  updates: Partial<Pick<Campaign, "name" | "message" | "channel_type" | "inbox_id" | "status" | "scheduled_at">>
): Promise<Campaign | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (updates.name !== undefined) { fields.push(`name = $${idx++}`); values.push(updates.name); }
  if (updates.message !== undefined) { fields.push(`message = $${idx++}`); values.push(updates.message); }
  if (updates.channel_type !== undefined) { fields.push(`channel_type = $${idx++}`); values.push(updates.channel_type); }
  if (updates.inbox_id !== undefined) { fields.push(`inbox_id = $${idx++}`); values.push(updates.inbox_id); }
  if (updates.status !== undefined) { fields.push(`status = $${idx++}`); values.push(updates.status); }
  if (updates.scheduled_at !== undefined) { fields.push(`scheduled_at = $${idx++}`); values.push(updates.scheduled_at); }

  if (fields.length === 0) return getCampaign(id, account_id);

  fields.push(`updated_at = NOW()`);
  values.push(id, account_id);

  const result = await db.unsafe(
    `UPDATE campaigns SET ${fields.join(", ")} WHERE id = $${idx++} AND account_id = $${idx} RETURNING *`,
    values
  );
  return (result[0] as Campaign) ?? null;
}

export async function deleteCampaign(id: number, account_id: number): Promise<boolean> {
  const result = await db.unsafe(
    `DELETE FROM campaigns WHERE id = $1 AND account_id = $2 RETURNING id`,
    [id, account_id]
  );
  return result.length > 0;
}

// ── Campaign Audiences ─────────────────────────────────────────

export async function addAudiences(
  campaign_id: number,
  contact_ids: number[]
): Promise<CampaignAudience[]> {
  if (contact_ids.length === 0) return [];
  const placeholders = contact_ids.map((_, i) => `($1, $${i + 2})`).join(", ");
  const result = await db.unsafe(
    `INSERT INTO campaign_audiences (campaign_id, contact_id)
     VALUES ${placeholders}
     ON CONFLICT (campaign_id, contact_id) DO NOTHING
     RETURNING *`,
    [campaign_id, ...contact_ids]
  );
  return result as CampaignAudience[];
}

export async function getAudiences(campaign_id: number): Promise<CampaignAudience[]> {
  const result = await db.unsafe(
    `SELECT ca.*, c.name AS contact_name, c.email AS contact_email
     FROM campaign_audiences ca
     JOIN contacts c ON ca.contact_id = c.id
     WHERE ca.campaign_id = $1
     ORDER BY ca.created_at ASC`,
    [campaign_id]
  );
  return result as CampaignAudience[];
}

export async function updateAudienceStatus(
  id: number,
  status: AudienceStatus
): Promise<CampaignAudience | null> {
  const tsField =
    status === "sent" ? ", sent_at = NOW()" :
    status === "delivered" ? ", delivered_at = NOW()" :
    status === "read" ? ", read_at = NOW()" : "";
  const result = await db.unsafe(
    `UPDATE campaign_audiences SET status = $1${tsField} WHERE id = $2 RETURNING *`,
    [status, id]
  );
  return (result[0] as CampaignAudience) ?? null;
}

// ── Background worker: dispatch campaign ───────────────────────

const DISPATCH_INTERVAL_MS = 1000; // 1 msg / sec to avoid rate limits

export async function dispatchCampaign(campaign_id: number, account_id: number): Promise<void> {
  const campaign = await getCampaign(campaign_id, account_id);
  if (!campaign) throw new Error(`Campaign ${campaign_id} not found`);

  // Mark as running
  await updateCampaign(campaign_id, account_id, { status: "running" });

  const audiences = await db.unsafe(
    `SELECT * FROM campaign_audiences WHERE campaign_id = $1 AND status = 'pending'`,
    [campaign_id]
  );

  for (const aud of audiences as CampaignAudience[]) {
    await new Promise((r) => setTimeout(r, DISPATCH_INTERVAL_MS));
    try {
      // Simulate dispatch — in production, integrate with channel-specific sender
      await updateAudienceStatus(aud.id, "sent");
    } catch {
      await updateAudienceStatus(aud.id, "failed");
    }
  }

  await updateCampaign(campaign_id, account_id, { status: "completed" });
}
