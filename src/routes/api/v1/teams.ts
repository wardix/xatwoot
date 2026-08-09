import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import type { $ZodError } from "zod/v4/core";
import { createTeamSchema, addTeamMemberSchema } from "@/schemas/teamSchema.ts";
import {
  createTeam,
  findTeamByName,
  findTeamById,
  listTeamsByAccount,
  addTeamMember,
  listTeamMembers,
  updateTeam,
  deleteTeam,
  removeTeamMember,
  assignConversationToTeam,
  listConversationsByTeam,
} from "@/db/queries/teamQueries.ts";
import { authMiddleware } from "@/middleware/auth.ts";
import type { User } from "@/db/queries/userQueries.ts";

type TeamVariables = { user: User; userId: number; accountId: number };
const teamRoutes = new Hono<{ Variables: TeamVariables }>();

teamRoutes.use("*", authMiddleware);

function validationError(error: $ZodError): Record<string, string[]> {
  const details: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".") || "_root";
    if (!details[key]) details[key] = [];
    details[key].push(issue.message);
  }
  return details;
}

// GET /api/v1/teams — list all teams in account
teamRoutes.get("/", async (c) => {
  const accountId = c.get("accountId");
  const { data, total } = await listTeamsByAccount(accountId);
  return c.json({ data, meta: { total, page: 1, per_page: 50 } });
});

// POST /api/v1/teams — create a team
teamRoutes.post(
  "/",
  zValidator("json", createTeamSchema, (result, c) => {
    if (!result.success) {
      return c.json({ error: "Validation Failed", details: validationError(result.error) }, 422);
    }
  }),
  async (c) => {
    const accountId = c.get("accountId");
    const body = c.req.valid("json");

    const existing = await findTeamByName(body.name, accountId);
    if (existing) {
      return c.json(
        { error: "Validation Failed", details: { name: ["Team name already exists"] } },
        422
      );
    }

    const team = await createTeam({ ...body, account_id: accountId });
    return c.json(team, 201);
  }
);

// GET /api/v1/teams/:id/memberships — list team members
teamRoutes.get("/:id/memberships", async (c) => {
  const accountId = c.get("accountId");
  const teamId = Number(c.req.param("id"));
  if (isNaN(teamId)) {
    return c.json({ error: "Not Found", message: "Team not found" }, 404);
  }

  const team = await findTeamById(teamId, accountId);
  if (!team) {
    return c.json({ error: "Not Found", message: "Team not found" }, 404);
  }

  const members = await listTeamMembers(teamId, accountId);
  return c.json(members);
});

// POST /api/v1/teams/:id/memberships — add user to team
teamRoutes.post(
  "/:id/memberships",
  zValidator("json", addTeamMemberSchema, (result, c) => {
    if (!result.success) {
      return c.json({ error: "Validation Failed", details: validationError(result.error) }, 422);
    }
  }),
  async (c) => {
    const accountId = c.get("accountId");
    const teamId = Number(c.req.param("id"));
    if (isNaN(teamId)) {
      return c.json({ error: "Not Found", message: "Team not found" }, 404);
    }

    const team = await findTeamById(teamId, accountId);
    if (!team) {
      return c.json({ error: "Not Found", message: "Team not found" }, 404);
    }

    const body = c.req.valid("json");
    const membership = await addTeamMember({
      team_id: teamId,
      user_id: body.user_id,
      account_id: accountId,
      role: body.role,
    });

    return c.json(membership, 201);
  }
);

// PUT /api/v1/teams/:id/auto-assign — toggle auto-assignment setting
teamRoutes.put("/:id/auto-assign", async (c) => {
  const accountId = c.get("accountId");
  const teamId = Number(c.req.param("id"));
  if (isNaN(teamId)) {
    return c.json({ error: "Not Found", message: "Team not found" }, 404);
  }

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const allowAutoAssign = Boolean(body.allow_auto_assign);
  const { toggleTeamAutoAssign } = await import("@/db/queries/assignmentQueries.ts");
  const result = await toggleTeamAutoAssign(teamId, accountId, allowAutoAssign);
  return c.json(result, 200);
});

// PATCH /api/v1/teams/:id — update team settings
teamRoutes.patch("/:id", async (c) => {
  const accountId = c.get("accountId");
  const teamId = Number(c.req.param("id"));
  if (isNaN(teamId)) return c.json({ error: "Not Found", message: "Team not found" }, 404);

  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON body" }, 400); }

  const team = await updateTeam(teamId, accountId, {
    name: body.name,
    description: body.description,
    allow_auto_assign: body.allow_auto_assign,
  });
  if (!team) return c.json({ error: "Not Found", message: "Team not found" }, 404);
  return c.json(team);
});

// DELETE /api/v1/teams/:id — delete a team
teamRoutes.delete("/:id", async (c) => {
  const accountId = c.get("accountId");
  const teamId = Number(c.req.param("id"));
  if (isNaN(teamId)) return c.json({ error: "Not Found", message: "Team not found" }, 404);

  const deleted = await deleteTeam(teamId, accountId);
  if (!deleted) return c.json({ error: "Not Found", message: "Team not found" }, 404);
  return c.json({ success: true });
});

// DELETE /api/v1/teams/:id/memberships/:user_id — remove member from team
teamRoutes.delete("/:id/memberships/:user_id", async (c) => {
  const accountId = c.get("accountId");
  const teamId = Number(c.req.param("id"));
  const userId = Number(c.req.param("user_id"));
  if (isNaN(teamId) || isNaN(userId)) return c.json({ error: "Invalid parameters" }, 400);

  const removed = await removeTeamMember(teamId, userId, accountId);
  if (!removed) return c.json({ error: "Member not found" }, 404);
  return c.json({ success: true });
});

// GET /api/v1/teams/:id/conversations — list conversations assigned to team
teamRoutes.get("/:id/conversations", async (c) => {
  const accountId = c.get("accountId");
  const teamId = Number(c.req.param("id"));
  if (isNaN(teamId)) return c.json({ error: "Not Found", message: "Team not found" }, 404);

  const team = await findTeamById(teamId, accountId);
  if (!team) return c.json({ error: "Not Found", message: "Team not found" }, 404);

  const limit = Number(c.req.query("limit") ?? 20);
  const offset = Number(c.req.query("offset") ?? 0);
  const { data, total } = await listConversationsByTeam(teamId, accountId, limit, offset);
  return c.json({ data, meta: { total, limit, offset } });
});

// POST /api/v1/teams/:id/conversations/:conversation_id/assign — assign conversation to team
teamRoutes.post("/:id/conversations/:conversation_id/assign", async (c) => {
  const accountId = c.get("accountId");
  const teamId = Number(c.req.param("id"));
  const conversationId = Number(c.req.param("conversation_id"));
  if (isNaN(teamId) || isNaN(conversationId)) return c.json({ error: "Invalid parameters" }, 400);

  const team = await findTeamById(teamId, accountId);
  if (!team) return c.json({ error: "Not Found", message: "Team not found" }, 404);

  const assigned = await assignConversationToTeam(conversationId, teamId, accountId);
  if (!assigned) return c.json({ error: "Conversation not found" }, 404);

  // Optionally auto-assign to a team member via round-robin
  if (team.allow_auto_assign) {
    const { autoAssignConversation } = await import("@/db/queries/assignmentQueries.ts");
    await autoAssignConversation(conversationId, accountId, teamId);
  }

  return c.json({ success: true, team_id: teamId, conversation_id: conversationId });
});

export { teamRoutes };
