import React, { useEffect, useState } from "react";

interface Team {
  id: number;
  name: string;
  description: string | null;
  allow_auto_assign: boolean;
  created_at: string;
}

interface Member {
  id: number;
  team_id: number;
  user_id: number;
  user_name: string;
  user_email: string;
  role: "admin" | "member";
}

const AUTH_TOKEN = localStorage.getItem("auth_token") ?? "";
const headers = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${AUTH_TOKEN}`,
});

export default function TeamsSettingsPage() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTeam, setSelectedTeam] = useState<Team | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", allow_auto_assign: true });
  const [addUserId, setAddUserId] = useState("");
  const [addRole, setAddRole] = useState<"admin" | "member">("member");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTeams = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/teams", { headers: headers() });
      const json = await res.json();
      setTeams(json.data ?? []);
    } catch { setError("Failed to load teams"); }
    finally { setLoading(false); }
  };

  const fetchMembers = async (teamId: number) => {
    const res = await fetch(`/api/v1/teams/${teamId}/memberships`, { headers: headers() });
    const json = await res.json();
    setMembers(json as Member[]);
  };

  useEffect(() => { fetchTeams(); }, []);

  useEffect(() => {
    if (selectedTeam) fetchMembers(selectedTeam.id);
  }, [selectedTeam]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true); setError(null);
    try {
      const res = await fetch("/api/v1/teams", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setShowCreate(false);
      setForm({ name: "", description: "", allow_auto_assign: true });
      await fetchTeams();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const handleDelete = async (team: Team) => {
    if (!confirm(`Delete team "${team.name}"?`)) return;
    await fetch(`/api/v1/teams/${team.id}`, { method: "DELETE", headers: headers() });
    if (selectedTeam?.id === team.id) setSelectedTeam(null);
    await fetchTeams();
  };

  const handleToggleAutoAssign = async (team: Team) => {
    await fetch(`/api/v1/teams/${team.id}/auto-assign`, {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({ allow_auto_assign: !team.allow_auto_assign }),
    });
    await fetchTeams();
    if (selectedTeam?.id === team.id) {
      setSelectedTeam({ ...team, allow_auto_assign: !team.allow_auto_assign });
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeam || !addUserId) return;
    setSaving(true); setError(null);
    try {
      const res = await fetch(`/api/v1/teams/${selectedTeam.id}/memberships`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ user_id: Number(addUserId), role: addRole }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      setAddUserId("");
      await fetchMembers(selectedTeam.id);
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const handleRemoveMember = async (userId: number) => {
    if (!selectedTeam || !confirm("Remove this member?")) return;
    await fetch(`/api/v1/teams/${selectedTeam.id}/memberships/${userId}`, {
      method: "DELETE", headers: headers(),
    });
    await fetchMembers(selectedTeam.id);
  };

  return (
    <div style={s.page}>
      <div style={s.header}>
        <div>
          <h1 style={s.title}>👥 Teams & Departments</h1>
          <p style={s.subtitle}>Group agents and configure team-based routing</p>
        </div>
        <button id="create-team-btn" style={s.primaryBtn} onClick={() => setShowCreate(true)}>
          + New Team
        </button>
      </div>

      {error && (
        <div style={s.errorBanner}>
          ⚠️ {error}
          <button onClick={() => setError(null)} style={s.dismissBtn}>✕</button>
        </div>
      )}

      {/* Create Team Modal */}
      {showCreate && (
        <div style={s.overlay}>
          <div style={s.modal}>
            <h2 style={s.modalTitle}>New Team</h2>
            <form onSubmit={handleCreate} style={s.form}>
              <label style={s.label}>Team Name *</label>
              <input id="team-name" style={s.input} required value={form.name}
                placeholder="e.g. Support, Sales, Billing"
                onChange={e => setForm({ ...form, name: e.target.value })} />

              <label style={s.label}>Description</label>
              <input id="team-description" style={s.input} value={form.description}
                placeholder="Optional description"
                onChange={e => setForm({ ...form, description: e.target.value })} />

              <label style={{ ...s.label, display: "flex", alignItems: "center", gap: 10 }}>
                <input type="checkbox" checked={form.allow_auto_assign}
                  onChange={e => setForm({ ...form, allow_auto_assign: e.target.checked })} />
                Enable Round-Robin Auto-Assignment
              </label>

              <div style={s.formActions}>
                <button type="button" style={s.secondaryBtn}
                  onClick={() => { setShowCreate(false); setForm({ name: "", description: "", allow_auto_assign: true }); }}>
                  Cancel
                </button>
                <button id="save-team-btn" type="submit" style={s.primaryBtn} disabled={saving}>
                  {saving ? "Creating…" : "Create Team"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div style={s.layout}>
        {/* Team List */}
        <div style={s.teamList}>
          {loading ? (
            <div style={s.empty}>Loading…</div>
          ) : teams.length === 0 ? (
            <div style={s.empty}>No teams yet. Create your first team!</div>
          ) : teams.map(team => (
            <div key={team.id}
              id={`team-item-${team.id}`}
              style={{
                ...s.teamCard,
                ...(selectedTeam?.id === team.id ? s.teamCardActive : {}),
              }}
              onClick={() => setSelectedTeam(team)}
            >
              <div style={s.teamCardHeader}>
                <span style={s.teamName}>{team.name}</span>
                <span style={{
                  ...s.badge,
                  background: team.allow_auto_assign ? "#05966922" : "#64748b22",
                  color: team.allow_auto_assign ? "#34d399" : "#94a3b8",
                }}>
                  {team.allow_auto_assign ? "Auto-Assign ON" : "Manual"}
                </span>
              </div>
              {team.description && <p style={s.teamDesc}>{team.description}</p>}
              <div style={s.teamActions}>
                <button
                  id={`toggle-auto-assign-${team.id}`}
                  style={s.smallBtn}
                  onClick={e => { e.stopPropagation(); handleToggleAutoAssign(team); }}
                >
                  {team.allow_auto_assign ? "Disable Auto" : "Enable Auto"}
                </button>
                <button
                  id={`delete-team-${team.id}`}
                  style={s.dangerSmallBtn}
                  onClick={e => { e.stopPropagation(); handleDelete(team); }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Team Detail Panel */}
        <div style={s.detailPanel}>
          {!selectedTeam ? (
            <div style={s.empty}>Select a team to manage members</div>
          ) : (
            <>
              <h2 style={s.detailTitle}>{selectedTeam.name} — Members</h2>

              {/* Add Member Form */}
              <form onSubmit={handleAddMember} style={s.addMemberForm}>
                <input
                  id="add-user-id"
                  style={{ ...s.input, flex: 1 }}
                  type="number"
                  placeholder="User ID"
                  value={addUserId}
                  onChange={e => setAddUserId(e.target.value)}
                />
                <select
                  id="add-member-role"
                  style={s.input}
                  value={addRole}
                  onChange={e => setAddRole(e.target.value as "admin" | "member")}
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  id="add-member-btn"
                  type="submit"
                  style={s.primaryBtn}
                  disabled={saving || !addUserId}
                >
                  Add Member
                </button>
              </form>

              {/* Member List */}
              {members.length === 0 ? (
                <div style={s.empty}>No members yet.</div>
              ) : (
                <div style={s.memberList}>
                  {members.map(m => (
                    <div key={m.id} style={s.memberCard}>
                      <div style={s.memberAvatar}>
                        {(m.user_name ?? m.user_email ?? "?")[0].toUpperCase()}
                      </div>
                      <div style={s.memberInfo}>
                        <div style={s.memberName}>{m.user_name ?? m.user_email}</div>
                        <div style={s.memberEmail}>{m.user_email}</div>
                      </div>
                      <span style={{
                        ...s.badge,
                        background: m.role === "admin" ? "#7c3aed22" : "#1e293b",
                        color: m.role === "admin" ? "#a78bfa" : "#94a3b8",
                      }}>
                        {m.role}
                      </span>
                      <button
                        id={`remove-member-${m.user_id}`}
                        style={s.dangerSmallBtn}
                        onClick={() => handleRemoveMember(m.user_id)}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: { padding: "2rem", fontFamily: "'Inter', sans-serif", background: "#0f172a", minHeight: "100vh", color: "#e2e8f0" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "2rem" },
  title: { margin: 0, fontSize: "1.75rem", fontWeight: 700, background: "linear-gradient(135deg, #a78bfa, #60a5fa)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" },
  subtitle: { margin: "0.25rem 0 0", color: "#64748b", fontSize: "0.9rem" },
  primaryBtn: { background: "linear-gradient(135deg, #7c3aed, #2563eb)", color: "#fff", border: "none", borderRadius: 10, padding: "0.65rem 1.4rem", fontWeight: 600, cursor: "pointer", fontSize: "0.9rem" },
  secondaryBtn: { background: "transparent", color: "#94a3b8", border: "1px solid #334155", borderRadius: 10, padding: "0.65rem 1.4rem", fontWeight: 600, cursor: "pointer" },
  smallBtn: { background: "#1e293b", color: "#94a3b8", border: "1px solid #334155", borderRadius: 7, padding: "0.3rem 0.75rem", cursor: "pointer", fontSize: "0.78rem" },
  dangerSmallBtn: { background: "transparent", color: "#f87171", border: "1px solid #7f1d1d44", borderRadius: 7, padding: "0.3rem 0.75rem", cursor: "pointer", fontSize: "0.78rem" },
  errorBanner: { background: "#7f1d1d44", border: "1px solid #991b1b", color: "#fca5a5", borderRadius: 10, padding: "0.75rem 1rem", marginBottom: "1.5rem", display: "flex", justifyContent: "space-between" },
  dismissBtn: { background: "transparent", border: "none", color: "#fca5a5", cursor: "pointer" },
  overlay: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 },
  modal: { background: "#1e293b", borderRadius: 16, padding: "2rem", width: "100%", maxWidth: 480, border: "1px solid #334155", boxShadow: "0 25px 80px rgba(0,0,0,0.6)" },
  modalTitle: { margin: "0 0 1.5rem", fontSize: "1.3rem", fontWeight: 700 },
  form: { display: "flex", flexDirection: "column", gap: "0.75rem" },
  label: { fontSize: "0.85rem", fontWeight: 600, color: "#94a3b8" },
  input: { background: "#0f172a", border: "1px solid #334155", borderRadius: 8, padding: "0.6rem 0.9rem", color: "#e2e8f0", fontSize: "0.9rem", width: "100%", boxSizing: "border-box" as const },
  formActions: { display: "flex", justifyContent: "flex-end", gap: "0.75rem", marginTop: "0.5rem" },
  layout: { display: "grid", gridTemplateColumns: "300px 1fr", gap: "1.5rem", height: "calc(100vh - 180px)" },
  teamList: { display: "flex", flexDirection: "column", gap: "0.75rem", overflowY: "auto" },
  teamCard: { background: "#1e293b", border: "1px solid #334155", borderRadius: 12, padding: "1rem", cursor: "pointer", transition: "border-color 0.2s" },
  teamCardActive: { border: "1px solid #7c3aed", background: "#1e1b4b" },
  teamCardHeader: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" },
  teamName: { fontWeight: 700, fontSize: "0.95rem" },
  badge: { fontSize: "0.72rem", fontWeight: 600, borderRadius: 6, padding: "0.2rem 0.6rem" },
  teamDesc: { margin: "0 0 0.5rem", color: "#64748b", fontSize: "0.82rem" },
  teamActions: { display: "flex", gap: "0.5rem", marginTop: "0.5rem" },
  detailPanel: { background: "#1e293b", border: "1px solid #334155", borderRadius: 14, padding: "1.5rem", overflowY: "auto" },
  detailTitle: { margin: "0 0 1.25rem", fontSize: "1.1rem", fontWeight: 700 },
  addMemberForm: { display: "flex", gap: "0.5rem", marginBottom: "1.25rem", alignItems: "center" },
  memberList: { display: "flex", flexDirection: "column", gap: "0.6rem" },
  memberCard: { display: "flex", alignItems: "center", gap: "0.75rem", background: "#0f172a", borderRadius: 10, padding: "0.75rem 1rem", border: "1px solid #334155" },
  memberAvatar: { width: 36, height: 36, borderRadius: "50%", background: "linear-gradient(135deg, #7c3aed, #2563eb)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "0.95rem", flexShrink: 0 },
  memberInfo: { flex: 1 },
  memberName: { fontWeight: 600, fontSize: "0.9rem" },
  memberEmail: { color: "#64748b", fontSize: "0.78rem" },
  empty: { color: "#475569", textAlign: "center", padding: "2rem" },
};
