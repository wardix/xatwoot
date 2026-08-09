import { Hono } from "hono";
import { authMiddleware } from "@/middleware/auth.ts";
import { generateVoiceAccessToken, buildOutboundTwiML, buildInboundTwiML } from "@/lib/twilioVoice.ts";
import {
  createVoiceCallLog,
  updateVoiceCallLog,
  listVoiceCallLogs,
} from "@/db/queries/voiceQueries.ts";
import type { User } from "@/db/queries/userQueries.ts";

type VoiceVariables = { user: User; userId: number; accountId: number };
const voiceRoutes = new Hono<{ Variables: VoiceVariables }>();

// ── Webhooks (unauthenticated public endpoints for Twilio callbacks) ──

/**
 * POST /api/v1/voice/twiml/outbound — Twilio TwiML App Webhook
 * Triggered by Twilio when WebRTC browser client makes an outbound call.
 */
voiceRoutes.post("/twiml/outbound", async (c) => {
  let to = c.req.query("To") ?? "";
  if (!to) {
    try {
      const body = await c.req.parseBody();
      to = String(body.To ?? body.PhoneNumber ?? "");
    } catch {}
  }
  const callerId = process.env.TWILIO_CALLER_ID ?? "+15005550006";
  const xml = buildOutboundTwiML(to || "+15005550001", callerId);
  return c.text(xml, 200, { "Content-Type": "text/xml" });
});

/**
 * POST /api/v1/voice/status-callback — Twilio Voice Call Status Webhook
 * Twilio posts status updates (ringing, in-progress, completed, duration).
 */
voiceRoutes.post("/status-callback", async (c) => {
  let body: Record<string, any> = {};
  try {
    body = await c.req.parseBody();
  } catch {}

  const callSid = body.CallSid;
  const callStatus = body.CallStatus ?? body.CallDuration ? "completed" : "in-progress";
  const duration = Number(body.CallDuration ?? 0);
  const recordingUrl = body.RecordingUrl ?? null;

  if (callSid) {
    await updateVoiceCallLog(callSid, {
      status: callStatus as any,
      duration_seconds: duration,
      recording_url: recordingUrl,
    });
  }

  return c.json({ success: true }, 200);
});

// ── Authenticated API Routes ──────────────────────────────────────

voiceRoutes.use("/token", authMiddleware);
voiceRoutes.use("/call", authMiddleware);
voiceRoutes.use("/logs", authMiddleware);

/**
 * POST /api/v1/voice/token — Provision Twilio Access Token for WebRTC Client
 */
voiceRoutes.post("/token", async (c) => {
  const accountId = c.get("accountId");
  const userId = c.get("userId");
  const identity = `agent_${userId}_account_${accountId}`;

  const tokenData = generateVoiceAccessToken({ identity, accountId });
  return c.json(tokenData, 200);
});

/**
 * POST /api/v1/voice/call — Initiate VoIP call & create log
 */
voiceRoutes.post("/call", async (c) => {
  const accountId = c.get("accountId");
  const userId = c.get("userId");
  let body: any;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON body" }, 400); }

  const { contact_id, conversation_id, phone_number } = body;
  if (!contact_id || !phone_number) {
    return c.json({ error: "contact_id and phone_number are required" }, 422);
  }

  const callSid = `CA${Date.now()}${Math.floor(Math.random() * 1000)}`;

  const callLog = await createVoiceCallLog({
    account_id: accountId,
    conversation_id: conversation_id ? Number(conversation_id) : undefined,
    contact_id: Number(contact_id),
    agent_id: userId,
    call_sid: callSid,
    direction: "outbound",
    to_number: phone_number,
    from_number: process.env.TWILIO_CALLER_ID ?? "+15005550006",
    status: "initiated",
  });

  return c.json({
    call_sid: callSid,
    call_log: callLog,
    to_number: phone_number,
    status: "initiated",
  }, 201);
});

/**
 * GET /api/v1/voice/logs — List call logs for conversation or account
 */
voiceRoutes.get("/logs", async (c) => {
  const accountId = c.get("accountId");
  const conversationId = c.req.query("conversation_id") ? Number(c.req.query("conversation_id")) : undefined;

  const logs = await listVoiceCallLogs(accountId, conversationId);
  return c.json({ logs }, 200);
});

export { voiceRoutes };
