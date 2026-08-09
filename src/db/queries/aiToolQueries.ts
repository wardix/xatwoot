import db from "../client.ts";

export type HTTPMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface AITool {
  id: number;
  account_id: number;
  name: string;
  description: string;
  endpoint_url: string;
  method: HTTPMethod;
  headers: Record<string, string>;
  parameters_schema: Record<string, unknown>;
  enabled: boolean;
  requires_approval: boolean;
  created_at: string;
  updated_at: string;
}

export async function createAITool(data: {
  account_id: number;
  name: string;
  description: string;
  endpoint_url: string;
  method?: HTTPMethod;
  headers?: Record<string, string>;
  parameters_schema: Record<string, unknown>;
  enabled?: boolean;
  requires_approval?: boolean;
}): Promise<AITool> {
  const rows = await db.unsafe(
    `INSERT INTO ai_tools (account_id, name, description, endpoint_url, method, headers, parameters_schema, enabled, requires_approval)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)
     RETURNING *`,
    [
      data.account_id,
      data.name,
      data.description,
      data.endpoint_url,
      data.method ?? "POST",
      JSON.stringify(data.headers ?? {}),
      JSON.stringify(data.parameters_schema ?? {}),
      data.enabled ?? true,
      data.requires_approval ?? false,
    ]
  );
  return rows[0] as AITool;
}

export async function listAITools(account_id: number): Promise<AITool[]> {
  const rows = await db.unsafe(
    `SELECT * FROM ai_tools WHERE account_id = $1 ORDER BY created_at DESC`,
    [account_id]
  );
  return rows as AITool[];
}

export async function getAITool(id: number, account_id: number): Promise<AITool | null> {
  const rows = await db.unsafe(
    `SELECT * FROM ai_tools WHERE id = $1 AND account_id = $2`,
    [id, account_id]
  );
  return (rows[0] as AITool) ?? null;
}

export async function getAIToolByName(name: string, account_id: number): Promise<AITool | null> {
  const rows = await db.unsafe(
    `SELECT * FROM ai_tools WHERE name = $1 AND account_id = $2 AND enabled = true`,
    [name, account_id]
  );
  return (rows[0] as AITool) ?? null;
}

export async function updateAITool(
  id: number,
  account_id: number,
  updates: Partial<Pick<AITool, "name" | "description" | "endpoint_url" | "method" | "headers" | "parameters_schema" | "enabled" | "requires_approval">>
): Promise<AITool | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (updates.name !== undefined) { fields.push(`name = $${idx++}`); values.push(updates.name); }
  if (updates.description !== undefined) { fields.push(`description = $${idx++}`); values.push(updates.description); }
  if (updates.endpoint_url !== undefined) { fields.push(`endpoint_url = $${idx++}`); values.push(updates.endpoint_url); }
  if (updates.method !== undefined) { fields.push(`method = $${idx++}`); values.push(updates.method); }
  if (updates.headers !== undefined) { fields.push(`headers = $${idx++}::jsonb`); values.push(JSON.stringify(updates.headers)); }
  if (updates.parameters_schema !== undefined) { fields.push(`parameters_schema = $${idx++}::jsonb`); values.push(JSON.stringify(updates.parameters_schema)); }
  if (updates.enabled !== undefined) { fields.push(`enabled = $${idx++}`); values.push(updates.enabled); }
  if (updates.requires_approval !== undefined) { fields.push(`requires_approval = $${idx++}`); values.push(updates.requires_approval); }

  if (fields.length === 0) return getAITool(id, account_id);

  fields.push(`updated_at = NOW()`);
  values.push(id, account_id);

  const rows = await db.unsafe(
    `UPDATE ai_tools SET ${fields.join(", ")} WHERE id = $${idx++} AND account_id = $${idx} RETURNING *`,
    values
  );
  return (rows[0] as AITool) ?? null;
}

export async function deleteAITool(id: number, account_id: number): Promise<boolean> {
  const rows = await db.unsafe(
    `DELETE FROM ai_tools WHERE id = $1 AND account_id = $2 RETURNING id`,
    [id, account_id]
  );
  return rows.length > 0;
}
