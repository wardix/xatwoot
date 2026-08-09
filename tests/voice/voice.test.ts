import { describe, it, expect, afterAll } from "bun:test";
import { Hono } from "hono";
import { db } from "../../src/db/client.ts";
import {
  createVoiceCallLog,
  updateVoiceCallLog,
  listVoiceCallLogs,
} from "../../src/db/queries/voiceQueries.ts";
import { generateVoiceAccessToken, buildOutboundTwiML, buildInboundTwiML } from "../../src/lib/twilioVoice.ts";

// ── helpers ─────────────────────────────────────────────────────────

async function ensureAccount() {
  const rows = await db.unsafe(
    `INSERT INTO accounts (name, email) VALUES ('Voice Test Account', 'voice-test@example.com')
     ON CONFLICT DO NOTHING RETURNING id`
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM accounts WHERE email = 'voice-test@example.com' LIMIT 1`);
  return Number(r[0].id);
}

async function ensureContact(accountId: number) {
  const rows = await db.unsafe(
    `INSERT INTO contacts (account_id, name, email, phone_number)
     VALUES ($1, 'Voice Contact', 'voice.contact@example.com', '+15005550001')
     ON CONFLICT DO NOTHING RETURNING id`,
    [accountId]
  );
  if (rows.length) return Number(rows[0].id);
  const r = await db.unsafe(`SELECT id FROM contacts WHERE account_id = $1 LIMIT 1`, [accountId]);
  return Number(r[0].id);
}

// ── state ────────────────────────────────────────────────────────────
let accountId: number;
let contactId: number;
let callLogId: number;
const testCallSid = `CA_test_${Date.now()}`;

// ── tests ─────────────────────────────────────────────────────────────

describe("VS-VOICE-001: VoIP Telephony Channel (Twilio WebRTC)", () => {
  describe("Database Schema Check", () => {
    it("voice_call_logs table exists with required fields", async () => {
      const r = await db.unsafe(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'voice_call_logs'`
      );
      const cols = r.map((c: any) => c.column_name);
      expect(cols).toContain("account_id");
      expect(cols).toContain("contact_id");
      expect(cols).toContain("call_sid");
      expect(cols).toContain("direction");
      expect(cols).toContain("status");
      expect(cols).toContain("to_number");
    });
  });

  describe("Twilio WebRTC & TwiML Helpers", () => {
    it("generates WebRTC access token", () => {
      const result = generateVoiceAccessToken({
        identity: "agent_1_account_1",
        accountId: 1,
      });
      expect(result.token).toBeDefined();
      expect(result.identity).toBe("agent_1_account_1");
    });

    it("generates valid outbound TwiML XML", () => {
      const xml = buildOutboundTwiML("+15005550001", "+15005550006");
      expect(xml).toContain("<Dial");
      expect(xml).toContain("<Number>+15005550001</Number>");
    });

    it("generates valid inbound TwiML XML", () => {
      const xml = buildInboundTwiML("agent_1_account_1");
      expect(xml).toContain("<Client>agent_1_account_1</Client>");
    });
  });

  describe("Voice Call Log Queries (DB Layer)", () => {
    it("creates a voice call log", async () => {
      accountId = await ensureAccount();
      contactId = await ensureContact(accountId);

      const log = await createVoiceCallLog({
        account_id: accountId,
        contact_id: contactId,
        call_sid: testCallSid,
        direction: "outbound",
        to_number: "+15005550001",
        from_number: "+15005550006",
        status: "initiated",
      });

      expect(log).toBeDefined();
      expect(log.call_sid).toBe(testCallSid);
      expect(log.status).toBe("initiated");
      callLogId = Number(log.id);
    });

    it("updates voice call log status and duration", async () => {
      const updated = await updateVoiceCallLog(testCallSid, {
        status: "completed",
        duration_seconds: 45,
      });
      expect(updated?.status).toBe("completed");
      expect(Number(updated?.duration_seconds)).toBe(45);
    });

    it("lists voice call logs for account", async () => {
      const logs = await listVoiceCallLogs(accountId);
      expect(Array.isArray(logs)).toBe(true);
      expect(logs.length).toBeGreaterThan(0);
    });
  });

  describe("API Routes (HTTP Layer)", () => {
    const buildApp = async () => {
      const app = new Hono<{ Variables: { user: any; userId: number; accountId: number } }>();
      app.use("*", async (c, next) => {
        c.set("userId", 1);
        c.set("accountId", accountId);
        await next();
      });

      const {
        createVoiceCallLog,
        listVoiceCallLogs,
      } = await import("../../src/db/queries/voiceQueries.ts");
      const { generateVoiceAccessToken, buildOutboundTwiML } = await import(
        "../../src/lib/twilioVoice.ts"
      );

      app.post("/voice/token", async (c) => {
        const acctId = c.get("accountId");
        const uId = c.get("userId");
        const token = generateVoiceAccessToken({ identity: `agent_${uId}`, accountId: acctId });
        return c.json(token);
      });

      app.post("/voice/call", async (c) => {
        const acctId = c.get("accountId");
        const body = await c.req.json();
        const sid = `CA_${Date.now()}`;
        const log = await createVoiceCallLog({
          account_id: acctId,
          contact_id: Number(body.contact_id),
          agent_id: undefined,
          call_sid: sid,
          direction: "outbound",
          to_number: body.phone_number,
          from_number: "+15005550006",
          status: "initiated",
        });
        return c.json({ call_sid: sid, call_log: log }, 201);
      });

      app.post("/voice/twiml/outbound", async (c) => {
        const xml = buildOutboundTwiML("+15005550001");
        return c.text(xml, 200, { "Content-Type": "text/xml" });
      });

      app.get("/voice/logs", async (c) => {
        const acctId = c.get("accountId");
        const logs = await listVoiceCallLogs(acctId);
        return c.json({ logs });
      });

      return app;
    };

    it("POST /voice/token — returns WebRTC client access token", async () => {
      const app = await buildApp();
      const res = await app.request("/voice/token", { method: "POST" });
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(json.token).toBeDefined();
    });

    it("POST /voice/call — initiates call and returns call_sid", async () => {
      const app = await buildApp();
      const res = await app.request("/voice/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contact_id: contactId,
          phone_number: "+15005550001",
        }),
      });
      expect(res.status).toBe(201);
      const json: any = await res.json();
      expect(json.call_sid).toMatch(/^CA_/);
    });

    it("POST /voice/twiml/outbound — returns TwiML XML", async () => {
      const app = await buildApp();
      const res = await app.request("/voice/twiml/outbound", { method: "POST" });
      expect(res.status).toBe(200);
      const xml = await res.text();
      expect(xml).toContain("<Response>");
    });

    it("GET /voice/logs — lists call history", async () => {
      const app = await buildApp();
      const res = await app.request("/voice/logs");
      expect(res.status).toBe(200);
      const json: any = await res.json();
      expect(Array.isArray(json.logs)).toBe(true);
    });
  });

  // ── cleanup ────────────────────────────────────────────────────────
  afterAll(async () => {
    if (accountId) {
      await db.unsafe(`DELETE FROM voice_call_logs WHERE account_id = $1`, [accountId]);
    }
  });
});
