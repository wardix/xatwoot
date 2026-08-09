import React, { useState, useEffect } from "react";

interface CallLog {
  id: number;
  call_sid: string;
  direction: "inbound" | "outbound";
  status: string;
  to_number: string;
  from_number: string;
  duration_seconds: number;
  created_at: string;
  agent_name?: string;
}

interface VoiceCallPanelProps {
  conversationId?: number;
  contactId: number;
  contactName: string;
  phoneNumber?: string;
}

const AUTH_TOKEN = localStorage.getItem("auth_token") ?? "";
const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${AUTH_TOKEN}` });

export default function VoiceCallPanel({
  conversationId,
  contactId,
  contactName,
  phoneNumber = "+15005550001",
}: VoiceCallPanelProps) {
  const [callState, setCallState] = useState<"idle" | "connecting" | "in-call" | "ended">("idle");
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [callLogs, setCallLogs] = useState<CallLog[]>([]);
  const [activeCallSid, setActiveCallSid] = useState<string | null>(null);

  // Timer for active call duration
  useEffect(() => {
    let timer: any;
    if (callState === "in-call") {
      timer = setInterval(() => setCallDuration((prev) => prev + 1), 1000);
    } else {
      setCallDuration(0);
    }
    return () => clearInterval(timer);
  }, [callState]);

  const fetchCallLogs = async () => {
    try {
      const q = conversationId ? `?conversation_id=${conversationId}` : "";
      const res = await fetch(`/api/v1/voice/logs${q}`, { headers: headers() });
      const json = await res.json();
      setCallLogs(json.logs ?? []);
    } catch (e) {
      console.error("Failed to load call logs", e);
    }
  };

  useEffect(() => {
    fetchCallLogs();
  }, [conversationId]);

  const handleStartCall = async () => {
    setCallState("connecting");
    try {
      const res = await fetch("/api/v1/voice/call", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          contact_id: contactId,
          conversation_id: conversationId,
          phone_number: phoneNumber,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      setActiveCallSid(data.call_sid);
      // Simulate WebRTC call connection
      setTimeout(() => setCallState("in-call"), 1500);
    } catch (err) {
      console.error("Call failed", err);
      setCallState("idle");
    }
  };

  const handleEndCall = () => {
    setCallState("ended");
    setTimeout(() => {
      setCallState("idle");
      setActiveCallSid(null);
      fetchCallLogs();
    }, 1500);
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  return (
    <div style={s.panel}>
      <div style={s.header}>
        <span style={s.title}>📞 VoIP Telephony (Twilio WebRTC)</span>
      </div>

      {/* Target Contact Info & Dialer */}
      <div style={s.contactCard}>
        <div>
          <div style={s.contactName}>{contactName}</div>
          <div style={s.phoneNumber}>{phoneNumber}</div>
        </div>

        {callState === "idle" && (
          <button id="initiate-call-btn" style={s.callBtn} onClick={handleStartCall}>
            📞 Call Now
          </button>
        )}
      </div>

      {/* Active Call UI Modal / Widget */}
      {callState !== "idle" && (
        <div style={s.activeCallWidget}>
          <div style={s.statusContainer}>
            <div
              style={{
                ...s.statusDot,
                background:
                  callState === "connecting"
                    ? "#f59e0b"
                    : callState === "in-call"
                    ? "#34d399"
                    : "#f87171",
              }}
            />
            <span style={s.callStatusText}>
              {callState === "connecting"
                ? "Ringing / Dialing..."
                : callState === "in-call"
                ? `Connected (${formatTime(callDuration)})`
                : "Call Ended"}
            </span>
          </div>

          <div style={s.controlsRow}>
            {callState === "in-call" && (
              <button
                style={{ ...s.controlBtn, background: isMuted ? "#f59e0b" : "#334155" }}
                onClick={() => setIsMuted(!isMuted)}
              >
                {isMuted ? "🎙️ Unmute" : "🔇 Mute"}
              </button>
            )}

            <button style={s.endCallBtn} onClick={handleEndCall}>
              🛑 End Call
            </button>
          </div>
        </div>
      )}

      {/* Call History Logs */}
      <div style={s.logsSection}>
        <div style={s.logsTitle}>📋 Call Logs</div>
        {callLogs.length === 0 ? (
          <div style={s.empty}>No call history for this contact</div>
        ) : (
          <div style={s.logList}>
            {callLogs.map((log) => (
              <div key={log.id} style={s.logCard}>
                <div>
                  <span style={s.logDirection}>
                    {log.direction === "outbound" ? "↗ Outbound" : "↙ Inbound"}
                  </span>
                  <span style={s.logStatus}>{log.status}</span>
                </div>
                <div style={s.logMeta}>
                  <span>⏱ {log.duration_seconds}s</span>
                  <span>📅 {new Date(log.created_at).toLocaleTimeString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  panel: { background: "#1e293b", border: "1px solid #334155", borderRadius: 12, padding: "1.25rem", color: "#e2e8f0", fontFamily: "'Inter', sans-serif" },
  header: { marginBottom: "1rem" },
  title: { fontSize: "0.95rem", fontWeight: 700, color: "#60a5fa" },
  contactCard: { display: "flex", justifyContent: "space-between", alignItems: "center", background: "#0f172a", borderRadius: 10, padding: "0.85rem 1rem", border: "1px solid #334155" },
  contactName: { fontWeight: 700, fontSize: "0.95rem" },
  phoneNumber: { color: "#94a3b8", fontSize: "0.82rem", marginTop: 2 },
  callBtn: { background: "linear-gradient(135deg, #059669, #10b981)", color: "#fff", border: "none", borderRadius: 8, padding: "0.5rem 1rem", fontWeight: 600, cursor: "pointer", fontSize: "0.85rem" },
  activeCallWidget: { marginTop: "1rem", background: "#0f172a", border: "1px solid #3b82f6", borderRadius: 10, padding: "1rem", display: "flex", flexDirection: "column", gap: "0.75rem", alignItems: "center" },
  statusContainer: { display: "flex", alignItems: "center", gap: "0.5rem" },
  statusDot: { width: 10, height: 10, borderRadius: "50%" },
  callStatusText: { fontWeight: 600, fontSize: "0.9rem" },
  controlsRow: { display: "flex", gap: "0.75rem" },
  controlBtn: { color: "#fff", border: "none", borderRadius: 6, padding: "0.4rem 0.85rem", cursor: "pointer", fontSize: "0.8rem" },
  endCallBtn: { background: "#dc2626", color: "#fff", border: "none", borderRadius: 6, padding: "0.4rem 0.85rem", fontWeight: 600, cursor: "pointer", fontSize: "0.8rem" },
  logsSection: { marginTop: "1.25rem" },
  logsTitle: { fontSize: "0.85rem", fontWeight: 700, color: "#94a3b8", marginBottom: "0.5rem" },
  empty: { color: "#475569", fontSize: "0.8rem", textAlign: "center", padding: "0.5rem" },
  logList: { display: "flex", flexDirection: "column", gap: "0.4rem" },
  logCard: { background: "#0f172a", borderRadius: 6, padding: "0.5rem 0.75rem", border: "1px solid #334155", display: "flex", justifyContent: "space-between", fontSize: "0.78rem" },
  logDirection: { fontWeight: 600, color: "#60a5fa", marginRight: 8 },
  logStatus: { color: "#34d399" },
  logMeta: { color: "#64748b", display: "flex", gap: 10 },
};
