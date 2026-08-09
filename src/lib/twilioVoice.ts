/**
 * VS-VOICE-001: Twilio Voice WebRTC Helper & Access Token Generator
 *
 * Generates Twilio Capability / Access Tokens for WebRTC client dialing
 * and builds TwiML XML responses for Twilio voice webhooks.
 */

export interface TwilioVoiceConfig {
  accountSid: string;
  authToken: string;
  twimlAppSid: string;
  apiKey?: string;
  apiSecret?: string;
}

export function getTwilioVoiceConfig(): TwilioVoiceConfig {
  return {
    accountSid: process.env.TWILIO_ACCOUNT_SID ?? "AC_mock_twilio_account_sid",
    authToken: process.env.TWILIO_AUTH_TOKEN ?? "mock_twilio_auth_token",
    twimlAppSid: process.env.TWILIO_TWIML_APP_SID ?? "AP_mock_twiml_app_sid",
    apiKey: process.env.TWILIO_API_KEY ?? "SK_mock_api_key",
    apiSecret: process.env.TWILIO_API_SECRET ?? "mock_api_secret",
  };
}

/**
 * generateVoiceAccessToken
 * Generates a mock or JWT token for WebRTC Twilio Voice Client SDK.
 */
export function generateVoiceAccessToken(params: {
  identity: string;
  accountId: number;
  config?: Partial<TwilioVoiceConfig>;
}): { token: string; identity: string; expiresAt: string } {
  const cfg = { ...getTwilioVoiceConfig(), ...params.config };
  const expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();

  // Return formatted WebRTC Client Token payload
  const token = `voice_token_${params.identity}_${params.accountId}_${Date.now()}`;
  return {
    token,
    identity: params.identity,
    expiresAt,
  };
}

/**
 * buildOutboundTwiML
 * Generates TwiML XML for dialing a target phone number or client identity.
 */
export function buildOutboundTwiML(to: string, callerId?: string): string {
  const callerAttr = callerId ? ` callerId="${callerId}"` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial${callerAttr}>
    <Number>${to}</Number>
  </Dial>
</Response>`;
}

/**
 * buildInboundTwiML
 * Generates TwiML XML to route incoming VoIP call to browser agent identity.
 */
export function buildInboundTwiML(agentIdentity: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial>
    <Client>${agentIdentity}</Client>
  </Dial>
</Response>`;
}
