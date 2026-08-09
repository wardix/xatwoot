import React, { useEffect, useState } from "react";

type ChannelType = "web_widget" | "whatsapp" | "email";
type CampaignStatus = "draft" | "scheduled" | "running" | "completed" | "paused";

interface Campaign {
  id: number;
  name: string;
  message: string;
  channel_type: ChannelType;
  inbox_id: number | null;
  status: CampaignStatus;
  scheduled_at: string | null;
  created_at: string;
}

const ACCOUNT_ID = 1; // TODO: derive from auth context

const STATUS_COLORS: Record<CampaignStatus, string> = {
  draft: "#94a3b8",
  scheduled: "#60a5fa",
  running: "#f59e0b",
  completed: "#34d399",
  paused: "#f97316",
};

const CHANNEL_ICONS: Record<ChannelType, string> = {
  web_widget: "🌐",
  whatsapp: "💬",
  email: "📧",
};

const DEFAULT_FORM = {
  name: "",
  message: "",
  channel_type: "web_widget" as ChannelType,
  inbox_id: "",
  scheduled_at: "",
};

export default function CampaignsPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dispatching, setDispatching] = useState<number | null>(null);

  const fetchCampaigns = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/campaigns?account_id=${ACCOUNT_ID}`);
      const data = await res.json();
      setCampaigns(data.campaigns ?? []);
    } catch (e) {
      setError("Failed to load campaigns");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCampaigns();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: ACCOUNT_ID,
          name: form.name,
          message: form.message,
          channel_type: form.channel_type,
          inbox_id: form.inbox_id ? Number(form.inbox_id) : undefined,
          scheduled_at: form.scheduled_at || undefined,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setShowForm(false);
      setForm(DEFAULT_FORM);
      await fetchCampaigns();
    } catch (e: any) {
      setError(e.message ?? "Failed to create campaign");
    } finally {
      setSaving(false);
    }
  };

  const handleDispatch = async (campaign: Campaign) => {
    if (!confirm(`Launch campaign "${campaign.name}"? This will send messages to all audiences.`)) return;
    setDispatching(campaign.id);
    try {
      const res = await fetch(`/api/v1/campaigns/${campaign.id}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: ACCOUNT_ID }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      await fetchCampaigns();
    } catch (e: any) {
      setError(e.message ?? "Dispatch failed");
    } finally {
      setDispatching(null);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Delete this campaign?")) return;
    await fetch(`/api/v1/campaigns/${id}?account_id=${ACCOUNT_ID}`, { method: "DELETE" });
    await fetchCampaigns();
  };

  const formatDate = (d: string | null) =>
    d ? new Date(d).toLocaleString() : "–";

  return (
    <div style={styles.page}>
      {/* Header */}
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>📣 Campaigns</h1>
          <p style={styles.subtitle}>Proactive outbound blast messaging</p>
        </div>
        <button
          id="create-campaign-btn"
          style={styles.primaryBtn}
          onClick={() => setShowForm(true)}
        >
          + New Campaign
        </button>
      </div>

      {error && (
        <div style={styles.errorBanner}>
          ⚠️ {error}
          <button onClick={() => setError(null)} style={styles.dismissBtn}>✕</button>
        </div>
      )}

      {/* Create Form Modal */}
      {showForm && (
        <div style={styles.overlay}>
          <div style={styles.modal}>
            <h2 style={styles.modalTitle}>New Campaign</h2>
            <form onSubmit={handleSubmit} style={styles.form}>
              <label style={styles.label}>Campaign Name *</label>
              <input
                id="campaign-name"
                style={styles.input}
                value={form.name}
                required
                placeholder="e.g. August Newsletter"
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />

              <label style={styles.label}>Message *</label>
              <textarea
                id="campaign-message"
                style={{ ...styles.input, minHeight: 100, resize: "vertical" }}
                value={form.message}
                required
                placeholder="Write your outbound message..."
                onChange={(e) => setForm({ ...form, message: e.target.value })}
              />

              <label style={styles.label}>Channel</label>
              <select
                id="campaign-channel"
                style={styles.input}
                value={form.channel_type}
                onChange={(e) =>
                  setForm({ ...form, channel_type: e.target.value as ChannelType })
                }
              >
                <option value="web_widget">🌐 Web Widget</option>
                <option value="whatsapp">💬 WhatsApp</option>
                <option value="email">📧 Email</option>
              </select>

              <label style={styles.label}>Inbox ID (optional)</label>
              <input
                id="campaign-inbox-id"
                style={styles.input}
                type="number"
                value={form.inbox_id}
                placeholder="Leave blank for none"
                onChange={(e) => setForm({ ...form, inbox_id: e.target.value })}
              />

              <label style={styles.label}>Schedule At (optional)</label>
              <input
                id="campaign-scheduled-at"
                style={styles.input}
                type="datetime-local"
                value={form.scheduled_at}
                onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })}
              />

              <div style={styles.formActions}>
                <button
                  type="button"
                  style={styles.secondaryBtn}
                  onClick={() => { setShowForm(false); setForm(DEFAULT_FORM); }}
                >
                  Cancel
                </button>
                <button
                  id="save-campaign-btn"
                  type="submit"
                  style={styles.primaryBtn}
                  disabled={saving}
                >
                  {saving ? "Saving…" : "Create Campaign"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Campaign List */}
      {loading ? (
        <div style={styles.emptyState}>Loading campaigns…</div>
      ) : campaigns.length === 0 ? (
        <div style={styles.emptyState}>
          <div style={{ fontSize: 48 }}>📣</div>
          <p>No campaigns yet. Create your first campaign!</p>
        </div>
      ) : (
        <div style={styles.grid}>
          {campaigns.map((c) => (
            <div key={c.id} style={styles.card}>
              <div style={styles.cardHeader}>
                <span style={styles.channelBadge}>{CHANNEL_ICONS[c.channel_type]} {c.channel_type}</span>
                <span
                  style={{
                    ...styles.statusBadge,
                    background: STATUS_COLORS[c.status] + "22",
                    color: STATUS_COLORS[c.status],
                    border: `1px solid ${STATUS_COLORS[c.status]}55`,
                  }}
                >
                  {c.status}
                </span>
              </div>

              <h3 style={styles.cardTitle}>{c.name}</h3>
              <p style={styles.cardMessage}>{c.message}</p>

              {c.scheduled_at && (
                <div style={styles.cardMeta}>
                  🗓 Scheduled: {formatDate(c.scheduled_at)}
                </div>
              )}
              <div style={styles.cardMeta}>
                📅 Created: {formatDate(c.created_at)}
              </div>

              <div style={styles.cardActions}>
                {(c.status === "draft" || c.status === "scheduled" || c.status === "paused") && (
                  <button
                    id={`dispatch-campaign-${c.id}`}
                    style={styles.launchBtn}
                    disabled={dispatching === c.id}
                    onClick={() => handleDispatch(c)}
                  >
                    {dispatching === c.id ? "Launching…" : "🚀 Launch"}
                  </button>
                )}
                <button
                  id={`delete-campaign-${c.id}`}
                  style={styles.dangerBtn}
                  onClick={() => handleDelete(c.id)}
                >
                  🗑 Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    padding: "2rem",
    fontFamily: "'Inter', sans-serif",
    background: "#0f172a",
    minHeight: "100vh",
    color: "#e2e8f0",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: "2rem",
  },
  title: {
    margin: 0,
    fontSize: "1.75rem",
    fontWeight: 700,
    background: "linear-gradient(135deg, #a78bfa, #60a5fa)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
  },
  subtitle: {
    margin: "0.25rem 0 0",
    color: "#64748b",
    fontSize: "0.9rem",
  },
  primaryBtn: {
    background: "linear-gradient(135deg, #7c3aed, #2563eb)",
    color: "#fff",
    border: "none",
    borderRadius: 10,
    padding: "0.65rem 1.4rem",
    fontWeight: 600,
    cursor: "pointer",
    fontSize: "0.95rem",
    transition: "opacity 0.2s",
  },
  secondaryBtn: {
    background: "transparent",
    color: "#94a3b8",
    border: "1px solid #334155",
    borderRadius: 10,
    padding: "0.65rem 1.4rem",
    fontWeight: 600,
    cursor: "pointer",
    fontSize: "0.95rem",
  },
  launchBtn: {
    background: "linear-gradient(135deg, #059669, #0d9488)",
    color: "#fff",
    border: "none",
    borderRadius: 8,
    padding: "0.45rem 1rem",
    fontWeight: 600,
    cursor: "pointer",
    fontSize: "0.85rem",
  },
  dangerBtn: {
    background: "transparent",
    color: "#f87171",
    border: "1px solid #7f1d1d44",
    borderRadius: 8,
    padding: "0.45rem 1rem",
    fontWeight: 600,
    cursor: "pointer",
    fontSize: "0.85rem",
  },
  errorBanner: {
    background: "#7f1d1d44",
    border: "1px solid #991b1b",
    color: "#fca5a5",
    borderRadius: 10,
    padding: "0.75rem 1rem",
    marginBottom: "1.5rem",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  dismissBtn: {
    background: "transparent",
    border: "none",
    color: "#fca5a5",
    cursor: "pointer",
    fontSize: "1rem",
  },
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.7)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
  },
  modal: {
    background: "#1e293b",
    borderRadius: 16,
    padding: "2rem",
    width: "100%",
    maxWidth: 520,
    border: "1px solid #334155",
    boxShadow: "0 25px 80px rgba(0,0,0,0.6)",
  },
  modalTitle: {
    margin: "0 0 1.5rem",
    fontSize: "1.3rem",
    fontWeight: 700,
  },
  form: {
    display: "flex",
    flexDirection: "column",
    gap: "0.75rem",
  },
  label: {
    fontSize: "0.85rem",
    fontWeight: 600,
    color: "#94a3b8",
    marginBottom: -6,
  },
  input: {
    background: "#0f172a",
    border: "1px solid #334155",
    borderRadius: 8,
    padding: "0.6rem 0.9rem",
    color: "#e2e8f0",
    fontSize: "0.95rem",
    width: "100%",
    boxSizing: "border-box",
  },
  formActions: {
    display: "flex",
    justifyContent: "flex-end",
    gap: "0.75rem",
    marginTop: "0.5rem",
  },
  emptyState: {
    textAlign: "center",
    color: "#475569",
    padding: "4rem",
    fontSize: "1rem",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))",
    gap: "1.25rem",
  },
  card: {
    background: "#1e293b",
    border: "1px solid #334155",
    borderRadius: 14,
    padding: "1.25rem",
    transition: "border-color 0.2s",
  },
  cardHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "0.75rem",
  },
  channelBadge: {
    fontSize: "0.78rem",
    color: "#94a3b8",
    background: "#0f172a",
    borderRadius: 6,
    padding: "0.2rem 0.6rem",
    border: "1px solid #334155",
  },
  statusBadge: {
    fontSize: "0.75rem",
    fontWeight: 600,
    borderRadius: 6,
    padding: "0.2rem 0.65rem",
    textTransform: "capitalize",
  },
  cardTitle: {
    margin: "0 0 0.5rem",
    fontSize: "1.05rem",
    fontWeight: 700,
  },
  cardMessage: {
    margin: "0 0 0.75rem",
    color: "#94a3b8",
    fontSize: "0.88rem",
    lineHeight: 1.5,
    display: "-webkit-box",
    WebkitLineClamp: 3,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
  },
  cardMeta: {
    fontSize: "0.78rem",
    color: "#64748b",
    marginBottom: "0.3rem",
  },
  cardActions: {
    display: "flex",
    gap: "0.5rem",
    marginTop: "1rem",
  },
};
