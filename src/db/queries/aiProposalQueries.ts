import db from "../client.ts";

export interface AIActionProposal {
  id: number;
  account_id: number;
  conversation_id: number;
  tool_id: number;
  tool_name: string;
  arguments: Record<string, unknown>;
  status: "pending" | "approved" | "rejected";
  reviewed_by: number | null;
  result: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export async function createActionProposal(data: {
  account_id: number;
  conversation_id: number;
  tool_id: number;
  tool_name: string;
  arguments: Record<string, unknown>;
}): Promise<AIActionProposal> {
  const rows = await db.unsafe(
    `INSERT INTO ai_action_proposals
       (account_id, conversation_id, tool_id, tool_name, arguments, status)
     VALUES ($1, $2, $3, $4, $5::jsonb, 'pending')
     RETURNING *`,
    [
      data.account_id,
      data.conversation_id,
      data.tool_id,
      data.tool_name,
      JSON.stringify(data.arguments),
    ]
  );
  return rows[0] as AIActionProposal;
}

export async function getActionProposal(id: number, account_id: number): Promise<AIActionProposal | null> {
  const rows = await db.unsafe(
    `SELECT * FROM ai_action_proposals WHERE id = $1 AND account_id = $2`,
    [id, account_id]
  );
  return (rows[0] as AIActionProposal) ?? null;
}

export async function listProposalsForConversation(
  conversation_id: number,
  account_id: number
): Promise<AIActionProposal[]> {
  const rows = await db.unsafe(
    `SELECT p.*, u.name AS reviewer_name
     FROM ai_action_proposals p
     LEFT JOIN users u ON u.id = p.reviewed_by
     WHERE p.conversation_id = $1 AND p.account_id = $2
     ORDER BY p.created_at DESC`,
    [conversation_id, account_id]
  );
  return rows as AIActionProposal[];
}

export async function updateProposalStatus(
  id: number,
  account_id: number,
  status: "approved" | "rejected",
  reviewed_by: number,
  result?: Record<string, unknown>
): Promise<AIActionProposal | null> {
  const rows = await db.unsafe(
    `UPDATE ai_action_proposals
     SET status = $1, reviewed_by = $2, result = $3::jsonb, updated_at = NOW()
     WHERE id = $4 AND account_id = $5
     RETURNING *`,
    [status, reviewed_by, JSON.stringify(result ?? {}), id, account_id]
  );
  return (rows[0] as AIActionProposal) ?? null;
}
