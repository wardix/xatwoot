/**
 * VS-AI-003: Dialogflow ES/CX Integration Module
 *
 * Sends a message to Dialogflow and returns the detected intent + response messages.
 * Uses the REST API (no native SDK needed) via fetch with OAuth2 service account credentials.
 *
 * Dialogflow ES: https://cloud.google.com/dialogflow/es/docs/reference/rest/v2/projects.agent.sessions/detectIntent
 * Dialogflow CX: https://cloud.google.com/dialogflow/cx/docs/reference/rest/v3/projects.locations.agents.sessions/detectIntent
 */

export interface DialogflowMessage {
  text?: string;
  buttons?: Array<{ title: string; payload: string }>;
  card?: {
    title: string;
    subtitle?: string;
    imageUri?: string;
    buttons?: Array<{ text: string; postback: string }>;
  };
}

export interface DialogflowResult {
  intent: string;
  confidence: number;
  fulfillment_text: string;
  messages: DialogflowMessage[];
  is_handoff: boolean;
  session_id: string;
}

interface ServiceAccount {
  type: string;
  project_id: string;
  private_key_id: string;
  private_key: string;
  client_email: string;
  token_uri?: string;
}

// ── JWT / OAuth2 helpers ─────────────────────────────────────────

function base64url(data: string): string {
  return btoa(data).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

async function signRS256(payload: string, privateKeyPem: string): Promise<string> {
  const pemContents = privateKeyPem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s/g, "");
  const binaryDer = Uint8Array.from(atob(pemContents), (c) => c.charCodeAt(0));
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    binaryDer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const encoder = new TextEncoder();
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", cryptoKey, encoder.encode(payload));
  return base64url(String.fromCharCode(...new Uint8Array(signature)));
}

async function getAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/dialogflow",
      aud: sa.token_uri ?? "https://oauth2.googleapis.com/token",
      exp: now + 3600,
      iat: now,
    })
  );
  const unsigned = `${header}.${claimSet}`;
  const sig = await signRS256(unsigned, sa.private_key);
  const jwt = `${unsigned}.${sig}`;

  const res = await fetch(sa.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const data: any = await res.json();
  if (!data.access_token) throw new Error(`OAuth2 error: ${data.error_description ?? JSON.stringify(data)}`);
  return data.access_token;
}

// ── Dialogflow ES ────────────────────────────────────────────────

async function detectIntentES(params: {
  projectId: string;
  sessionId: string;
  text: string;
  languageCode: string;
  credentials: ServiceAccount;
}): Promise<DialogflowResult> {
  const token = await getAccessToken(params.credentials);
  const url = `https://dialogflow.googleapis.com/v2/projects/${params.projectId}/agent/sessions/${params.sessionId}:detectIntent`;

  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      queryInput: { text: { text: params.text, languageCode: params.languageCode } },
    }),
  });

  const data: any = await res.json();
  const qr = data.queryResult ?? {};

  const messages: DialogflowMessage[] = (qr.fulfillmentMessages ?? []).map((m: any) => {
    if (m.text) return { text: m.text.text?.[0] ?? "" };
    if (m.quickReplies) return {
      buttons: (m.quickReplies.quickReplies ?? []).map((t: string) => ({ title: t, payload: t })),
    };
    if (m.card) return {
      card: {
        title: m.card.title ?? "",
        subtitle: m.card.subtitle,
        imageUri: m.card.imageUri,
        buttons: (m.card.buttons ?? []).map((b: any) => ({ text: b.text, postback: b.postback })),
      },
    };
    return {};
  });

  return {
    intent: qr.intent?.displayName ?? "unknown",
    confidence: qr.intentDetectionConfidence ?? 0,
    fulfillment_text: qr.fulfillmentText ?? "",
    messages,
    is_handoff: false, // caller checks against handoff_intent
    session_id: params.sessionId,
  };
}

// ── Dialogflow CX ────────────────────────────────────────────────

async function detectIntentCX(params: {
  projectId: string;
  location: string;
  agentId: string;
  sessionId: string;
  text: string;
  languageCode: string;
  credentials: ServiceAccount;
}): Promise<DialogflowResult> {
  const token = await getAccessToken(params.credentials);
  const base = `https://${params.location}-dialogflow.googleapis.com/v3`;
  const session = `projects/${params.projectId}/locations/${params.location}/agents/${params.agentId}/sessions/${params.sessionId}`;
  const url = `${base}/${session}:detectIntent`;

  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      queryInput: {
        text: { text: params.text },
        languageCode: params.languageCode,
      },
    }),
  });

  const data: any = await res.json();
  const qr = data.queryResult ?? {};
  const match = qr.match ?? {};

  const messages: DialogflowMessage[] = (qr.responseMessages ?? []).map((m: any) => {
    if (m.text) return { text: m.text.text?.[0] ?? "" };
    if (m.payload) return { text: JSON.stringify(m.payload) };
    return {};
  });

  return {
    intent: match.intent?.displayName ?? "unknown",
    confidence: match.confidence ?? 0,
    fulfillment_text: qr.responseMessages?.[0]?.text?.text?.[0] ?? "",
    messages,
    is_handoff: false,
    session_id: params.sessionId,
  };
}

// ── Public API ───────────────────────────────────────────────────

/**
 * detectIntent — routes to ES or CX based on config.agent_type.
 * Returns DialogflowResult with is_handoff=true if the matched intent matches handoff_intent.
 */
export async function detectIntent(params: {
  text: string;
  sessionId: string;
  languageCode?: string;
  config: {
    project_id: string;
    agent_type: "es" | "cx";
    cx_location?: string | null;
    cx_agent_id?: string | null;
    handoff_intent: string;
    credentials: Record<string, unknown>;
  };
}): Promise<DialogflowResult> {
  const { text, sessionId, languageCode = "en", config } = params;
  const sa = config.credentials as unknown as ServiceAccount;

  let result: DialogflowResult;

  if (config.agent_type === "cx") {
    if (!config.cx_location || !config.cx_agent_id) {
      throw new Error("CX agent requires cx_location and cx_agent_id");
    }
    result = await detectIntentCX({
      projectId: config.project_id,
      location: config.cx_location,
      agentId: config.cx_agent_id,
      sessionId,
      text,
      languageCode,
      credentials: sa,
    });
  } else {
    result = await detectIntentES({
      projectId: config.project_id,
      sessionId,
      text,
      languageCode,
      credentials: sa,
    });
  }

  result.is_handoff =
    result.intent.toLowerCase() === config.handoff_intent.toLowerCase() ||
    result.intent.toLowerCase().includes("handoff") ||
    result.intent.toLowerCase().includes("human");

  return result;
}

/**
 * buildInteractiveMessage — converts a DialogflowMessage to content_type + content_attributes
 * for storage in the messages table.
 */
export function buildInteractiveMessage(msg: DialogflowMessage): {
  content_type: "text" | "buttons" | "cards";
  content_attributes: Record<string, unknown>;
  body: string;
} {
  if (msg.card) {
    return {
      content_type: "cards",
      content_attributes: { items: [msg.card] },
      body: msg.card.title,
    };
  }
  if (msg.buttons && msg.buttons.length > 0) {
    return {
      content_type: "buttons",
      content_attributes: { items: msg.buttons },
      body: "Please choose an option:",
    };
  }
  return {
    content_type: "text",
    content_attributes: {},
    body: msg.text ?? "",
  };
}
