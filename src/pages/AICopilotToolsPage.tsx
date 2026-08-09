import React, { useEffect, useState } from "react";

interface AITool {
  id: number;
  name: string;
  description: string;
  endpoint_url: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers: Record<string, string>;
  parameters_schema: Record<string, unknown>;
  enabled: boolean;
  created_at: string;
}

const AUTH_TOKEN = localStorage.getItem("auth_token") ?? "";
const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${AUTH_TOKEN}` });

const DEFAULT_FORM = {
  name: "",
  description: "",
  endpoint_url: "",
  method: "POST" as "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  headers_json: "{}",
  schema_json: JSON.stringify(
    {
      type: "object",
      properties: {
        order_id: { type: "string", description: "The order ID to lookup" },
      },
      required: ["order_id"],
    },
    null,
    2
  ),
};

export default function AICopilotToolsPage() {
  const [tools, setTools] = useState<AITool[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTools = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/conversations/tools", { headers: headers() });
      const json = await res.json();
      setTools(json.tools ?? []);
    } catch {
      setError("Failed to load AI Tool Registry");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTools();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    let parsedHeaders = {};
    let parsedSchema = {};
    try {
      parsedHeaders = JSON.parse(form.headers_json);
    } catch {
      setError("Invalid Headers JSON");
      setSaving(false);
      return;
    }
    try {
      parsedSchema = JSON.parse(form.schema_json);
    } catch {
      setError("Invalid Parameters Schema JSON");
      setSaving(false);
      return;
    }

    try {
      const res = await fetch("/api/v1/conversations/tools", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          name: form.name,
          description: form.description,
          endpoint_url: form.endpoint_url,
          method: form.method,
          headers: parsedHeaders,
          parameters_schema: parsedSchema,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setShowForm(false);
      setForm(DEFAULT_FORM);
      await fetchTools();
    } catch (err: any) {
      setError(err.message ?? "Failed to create tool");
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (tool: AITool) => {
    await fetch(`/api/v1/conversations/tools/${tool.id}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ enabled: !tool.enabled }),
    });
    await fetchTools();
  };

  const handleDelete = async (tool: AITool) => {
    if (!confirm(`Delete AI Tool capability "${tool.name}"?`)) return;
    await fetch(`/api/v1/conversations/tools/${tool.id}`, {
      method: "DELETE",
      headers: headers(),
    });
    await fetchTools();
  };

  return (
    <div style={s.page}>
      <div style={s.header}>
        <div>
          <h1 style={s.title}>🛠️ AI Copilot Tool Registry</h1>
          <p style={s.subtitle}>
            Register external API capabilities that Autonomous AI Agents can invoke during conversations
          </p>
        </div>
        <button id="add-tool-btn" style={s.primaryBtn} onClick={() => setShowForm(true)}>
          + Register New Tool
        </button>
      </div>

      {error && (
        <div style={s.errorBanner}>
          ⚠️ {error}
          <button onClick={() => setError(null)} style={s.dismissBtn}>✕</button>
        </div>
      )}

      {/* Register Tool Modal Form */}
      {showForm && (
        <div style={s.overlay}>
          <div style={s.modal}>
            <h2 style={s.modalTitle}>Register AI Tool Capability</h2>
            <form onSubmit={handleSubmit} style={s.form}>
              <label style={s.label}>Tool Name * (Unique identifier for LLM function calling)</label>
              <input
                id="tool-name"
                style={s.input}
                required
                placeholder="e.g. check_order_status, cancel_subscription"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value.replace(/\s+/g, "_") })}
              />

              <label style={s.label}>Description * (Used by AI to select when to invoke)</label>
              <textarea
                id="tool-description"
                style={{ ...s.input, minHeight: 60, resize: "vertical" }}
                required
                placeholder="e.g. Fetches shipping status and order details using order_id"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />

              <div style={{ display: "grid", gridTemplateColumns: "100px 1fr", gap: "0.5rem" }}>
                <div>
                  <label style={s.label}>HTTP Method</label>
                  <select
                    id="tool-method"
                    style={s.input}
                    value={form.method}
                    onChange={(e) => setForm({ ...form, method: e.target.value as any })}
                  >
                    <option value="POST">POST</option>
                    <option value="GET">GET</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                </div>

                <div>
                  <label style={s.label}>Endpoint URL *</label>
                  <input
                    id="tool-endpoint-url"
                    style={s.input}
                    required
                    type="url"
                    placeholder="https://api.yourcompany.com/v1/orders/status"
                    value={form.endpoint_url}
                    onChange={(e) => setForm({ ...form, endpoint_url: e.target.value })}
                  />
                </div>
              </div>

              <label style={s.label}>HTTP Headers (JSON)</label>
              <input
                id="tool-headers"
                style={{ ...s.input, fontFamily: "monospace", fontSize: "0.8rem" }}
                placeholder='{"Authorization": "Bearer token_secret"}'
                value={form.headers_json}
                onChange={(e) => setForm({ ...form, headers_json: e.target.value })}
              />

              <label style={s.label}>Parameters Schema (JSON Schema format)</label>
              <textarea
                id="tool-schema"
                style={{ ...s.input, minHeight: 120, fontFamily: "monospace", fontSize: "0.78rem", resize: "vertical" }}
                required
                value={form.schema_json}
                onChange={(e) => setForm({ ...form, schema_json: e.target.value })}
              />

              <div style={s.formActions}>
                <button
                  type="button"
                  style={s.secondaryBtn}
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </button>
                <button id="save-tool-btn" type="submit" style={s.primaryBtn} disabled={saving}>
                  {saving ? "Registering…" : "Register Tool"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Tool List Grid */}
      {loading ? (
        <div style={s.empty}>Loading AI tools…</div>
      ) : tools.length === 0 ? (
        <div style={s.emptyState}>
          <div style={{ fontSize: 52 }}>🛠️</div>
          <p>No AI tool capabilities registered.</p>
          <p style={{ color: "#64748b", fontSize: "0.85rem" }}>
            Register tools so Autonomous AI Copilot can execute actions automatically.
          </p>
        </div>
      ) : (
        <div style={s.grid}>
          {tools.map((tool) => (
            <div key={tool.id} style={s.card}>
              <div style={s.cardHeader}>
                <span style={s.methodBadge}>{tool.method}</span>
                <span style={{
                  ...s.statusBadge,
                  background: tool.enabled ? "#05966922" : "#64748b22",
                  color: tool.enabled ? "#34d399" : "#94a3b8",
                }}>
                  {tool.enabled ? "Active" : "Disabled"}
                </span>
              </div>

              <h3 style={s.cardTitle}><code>{tool.name}</code></h3>
              <p style={s.cardDesc}>{tool.description}</p>
              <div style={s.cardUrl}>🔗 {tool.endpoint_url}</div>

              <div style={s.cardActions}>
                <button
                  id={`test-tool-${tool.id}`}
                  style={{ ...s.smallBtn, color: "#a78bfa" }}
                  onClick={async () => {
                    const res = await fetch(`/api/v1/conversations/tools/${tool.id}/execute`, {
                      method: "POST",
                      headers: headers(),
                      body: JSON.stringify({ arguments: { test: true } }),
                    });
                    const json = await res.json();
                    alert(json.summary ?? "Test execution complete");
                  }}
                >
                  ▶ Test Execution
                </button>
                <button
                  id={`toggle-tool-${tool.id}`}
                  style={{ ...s.smallBtn, color: tool.enabled ? "#f97316" : "#34d399" }}
                  onClick={() => handleToggle(tool)}
                >
                  {tool.enabled ? "Disable" : "Enable"}
                </button>
                <button
                  id={`delete-tool-${tool.id}`}
                  style={s.dangerBtn}
                  onClick={() => handleDelete(tool)}
                >
                  🗑 Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: { padding: "2rem", fontFamily: "'Inter', sans-serif", background: "#0f172a", minHeight: "100vh", color: "#e2e8f0" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "2rem" },
  title: { margin: 0, fontSize: "1.75rem", fontWeight: 700, background: "linear-gradient(135deg, #a78bfa, #38bdf8)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" },
  subtitle: { margin: "0.25rem 0 0", color: "#64748b", fontSize: "0.88rem" },
  primaryBtn: { background: "linear-gradient(135deg, #7c3aed, #0284c7)", color: "#fff", border: "none", borderRadius: 10, padding: "0.65rem 1.4rem", fontWeight: 600, cursor: "pointer" },
  secondaryBtn: { background: "transparent", color: "#94a3b8", border: "1px solid #334155", borderRadius: 10, padding: "0.65rem 1.4rem", fontWeight: 600, cursor: "pointer" },
  smallBtn: { background: "#1e293b", border: "1px solid #334155", borderRadius: 7, padding: "0.35rem 0.85rem", cursor: "pointer", fontSize: "0.8rem" },
  dangerBtn: { background: "transparent", color: "#f87171", border: "1px solid #7f1d1d44", borderRadius: 7, padding: "0.35rem 0.85rem", cursor: "pointer", fontSize: "0.8rem" },
  errorBanner: { background: "#7f1d1d44", border: "1px solid #991b1b", color: "#fca5a5", borderRadius: 10, padding: "0.75rem 1rem", marginBottom: "1.5rem", display: "flex", justifyContent: "space-between" },
  dismissBtn: { background: "transparent", border: "none", color: "#fca5a5", cursor: "pointer" },
  overlay: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 },
  modal: { background: "#1e293b", borderRadius: 16, padding: "2rem", width: "100%", maxWidth: 540, border: "1px solid #334155", boxShadow: "0 25px 80px rgba(0,0,0,0.6)", maxHeight: "90vh", overflowY: "auto" },
  modalTitle: { margin: "0 0 1.5rem", fontSize: "1.3rem", fontWeight: 700 },
  form: { display: "flex", flexDirection: "column", gap: "0.85rem" },
  label: { fontSize: "0.85rem", fontWeight: 600, color: "#94a3b8" },
  input: { background: "#0f172a", border: "1px solid #334155", borderRadius: 8, padding: "0.6rem 0.9rem", color: "#e2e8f0", fontSize: "0.9rem", width: "100%", boxSizing: "border-box" as const },
  formActions: { display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "0.5rem" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: "1.25rem" },
  card: { background: "#1e293b", border: "1px solid #334155", borderRadius: 14, padding: "1.25rem" },
  cardHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" },
  methodBadge: { fontSize: "0.75rem", fontWeight: 700, background: "#0f172a", border: "1px solid #334155", borderRadius: 6, padding: "0.2rem 0.65rem", color: "#a78bfa" },
  statusBadge: { fontSize: "0.75rem", fontWeight: 600, borderRadius: 6, padding: "0.2rem 0.65rem" },
  cardTitle: { margin: "0 0 0.5rem", fontSize: "1rem", fontWeight: 700 },
  cardDesc: { color: "#94a3b8", fontSize: "0.85rem", margin: "0 0 0.75rem", lineHeight: 1.5 },
  cardUrl: { fontFamily: "monospace", fontSize: "0.8rem", color: "#64748b", wordBreak: "break-all", marginBottom: "1rem" },
  cardActions: { display: "flex", gap: "0.5rem" },
  empty: { color: "#475569", padding: "2rem", textAlign: "center" },
  emptyState: { textAlign: "center", color: "#94a3b8", padding: "4rem 2rem" },
};
