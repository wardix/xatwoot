import React, { useEffect, useState } from "react";

interface WebhookSubscription {
  id: number;
  url: string;
  subscriptions: string[];
  secret_token: string | null;
  enabled: boolean;
  created_at: string;
}

const AVAILABLE_EVENTS = [
  "message.created",
  "message.updated",
  "conversation.created",
  "conversation.updated",
  "conversation.resolved",
  "contact.created",
  "contact.updated",
];

const ACCOUNT_ID = 1;
const AUTH_TOKEN = localStorage.getItem("auth_token") ?? "";
const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${AUTH_TOKEN}` });

export default function WebhookSubscriptionsPage() {
  const [subscriptions, setSubscriptions] = useState<WebhookSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    url: "",
    secret_token: "",
    subscriptions: ["message.created", "conversation.resolved"],
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSubscriptions = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/webhooks/subscriptions?account_id=${ACCOUNT_ID}`, { headers: headers() });
      const json = await res.json();
      setSubscriptions(json.subscriptions ?? []);
    } catch {
      setError("Failed to load webhook subscriptions");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubscriptions();
  }, []);

  const toggleEvent = (event: string) => {
    setForm((prev) => {
      const exists = prev.subscriptions.includes(event);
      return {
        ...prev,
        subscriptions: exists
          ? prev.subscriptions.filter((e) => e !== event)
          : [...prev.subscriptions, event],
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.subscriptions.length === 0) {
      setError("Please select at least one event subscription");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/webhooks/subscriptions", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          account_id: ACCOUNT_ID,
          url: form.url,
          secret_token: form.secret_token || undefined,
          subscriptions: form.subscriptions,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setShowForm(false);
      setForm({ url: "", secret_token: "", subscriptions: ["message.created", "conversation.resolved"] });
      await fetchSubscriptions();
    } catch (e: any) {
      setError(e.message ?? "Failed to create subscription");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnable = async (sub: WebhookSubscription) => {
    await fetch(`/api/v1/webhooks/subscriptions/${sub.id}`, {
      method: "PATCH",
      headers: headers(),
      body: JSON.stringify({ account_id: ACCOUNT_ID, enabled: !sub.enabled }),
    });
    await fetchSubscriptions();
  };

  const handleDelete = async (sub: WebhookSubscription) => {
    if (!confirm(`Delete webhook endpoint "${sub.url}"?`)) return;
    await fetch(`/api/v1/webhooks/subscriptions/${sub.id}?account_id=${ACCOUNT_ID}`, {
      method: "DELETE",
      headers: headers(),
    });
    await fetchSubscriptions();
  };

  return (
    <div style={s.page}>
      <div style={s.header}>
        <div>
          <h1 style={s.title}>⚡ Outbound Webhooks</h1>
          <p style={s.subtitle}>Subscribe external endpoints to real-time Xatwoot events with HMAC verification</p>
        </div>
        <button id="add-webhook-btn" style={s.primaryBtn} onClick={() => setShowForm(true)}>
          + Add Endpoint
        </button>
      </div>

      {error && (
        <div style={s.errorBanner}>
          ⚠️ {error}
          <button onClick={() => setError(null)} style={s.dismissBtn}>✕</button>
        </div>
      )}

      {/* Modal Form */}
      {showForm && (
        <div style={s.overlay}>
          <div style={s.modal}>
            <h2 style={s.modalTitle}>Add Webhook Endpoint</h2>
            <form onSubmit={handleSubmit} style={s.form}>
              <label style={s.label}>Endpoint URL *</label>
              <input
                id="webhook-url"
                style={s.input}
                required
                type="url"
                placeholder="https://api.yourcompany.com/webhooks/xatwoot"
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />

              <label style={s.label}>Secret Token (Optional for HMAC SHA-256 Signature)</label>
              <input
                id="webhook-secret"
                style={s.input}
                placeholder="e.g. whsec_secret_token_123"
                value={form.secret_token}
                onChange={(e) => setForm({ ...form, secret_token: e.target.value })}
              />

              <label style={s.label}>Subscribed Events *</label>
              <div style={s.eventGrid}>
                {AVAILABLE_EVENTS.map((event) => {
                  const selected = form.subscriptions.includes(event);
                  return (
                    <div
                      key={event}
                      style={{
                        ...s.eventChip,
                        ...(selected ? s.eventChipSelected : {}),
                      }}
                      onClick={() => toggleEvent(event)}
                    >
                      {selected ? "✓ " : "+ "} {event}
                    </div>
                  );
                })}
              </div>

              <div style={s.formActions}>
                <button
                  type="button"
                  style={s.secondaryBtn}
                  onClick={() => setShowForm(false)}
                >
                  Cancel
                </button>
                <button id="save-webhook-btn" type="submit" style={s.primaryBtn} disabled={saving}>
                  {saving ? "Saving…" : "Add Endpoint"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subscription List */}
      {loading ? (
        <div style={s.empty}>Loading endpoints…</div>
      ) : subscriptions.length === 0 ? (
        <div style={s.emptyState}>
          <div style={{ fontSize: 52 }}>⚡</div>
          <p>No webhook endpoints registered yet.</p>
          <p style={{ color: "#64748b", fontSize: "0.85rem" }}>Register an endpoint to stream real-time events to your server.</p>
        </div>
      ) : (
        <div style={s.grid}>
          {subscriptions.map((sub) => (
            <div key={sub.id} style={s.card}>
              <div style={s.cardHeader}>
                <span style={{
                  ...s.statusBadge,
                  background: sub.enabled ? "#05966922" : "#64748b22",
                  color: sub.enabled ? "#34d399" : "#94a3b8",
                }}>
                  {sub.enabled ? "Active" : "Disabled"}
                </span>
                {sub.secret_token && <span style={s.hmacBadge}>🔒 HMAC Protected</span>}
              </div>

              <div style={s.urlText}>{sub.url}</div>

              <div style={s.eventsContainer}>
                {sub.subscriptions.map((ev) => (
                  <span key={ev} style={s.eventTag}>{ev}</span>
                ))}
              </div>

              <div style={s.cardActions}>
                <button
                  id={`toggle-webhook-${sub.id}`}
                  style={{ ...s.smallBtn, color: sub.enabled ? "#f97316" : "#34d399" }}
                  onClick={() => handleToggleEnable(sub)}
                >
                  {sub.enabled ? "Disable" : "Enable"}
                </button>
                <button
                  id={`delete-webhook-${sub.id}`}
                  style={s.dangerBtn}
                  onClick={() => handleDelete(sub)}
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
  title: { margin: 0, fontSize: "1.75rem", fontWeight: 700, background: "linear-gradient(135deg, #fbbf24, #f59e0b)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" },
  subtitle: { margin: "0.25rem 0 0", color: "#64748b", fontSize: "0.88rem" },
  primaryBtn: { background: "linear-gradient(135deg, #d97706, #b45309)", color: "#fff", border: "none", borderRadius: 10, padding: "0.65rem 1.4rem", fontWeight: 600, cursor: "pointer" },
  secondaryBtn: { background: "transparent", color: "#94a3b8", border: "1px solid #334155", borderRadius: 10, padding: "0.65rem 1.4rem", fontWeight: 600, cursor: "pointer" },
  smallBtn: { background: "#1e293b", border: "1px solid #334155", borderRadius: 7, padding: "0.35rem 0.85rem", cursor: "pointer", fontSize: "0.8rem" },
  dangerBtn: { background: "transparent", color: "#f87171", border: "1px solid #7f1d1d44", borderRadius: 7, padding: "0.35rem 0.85rem", cursor: "pointer", fontSize: "0.8rem" },
  errorBanner: { background: "#7f1d1d44", border: "1px solid #991b1b", color: "#fca5a5", borderRadius: 10, padding: "0.75rem 1rem", marginBottom: "1.5rem", display: "flex", justifyContent: "space-between" },
  dismissBtn: { background: "transparent", border: "none", color: "#fca5a5", cursor: "pointer" },
  overlay: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 },
  modal: { background: "#1e293b", borderRadius: 16, padding: "2rem", width: "100%", maxWidth: 520, border: "1px solid #334155", boxShadow: "0 25px 80px rgba(0,0,0,0.6)" },
  modalTitle: { margin: "0 0 1.5rem", fontSize: "1.3rem", fontWeight: 700 },
  form: { display: "flex", flexDirection: "column", gap: "0.85rem" },
  label: { fontSize: "0.85rem", fontWeight: 600, color: "#94a3b8" },
  input: { background: "#0f172a", border: "1px solid #334155", borderRadius: 8, padding: "0.6rem 0.9rem", color: "#e2e8f0", fontSize: "0.9rem", width: "100%", boxSizing: "border-box" as const },
  eventGrid: { display: "flex", flexWrap: "wrap", gap: "0.5rem" },
  eventChip: { background: "#0f172a", border: "1px solid #334155", borderRadius: 20, padding: "0.35rem 0.75rem", fontSize: "0.78rem", color: "#94a3b8", cursor: "pointer" },
  eventChipSelected: { background: "#d9770622", borderColor: "#f59e0b", color: "#fbbf24", fontWeight: 600 },
  formActions: { display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "0.5rem" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))", gap: "1.25rem" },
  card: { background: "#1e293b", border: "1px solid #334155", borderRadius: 14, padding: "1.25rem" },
  cardHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" },
  statusBadge: { fontSize: "0.75rem", fontWeight: 600, borderRadius: 6, padding: "0.2rem 0.65rem" },
  hmacBadge: { fontSize: "0.72rem", color: "#fbbf24", background: "#f59e0b22", borderRadius: 6, padding: "0.2rem 0.6rem", border: "1px solid #f59e0b44" },
  urlText: { fontFamily: "monospace", fontSize: "0.88rem", wordBreak: "break-all", fontWeight: 600, color: "#f8fafc", marginBottom: "0.75rem" },
  eventsContainer: { display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "1rem" },
  eventTag: { background: "#0f172a", border: "1px solid #334155", borderRadius: 4, padding: "0.15rem 0.5rem", fontSize: "0.75rem", color: "#94a3b8" },
  cardActions: { display: "flex", gap: "0.5rem" },
  empty: { color: "#475569", padding: "2rem", textAlign: "center" },
  emptyState: { textAlign: "center", color: "#94a3b8", padding: "4rem 2rem" },
};
