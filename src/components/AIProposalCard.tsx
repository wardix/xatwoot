import React, { useState, useEffect } from "react";

interface ActionProposal {
  id: number;
  tool_name: string;
  arguments: Record<string, unknown>;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewer_name?: string;
}

interface AIProposalCardProps {
  conversationId: number;
}

const AUTH_TOKEN = localStorage.getItem("auth_token") ?? "";
const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${AUTH_TOKEN}` });

export default function AIProposalCard({ conversationId }: AIProposalCardProps) {
  const [proposals, setProposals] = useState<ActionProposal[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchProposals = async () => {
    try {
      const res = await fetch(`/api/v1/conversations/${conversationId}/proposals`, { headers: headers() });
      const json = await res.json();
      setProposals(json.proposals ?? []);
    } catch (e) {
      console.error("Failed to load action proposals", e);
    }
  };

  useEffect(() => {
    if (conversationId) fetchProposals();
  }, [conversationId]);

  const handleReview = async (proposalId: number, action: "approve" | "reject") => {
    setLoading(true);
    try {
      await fetch(`/api/v1/conversations/proposals/${proposalId}/review`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ action }),
      });
      await fetchProposals();
    } catch (e) {
      console.error("Review action failed", e);
    } finally {
      setLoading(false);
    }
  };

  const pendingProposals = proposals.filter((p) => p.status === "pending");
  if (pendingProposals.length === 0) return null;

  return (
    <div style={s.container}>
      {pendingProposals.map((proposal) => (
        <div key={proposal.id} style={s.card}>
          <div style={s.cardHeader}>
            <span style={s.badge}>⚠️ AI Action Requires Approval</span>
            <span style={s.time}>{new Date(proposal.created_at).toLocaleTimeString()}</span>
          </div>

          <div style={s.proposalTitle}>
            AI Proposes executing: <code>{proposal.tool_name}</code>
          </div>

          <div style={s.argsContainer}>
            <span style={s.argsLabel}>Parameters:</span>
            <pre style={s.argsJson}>{JSON.stringify(proposal.arguments, null, 2)}</pre>
          </div>

          <div style={s.actions}>
            <button
              id={`approve-proposal-${proposal.id}`}
              style={s.approveBtn}
              disabled={loading}
              onClick={() => handleReview(proposal.id, "approve")}
            >
              ✓ Approve & Execute
            </button>
            <button
              id={`reject-proposal-${proposal.id}`}
              style={s.rejectBtn}
              disabled={loading}
              onClick={() => handleReview(proposal.id, "reject")}
            >
              ✕ Reject
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  container: { display: "flex", flexDirection: "column", gap: "0.75rem", margin: "1rem 0" },
  card: { background: "#1e1b4b", border: "1px solid #6366f1", borderRadius: 12, padding: "1rem", color: "#e2e8f0", fontFamily: "'Inter', sans-serif" },
  cardHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" },
  badge: { fontSize: "0.75rem", fontWeight: 700, color: "#fbbf24", background: "#f59e0b22", borderRadius: 6, padding: "0.2rem 0.6rem" },
  time: { fontSize: "0.75rem", color: "#64748b" },
  proposalTitle: { fontSize: "0.9rem", fontWeight: 600, marginBottom: "0.5rem" },
  argsContainer: { background: "#0f172a", border: "1px solid #334155", borderRadius: 8, padding: "0.6rem", marginBottom: "0.75rem" },
  argsLabel: { fontSize: "0.75rem", fontWeight: 600, color: "#94a3b8" },
  argsJson: { margin: "0.25rem 0 0", fontSize: "0.78rem", color: "#34d399", fontFamily: "monospace", overflowX: "auto" },
  actions: { display: "flex", gap: "0.5rem" },
  approveBtn: { background: "linear-gradient(135deg, #059669, #10b981)", color: "#fff", border: "none", borderRadius: 8, padding: "0.5rem 1rem", fontWeight: 600, cursor: "pointer", fontSize: "0.85rem" },
  rejectBtn: { background: "transparent", color: "#f87171", border: "1px solid #7f1d1d", borderRadius: 8, padding: "0.5rem 1rem", fontWeight: 600, cursor: "pointer", fontSize: "0.85rem" },
};
