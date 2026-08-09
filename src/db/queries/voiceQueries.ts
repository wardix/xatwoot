import db from "../client.ts";

export interface VoiceCallLog {
  id: number;
  account_id: number;
  conversation_id: number | null;
  contact_id: number;
  agent_id: number | null;
  call_sid: string | null;
  direction: "inbound" | "outbound";
  status: "initiated" | "ringing" | "in-progress" | "completed" | "failed" | "busy" | "no-answer" | "canceled";
  to_number: string;
  from_number: string;
  duration_seconds: number;
  recording_url: string | null;
  created_at: string;
  updated_at: string;
}

export async function createVoiceCallLog(data: {
  account_id: number;
  conversation_id?: number | null;
  contact_id: number;
  agent_id?: number | null;
  call_sid?: string;
  direction: "inbound" | "outbound";
  to_number: string;
  from_number: string;
  status?: VoiceCallLog["status"];
}): Promise<VoiceCallLog> {
  const rows = await db.unsafe(
    `INSERT INTO voice_call_logs
       (account_id, conversation_id, contact_id, agent_id, call_sid, direction, to_number, from_number, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [
      data.account_id,
      data.conversation_id ?? null,
      data.contact_id,
      data.agent_id ?? null,
      data.call_sid ?? null,
      data.direction,
      data.to_number,
      data.from_number,
      data.status ?? "initiated",
    ]
  );
  return rows[0] as VoiceCallLog;
}

export async function updateVoiceCallLog(
  callSidOrId: string | number,
  updates: Partial<Pick<VoiceCallLog, "status" | "duration_seconds" | "recording_url" | "call_sid">>
): Promise<VoiceCallLog | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (updates.status !== undefined) { fields.push(`status = $${idx++}`); values.push(updates.status); }
  if (updates.duration_seconds !== undefined) { fields.push(`duration_seconds = $${idx++}`); values.push(updates.duration_seconds); }
  if (updates.recording_url !== undefined) { fields.push(`recording_url = $${idx++}`); values.push(updates.recording_url); }
  if (updates.call_sid !== undefined) { fields.push(`call_sid = $${idx++}`); values.push(updates.call_sid); }

  if (fields.length === 0) return null;

  fields.push(`updated_at = NOW()`);
  const whereClause = typeof callSidOrId === "number" ? `id = $${idx}` : `call_sid = $${idx}`;
  values.push(callSidOrId);

  const rows = await db.unsafe(
    `UPDATE voice_call_logs SET ${fields.join(", ")} WHERE ${whereClause} RETURNING *`,
    values
  );
  return (rows[0] as VoiceCallLog) ?? null;
}

export async function listVoiceCallLogs(account_id: number, conversation_id?: number): Promise<VoiceCallLog[]> {
  const query = conversation_id
    ? `SELECT v.*, u.name AS agent_name, c.name AS contact_name
       FROM voice_call_logs v
       LEFT JOIN users u ON u.id = v.agent_id
       JOIN contacts c ON c.id = v.contact_id
       WHERE v.account_id = $1 AND v.conversation_id = $2
       ORDER BY v.created_at DESC`
    : `SELECT v.*, u.name AS agent_name, c.name AS contact_name
       FROM voice_call_logs v
       LEFT JOIN users u ON u.id = v.agent_id
       JOIN contacts c ON c.id = v.contact_id
       WHERE v.account_id = $1
       ORDER BY v.created_at DESC`;

  const params = conversation_id ? [account_id, conversation_id] : [account_id];
  const rows = await db.unsafe(query, params);
  return rows as VoiceCallLog[];
}
