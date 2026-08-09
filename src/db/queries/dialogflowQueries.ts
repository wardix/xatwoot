import db from "../client.ts";

export type AgentType = "es" | "cx";

export interface DialogflowConfig {
  id: number;
  account_id: number;
  inbox_id: number;
  project_id: string;
  credentials: Record<string, unknown>;
  enabled: boolean;
  agent_type: AgentType;
  cx_location: string | null;
  cx_agent_id: string | null;
  handoff_intent: string;
  created_at: string;
  updated_at: string;
}

// ── CRUD ─────────────────────────────────────────────────────────

export async function upsertDialogflowConfig(data: {
  account_id: number;
  inbox_id: number;
  project_id: string;
  credentials: Record<string, unknown>;
  agent_type?: AgentType;
  cx_location?: string;
  cx_agent_id?: string;
  handoff_intent?: string;
  enabled?: boolean;
}): Promise<DialogflowConfig> {
  const rows = await db.unsafe(
    `INSERT INTO dialogflow_configs
       (account_id, inbox_id, project_id, credentials, agent_type, cx_location, cx_agent_id, handoff_intent, enabled)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)
     ON CONFLICT (account_id, inbox_id) DO UPDATE SET
       project_id = EXCLUDED.project_id,
       credentials = EXCLUDED.credentials,
       agent_type = EXCLUDED.agent_type,
       cx_location = EXCLUDED.cx_location,
       cx_agent_id = EXCLUDED.cx_agent_id,
       handoff_intent = EXCLUDED.handoff_intent,
       enabled = EXCLUDED.enabled,
       updated_at = NOW()
     RETURNING *`,
    [
      data.account_id,
      data.inbox_id,
      data.project_id,
      JSON.stringify(data.credentials),
      data.agent_type ?? "es",
      data.cx_location ?? null,
      data.cx_agent_id ?? null,
      data.handoff_intent ?? "handoff",
      data.enabled ?? true,
    ]
  );
  return rows[0] as DialogflowConfig;
}

export async function getDialogflowConfig(
  account_id: number,
  inbox_id: number
): Promise<DialogflowConfig | null> {
  const rows = await db.unsafe(
    `SELECT * FROM dialogflow_configs WHERE account_id = $1 AND inbox_id = $2 LIMIT 1`,
    [account_id, inbox_id]
  );
  return (rows[0] as DialogflowConfig) ?? null;
}

export async function listDialogflowConfigs(account_id: number): Promise<DialogflowConfig[]> {
  const rows = await db.unsafe(
    `SELECT dc.*, i.name AS inbox_name
     FROM dialogflow_configs dc
     JOIN inboxes i ON i.id = dc.inbox_id
     WHERE dc.account_id = $1
     ORDER BY dc.created_at DESC`,
    [account_id]
  );
  return rows as DialogflowConfig[];
}

export async function deleteDialogflowConfig(account_id: number, inbox_id: number): Promise<boolean> {
  const rows = await db.unsafe(
    `DELETE FROM dialogflow_configs WHERE account_id = $1 AND inbox_id = $2 RETURNING id`,
    [account_id, inbox_id]
  );
  return rows.length > 0;
}

export async function toggleDialogflowConfig(
  account_id: number,
  inbox_id: number,
  enabled: boolean
): Promise<DialogflowConfig | null> {
  const rows = await db.unsafe(
    `UPDATE dialogflow_configs SET enabled = $1, updated_at = NOW()
     WHERE account_id = $2 AND inbox_id = $3 RETURNING *`,
    [enabled, account_id, inbox_id]
  );
  return (rows[0] as DialogflowConfig) ?? null;
}
