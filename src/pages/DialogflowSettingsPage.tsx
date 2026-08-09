import React, { useEffect, useState, useRef } from "react";

interface DialogflowConfig {
  id: number;
  inbox_id: number;
  inbox_name?: string;
  project_id: string;
  agent_type: "es" | "cx";
  cx_location?: string;
  cx_agent_id?: string;
  handoff_intent: string;
  enabled: boolean;
  credentials: { client_email: string; masked: boolean };
}

const AUTH_TOKEN = localStorage.getItem("auth_token") ?? "";
const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${AUTH_TOKEN}` });

const DEFAULT_FORM = {
  inbox_id: "",
  agent_type: "es" as "es" | "cx",
  cx_location: "",
  cx_agent_id: "",
  handoff_intent: "handoff",
};

export default function DialogflowSettingsPage() {
  const [configs, setConfigs] = useState<DialogflowConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [credentialsJson, setCredentialsJson] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const fetch_ = async (url: string, opts?: RequestInit) =>
    fetch(url, { ...opts, headers: { ...headers(), ...(opts?.headers ?? {}) } });

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch_("/api/v1/conversations/dialogflow/configs");
      const j = await res.json();
      setConfigs(j.configs ?? []);
    } catch { setError("Failed to load configs"); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      setCredentialsJson(text);
      try { JSON.parse(text); setJsonError(null); } catch { setJsonError("Invalid JSON file"); }
    };
    reader.readAsText(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true); setError(null);
    let creds: any;
    try { creds = JSON.parse(credentialsJson); } catch { setError("Invalid service account JSON"); setSaving(false); return; }

    try {
      const res = await fetch_("/api/v1/conversations/dialogflow/configs", {
        method: "POST",
        body: JSON.stringify({
          inbox_id: Number(form.inbox_id),
          credentials: creds,
          agent_type: form.agent_type,
          cx_location: form.cx_location || undefined,
          cx_agent_id: form.cx_agent_id || undefined,
          handoff_intent: form.handoff_intent,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setShowForm(false);
      setForm(DEFAULT_FORM);
      setCredentialsJson("");
      await load();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const handleToggle = async (cfg: DialogflowConfig) => {
    await fetch_(`/api/v1/conversations/dialogflow/configs/${cfg.inbox_id}/toggle`, {
      method: "PATCH",
      body: JSON.stringify({ enabled: !cfg.enabled }),
    });
    await load();
  };

  const handleDelete = async (cfg: DialogflowConfig) => {
    if (!confirm(`Remove Dialogflow from inbox ${cfg.inbox_name ?? cfg.inbox_id}?`)) return;
    await fetch_(`/api/v1/conversations/dialogflow/configs/${cfg.inbox_id}`, { method: "DELETE" });
    await load();
  };

  return (
    <div style={s.page}>
      <div style={s.header}>
        <div>
          <h1 style={s.title}>🤖 Dialogflow Integration</h1>
          <p style={s.subtitle}>Connect Dialogflow ES/CX agents for intent-based routing and interactive chatbots</p>
        </div>
        <button id="add-dialogflow-btn" style={s.primaryBtn} onClick={() => setShowForm(true)}>
          + Connect Agent
        </button>
      </div>

      {error && (
        <div style={s.errorBanner}>
          ⚠️ {error}
          <button onClick={() => setError(null)} style={s.dismissBtn}>✕</button>
        </div>
      )}

      {/* Create / Edit Form Modal */}
      {showForm && (
        <div style={s.overlay}>
          <div style={s.modal}>
            <h2 style={s.modalTitle}>Connect Dialogflow Agent</h2>
            <form onSubmit={handleSubmit} style={s.form}>
              <label style={s.label}>Inbox ID *</label>
              <input id="df-inbox-id" style={s.input} type="number" required value={form.inbox_id}
                placeholder="Inbox ID to attach Dialogflow to"
                onChange={e => setForm({ ...form, inbox_id: e.target.value })} />

              <label style={s.label}>Agent Type</label>
              <select id="df-agent-type" style={s.input} value={form.agent_type}
                onChange={e => setForm({ ...form, agent_type: e.target.value as "es" | "cx" })}>
                <option value="es">Dialogflow ES (Essentials)</option>
                <option value="cx">Dialogflow CX</option>
              </select>

              {form.agent_type === "cx" && (<>
                <label style={s.label}>CX Location *</label>
                <input id="df-cx-location" style={s.input} value={form.cx_location}
                  placeholder="e.g. us-central1"
                  onChange={e => setForm({ ...form, cx_location: e.target.value })} />
                <label style={s.label}>CX Agent ID *</label>
                <input id="df-cx-agent-id" style={s.input} value={form.cx_agent_id}
                  placeholder="Agent UUID"
                  onChange={e => setForm({ ...form, cx_agent_id: e.target.value })} />
              </>)}

              <label style={s.label}>Handoff Intent Name</label>
              <input id="df-handoff-intent" style={s.input} value={form.handoff_intent}
                placeholder="e.g. handoff, transfer.human"
                onChange={e => setForm({ ...form, handoff_intent: e.target.value })} />

              <label style={s.label}>Service Account JSON *</label>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                <button type="button" style={s.uploadBtn} onClick={() => fileRef.current?.click()}>
                  📂 Upload JSON Key
                </button>
                <span style={{ color: "#64748b", fontSize: "0.8rem" }}>
                  {credentialsJson ? "✅ Key loaded" : "No file selected"}
                </span>
              </div>
              <input ref={fileRef} type="file" accept=".json" style={{ display: "none" }} onChange={handleFileUpload} />
              {jsonError && <div style={{ color: "#f87171", fontSize: "0.8rem" }}>{jsonError}</div>}
              <textarea id="df-credentials-json" style={{ ...s.input, minHeight: 80, fontSize: "0.75rem", fontFamily: "monospace", resize: "vertical" }}
                placeholder="Or paste service account JSON here..."
                value={credentialsJson}
                onChange={e => { setCredentialsJson(e.target.value); try { JSON.parse(e.target.value); setJsonError(null); } catch { setJsonError("Invalid JSON"); } }}
              />

              <div style={s.formActions}>
                <button type="button" style={s.secondaryBtn}
                  onClick={() => { setShowForm(false); setForm(DEFAULT_FORM); setCredentialsJson(""); }}>
                  Cancel
                </button>
                <button id="save-dialogflow-btn" type="submit" style={s.primaryBtn} disabled={saving || !!jsonError}>
                  {saving ? "Saving…" : "Connect Agent"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Config Cards */}
      {loading ? (
        <div style={s.empty}>Loading…</div>
      ) : configs.length === 0 ? (
        <div style={s.emptyState}>
          <div style={{ fontSize: 52 }}>🤖</div>
          <p>No Dialogflow agents connected yet.</p>
          <p style={{ color: "#64748b", fontSize: "0.85rem" }}>Upload a service account JSON key to get started.</p>
        </div>
      ) : (
        <div style={s.grid}>
          {configs.map(cfg => (
            <div key={cfg.id} style={s.card}>
              <div style={s.cardHeader}>
                <span style={s.agentBadge}>{cfg.agent_type.toUpperCase()}</span>
                <span style={{
                  ...s.statusDot,
                  background: cfg.enabled ? "#34d399" : "#64748b",
                }}>
                  {cfg.enabled ? "● Active" : "● Inactive"}
                </span>
              </div>

              <h3 style={s.cardTitle}>📦 {cfg.project_id}</h3>
              <div style={s.cardRow}>🔗 Inbox ID: <strong>{cfg.inbox_name ?? cfg.inbox_id}</strong></div>
              <div style={s.cardRow}>🎯 Handoff intent: <code style={s.code}>{cfg.handoff_intent}</code></div>
              <div style={s.cardRow}>🔑 Account: <span style={s.muted}>{cfg.credentials?.client_email}</span></div>
              {cfg.cx_location && <div style={s.cardRow}>🌍 Region: <span style={s.muted}>{cfg.cx_location}</span></div>}

              <div style={s.cardActions}>
                <button
                  id={`toggle-df-${cfg.inbox_id}`}
                  style={{ ...s.smallBtn, color: cfg.enabled ? "#f97316" : "#34d399" }}
                  onClick={() => handleToggle(cfg)}
                >
                  {cfg.enabled ? "Disable" : "Enable"}
                </button>
                <button
                  id={`delete-df-${cfg.inbox_id}`}
                  style={s.dangerBtn}
                  onClick={() => handleDelete(cfg)}
                >
                  🗑 Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Info box */}
      <div style={s.infoBox}>
        <div style={s.infoTitle}>ℹ️ How it works</div>
        <ul style={s.infoList}>
          <li>Incoming messages are sent to Dialogflow before reaching agents.</li>
          <li>Dialogflow replies with text, buttons, or cards (interactive messages).</li>
          <li>If the matched intent is <code style={s.code}>{'"handoff"'}</code> (configurable), the conversation is auto-assigned to an available human agent.</li>
          <li>Use <code style={s.code}>POST /api/v1/conversations/:id/dialogflow-reply</code> to trigger processing.</li>
        </ul>
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: { padding: "2rem", fontFamily: "'Inter', sans-serif", background: "#0f172a", minHeight: "100vh", color: "#e2e8f0" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "2rem" },
  title: { margin: 0, fontSize: "1.75rem", fontWeight: 700, background: "linear-gradient(135deg, #34d399, #60a5fa)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" },
  subtitle: { margin: "0.25rem 0 0", color: "#64748b", fontSize: "0.88rem" },
  primaryBtn: { background: "linear-gradient(135deg, #059669, #0d9488)", color: "#fff", border: "none", borderRadius: 10, padding: "0.65rem 1.4rem", fontWeight: 600, cursor: "pointer" },
  secondaryBtn: { background: "transparent", color: "#94a3b8", border: "1px solid #334155", borderRadius: 10, padding: "0.65rem 1.4rem", fontWeight: 600, cursor: "pointer" },
  uploadBtn: { background: "#1e293b", color: "#94a3b8", border: "1px solid #334155", borderRadius: 8, padding: "0.5rem 1rem", cursor: "pointer", fontSize: "0.85rem" },
  smallBtn: { background: "#1e293b", border: "1px solid #334155", borderRadius: 7, padding: "0.35rem 0.85rem", cursor: "pointer", fontSize: "0.8rem" },
  dangerBtn: { background: "transparent", color: "#f87171", border: "1px solid #7f1d1d44", borderRadius: 7, padding: "0.35rem 0.85rem", cursor: "pointer", fontSize: "0.8rem" },
  errorBanner: { background: "#7f1d1d44", border: "1px solid #991b1b", color: "#fca5a5", borderRadius: 10, padding: "0.75rem 1rem", marginBottom: "1.5rem", display: "flex", justifyContent: "space-between" },
  dismissBtn: { background: "transparent", border: "none", color: "#fca5a5", cursor: "pointer" },
  overlay: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 },
  modal: { background: "#1e293b", borderRadius: 16, padding: "2rem", width: "100%", maxWidth: 540, border: "1px solid #334155", boxShadow: "0 25px 80px rgba(0,0,0,0.6)", maxHeight: "90vh", overflowY: "auto" },
  modalTitle: { margin: "0 0 1.5rem", fontSize: "1.3rem", fontWeight: 700 },
  form: { display: "flex", flexDirection: "column", gap: "0.75rem" },
  label: { fontSize: "0.85rem", fontWeight: 600, color: "#94a3b8" },
  input: { background: "#0f172a", border: "1px solid #334155", borderRadius: 8, padding: "0.6rem 0.9rem", color: "#e2e8f0", fontSize: "0.9rem", width: "100%", boxSizing: "border-box" as const },
  formActions: { display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "0.5rem" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: "1.25rem" },
  card: { background: "#1e293b", border: "1px solid #334155", borderRadius: 14, padding: "1.25rem" },
  cardHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" },
  agentBadge: { fontSize: "0.75rem", fontWeight: 700, background: "#0f172a", border: "1px solid #334155", borderRadius: 6, padding: "0.2rem 0.65rem", color: "#60a5fa" },
  statusDot: { fontSize: "0.75rem", fontWeight: 600, padding: "0.2rem 0.65rem", borderRadius: 20, color: "#fff" },
  cardTitle: { margin: "0 0 0.6rem", fontSize: "0.95rem", fontWeight: 700 },
  cardRow: { fontSize: "0.82rem", color: "#94a3b8", marginBottom: "0.3rem" },
  code: { fontFamily: "monospace", background: "#0f172a", padding: "0.1rem 0.4rem", borderRadius: 4, fontSize: "0.8rem" },
  muted: { color: "#64748b" },
  cardActions: { display: "flex", gap: "0.5rem", marginTop: "1rem" },
  empty: { color: "#475569", padding: "2rem", textAlign: "center" },
  emptyState: { textAlign: "center", color: "#94a3b8", padding: "4rem 2rem" },
  infoBox: { marginTop: "2.5rem", background: "#1e293b", border: "1px solid #334155", borderRadius: 12, padding: "1.25rem" },
  infoTitle: { fontWeight: 700, fontSize: "0.95rem", marginBottom: "0.75rem", color: "#60a5fa" },
  infoList: { margin: 0, paddingLeft: "1.25rem", color: "#94a3b8", fontSize: "0.85rem", lineHeight: 1.8 },
};
