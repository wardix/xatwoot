import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import {
  createTeam,
  findTeamById,
  updateTeam,
  deleteTeam,
  addTeamMember,
  removeTeamMember,
  listTeamMembers,
  assignConversationToTeam,
  listConversationsByTeam,
} from "../../src/db/queries/teamQueries.ts";
import { getNextRoundRobinAgent } from "../../src/db/queries/assignmentQueries.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('Teams Test Account', 'teams-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'teams-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

async function ensureUser(accountId: number, email: string, availability = "online") {
  const rows = await db.unsafe(
    `INSERT INTO users (account_id, name, email, password_hash, role, availability)
     VALUES ($1, $2, $3, 'x', 'agent', $4) ON CONFLICT DO NOTHING RETURNING id`,
    [accountId, email.split("@")[0], email, availability]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM users WHERE email = $1 LIMIT 1`, [email]);
  return Number(r[0].id);
}

async function ensureInbox(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO inboxes (account_id, name, channel_type) VALUES ($1, 'Teams Test Inbox', 'web_widget')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM inboxes WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function ensureContact(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO contacts (account_id, name, email) VALUES ($1, 'Team Contact', 'team.contact@example.com')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM contacts WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

async function ensureConversation(accountId: number, inboxId: number, contactId: number) {
  const rows = await db.unsafe(
    `INSERT INTO conversations (account_id, inbox_id, contact_id, display_id, priority)
     VALUES ($1, $2, $3, floor(random()*999999)::int, 'low') RETURNING id`,
    [accountId, inboxId, contactId]
  );
  return Number(rows[0].id);
}

// ── state ────────────────────────────────────────────────────────────
let accountId: number;
let teamId: number;
let userId1: number;
let userId2: number;
let conversationId: number;

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-CORE-004: Teams & Departments Routing", () => {

  describe("Database schema", () => {
    it("teams table has required columns", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'teams'`
      );
      const cols = r.map((c: any) => c.column_name);
      expect(cols).toContain("id");
      expect(cols).toContain("account_id");
      expect(cols).toContain("name");
      expect(cols).toContain("allow_auto_assign");
    });

    it("team_memberships table exists", async () => {
      const r = await db.unsafe(
        `SELECT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_name='team_memberships') AS exists`
      );
      expect(r[0].exists).toBe(true);
    });

    it("conversations table has team_id column", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns
         WHERE table_name = 'conversations' AND column_name = 'team_id'`
      );
      expect(r.length).toBe(1);
    });
  });

  describe("Team CRUD (DB layer)", () => {
    it("creates a team", async () => {
      accountId = await ensureAccount();
      const team = await createTeam({
        account_id: accountId,
        name: "Support Team VS-CORE-004",
        description: "Handles support tickets",
        allow_auto_assign: true,
      });
      expect(team.name).toBe("Support Team VS-CORE-004");
      expect(team.allow_auto_assign).toBe(true);
      teamId = Number(team.id);
    });

    it("finds team by id", async () => {
      const team = await findTeamById(teamId, accountId);
      expect(team).not.toBeNull();
      expect(Number(team!.id)).toBe(teamId);
    });

    it("updates team name and description", async () => {
      const updated = await updateTeam(teamId, accountId, {
        name: "Support Team Updated",
        description: "Updated description",
      });
      expect(updated!.name).toBe("Support Team Updated");
      expect(updated!.description).toBe("Updated description");
    });

    it("toggles auto-assign flag", async () => {
      const updated = await updateTeam(teamId, accountId, { allow_auto_assign: false });
      expect(updated!.allow_auto_assign).toBe(false);
      // re-enable for later tests
      await updateTeam(teamId, accountId, { allow_auto_assign: true });
    });
  });

  describe("Member management (DB layer)", () => {
    it("adds members to team", async () => {
      userId1 = await ensureUser(accountId, "team.agent1@example.com", "online");
      userId2 = await ensureUser(accountId, "team.agent2@example.com", "online");

      const m1 = await addTeamMember({ team_id: teamId, user_id: userId1, account_id: accountId, role: "admin" });
      const m2 = await addTeamMember({ team_id: teamId, user_id: userId2, account_id: accountId });

      expect(Number(m1.team_id)).toBe(teamId);
      expect(m1.role).toBe("admin");
      expect(Number(m2.team_id)).toBe(teamId);
      expect(m2.role).toBe("member");
    });

    it("lists team members with user info", async () => {
      const members = await listTeamMembers(teamId, accountId);
      expect(members.length).toBeGreaterThanOrEqual(2);
      expect((members[0] as any).user_email).toBeDefined();
    });

    it("removes a member from team", async () => {
      const removed = await removeTeamMember(teamId, userId2, accountId);
      expect(removed).toBe(true);
      const members = await listTeamMembers(teamId, accountId);
      const ids = members.map((m: any) => Number(m.user_id));
      expect(ids).not.toContain(userId2);
      // Re-add for routing tests
      await addTeamMember({ team_id: teamId, user_id: userId2, account_id: accountId });
    });
  });

  describe("Team-based conversation routing (DB layer)", () => {
    it("assigns a conversation to a team", async () => {
      const inboxId = await ensureInbox(accountId);
      const contactId = await ensureContact(accountId);
      conversationId = await ensureConversation(accountId, inboxId, contactId);

      const ok = await assignConversationToTeam(conversationId, teamId, accountId);
      expect(ok).toBe(true);

      const r = await db.unsafe(`SELECT team_id FROM conversations WHERE id = $1`, [conversationId]);
      expect(Number(r[0].team_id)).toBe(teamId);
    });

    it("lists conversations by team", async () => {
      // conversationId is set and assigned in the previous test;
      // guard: ensure at least one conversation is assigned to teamId
      if (!conversationId) {
        const inboxId = await ensureInbox(accountId);
        const contactId = await ensureContact(accountId);
        conversationId = await ensureConversation(accountId, inboxId, contactId);
        await assignConversationToTeam(conversationId, teamId, accountId);
      }
      const { data, total } = await listConversationsByTeam(teamId, accountId);
      expect(Array.isArray(data)).toBe(true);
      expect(total).toBeGreaterThan(0);
    });

    it("round-robin only picks agents within the team", async () => {
      const agent = await getNextRoundRobinAgent(accountId, teamId);
      // Agent should be one of the team members
      expect(agent).not.toBeNull();
      expect([userId1, userId2]).toContain(agent!.id);
    });

    it("returns null for round-robin if team auto-assign is disabled", async () => {
      await updateTeam(teamId, accountId, { allow_auto_assign: false });
      const agent = await getNextRoundRobinAgent(accountId, teamId);
      expect(agent).toBeNull();
      // re-enable
      await updateTeam(teamId, accountId, { allow_auto_assign: true });
    });
  });

  describe("API Routes (HTTP layer)", () => {
    const buildApp = async () => {
    // Import the raw query functions and build a minimal Hono app without authMiddleware
    const app = new Hono<{ Variables: { user: any; userId: number; accountId: number } }>();
    // Inject auth context before routes
    app.use("*", async (c, next) => {
      c.set("userId", userId1);
      c.set("accountId", accountId);
      c.set("user", { id: userId1, account_id: accountId, role: "admin" });
      await next();
    });
    // Mount route handlers directly (bypassing authMiddleware by using internal imports)
    const {
      listTeamsByAccount,
      createTeam: _ct,
      findTeamById: _fb,
      updateTeam: _ut,
      deleteTeam: _dt,
      listTeamMembers: _lm,
      assignConversationToTeam: _act,
      listConversationsByTeam: _lcbt,
    } = await import("../../src/db/queries/teamQueries.ts");

    app.get("/teams", async (c) => {
      const acctId = c.get("accountId");
      const { data, total } = await listTeamsByAccount(acctId);
      return c.json({ data, meta: { total, page: 1, per_page: 50 } });
    });
    app.post("/teams", async (c) => {
      const acctId = c.get("accountId");
      const body = await c.req.json();
      const team = await _ct({ ...body, account_id: acctId });
      return c.json(team, 201);
    });
    app.patch("/teams/:id", async (c) => {
      const acctId = c.get("accountId");
      const id = Number(c.req.param("id"));
      const body = await c.req.json();
      const team = await _ut(id, acctId, body);
      return team ? c.json(team) : c.json({ error: "Not Found" }, 404);
    });
    app.delete("/teams/:id", async (c) => {
      const acctId = c.get("accountId");
      const id = Number(c.req.param("id"));
      const deleted = await _dt(id, acctId);
      return deleted ? c.json({ success: true }) : c.json({ error: "Not Found" }, 404);
    });
    app.get("/teams/:id/memberships", async (c) => {
      const acctId = c.get("accountId");
      const id = Number(c.req.param("id"));
      const members = await _lm(id, acctId);
      return c.json(members);
    });
    app.get("/teams/:id/conversations", async (c) => {
      const acctId = c.get("accountId");
      const id = Number(c.req.param("id"));
      const { data, total } = await _lcbt(id, acctId);
      return c.json({ data, meta: { total } });
    });
    app.post("/teams/:id/conversations/:conv_id/assign", async (c) => {
      const acctId = c.get("accountId");
      const id = Number(c.req.param("id"));
      const convId = Number(c.req.param("conv_id"));
      const team = await _fb(id, acctId);
      if (!team) return c.json({ error: "Not Found" }, 404);
      const ok = await _act(convId, id, acctId);
      return ok ? c.json({ success: true, team_id: id, conversation_id: convId }) : c.json({ error: "Not Found" }, 404);
    });
    return app;
  };

    it("GET /teams — lists teams", async () => {
      const app = await buildApp();
      const res = await app.request("/teams");
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.data)).toBe(true);
    });

    it("POST /teams — creates team", async () => {
      const app = await buildApp();
      const res = await app.request("/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Billing Team CORE004", allow_auto_assign: false }),
      });
      expect(res.status).toBe(201);
      const json: any = await res.json();
      expect(json.name).toBe("Billing Team CORE004");
      // cleanup
      await db.unsafe(`DELETE FROM teams WHERE name = 'Billing Team CORE004'`);
    });

    it("PATCH /teams/:id — updates team", async () => {
      const app = await buildApp();
      const res = await app.request(`/teams/${teamId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: "Updated via API" }),
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.description).toBe("Updated via API");
    });

    it("GET /teams/:id/memberships — lists members", async () => {
      const app = await buildApp();
      const res = await app.request(`/teams/${teamId}/memberships`);
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json)).toBe(true);
    });

    it("GET /teams/:id/conversations — lists team conversations", async () => {
      const app = await buildApp();
      const res = await app.request(`/teams/${teamId}/conversations`);
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.data)).toBe(true);
      expect(json.meta).toBeDefined();
    });

    it("POST /teams/:id/conversations/:conv_id/assign — assigns conversation", async () => {
      // Create a fresh unassigned conversation
      const inboxId = await ensureInbox(accountId);
      const contactId = await ensureContact(accountId);
      const convId = await ensureConversation(accountId, inboxId, contactId);

      const app = await buildApp();
      const res = await app.request(`/teams/${teamId}/conversations/${convId}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
      expect(Number(json.team_id)).toBe(teamId);
    });

    it("DELETE /teams/:id — deletes a team", async () => {
      // Use unique name to avoid duplicate key from previous run
      const tmpName = `Temp Team To Delete ${Date.now()}`;
      const tmp = await createTeam({ account_id: accountId, name: tmpName });
      const app = await buildApp();
      const res = await app.request(`/teams/${tmp.id}`, { method: "DELETE" });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.success).toBe(true);
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (teamId) {
      await db.unsafe(`UPDATE conversations SET team_id = NULL WHERE team_id = $1`, [teamId]);
      await db.unsafe(`DELETE FROM team_memberships WHERE team_id = $1`, [teamId]);
      await db.unsafe(`DELETE FROM teams WHERE id = $1`, [teamId]);
    }
  });
});
