import React, { useEffect, useState } from "react";

interface VolumeTrendPoint {
  date: string;
  total: number;
  open: number;
  resolved: number;
}

interface AgentPerformancePoint {
  agent_id: number;
  agent_name: string;
  avg_response_time_minutes: number;
  avg_resolution_time_minutes: number;
  total_assigned: number;
}

interface BusyHourPoint {
  day_of_week: number;
  hour_of_day: number;
  volume: number;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOURS = Array.from({ length: 24 }, (_, i) => `${i.toString().padStart(2, "0")}:00`);

const AUTH_TOKEN = localStorage.getItem("auth_token") ?? "";
const headers = () => ({ Authorization: `Bearer ${AUTH_TOKEN}` });

export default function ReportsAnalyticsPage() {
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [trends, setTrends] = useState<VolumeTrendPoint[]>([]);
  const [agents, setAgents] = useState<AgentPerformancePoint[]>([]);
  const [heatmap, setHeatmap] = useState<BusyHourPoint[]>([]);
  const [loading, setLoading] = useState(true);

  const fetch_ = async (url: string) => fetch(url, { headers: headers() }).then((r) => r.json());

  const loadData = async () => {
    setLoading(true);
    try {
      const q = startDate && endDate ? `?start_date=${startDate}&end_date=${endDate}` : "";
      const [tRes, aRes, hRes] = await Promise.all([
        fetch_(`/api/v1/analytics/trends${q}`),
        fetch_(`/api/v1/analytics/agents${q}`),
        fetch_(`/api/v1/analytics/busy-hours${q}`),
      ]);
      setTrends(tRes.trends ?? []);
      setAgents(aRes.agents ?? []);
      setHeatmap(hRes.heatmap ?? []);
    } catch (e) {
      console.error("Failed to load report analytics", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadData();
  };

  // Helper for heatmap volume Lookup
  const getHeatmapVolume = (day: number, hour: number) => {
    const found = heatmap.find((h) => Number(h.day_of_week) === day && Number(h.hour_of_day) === hour);
    return found ? found.volume : 0;
  };

  const maxHeatmapVol = Math.max(...heatmap.map((h) => h.volume), 1);

  // SVG dimensions for Line Chart
  const maxTrendVol = Math.max(...trends.map((t) => t.total), 10);
  const chartHeight = 200;
  const chartWidth = 700;

  return (
    <div style={s.page}>
      {/* Header */}
      <div style={s.header}>
        <div>
          <h1 style={s.title}>📊 Reports & Visual Analytics</h1>
          <p style={s.subtitle}>Management insights, conversation volume trends, and agent metrics</p>
        </div>

        {/* Date Range Filter */}
        <form onSubmit={handleFilterSubmit} style={s.filterForm}>
          <input
            id="start-date"
            type="date"
            style={s.dateInput}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
          <span style={{ color: "#64748b" }}>to</span>
          <input
            id="end-date"
            type="date"
            style={s.dateInput}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
          <button id="apply-filter-btn" type="submit" style={s.primaryBtn}>
            Filter
          </button>
        </form>
      </div>

      {loading ? (
        <div style={s.loading}>Loading visual reports…</div>
      ) : (
        <div style={s.grid}>
          {/* Chart 1: Volume Trends (Custom SVG Line Chart) */}
          <div style={{ ...s.card, gridColumn: "1 / -1" }}>
            <h3 style={s.cardTitle}>📈 Conversation Volume Trends</h3>
            {trends.length === 0 ? (
              <div style={s.empty}>No trend data available for selected range.</div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <svg width="100%" height={chartHeight + 40} viewBox={`0 0 ${chartWidth} ${chartHeight + 40}`}>
                  {/* Grid Lines */}
                  {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => (
                    <g key={i}>
                      <line
                        x1="40"
                        y1={chartHeight * pct + 10}
                        x2={chartWidth - 20}
                        y2={chartHeight * pct + 10}
                        stroke="#334155"
                        strokeDasharray="4 4"
                      />
                      <text x="5" y={chartHeight * pct + 14} fill="#64748b" fontSize="10">
                        {Math.round(maxTrendVol * (1 - pct))}
                      </text>
                    </g>
                  ))}

                  {/* Total Conversations Line */}
                  <polyline
                    fill="none"
                    stroke="#60a5fa"
                    strokeWidth="3"
                    points={trends
                      .map((t, idx) => {
                        const x = 50 + (idx / Math.max(trends.length - 1, 1)) * (chartWidth - 80);
                        const y = chartHeight - (t.total / maxTrendVol) * chartHeight + 10;
                        return `${x},${y}`;
                      })
                      .join(" ")}
                  />

                  {/* Resolved Line */}
                  <polyline
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="2"
                    strokeDasharray="5 5"
                    points={trends
                      .map((t, idx) => {
                        const x = 50 + (idx / Math.max(trends.length - 1, 1)) * (chartWidth - 80);
                        const y = chartHeight - (t.resolved / maxTrendVol) * chartHeight + 10;
                        return `${x},${y}`;
                      })
                      .join(" ")}
                  />

                  {/* Data Points */}
                  {trends.map((t, idx) => {
                    const x = 50 + (idx / Math.max(trends.length - 1, 1)) * (chartWidth - 80);
                    const y = chartHeight - (t.total / maxTrendVol) * chartHeight + 10;
                    return (
                      <g key={idx}>
                        <circle cx={x} cy={y} r="4" fill="#60a5fa" />
                        <text x={x - 15} y={chartHeight + 30} fill="#64748b" fontSize="10">
                          {t.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                <div style={s.legend}>
                  <span style={{ color: "#60a5fa" }}>━━ Total Conversations</span>
                  <span style={{ color: "#34d399" }}>╌╌ Resolved</span>
                </div>
              </div>
            )}
          </div>

          {/* Chart 2: Agent Performance Bar Chart */}
          <div style={s.card}>
            <h3 style={s.cardTitle}>⏱️ Agent Response & Resolution Time (Mins)</h3>
            {agents.length === 0 ? (
              <div style={s.empty}>No agent data recorded.</div>
            ) : (
              <div style={s.barList}>
                {agents.map((ag) => (
                  <div key={ag.agent_id} style={s.barRow}>
                    <div style={s.barLabel}>
                      <strong>{ag.agent_name}</strong>
                      <span style={{ color: "#64748b", fontSize: "0.75rem" }}>
                        ({ag.total_assigned} assigned)
                      </span>
                    </div>

                    <div style={s.barTrack}>
                      <div
                        style={{
                          ...s.barFill,
                          width: `${Math.min((ag.avg_response_time_minutes / 60) * 100, 100)}%`,
                          background: "#60a5fa",
                        }}
                      />
                    </div>
                    <span style={s.barValue}>{ag.avg_response_time_minutes}m avg response</span>

                    <div style={{ ...s.barTrack, marginTop: 4 }}>
                      <div
                        style={{
                          ...s.barFill,
                          width: `${Math.min((ag.avg_resolution_time_minutes / 120) * 100, 100)}%`,
                          background: "#a78bfa",
                        }}
                      />
                    </div>
                    <span style={s.barValue}>{ag.avg_resolution_time_minutes}m avg resolution</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chart 3: Busy Hours Heatmap Matrix */}
          <div style={s.card}>
            <h3 style={s.cardTitle}>🔥 Busy Hours Heatmap</h3>
            <div style={{ overflowX: "auto" }}>
              <table style={s.heatmapTable}>
                <thead>
                  <tr>
                    <th style={s.heatmapTh}>Day</th>
                    {HOURS.filter((_, idx) => idx % 3 === 0).map((h) => (
                      <th key={h} style={s.heatmapTh} colSpan={3}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {DAYS.map((dayName, dIdx) => (
                    <tr key={dayName}>
                      <td style={s.heatmapTdLabel}>{dayName}</td>
                      {HOURS.map((_, hIdx) => {
                        const vol = getHeatmapVolume(dIdx, hIdx);
                        const intensity = vol / maxHeatmapVol;
                        return (
                          <td
                            key={hIdx}
                            title={`${dayName} ${hIdx}:00 — ${vol} conversations`}
                            style={{
                              ...s.heatmapCell,
                              backgroundColor:
                                vol === 0
                                  ? "#0f172a"
                                  : `rgba(245, 158, 11, ${Math.max(intensity, 0.2)})`,
                            }}
                          >
                            {vol > 0 ? vol : ""}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  page: { padding: "2rem", fontFamily: "'Inter', sans-serif", background: "#0f172a", minHeight: "100vh", color: "#e2e8f0" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "2rem", flexWrap: "wrap", gap: "1rem" },
  title: { margin: 0, fontSize: "1.75rem", fontWeight: 700, background: "linear-gradient(135deg, #60a5fa, #a78bfa)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" },
  subtitle: { margin: "0.25rem 0 0", color: "#64748b", fontSize: "0.88rem" },
  filterForm: { display: "flex", gap: "0.5rem", alignItems: "center" },
  dateInput: { background: "#1e293b", border: "1px solid #334155", borderRadius: 8, padding: "0.45rem 0.75rem", color: "#e2e8f0", fontSize: "0.85rem" },
  primaryBtn: { background: "linear-gradient(135deg, #2563eb, #7c3aed)", color: "#fff", border: "none", borderRadius: 8, padding: "0.5rem 1rem", fontWeight: 600, cursor: "pointer", fontSize: "0.85rem" },
  grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.5rem" },
  card: { background: "#1e293b", border: "1px solid #334155", borderRadius: 14, padding: "1.5rem" },
  cardTitle: { margin: "0 0 1rem", fontSize: "1.1rem", fontWeight: 700 },
  legend: { display: "flex", gap: "1.5rem", justifyContent: "center", marginTop: "1rem", fontSize: "0.85rem", fontWeight: 600 },
  barList: { display: "flex", flexDirection: "column", gap: "1.25rem" },
  barRow: { display: "flex", flexDirection: "column", gap: "0.25rem" },
  barLabel: { display: "flex", justifyContent: "space-between", fontSize: "0.88rem" },
  barTrack: { height: 10, background: "#0f172a", borderRadius: 5, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 5, transition: "width 0.3s" },
  barValue: { fontSize: "0.75rem", color: "#94a3b8" },
  heatmapTable: { width: "100%", borderCollapse: "collapse", fontSize: "0.75rem" },
  heatmapTh: { color: "#64748b", padding: "0.3rem", textAlign: "center" },
  heatmapTdLabel: { fontWeight: 600, color: "#94a3b8", paddingRight: 6 },
  heatmapCell: { width: 18, height: 22, textAlign: "center", border: "1px solid #1e293b", borderRadius: 3, fontSize: "0.7rem", color: "#fff" },
  empty: { color: "#475569", padding: "2rem", textAlign: "center" },
  loading: { color: "#94a3b8", textAlign: "center", padding: "4rem" },
};
