import db from "../client.ts";

export interface WebhookSubscription {
  id: number;
  account_id: number;
  url: string;
  subscriptions: string[];
  secret_token: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

function toPgArray(arr: string[]): string {
  return `{${arr.map((s) => `"${s.replace(/"/g, '\\"')}"`).join(",")}}`;
}

export async function createWebhookSubscription(data: {
  account_id: number;
  url: string;
  subscriptions: string[];
  secret_token?: string;
  enabled?: boolean;
}): Promise<WebhookSubscription> {
  const rows = await db.unsafe(
    `INSERT INTO webhook_subscriptions (account_id, url, subscriptions, secret_token, enabled)
     VALUES ($1, $2, $3::text[], $4, $5)
     RETURNING *`,
    [
      data.account_id,
      data.url,
      toPgArray(data.subscriptions),
      data.secret_token ?? null,
      data.enabled ?? true,
    ]
  );
  return rows[0] as WebhookSubscription;
}

export async function listWebhookSubscriptions(account_id: number): Promise<WebhookSubscription[]> {
  const rows = await db.unsafe(
    `SELECT * FROM webhook_subscriptions WHERE account_id = $1 ORDER BY created_at DESC`,
    [account_id]
  );
  return rows as WebhookSubscription[];
}

export async function getWebhookSubscription(id: number, account_id: number): Promise<WebhookSubscription | null> {
  const rows = await db.unsafe(
    `SELECT * FROM webhook_subscriptions WHERE id = $1 AND account_id = $2`,
    [id, account_id]
  );
  return (rows[0] as WebhookSubscription) ?? null;
}

export async function updateWebhookSubscription(
  id: number,
  account_id: number,
  updates: Partial<Pick<WebhookSubscription, "url" | "subscriptions" | "secret_token" | "enabled">>
): Promise<WebhookSubscription | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (updates.url !== undefined) { fields.push(`url = $${idx++}`); values.push(updates.url); }
  if (updates.subscriptions !== undefined) { fields.push(`subscriptions = $${idx++}::text[]`); values.push(toPgArray(updates.subscriptions)); }
  if (updates.secret_token !== undefined) { fields.push(`secret_token = $${idx++}`); values.push(updates.secret_token); }
  if (updates.enabled !== undefined) { fields.push(`enabled = $${idx++}`); values.push(updates.enabled); }

  if (fields.length === 0) return getWebhookSubscription(id, account_id);

  fields.push(`updated_at = NOW()`);
  values.push(id, account_id);

  const rows = await db.unsafe(
    `UPDATE webhook_subscriptions SET ${fields.join(", ")} WHERE id = $${idx++} AND account_id = $${idx} RETURNING *`,
    values
  );
  return (rows[0] as WebhookSubscription) ?? null;
}

export async function deleteWebhookSubscription(id: number, account_id: number): Promise<boolean> {
  const rows = await db.unsafe(
    `DELETE FROM webhook_subscriptions WHERE id = $1 AND account_id = $2 RETURNING id`,
    [id, account_id]
  );
  return rows.length > 0;
}

export async function getSubscriptionsForEvent(account_id: number, event: string): Promise<WebhookSubscription[]> {
  const rows = await db.unsafe(
    `SELECT * FROM webhook_subscriptions
     WHERE account_id = $1 AND enabled = true AND $2 = ANY(subscriptions)`,
    [account_id, event]
  );
  return rows as WebhookSubscription[];
}
