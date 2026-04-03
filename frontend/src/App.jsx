import React, { useState, useEffect, useRef, useCallback } from "react";

const C = {
  bg: "#f4f4f4", panel: "#ffffff", sidebar: "#1a1a2e", card: "#ffffff",
  input: "#f5f5f5", border: "#e0e0e0", borderHi: "#d0d0d0",
  accent: "#e8651a", green: "#2e8b57", red: "#c0392b", yellow: "#e8a000", cyan: "#0891b2", purple: "#7c3aed",
  text: "#333333", muted: "#888888", heading: "#1a1a2e", white: "#fff",
  navy: "#1a1a2e", orange: "#e8651a", ltOrange: "#f28c38",
};

const API = "/api";

async function api(path, opts) {
  const res = await fetch(`${API}${path}`, { headers: { "Content-Type": "application/json" }, ...opts });
  return res.json();
}

// ─── Shared UI ───
function Badge({ color, children }) {
  return <span style={{ padding: "2px 8px", borderRadius: 12, fontSize: 10, fontWeight: 700, background: color + "20", color, border: `1px solid ${color}40`, fontFamily: "'Source Code Pro',monospace", letterSpacing: "0.03em" }}>{children}</span>;
}
function Spinner() {
  return <div style={{ display: "inline-block", width: 14, height: 14, border: `2px solid ${C.border}`, borderTopColor: C.accent, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />;
}
function StatCard({ label, value, color, icon }) {
  return <div style={{ background: "var(--card-bg, #fff)", border: "1px solid var(--border, #e0e0e0)", borderRadius: 8, padding: "14px 16px", flex: "1 1 150px", minWidth: 140, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
    <div style={{ fontSize: 10, color: "var(--muted, #888)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>{icon && <span style={{ marginRight: 4 }}>{icon}</span>}{label}</div>
    <div style={{ fontSize: 24, fontWeight: 700, color: color || "var(--heading, #1a1a2e)", fontFamily: "'Source Code Pro',monospace", lineHeight: 1 }}>{value}</div>
  </div>;
}
function Bar({ pct, color, h = 6 }) {
  return <div style={{ background: C.border, borderRadius: h / 2, height: h, width: "100%" }}>
    <div style={{ height: "100%", width: `${Math.min(100, Math.max(0, pct))}%`, background: color || C.accent, borderRadius: h / 2, transition: "width 0.5s" }} />
  </div>;
}

// ─── SVG Sparkline Chart ───
function MiniChart({ data, dataKey, color, label, height = 80, showArea = true }) {
  if (!data || data.length < 2) return <div style={{ height, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, fontSize: 11 }}>Collecting data...</div>;
  const vals = data.map(d => d[dataKey] ?? 0);
  const max = Math.max(...vals, 1);
  const min = Math.min(...vals, 0);
  const range = max - min || 1;
  const w = 280, h = height - 24;
  const points = vals.map((v, i) => ({ x: (i / (vals.length - 1)) * w, y: h - ((v - min) / range) * (h - 4) }));
  const pathD = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaD = pathD + ` L ${w} ${h} L 0 ${h} Z`;
  const latest = vals[vals.length - 1];
  return <div>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4 }}>
      <span style={{ fontSize: 10, color: C.muted, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>{label}</span>
      <span style={{ fontSize: 16, fontWeight: 700, color, fontFamily: "'Source Code Pro',monospace" }}>{typeof latest === "number" ? (latest % 1 === 0 ? latest : latest.toFixed(1)) : latest}</span>
    </div>
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      {showArea && <path d={areaD} fill={color + "15"} />}
      <path d={pathD} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="3" fill={color} />
    </svg>
  </div>;
}

// ─── SVG Gauge (AAS, Cache Hit, Connection Pool) ───
function Gauge({ value, max, label, unit = "", thresholds = [60, 80], colors = [C.red, C.yellow, C.green], size = 110 }) {
  const pct = Math.min(100, Math.max(0, (value / (max || 1)) * 100));
  const color = pct >= thresholds[1] ? colors[2] : pct >= thresholds[0] ? colors[1] : colors[0];
  const r = (size - 16) / 2; const cx = size / 2; const cy = size / 2 + 6;
  const startAngle = -210; const endAngle = 30; const range = endAngle - startAngle;
  const toPath = (angle) => { const rad = (angle * Math.PI) / 180; return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) }; };
  const bg1 = toPath(startAngle); const bg2 = toPath(endAngle);
  const v = toPath(startAngle + (pct / 100) * range);
  const largeArc = pct / 100 * range > 180 ? 1 : 0;
  return <div style={{ textAlign: "center" }}>
    <svg width={size} height={size * 0.75} viewBox={`0 0 ${size} ${size * 0.75}`}>
      <path d={`M ${bg1.x} ${bg1.y} A ${r} ${r} 0 1 1 ${bg2.x} ${bg2.y}`} fill="none" stroke="var(--border, #e0e0e0)" strokeWidth="8" strokeLinecap="round" />
      {pct > 0 && <path d={`M ${bg1.x} ${bg1.y} A ${r} ${r} 0 ${largeArc} 1 ${v.x} ${v.y}`} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" />}
      <text x={cx} y={cy - 6} textAnchor="middle" fontSize="18" fontWeight="800" fill={color} fontFamily="'Source Code Pro',monospace">{typeof value === "number" ? (value % 1 ? value.toFixed(1) : value) : value}</text>
      <text x={cx} y={cy + 10} textAnchor="middle" fontSize="9" fill="var(--muted, #888)">{unit}</text>
    </svg>
    <div style={{ fontSize: 10, fontWeight: 600, color: "var(--muted, #888)", textTransform: "uppercase", letterSpacing: "0.05em", marginTop: -4 }}>{label}</div>
  </div>;
}

// ─── Donut Chart (Wait Events) ───
function DonutChart({ data, size = 140, label }) {
  if (!data || !data.length) return null;
  const total = data.reduce((a, d) => a + (d.value || 0), 0) || 1;
  const r = (size - 20) / 2; const cx = size / 2; const cy = size / 2;
  let cumAngle = -90;
  const slices = data.map(d => {
    const pct = (d.value / total) * 360;
    const start = cumAngle; cumAngle += pct;
    const s = ((start) * Math.PI) / 180; const e = ((cumAngle) * Math.PI) / 180;
    const large = pct > 180 ? 1 : 0;
    const x1 = cx + r * Math.cos(s); const y1 = cy + r * Math.sin(s);
    const x2 = cx + r * Math.cos(e); const y2 = cy + r * Math.sin(e);
    return { ...d, path: `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z`, pct: ((d.value / total) * 100).toFixed(0) };
  });
  return <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {slices.map((s, i) => <path key={i} d={s.path} fill={s.color || C.muted} opacity="0.85" />)}
      <circle cx={cx} cy={cy} r={r * 0.55} fill="var(--card-bg, #fff)" />
      <text x={cx} y={cy + 4} textAnchor="middle" fontSize="14" fontWeight="700" fill="var(--heading, #1a1a2e)" fontFamily="'Source Code Pro',monospace">{total}</text>
      <text x={cx} y={cy + 16} textAnchor="middle" fontSize="8" fill="var(--muted, #888)">{label}</text>
    </svg>
    <div>{slices.filter(s => s.value > 0).map((s, i) => <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, marginBottom: 3 }}>
      <span style={{ width: 10, height: 10, borderRadius: 2, background: s.color, flexShrink: 0 }} />
      <span style={{ color: "var(--muted, #888)", minWidth: 60 }}>{s.label}</span>
      <span style={{ fontWeight: 600, fontFamily: "'Source Code Pro',monospace" }}>{s.value}</span>
      <span style={{ fontSize: 9, color: "var(--muted, #888)" }}>({s.pct}%)</span>
    </div>)}</div>
  </div>;
}

// ─── Enhanced SQL Table (sortable, heatmap, pagination, search, expandable) ───
function SQLTable({ rows, onExplain, serverUrl }) {
  const [sortCol, setSortCol] = useState("total_time_ms"); const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(0); const [search, setSearch] = useState(""); const [expanded, setExpanded] = useState(null);
  const PAGE_SIZE = 50;
  const cols = [{k:"query",l:"Query",w:"1fr"},{k:"calls",l:"Calls",w:"70px",num:true},{k:"avg_latency_ms",l:"Avg ms",w:"80px",num:true,heat:true},{k:"total_time_ms",l:"Total ms",w:"90px",num:true,bar:true},{k:"pct_of_total",l:"% Total",w:"70px",num:true},{k:"rows_per_call",l:"Rows/Call",w:"80px",num:true},{k:"cache_hit_pct",l:"Cache Hit%",w:"80px",num:true,heatInv:true},{k:"calls_per_sec",l:"Calls/s",w:"70px",num:true}];

  const filtered = (rows || []).filter(r => !search || (r.query || "").toLowerCase().includes(search.toLowerCase()));
  const sorted = [...filtered].sort((a, b) => { const va = parseFloat(a[sortCol]) || 0; const vb = parseFloat(b[sortCol]) || 0; return sortDir === "desc" ? vb - va : va - vb; });
  const paged = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const maxVal = {}; cols.filter(c => c.bar).forEach(c => { maxVal[c.k] = Math.max(1, ...filtered.map(r => parseFloat(r[c.k]) || 0)); });
  const heatColor = (val, max, inv) => { const pct = Math.min(1, (parseFloat(val) || 0) / (max || 1)); const v = inv ? pct : 1 - pct; return v > 0.8 ? C.green + "30" : v > 0.5 ? C.yellow + "20" : C.red + "25"; };

  return <div>
    <div style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center" }}>
      <input value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} placeholder="🔍 Filter SQL..." style={{ flex: 1, background: "var(--input-bg, #f5f5f5)", border: "1px solid var(--border, #e0e0e0)", borderRadius: 6, padding: "6px 10px", fontSize: 12, color: "inherit", outline: "none", fontFamily: "'Source Code Pro',monospace" }} />
      <span style={{ fontSize: 10, color: C.muted }}>{filtered.length} queries • Page {page + 1}/{Math.ceil(filtered.length / PAGE_SIZE) || 1}</span>
    </div>
    <div style={{ background: "var(--card-bg, #fff)", border: "1px solid var(--border, #e0e0e0)", borderRadius: 8, overflow: "hidden" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, fontFamily: "'Source Code Pro',monospace" }}>
        <thead><tr>{cols.map(c => <th key={c.k} onClick={() => { if (c.k === sortCol) setSortDir(sortDir === "desc" ? "asc" : "desc"); else { setSortCol(c.k); setSortDir("desc"); } }} style={{ textAlign: c.num ? "right" : "left", padding: "6px 8px", borderBottom: `2px solid var(--border, #e0e0e0)`, color: sortCol === c.k ? C.accent : C.muted, fontWeight: 700, fontSize: 10, textTransform: "uppercase", cursor: "pointer", whiteSpace: "nowrap", userSelect: "none", letterSpacing: "0.03em" }}>{c.l} {sortCol === c.k ? (sortDir === "desc" ? "▼" : "▲") : ""}</th>)}</tr></thead>
        <tbody>{paged.map((r, i) => {
          const idx = page * PAGE_SIZE + i;
          return <React.Fragment key={idx}>
            <tr onClick={() => setExpanded(expanded === idx ? null : idx)} style={{ cursor: "pointer", borderBottom: "1px solid var(--border, #e0e0e0)20", background: expanded === idx ? C.accent + "08" : i % 2 ? "var(--input-bg, #f9f9f9)" : "transparent" }}
              onMouseEnter={e => e.currentTarget.style.background = C.accent + "06"} onMouseLeave={e => e.currentTarget.style.background = expanded === idx ? C.accent + "08" : i % 2 ? "var(--input-bg, #f9f9f9)" : "transparent"}>
              {cols.map(c => {
                const v = r[c.k]; const nv = parseFloat(v) || 0;
                return <td key={c.k} style={{ padding: "5px 8px", textAlign: c.num ? "right" : "left", maxWidth: c.k === "query" ? 400 : "auto", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", background: c.heat ? heatColor(nv, 100, false) : c.heatInv ? heatColor(nv, 100, true) : "transparent", position: "relative" }}>
                  {c.bar && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(nv / maxVal[c.k]) * 100}%`, background: C.accent + "15", borderRadius: 2 }} />}
                  <span style={{ position: "relative", zIndex: 1 }}>{c.k === "query" ? (v || "").substring(0, 120) : c.k === "cache_hit_pct" && nv > 0 ? nv.toFixed(1) + "%" : v}</span>
                </td>;
              })}
            </tr>
            {expanded === idx && <tr><td colSpan={cols.length} style={{ padding: 0, background: "var(--input-bg, #f5f5f5)" }}>
              <div style={{ padding: 12 }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: C.accent, marginBottom: 6 }}>FULL QUERY</div>
                <pre style={{ background: "var(--card-bg, #fff)", border: "1px solid var(--border, #e0e0e0)", borderRadius: 6, padding: 10, fontSize: 11, whiteSpace: "pre-wrap", wordBreak: "break-all", margin: "0 0 8px", maxHeight: 200, overflowY: "auto", color: "inherit" }}>{r.query}</pre>
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 8 }}>
                  {[["Calls", r.calls], ["Avg ms", r.avg_latency_ms], ["Total ms", r.total_time_ms], ["% Total", r.pct_of_total], ["Rows/Call", r.rows_per_call], ["Cache Hit", (r.cache_hit_pct || 0) + "%"], ["Blk Read", r.blk_read_time], ["Temp Written", r.temp_blks_written]].map(([l, v]) => v != null && <div key={l} style={{ fontSize: 11 }}><span style={{ color: C.muted }}>{l}: </span><span style={{ fontWeight: 600 }}>{v}</span></div>)}
                </div>
                {onExplain && <button onClick={(e) => { e.stopPropagation(); onExplain(r.query); }} style={{ padding: "5px 14px", borderRadius: 6, border: "none", background: C.accent, color: "#fff", fontSize: 11, fontWeight: 600, cursor: "pointer" }}>▷ EXPLAIN ANALYZE</button>}
              </div>
            </td></tr>}
          </React.Fragment>;
        })}</tbody>
      </table>
    </div>
    {/* Pagination */}
    {filtered.length > PAGE_SIZE && <div style={{ display: "flex", justifyContent: "center", gap: 4, marginTop: 8 }}>
      <button onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0} style={{ padding: "4px 10px", borderRadius: 4, border: `1px solid var(--border, #e0e0e0)`, background: "transparent", color: page === 0 ? C.muted : C.accent, fontSize: 11, cursor: page === 0 ? "default" : "pointer" }}>← Prev</button>
      {Array.from({ length: Math.ceil(filtered.length / PAGE_SIZE) }, (_, i) => i).slice(Math.max(0, page - 2), page + 3).map(p => <button key={p} onClick={() => setPage(p)} style={{ padding: "4px 8px", borderRadius: 4, border: `1px solid ${page === p ? C.accent : "var(--border, #e0e0e0)"}`, background: page === p ? C.accent + "15" : "transparent", color: page === p ? C.accent : C.muted, fontSize: 11, cursor: "pointer", fontWeight: page === p ? 700 : 400 }}>{p + 1}</button>)}
      <button onClick={() => setPage(Math.min(Math.ceil(filtered.length / PAGE_SIZE) - 1, page + 1))} disabled={page >= Math.ceil(filtered.length / PAGE_SIZE) - 1} style={{ padding: "4px 10px", borderRadius: 4, border: `1px solid var(--border, #e0e0e0)`, background: "transparent", color: page >= Math.ceil(filtered.length / PAGE_SIZE) - 1 ? C.muted : C.accent, fontSize: 11, cursor: page >= Math.ceil(filtered.length / PAGE_SIZE) - 1 ? "default" : "pointer" }}>Next →</button>
    </div>}
  </div>;
}

// ─── EXPLAIN Plan Tree Visualizer ───
function ExplainTree({ plan }) {
  if (!plan || !plan[0]) return null;
  const renderNode = (node, depth = 0) => {
    if (!node) return null;
    const time = node["Actual Total Time"] || 0;
    const rows = node["Actual Rows"] || 0;
    const estRows = node["Plan Rows"] || 0;
    const ratio = estRows > 0 ? (rows / estRows) : 1;
    const isSeqScan = (node["Node Type"] || "").includes("Seq Scan");
    const nodeColor = isSeqScan ? C.yellow : time > 100 ? C.red : time > 10 ? C.yellow : C.green;
    return <div key={depth + (node["Node Type"] || "")} style={{ marginLeft: depth * 20 }}>
      <div style={{ padding: "6px 10px", marginBottom: 3, borderRadius: 6, background: C.card, border: `1px solid ${C.border}`, borderLeft: `3px solid ${nodeColor}`, fontSize: 12, fontFamily: "'Source Code Pro',monospace" }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <strong style={{ color: nodeColor }}>{node["Node Type"]}</strong>
          {node["Relation Name"] && <span style={{ color: C.cyan }}>on {node["Relation Name"]}</span>}
          <span style={{ color: C.muted }}>time={time.toFixed(1)}ms</span>
          <span style={{ color: Math.abs(ratio - 1) > 5 ? C.yellow : C.muted }}>rows={rows} (est:{estRows})</span>
          {node["Shared Hit Blocks"] != null && <span style={{ color: C.muted }}>hit={node["Shared Hit Blocks"]} read={node["Shared Read Blocks"] || 0}</span>}
        </div>
        {node["Filter"] && <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>Filter: {node["Filter"]}</div>}
        {node["Index Cond"] && <div style={{ fontSize: 11, color: C.cyan, marginTop: 2 }}>Index: {node["Index Cond"]}</div>}
      </div>
      {node["Plans"] && node["Plans"].map((child, i) => renderNode(child, depth + 1))}
    </div>;
  };
  return <div style={{ marginTop: 12 }}>{renderNode(plan[0]["Plan"])}</div>;
}

// ─── Health Report Card ───
function HealthReport({ serverId }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const run = async () => { setLoading(true); setReport(await api(`/servers/${serverId}/health-report`)); setLoading(false); };
  useEffect(() => { if (serverId) run(); }, [serverId]);
  const statusColor = { good: C.green, warning: C.yellow, critical: C.red, info: C.cyan };
  const statusIcon = { good: "✅", warning: "⚠️", critical: "🔴", info: "ℹ️" };
  if (loading) return <div style={{ padding: 30, textAlign: "center" }}><Spinner /> Running health checks...</div>;
  if (!report) return null;
  if (report.error) return <div style={{ color: C.red }}>{report.error}</div>;
  return <div>
    <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 20 }}>
      <div style={{ width: 72, height: 72, borderRadius: "50%", border: `4px solid ${report.score >= 80 ? C.green : report.score >= 50 ? C.yellow : C.red}`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, fontWeight: 800, color: report.score >= 80 ? C.green : report.score >= 50 ? C.yellow : C.red, fontFamily: "'Source Code Pro',monospace" }}>{report.score}</div>
      <div><div style={{ fontSize: 18, fontWeight: 700, color: C.heading }}>{report.score >= 90 ? "Excellent" : report.score >= 75 ? "Good" : report.score >= 50 ? "Needs Attention" : "Critical"}</div>
        <div style={{ fontSize: 12, color: C.muted }}>{report.timestamp}</div></div>
      <button onClick={run} style={{ marginLeft: "auto", padding: "6px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>↻ Re-run</button>
    </div>
    {report.checks.map((c, i) => <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", marginBottom: 4, borderRadius: 8, background: C.card, border: `1px solid ${C.border}`, borderLeft: `3px solid ${statusColor[c.status]}` }}>
      <span style={{ fontSize: 16, width: 24 }}>{statusIcon[c.status]}</span>
      <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>{c.name}</div>
        {c.detail && <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{c.detail}</div>}</div>
      <span style={{ fontSize: 14, fontWeight: 700, color: statusColor[c.status], fontFamily: "'Source Code Pro',monospace" }}>{String(c.value)}</span>
    </div>)}
  </div>;
}

// ─── Data Table ───
function DataTable({ fields, rows, maxRows = 100, emptyMsg }) {
  if (!rows || rows.length === 0) return <div style={{ padding: 20, textAlign: "center", color: C.muted, fontSize: 13 }}>{emptyMsg || "No data"}</div>;
  const cols = fields ? fields.map(f => f.name) : Object.keys(rows[0]);
  return <div style={{ overflowX: "auto" }}>
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, fontFamily: "'Source Code Pro',monospace" }}>
      <thead><tr>{cols.map(c => <th key={c} style={{ textAlign: "left", padding: "8px 12px", borderBottom: `2px solid ${C.border}`, color: C.accent, fontWeight: 600, fontSize: 10, textTransform: "uppercase", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>{c}</th>)}</tr></thead>
      <tbody>{rows.slice(0, maxRows).map((row, i) => <tr key={i} style={{ borderBottom: `1px solid ${C.border}`, background: i % 2 === 0 ? "transparent" : C.input }}
        onMouseEnter={e => e.currentTarget.style.background = C.border + "40"} onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? "transparent" : C.input}>
        {cols.map(c => <td key={c} style={{ padding: "7px 12px", color: C.text, whiteSpace: "nowrap", maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis" }}>
          {formatCell(c, row[c])}
        </td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function formatCell(col, val) {
  if (val === null || val === undefined) return <span style={{ color: C.muted }}>NULL</span>;
  const s = String(val);
  const cl = col.toLowerCase();
  if (cl === "state") {
    const colors = { active: C.green, idle: C.cyan, "idle in transaction": C.red, disabled: C.muted };
    return <Badge color={colors[s] || C.muted}>{s}</Badge>;
  }
  if (cl.includes("active") && (s === "true" || s === "t")) return <Badge color={C.green}>active</Badge>;
  if (cl.includes("active") && (s === "false" || s === "f")) return <Badge color={C.red}>inactive</Badge>;
  if (cl === "wal_status") {
    const wc = { reserved: C.yellow, extended: C.yellow, unreserved: C.green, lost: C.red };
    return <Badge color={wc[s] || C.muted}>{s}</Badge>;
  }
  if (cl.includes("bloat_pct") || cl.includes("cache_hit_pct")) {
    const n = parseFloat(s);
    const isCache = cl.includes("cache");
    const color = isCache ? (n >= 99 ? C.green : n >= 95 ? C.yellow : C.red) : (n > 50 ? C.red : n > 20 ? C.yellow : C.green);
    return <span style={{ color, fontWeight: 600 }}>{s}%</span>;
  }
  if (cl.includes("severity") || cl === "change_method") return s;
  return s;
}

// ─── Server Add/Edit Modal ───
function ServerModal({ server, onSave, onCancel, onDelete }) {
  const [f, setF] = useState(server || { name: "", host: "", port: "5432", database: "postgres", username: "postgres", password: "", group: "Custom", color: "#64748b" });
  const set = (k, v) => setF({ ...f, [k]: v });
  const inputStyle = { width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 13, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" };

  return <div style={{ position: "fixed", inset: 0, background: "#00000044", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={onCancel}>
    <div onClick={e => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 28, width: 460 }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, marginBottom: 20, fontFamily: "'Montserrat',sans-serif" }}>{server ? "Edit Server" : "Register Server"}</h3>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
        {[["Server Name", "name", "Production DB"], ["Host/IP", "host", "10.200.30.30"], ["Port", "port", "5432"], ["Database", "database", "postgres"], ["Username", "username", "postgres"], ["Password", "password", ""]].map(([label, key, ph]) => (
          <div key={key}><div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>{label}</div>
            <input type={key === "password" ? "password" : "text"} value={f[key]} onChange={e => set(key, e.target.value)} placeholder={ph} style={inputStyle} /></div>
        ))}
        <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Group</div>
          <input value={f.group} onChange={e => set("group", e.target.value)} placeholder="Production" style={inputStyle} /></div>
        <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Color</div>
          <input type="color" value={f.color} onChange={e => set("color", e.target.value)} style={{ ...inputStyle, padding: 4, height: 36 }} /></div>
      </div>
      <div style={{ display: "flex", gap: 10, justifyContent: "space-between" }}>
        {server && <button onClick={() => { if(confirm(`Delete server "${f.name}"?`)) { onDelete(server.id); } }} style={{ padding: "8px 18px", borderRadius: 6, border: `1px solid ${C.red}44`, background: C.red + "15", color: C.red, fontSize: 13, fontFamily: "inherit", cursor: "pointer" }}>Delete</button>}
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={onCancel} style={{ padding: "8px 18px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 13, fontFamily: "inherit", cursor: "pointer" }}>Cancel</button>
          <button onClick={() => onSave(f)} disabled={!f.name || !f.host} style={{ padding: "8px 18px", borderRadius: 6, border: "none", background: C.accent, color: C.white, fontSize: 13, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", opacity: (!f.name || !f.host) ? 0.4 : 1 }}>Save</button>
        </div>
      </div>
    </div>
  </div>;
}

// ─── RCA Agent Component ───
function RCAAgent({ serverId }) {
  const [activeView, setActiveView] = useState("input"); // input, parsed, rca
  const [logContent, setLogContent] = useState("");
  const [alertForm, setAlertForm] = useState({ type: "Deadlock Detected", message: "", time: new Date().toISOString().slice(0, 16) });
  const [parsedLog, setParsedLog] = useState(null);
  const [serverState, setServerState] = useState(null);
  const [rcaReport, setRcaReport] = useState(null);
  const [parseLoading, setParseLoading] = useState(false);
  const [rcaLoading, setRcaLoading] = useState(false);
  const [serverLogInfo, setServerLogInfo] = useState(null);
  const [fetchLoading, setFetchLoading] = useState(false);

  // Fetch log from server
  const fetchServerLog = async () => {
    setFetchLoading(true);
    try {
      const r = await api(`/servers/${serverId}/rca/server-log`);
      setServerLogInfo(r);
      if (r.logContent) setLogContent(r.logContent);
    } catch(e) {}
    setFetchLoading(false);
  };

  // Parse the log
  const parseLog = async () => {
    if (!logContent.trim()) return;
    setParseLoading(true);
    try {
      const r = await api(`/servers/${serverId}/rca/parse-log`, { method: "POST", body: JSON.stringify({ logContent, alertTime: alertForm.time }) });
      setParsedLog(r);
      setActiveView("parsed");
      // Also fetch server state
      try { setServerState(await api(`/servers/${serverId}/rca/state-snapshot`)); } catch(e) {}
    } catch(e) {}
    setParseLoading(false);
  };

  // Run AI RCA
  const runRCA = async () => {
    if (!parsedLog) return;
    setRcaLoading(true);
    try {
      const r = await api(`/servers/${serverId}/rca/analyze`, { method: "POST", body: JSON.stringify({ parsedLog, serverState, alertType: alertForm.type, alertMessage: alertForm.message, alertTime: alertForm.time }) });
      setRcaReport(r.rca);
      setActiveView("rca");
    } catch(e) { setRcaReport("Error: " + e.message); }
    setRcaLoading(false);
  };

  // Handle file drop
  const handleFile = async (files) => {
    for (const f of files) { if (f.name.endsWith(".log") || f.name.endsWith(".csv") || f.name.endsWith(".txt")) { setLogContent(await f.text()); break; } }
  };

  const sevColors = { critical: C.red, error: C.red, warning: C.yellow, info: C.cyan };
  const ALERT_TYPES = ["Deadlock Detected", "Connection Exhaustion", "Replication Lag", "High CPU", "OOM / Out of Memory", "Idle in Transaction Blocking", "Disk Full / WAL Growth", "Application Errors Spike", "Checkpoint Timeout", "Backup Failure", "Custom / Other"];

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>🔍 RCA Agent</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>AI-powered Root Cause Analysis — paste pg_log or fetch from server</div></div>
    </div>

    <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
      {[["input", "📋 Log Input"], ["parsed", `📊 Parsed Events ${parsedLog ? `(${parsedLog.totalLines} lines)` : ""}`], ["rca", "🧠 RCA Report"]].map(([k, l]) => (
        <button key={k} onClick={() => setActiveView(k)} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${activeView === k ? C.accent : C.border}`, background: activeView === k ? C.accent + "15" : C.card, color: activeView === k ? C.accent : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
      ))}
    </div>

    {/* ═══ LOG INPUT ═══ */}
    {activeView === "input" && <div>
      {/* Alert details */}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 14, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 10 }}>🚨 P1 Alert Details</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr 1fr", gap: 10 }}>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Alert Type</div>
            <select value={alertForm.type} onChange={e => setAlertForm({...alertForm, type: e.target.value})} style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
              {ALERT_TYPES.map(t => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Alert Message / Description</div>
            <input value={alertForm.message} onChange={e => setAlertForm({...alertForm, message: e.target.value})} placeholder="Deadlock in LoanDB on 10.200.10.62:9187"
              style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} />
          </div>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Alert Time</div>
            <input type="datetime-local" value={alertForm.time} onChange={e => setAlertForm({...alertForm, time: e.target.value})}
              style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} />
          </div>
        </div>
      </div>

      {/* Log input methods */}
      <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
        <button onClick={fetchServerLog} disabled={fetchLoading} style={{ padding: "10px 20px", borderRadius: 8, border: `1px solid ${C.green}44`, background: C.green + "10", color: C.green, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
          {fetchLoading ? <><Spinner /> Fetching...</> : "📡 Fetch Log from Server"}
        </button>
        <label style={{ padding: "10px 20px", borderRadius: 8, border: `1px solid ${C.accent}44`, background: C.accent + "10", color: C.accent, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
          📂 Upload .log File
          <input type="file" accept=".log,.csv,.txt" style={{ display: "none" }} onChange={e => handleFile(e.target.files)} />
        </label>
      </div>

      {/* Server log info */}
      {serverLogInfo && <div style={{ padding: "10px 14px", background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, marginBottom: 14, fontSize: 12 }}>
        <div style={{ color: C.heading, fontWeight: 600, marginBottom: 4 }}>Server Log Info</div>
        <div style={{ fontFamily: "'Source Code Pro',monospace", fontSize: 11, color: C.text }}>
          Data Dir: {serverLogInfo.logDir?.data_dir} | Log Dir: {serverLogInfo.logDir?.log_dir} | Current: {serverLogInfo.currentLog || "N/A"}
        </div>
        {serverLogInfo.logError && <div style={{ color: C.yellow, marginTop: 4 }}>{serverLogInfo.logError}</div>}
        {!serverLogInfo.logContent && <div style={{ color: C.muted, marginTop: 4 }}>
          Paste the log manually using: <code style={{ color: C.accent }}>cat {serverLogInfo.logDir?.data_dir}/{serverLogInfo.logDir?.log_dir}/postgresql-*.log</code>
        </div>}
      </div>}

      {/* Log content textarea */}
      <div style={{ border: `2px dashed ${C.border}`, borderRadius: 10, background: C.card, overflow: "hidden" }}
        onDragOver={e => { e.preventDefault(); e.currentTarget.style.borderColor = C.accent; }}
        onDragLeave={e => e.currentTarget.style.borderColor = C.border}
        onDrop={e => { e.preventDefault(); e.currentTarget.style.borderColor = C.border; handleFile(e.dataTransfer.files); }}>
        <textarea value={logContent} onChange={e => setLogContent(e.target.value)} rows={16}
          placeholder={"Paste PostgreSQL log contents here...\n\nOr drag-and-drop a .log file\n\nExample log entries:\n2026-03-17 10:46:30 IST [3797133] ERROR: deadlock detected\nDETAIL: Process 3797133 waits for ShareLock on transaction 987654;\n  blocked by process 3797178.\n..."}
          style={{ width: "100%", background: "transparent", border: "none", padding: "14px 16px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.6, resize: "vertical", outline: "none", boxSizing: "border-box" }} />
      </div>

      <div style={{ display: "flex", gap: 10, marginTop: 14, alignItems: "center" }}>
        <button onClick={parseLog} disabled={!logContent.trim() || parseLoading}
          style={{ padding: "10px 24px", borderRadius: 8, border: "none", background: logContent.trim() ? C.accent : C.border, color: logContent.trim() ? C.white : C.muted, fontSize: 13, fontWeight: 700, cursor: logContent.trim() ? "pointer" : "default" }}>
          {parseLoading ? <><Spinner /> Parsing...</> : "🔍 Parse & Analyze Log"}
        </button>
        {logContent && <span style={{ fontSize: 11, color: C.muted }}>{logContent.split("\n").length.toLocaleString()} lines</span>}
      </div>
    </div>}

    {/* ═══ PARSED EVENTS ═══ */}
    {activeView === "parsed" && parsedLog && <div>
      {/* Summary cards */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        <StatCard icon="📄" label="Total Lines" value={parsedLog.totalLines.toLocaleString()} />
        {Object.entries(parsedLog.summary).map(([cat, count]) => (
          <StatCard key={cat} icon={cat === "errors" ? "❌" : cat === "deadlocks" ? "💀" : cat === "fatals" ? "🔴" : cat === "panics" ? "🚨" : cat === "slow_queries" ? "🐌" : cat === "locks" ? "🔒" : cat === "restarts" ? "🔄" : "📋"} label={cat.replace(/_/g, " ")} value={count} color={["errors", "deadlocks", "fatals", "panics"].includes(cat) ? C.red : ["locks", "slow_queries", "warnings"].includes(cat) ? C.yellow : C.cyan} />
        ))}
      </div>

      {/* Timeline around alert */}
      {parsedLog.timeline?.length > 0 && <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>⏱ Timeline Around Alert (±10 min)</div>
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden", maxHeight: 400, overflowY: "auto" }}>
          {parsedLog.timeline.map((e, i) => (
            <div key={i} style={{ padding: "6px 14px", borderBottom: `1px solid ${C.border}15`, borderLeft: `3px solid ${sevColors[e.severity] || C.muted}`, fontSize: 11, fontFamily: "'Source Code Pro',monospace" }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 2 }}>
                <span style={{ color: e.offset_sec <= 0 ? C.cyan : C.muted, fontWeight: 600, minWidth: 50 }}>{e.offset_sec > 0 ? "+" : ""}{e.offset_sec}s</span>
                <Badge color={sevColors[e.severity] || C.muted}>{e.category}</Badge>
                <span style={{ color: C.muted }}>{e.ts}</span>
              </div>
              <div style={{ color: C.text, whiteSpace: "pre-wrap", wordBreak: "break-all", maxHeight: 60, overflow: "hidden" }}>{e.text}</div>
            </div>
          ))}
        </div>
      </div>}

      {/* Event categories */}
      {["deadlocks", "fatals", "panics", "errors", "locks", "slow_queries", "restarts"].map(cat => {
        const evts = parsedLog.events?.[cat];
        if (!evts || evts.length === 0) return null;
        return <details key={cat} style={{ marginBottom: 8 }}>
          <summary style={{ fontSize: 12, fontWeight: 600, color: sevColors[evts[0]?.severity] || C.heading, cursor: "pointer", padding: "6px 0" }}>
            {cat === "deadlocks" ? "💀" : cat === "fatals" ? "🔴" : cat === "panics" ? "🚨" : cat === "errors" ? "❌" : cat === "locks" ? "🔒" : cat === "slow_queries" ? "🐌" : "🔄"} {cat.replace(/_/g, " ")} ({evts.length})
          </summary>
          <div style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 8, maxHeight: 300, overflowY: "auto", padding: 10 }}>
            {evts.slice(0, 30).map((e, i) => (
              <div key={i} style={{ padding: "4px 0", borderBottom: `1px solid ${C.border}10`, fontSize: 11, fontFamily: "'Source Code Pro',monospace", color: C.text, whiteSpace: "pre-wrap" }}>
                {e.duration_ms && <Badge color={C.yellow}>{e.duration_ms}ms</Badge>} {e.text}
              </div>
            ))}
          </div>
        </details>;
      })}

      {/* Server state */}
      {serverState && <details style={{ marginBottom: 14 }}>
        <summary style={{ fontSize: 12, fontWeight: 600, color: C.accent, cursor: "pointer" }}>🖥 Server State Snapshot (live at time of analysis)</summary>
        <div style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, marginTop: 6, fontSize: 11, fontFamily: "'Source Code Pro',monospace", color: C.text, whiteSpace: "pre-wrap", maxHeight: 300, overflow: "auto" }}>{JSON.stringify(serverState, null, 2)}</div>
      </details>}

      <button onClick={runRCA} disabled={rcaLoading}
        style={{ padding: "12px 28px", borderRadius: 8, border: "none", background: !rcaLoading ? C.red : C.border, color: !rcaLoading ? C.white : C.muted, fontSize: 14, fontWeight: 700, cursor: !rcaLoading ? "pointer" : "default" }}>
        {rcaLoading ? <><Spinner /> AI analyzing root cause...</> : "🧠 Generate RCA Report"}
      </button>
    </div>}

    {/* ═══ RCA REPORT ═══ */}
    {activeView === "rca" && <div>
      {rcaLoading && <div style={{ padding: 40, textAlign: "center" }}><Spinner /> <span style={{ color: C.muted, marginLeft: 8 }}>AI agent analyzing log events, correlating with server state, and generating RCA...</span></div>}

      {rcaReport && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "14px 18px", borderBottom: `1px solid ${C.border}`, alignItems: "center" }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <span style={{ fontSize: 18 }}>🔍</span>
            <div><div style={{ fontSize: 14, fontWeight: 700, color: C.heading }}>Root Cause Analysis Report</div>
              <div style={{ fontSize: 11, color: C.muted }}>Alert: {alertForm.type} | Time: {alertForm.time} | Generated by AI Agent</div></div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => navigator.clipboard.writeText(rcaReport)} style={{ padding: "5px 14px", borderRadius: 4, border: `1px solid ${C.accent}44`, background: C.accent + "10", color: C.accent, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>📋 Copy</button>
            <button onClick={() => { const blob = new Blob([`# RCA Report — ${alertForm.type}\n# Time: ${alertForm.time}\n# Server: ${serverId}\n\n${rcaReport}`], { type: "text/markdown" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `RCA-${alertForm.type.replace(/\s+/g, "-")}-${alertForm.time?.slice(0, 10) || "report"}.md`; a.click(); URL.revokeObjectURL(url); }}
              style={{ padding: "5px 14px", borderRadius: 4, border: `1px solid ${C.green}44`, background: C.green + "10", color: C.green, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>💾 Save .md</button>
          </div>
        </div>
        <div style={{ padding: "18px 20px", fontSize: 13, color: C.text, lineHeight: 1.8, fontFamily: "'Source Code Pro',monospace", whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: "calc(100vh - 300px)", overflowY: "auto" }}>{rcaReport}</div>
      </div>}
    </div>}
  </div>;
}

// ─── Performance Profiler Component (pg_profile + Query Store style) ───
function Profiler({ serverId }) {
  const [activeView, setActiveView] = useState("topsql"); // topsql, waits, bloat, snapshots
  const [topSql, setTopSql] = useState(null);
  const [sqlSort, setSqlSort] = useState("total_exec_time");
  const [waits, setWaits] = useState(null);
  const [bloat, setBloat] = useState(null);
  const [snapshots, setSnapshots] = useState(null);
  const [reportHtml, setReportHtml] = useState(null);
  const [snapRange, setSnapRange] = useState({ start: "", end: "" });
  const [loading, setLoading] = useState(false);

  const loadTopSql = async (sort) => { const s = sort || sqlSort; setLoading(true); try { const r = await api(`/servers/${serverId}/profiler/top-sql?sort=${s}`); setTopSql(r); } catch(e) { setTopSql({ error: e.message }); } setLoading(false); };
  const loadWaits = async () => { setLoading(true); try { setWaits(await api(`/servers/${serverId}/profiler/waits`)); } catch(e) {} setLoading(false); };
  const loadBloat = async () => { setLoading(true); try { setBloat(await api(`/servers/${serverId}/profiler/bloat-tracking`)); } catch(e) {} setLoading(false); };
  const loadSnapshots = async () => { setLoading(true); try { setSnapshots(await api(`/servers/${serverId}/profiler/snapshots`)); } catch(e) {} setLoading(false); };
  const loadReport = async () => { if (!snapRange.start || !snapRange.end) return; try { setReportHtml(await api(`/servers/${serverId}/profiler/report?start=${snapRange.start}&end=${snapRange.end}`)); } catch(e) {} };

  useEffect(() => { loadTopSql(); }, [serverId]);

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>🔬 Performance Profiler</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>pg_profile + pg_stat_statements — AWR-style workload analysis</div></div>
    </div>

    <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
      {[["topsql", "⚡ Top SQL"], ["waits", "⏳ Wait Analysis"], ["bloat", "📦 Bloat & Vacuum"], ["snapshots", "📸 pg_profile Snapshots"]].map(([k, l]) => (
        <button key={k} onClick={() => { setActiveView(k); if (k === "waits" && !waits) loadWaits(); if (k === "bloat" && !bloat) loadBloat(); if (k === "snapshots" && !snapshots) loadSnapshots(); if (k === "topsql") loadTopSql(); }}
          style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${activeView === k ? C.accent : C.border}`, background: activeView === k ? C.accent + "15" : C.card, color: activeView === k ? C.accent : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
      ))}
    </div>

    {/* ═══ TOP SQL ═══ */}
    {activeView === "topsql" && <div>
      {topSql?.stats && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <StatCard icon="📊" label="Tracked Queries" value={topSql.stats.queries} />
        <StatCard icon="🔢" label="Total Calls" value={parseInt(topSql.stats.total_calls || 0).toLocaleString()} />
        <StatCard icon="⏱" label="Total DB Time" value={`${topSql.stats.total_time_sec}s`} />
        <StatCard icon="📉" label="Avg Latency" value={`${topSql.stats.avg_latency_ms}ms`} />
        <StatCard icon="💾" label="Physical Reads" value={parseInt(topSql.stats.total_blks_read || 0).toLocaleString()} color={parseInt(topSql.stats.total_blks_read) > 100000 ? C.yellow : C.green} />
        <StatCard icon="📂" label="Temp Written" value={parseInt(topSql.stats.total_temp_written || 0).toLocaleString()} color={parseInt(topSql.stats.total_temp_written) > 0 ? C.yellow : C.green} />
      </div>}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>Top SQL — pg_stat_statements</div>
        <div style={{ display: "flex", gap: 4 }}>
          {[["total_exec_time", "Total Time"], ["mean_exec_time", "Avg Latency"], ["calls", "Calls"], ["shared_blks_read", "Physical Reads"], ["temp_blks_written", "Temp I/O"]].map(([k, l]) => (
            <button key={k} onClick={() => { setSqlSort(k); loadTopSql(k); }} style={{ padding: "4px 10px", borderRadius: 20, border: `1px solid ${sqlSort === k ? C.accent : C.border}`, background: sqlSort === k ? C.accent + "15" : "transparent", color: sqlSort === k ? C.accent : C.muted, fontSize: 10, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
          ))}
        </div>
      </div>

      {topSql?.queries?.length > 0 && <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
        <DataTable rows={topSql.queries} fields={[{name:"query"},{name:"calls"},{name:"avg_ms"},{name:"total_time_ms"},{name:"pct_total_time"},{name:"cache_hit_pct"},{name:"blks_per_call"},{name:"calls_per_sec"},{name:"temp_blks_written"}]} />
      </div>}

      {/* Show when no data — either error or not installed */}
      {(!topSql || topSql?.error || (topSql?.queries && topSql.queries.length === 0)) && !loading && <div style={{ padding: "24px 20px", background: C.yellow + "08", border: `1px solid ${C.yellow}30`, borderRadius: 10, marginBottom: 14 }}>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          <span style={{ fontSize: 28 }}>⚠️</span>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.heading, marginBottom: 6 }}>pg_stat_statements not available on this server</div>
            <div style={{ fontSize: 12, color: C.text, lineHeight: 1.8, marginBottom: 12 }}>
              This extension is required for Top SQL analysis. It tracks execution statistics for all SQL statements.
              {topSql?.error && <div style={{ color: C.red, marginTop: 4, fontFamily: "'Source Code Pro',monospace", fontSize: 11 }}>Error: {topSql.error}</div>}
            </div>
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14, fontFamily: "'Source Code Pro',monospace", fontSize: 12, lineHeight: 1.8, color: C.text }}>
              <div style={{ fontWeight: 700, color: C.heading, marginBottom: 6 }}>Installation Steps:</div>
              <div><span style={{ color: C.accent, fontWeight: 600 }}>Step 1:</span> Edit postgresql.conf</div>
              <div style={{ color: C.green, marginLeft: 16 }}>shared_preload_libraries = 'pg_stat_statements'</div>
              <div style={{ marginTop: 4 }}><span style={{ color: C.accent, fontWeight: 600 }}>Step 2:</span> Restart PostgreSQL</div>
              <div style={{ color: C.green, marginLeft: 16 }}>sudo systemctl restart postgresql-17</div>
              <div style={{ marginTop: 4 }}><span style={{ color: C.accent, fontWeight: 600 }}>Step 3:</span> Create extension</div>
              <div style={{ color: C.green, marginLeft: 16 }}>CREATE EXTENSION pg_stat_statements;</div>
              <div style={{ marginTop: 4 }}><span style={{ color: C.accent, fontWeight: 600 }}>Step 4:</span> Verify</div>
              <div style={{ color: C.green, marginLeft: 16 }}>SELECT count(*) FROM pg_stat_statements;</div>
            </div>
          </div>
        </div>
      </div>}

      {/* MSSQL comparison reference — only show when PG data is available */}
      {topSql?.queries?.length > 0 && <details style={{ marginTop: 14 }}>
        <summary style={{ fontSize: 12, color: C.accent, cursor: "pointer", fontWeight: 600 }}>📖 MSSQL Query Store equivalent SQL</summary>
        <pre style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace", marginTop: 6, whiteSpace: "pre-wrap", maxHeight: 200, overflow: "auto" }}>{`-- MSSQL: Top SQL by Total CPU
SELECT TOP 30
    qt.query_sql_text,
    rs.count_executions AS calls,
    rs.avg_duration / 1000.0 AS avg_ms,
    rs.avg_cpu_time / 1000.0 AS avg_cpu_ms,
    rs.avg_logical_io_reads AS avg_reads,
    rs.avg_physical_io_reads AS avg_phys_reads
FROM sys.query_store_runtime_stats rs
JOIN sys.query_store_plan p ON rs.plan_id = p.plan_id
JOIN sys.query_store_query q ON p.query_id = q.query_id
JOIN sys.query_store_query_text qt ON q.query_text_id = qt.query_text_id
ORDER BY rs.avg_cpu_time * rs.count_executions DESC;`}</pre>
      </details>}
    </div>}

    {/* ═══ WAIT ANALYSIS ═══ */}
    {activeView === "waits" && <div>
      {loading && <div style={{ padding: 20, textAlign: "center" }}><Spinner /></div>}
      {waits && <div>
        {/* pg_wait_sampling availability */}
        <div style={{ padding: "8px 14px", background: waits.pg_wait_sampling ? C.green + "08" : C.yellow + "08", border: `1px solid ${waits.pg_wait_sampling ? C.green : C.yellow}40`, borderRadius: 8, marginBottom: 14, fontSize: 12 }}>
          {waits.pg_wait_sampling ? <span style={{ color: C.green }}>✅ pg_wait_sampling installed — per-query wait profiling available</span>
            : <span style={{ color: C.yellow }}>⚠️ pg_wait_sampling not installed. Install for MSSQL-like per-query wait stats: <code>CREATE EXTENSION pg_wait_sampling;</code></span>}
        </div>

        {/* Current waits */}
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Current Wait Events (live from pg_stat_activity)</div>
        {waits.current?.length > 0 ? <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", marginBottom: 16 }}>
          <DataTable rows={waits.current} fields={[{name:"wait_type"},{name:"wait_event"},{name:"sessions"},{name:"active"},{name:"idle_txn"},{name:"users"},{name:"databases"}]} />
        </div> : <div style={{ padding: 16, color: C.muted, textAlign: "center" }}>No active wait events — server is idle</div>}

        {/* pg_wait_sampling profile */}
        {waits.profile?.length > 0 && <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Wait Sampling Profile (cumulative)</div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable rows={waits.profile} fields={[{name:"event_type"},{name:"event"},{name:"queryid"},{name:"count"}]} />
          </div>
        </div>}

        {/* Table I/O */}
        {waits.table_io?.length > 0 && <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Table I/O Statistics (top physical readers)</div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable rows={waits.table_io} fields={[{name:"table_name"},{name:"heap_blks_read"},{name:"heap_blks_hit"},{name:"hit_pct"},{name:"idx_blks_read"},{name:"idx_blks_hit"}]} />
          </div>
        </div>}

        <details style={{ marginTop: 14 }}>
          <summary style={{ fontSize: 12, color: C.accent, cursor: "pointer", fontWeight: 600 }}>📖 MSSQL per-query wait stats equivalent</summary>
          <pre style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace", marginTop: 6, whiteSpace: "pre-wrap", maxHeight: 200, overflow: "auto" }}>{`-- MSSQL: Per-query wait breakdown (PG needs pg_wait_sampling)
SELECT qt.query_sql_text, ws.wait_category_desc,
    ws.total_query_wait_time_ms, ws.avg_query_wait_time_ms
FROM sys.query_store_wait_stats ws
JOIN sys.query_store_plan p ON ws.plan_id = p.plan_id
JOIN sys.query_store_query q ON p.query_id = q.query_id
JOIN sys.query_store_query_text qt ON q.query_text_id = qt.query_text_id
ORDER BY ws.total_query_wait_time_ms DESC;`}</pre>
        </details>
      </div>}
    </div>}

    {/* ═══ BLOAT & VACUUM ═══ */}
    {activeView === "bloat" && <div>
      {loading && <div style={{ padding: 20, textAlign: "center" }}><Spinner /></div>}
      {bloat?.tables && <div>
        <div style={{ padding: "8px 14px", background: C.green + "08", border: `1px solid ${C.green}40`, borderRadius: 8, marginBottom: 14, fontSize: 12, color: C.text }}>
          <strong style={{ color: C.green }}>PostgreSQL advantage:</strong> MSSQL has no equivalent of bloat/dead tuple tracking — PostgreSQL's MVCC architecture provides unique visibility into vacuum effectiveness.
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
          <StatCard icon="📦" label="Tables Tracked" value={bloat.tables.length} />
          <StatCard icon="💀" label="Tables Needing Vacuum" value={bloat.tables.filter(t => t.needs_vacuum).length} color={bloat.tables.filter(t => t.needs_vacuum).length > 0 ? C.red : C.green} />
          <StatCard icon="📈" label="Highest Bloat" value={bloat.tables[0] ? `${bloat.tables[0].bloat_pct}%` : "0%"} color={parseFloat(bloat.tables[0]?.bloat_pct) > 20 ? C.red : C.green} />
        </div>

        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
          <DataTable rows={bloat.tables} fields={[{name:"table_name"},{name:"live_rows"},{name:"dead_rows"},{name:"bloat_pct"},{name:"total_size"},{name:"needs_vacuum"},{name:"last_autovacuum"},{name:"autovacuum_count"},{name:"mods_since_analyze"}]} />
        </div>
      </div>}
    </div>}

    {/* ═══ SNAPSHOTS ═══ */}
    {activeView === "snapshots" && <div>
      {loading && <div style={{ padding: 20, textAlign: "center" }}><Spinner /></div>}
      {snapshots?.available === false && <div style={{ padding: "16px 20px", background: C.yellow + "10", border: `1px solid ${C.yellow}40`, borderRadius: 10, marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.yellow, marginBottom: 8 }}>pg_profile not installed</div>
        <div style={{ fontSize: 12, color: C.text, lineHeight: 1.8 }}>
          pg_profile provides AWR-style historical snapshots. Install with:
        </div>
        <pre style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: 10, marginTop: 8, fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace", whiteSpace: "pre-wrap" }}>{`-- Install extension
CREATE EXTENSION pg_profile;

-- Register this server
SELECT create_server('local', 'host=localhost port=5432 dbname=postgres');

-- Take first snapshot
SELECT take_sample();

-- Schedule with pg_cron (every 30 min)
SELECT cron.schedule('pg_profile', '*/30 * * * *', 'SELECT take_sample()');`}</pre>
      </div>}

      {snapshots?.snapshots?.length > 0 && <div>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Snapshots ({snapshots.snapshots.length})</div>

        {/* Report generator */}
        <div style={{ display: "flex", gap: 8, marginBottom: 14, alignItems: "flex-end" }}>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600 }}>Start Snap</div>
            <select value={snapRange.start} onChange={e => setSnapRange({...snapRange, start: e.target.value})} style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "6px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
              <option value="">Select...</option>
              {snapshots.snapshots.map(s => <option key={s.snap_id} value={s.snap_id}>#{s.snap_id} — {new Date(s.snap_time).toLocaleString()}</option>)}
            </select>
          </div>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600 }}>End Snap</div>
            <select value={snapRange.end} onChange={e => setSnapRange({...snapRange, end: e.target.value})} style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "6px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
              <option value="">Select...</option>
              {snapshots.snapshots.map(s => <option key={s.snap_id} value={s.snap_id}>#{s.snap_id} — {new Date(s.snap_time).toLocaleString()}</option>)}
            </select>
          </div>
          <button onClick={loadReport} disabled={!snapRange.start || !snapRange.end} style={{ padding: "8px 18px", borderRadius: 6, border: "none", background: snapRange.start && snapRange.end ? C.accent : C.border, color: snapRange.start && snapRange.end ? C.white : C.muted, fontSize: 12, fontWeight: 600, cursor: snapRange.start ? "pointer" : "default" }}>📊 Generate Report</button>
        </div>

        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", marginBottom: 14 }}>
          <DataTable rows={snapshots.snapshots} fields={[{name:"snap_id"},{name:"snap_time"},{name:"total_xacts"},{name:"cache_hit_pct"},{name:"deadlocks"}]} />
        </div>

        {/* Report iframe */}
        {reportHtml?.html && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
          <div style={{ padding: "10px 14px", borderBottom: `1px solid ${C.border}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>pg_profile Report (Snap #{snapRange.start} → #{snapRange.end})</span>
            <button onClick={() => { const w = window.open(); w.document.write(reportHtml.html); w.document.close(); }} style={{ padding: "4px 12px", borderRadius: 4, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: C.accent, fontSize: 11, cursor: "pointer" }}>Open in New Window</button>
          </div>
          <iframe srcDoc={reportHtml.html} style={{ width: "100%", height: 600, border: "none" }} />
        </div>}
        {reportHtml?.error && <div style={{ padding: "10px 14px", background: C.red + "08", border: `1px solid ${C.red}40`, borderRadius: 8, fontSize: 12, color: C.red }}>{reportHtml.error}</div>}
      </div>}

      {/* MSSQL comparison */}
      <details style={{ marginTop: 14 }}>
        <summary style={{ fontSize: 12, color: C.accent, cursor: "pointer", fontWeight: 600 }}>📖 MSSQL Query Store setup (equivalent)</summary>
        <pre style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace", marginTop: 6, whiteSpace: "pre-wrap", maxHeight: 200, overflow: "auto" }}>{`-- Enable Query Store on MSSQL database
ALTER DATABASE LoginDB SET QUERY_STORE = ON;
ALTER DATABASE LoginDB SET QUERY_STORE (
    OPERATION_MODE = READ_WRITE,
    INTERVAL_LENGTH_MINUTES = 30,
    MAX_STORAGE_SIZE_MB = 1000,
    QUERY_CAPTURE_MODE = AUTO,
    SIZE_BASED_CLEANUP_MODE = AUTO
);

-- Plan forcing (no PG equivalent)
EXEC sp_query_store_force_plan @query_id = 42, @plan_id = 7;

-- Regressed queries
SELECT * FROM sys.dm_exec_query_plan_stats(...);`}</pre>
      </details>
    </div>}
  </div>;
}

// ─── Role Manager Component ───
function RoleManager({ serverId }) {
  const [roles, setRoles] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeView, setActiveView] = useState("list"); // list, create, privs
  const [selectedRole, setSelectedRole] = useState(null);
  const [privData, setPrivData] = useState(null);
  const [privLoading, setPrivLoading] = useState(false);
  const [schemas, setSchemas] = useState([]);
  const [createForm, setCreateForm] = useState({ template: "readwrite", username: "", password: "", database: "", schemas: ["public"] });
  const [generatedSql, setGeneratedSql] = useState(null);
  const [execResult, setExecResult] = useState(null);
  const [execLoading, setExecLoading] = useState(false);
  const [grantForm, setGrantForm] = useState({ action: "GRANT", privilege: "SELECT", objectType: "ALL TABLES IN SCHEMA", objectName: "public" });
  const [membershipForm, setMembershipForm] = useState({ action: "GRANT", targetRole: "pg_read_all_data" });

  const loadRoles = async () => { setLoading(true); try { setRoles(await api(`/servers/${serverId}/monitor/roles`)); } catch(e) {} setLoading(false); };
  const loadSchemas = async () => { try { setSchemas(await api(`/servers/${serverId}/roles/schemas`)); } catch(e) {} };

  useEffect(() => { loadRoles(); loadSchemas(); }, [serverId]);

  const loadPrivileges = async (role) => {
    setSelectedRole(role); setPrivLoading(true); setActiveView("privs");
    try { setPrivData(await api(`/servers/${serverId}/roles/${role}/privileges`)); } catch(e) {}
    setPrivLoading(false);
  };

  const generateCreate = async () => {
    try {
      const r = await api(`/servers/${serverId}/roles/create`, { method: "POST", body: JSON.stringify(createForm) });
      setGeneratedSql(r);
    } catch(e) { setGeneratedSql({ error: e.message }); }
  };

  const executeCreate = async () => {
    if (!generatedSql?.sqls) return;
    setExecLoading(true);
    try { setExecResult(await api(`/servers/${serverId}/roles/execute`, { method: "POST", body: JSON.stringify({ sqls: generatedSql.sqls }) })); loadRoles(); } catch(e) {}
    setExecLoading(false);
  };

  const execGrant = async () => {
    try {
      const r = await api(`/servers/${serverId}/roles/${selectedRole}/grant`, { method: "POST", body: JSON.stringify(grantForm) });
      alert(r.ok ? `✅ ${r.sql}` : `❌ ${r.error}`);
      loadPrivileges(selectedRole);
    } catch(e) { alert("❌ " + e.message); }
  };

  const execMembership = async () => {
    try {
      const r = await api(`/servers/${serverId}/roles/${selectedRole}/membership`, { method: "POST", body: JSON.stringify(membershipForm) });
      alert(r.ok ? `✅ ${r.sql}` : `❌ ${r.error}`);
      loadPrivileges(selectedRole);
    } catch(e) { alert("❌ " + e.message); }
  };

  const TEMPLATES = [
    { id: "readonly", label: "Read-Only (RO)", icon: "👁", desc: "SELECT only — pg_read_all_data + future objects", color: C.cyan },
    { id: "readwrite", label: "Read-Write (RW)", icon: "✏️", desc: "CRUD + EXECUTE — pg_read_all_data + pg_write_all_data", color: C.green },
    { id: "app_user", label: "Application User", icon: "🔌", desc: "Full RW + EXECUTE + Procedures + 30s timeout", color: C.accent },
    { id: "admin", label: "DB Admin", icon: "👑", desc: "ALL privileges on all objects + future objects", color: C.yellow },
    { id: "monitoring", label: "Monitoring", icon: "📊", desc: "pg_monitor + read all stats/settings", color: C.purple },
    { id: "replication", label: "Replication", icon: "⇌", desc: "REPLICATION attribute — for streaming/logical replication", color: C.red },
  ];

  const PG_ROLES = ["pg_read_all_data", "pg_write_all_data", "pg_monitor", "pg_read_all_settings", "pg_read_all_stats", "pg_signal_backend", "pg_checkpoint", "pg_maintain"];

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>👤 Role Manager</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>Create users, view privileges, grant/revoke permissions</div></div>
    </div>

    <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
      {[["list", "📋 Roles"], ["create", "➕ Create User"], ["privs", `🔍 Privileges${selectedRole ? ` (${selectedRole})` : ""}`]].map(([k, l]) => (
        <button key={k} onClick={() => setActiveView(k)} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${activeView === k ? C.accent : C.border}`, background: activeView === k ? C.accent + "15" : C.card, color: activeView === k ? C.accent : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
      ))}
    </div>

    {/* ═══ ROLES LIST ═══ */}
    {activeView === "list" && <div>
      {loading ? <div style={{ padding: 20, textAlign: "center" }}><Spinner /></div> :
        roles && <div>
          <div style={{ fontSize: 11, color: C.muted, marginBottom: 6 }}>{roles.length} roles • Click a role to view privileges</div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, fontFamily: "'Source Code Pro',monospace" }}>
              <thead><tr>{["role", "superuser", "login", "createdb", "replication", "conn_limit", "member_of"].map(c => <th key={c} style={{ textAlign: "left", padding: "8px 12px", borderBottom: `2px solid ${C.border}`, color: C.accent, fontWeight: 600, fontSize: 10, textTransform: "uppercase" }}>{c}</th>)}</tr></thead>
              <tbody>{roles.map((r, i) => (
                <tr key={i} style={{ borderBottom: `1px solid ${C.border}`, cursor: "pointer", background: i % 2 === 0 ? "transparent" : C.input }}
                  onClick={() => loadPrivileges(r.role || r.rolname)} onMouseEnter={e => e.currentTarget.style.background = C.accent + "08"} onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? "transparent" : C.input}>
                  <td style={{ padding: "8px 12px", fontWeight: 600, color: C.heading }}>{r.role || r.rolname}</td>
                  <td style={{ padding: "8px 12px" }}>{(r.superuser === "true" || r.superuser === true) ? <Badge color={C.red}>super</Badge> : ""}</td>
                  <td style={{ padding: "8px 12px" }}>{(r.canlogin === "true" || r.canlogin === true) ? <Badge color={C.green}>login</Badge> : <Badge color={C.muted}>no</Badge>}</td>
                  <td style={{ padding: "8px 12px" }}>{(r.create_db === "true" || r.createdb === "true" || r.create_db === true) ? "✓" : ""}</td>
                  <td style={{ padding: "8px 12px" }}>{(r.replication === "true" || r.replication === true) ? <Badge color={C.cyan}>repl</Badge> : ""}</td>
                  <td style={{ padding: "8px 12px", color: C.muted }}>{r.conn_limit || r.rolconnlimit}</td>
                  <td style={{ padding: "8px 12px", fontSize: 10, color: C.muted, maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis" }}>{r.member_of}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      }
    </div>}

    {/* ═══ CREATE USER ═══ */}
    {activeView === "create" && <div>
      {/* Template selector */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 8, marginBottom: 16 }}>
        {TEMPLATES.map(t => (
          <button key={t.id} onClick={() => setCreateForm({...createForm, template: t.id})} style={{
            padding: "12px 14px", borderRadius: 8, border: `1px solid ${createForm.template === t.id ? t.color : C.border}`,
            background: createForm.template === t.id ? t.color + "10" : C.card, cursor: "pointer", textAlign: "left", fontFamily: "inherit", boxShadow: createForm.template === t.id ? `0 0 0 1px ${t.color}40` : "none",
          }}>
            <div style={{ fontSize: 14, marginBottom: 4 }}>{t.icon} <span style={{ fontWeight: 600, color: createForm.template === t.id ? t.color : C.heading, fontSize: 13 }}>{t.label}</span></div>
            <div style={{ fontSize: 10, color: C.muted, lineHeight: 1.4 }}>{t.desc}</div>
          </button>
        ))}
      </div>

      {/* Form */}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 14, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 10, marginBottom: 12 }}>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Username *</div>
            <input value={createForm.username} onChange={e => setCreateForm({...createForm, username: e.target.value})} placeholder="devadvance"
              style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} /></div>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Password *</div>
            <input type="password" value={createForm.password} onChange={e => setCreateForm({...createForm, password: e.target.value})} placeholder="secure_password"
              style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} /></div>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Database</div>
            <input value={createForm.database} onChange={e => setCreateForm({...createForm, database: e.target.value})} placeholder="AdvanceDB"
              style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} /></div>
          <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Schemas (comma-sep)</div>
            <input value={createForm.schemas.join(",")} onChange={e => setCreateForm({...createForm, schemas: e.target.value.split(",").map(s => s.trim()).filter(Boolean)})}
              placeholder="public,security,master"
              style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} /></div>
        </div>
        {schemas.length > 0 && <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 10, color: C.muted, marginBottom: 4 }}>Available schemas (click to add):</div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {schemas.map(s => <button key={s} onClick={() => { if (!createForm.schemas.includes(s)) setCreateForm({...createForm, schemas: [...createForm.schemas, s]}); }}
              style={{ padding: "2px 8px", borderRadius: 12, border: `1px solid ${createForm.schemas.includes(s) ? C.accent : C.border}`, background: createForm.schemas.includes(s) ? C.accent + "15" : "transparent", color: createForm.schemas.includes(s) ? C.accent : C.muted, fontSize: 10, cursor: "pointer" }}>{s}</button>)}
          </div>
        </div>}
        <button onClick={generateCreate} disabled={!createForm.username || !createForm.password} style={{ padding: "8px 20px", borderRadius: 6, border: "none", background: createForm.username && createForm.password ? C.accent : C.border, color: createForm.username && createForm.password ? C.white : C.muted, fontSize: 13, fontWeight: 600, cursor: createForm.username ? "pointer" : "default" }}>Generate SQL</button>
      </div>

      {/* Generated SQL */}
      {generatedSql?.sqls && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 14px", borderBottom: `1px solid ${C.border}`, alignItems: "center" }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>Generated SQL ({generatedSql.sqls.length} statements) — {TEMPLATES.find(t => t.id === generatedSql.template)?.label}</span>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => navigator.clipboard.writeText(generatedSql.sqls.join("\n"))} style={{ padding: "4px 12px", borderRadius: 4, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: C.accent, fontSize: 11, cursor: "pointer" }}>📋 Copy</button>
            <button onClick={executeCreate} disabled={execLoading} style={{ padding: "4px 12px", borderRadius: 4, border: "none", background: C.green, color: C.white, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>
              {execLoading ? "Executing..." : "▶ Execute All"}
            </button>
          </div>
        </div>
        <pre style={{ padding: 14, margin: 0, fontSize: 11, lineHeight: 1.6, color: C.text, fontFamily: "'Source Code Pro',monospace", overflowX: "auto", maxHeight: 400, whiteSpace: "pre-wrap" }}>{generatedSql.sqls.join("\n\n")}</pre>
        {execResult && <div style={{ padding: "10px 14px", borderTop: `1px solid ${C.border}`, background: execResult.failed > 0 ? C.red + "08" : C.green + "08" }}>
          <span style={{ fontSize: 12, color: execResult.failed > 0 ? C.red : C.green, fontWeight: 600 }}>✅ {execResult.succeeded} succeeded{execResult.failed > 0 ? `, ❌ ${execResult.failed} failed` : ""}</span>
          {execResult.results?.filter(r => !r.ok).map((r, i) => <div key={i} style={{ fontSize: 11, color: C.red, marginTop: 4 }}>{r.sql.substring(0, 60)}... → {r.error}</div>)}
        </div>}
      </div>}
    </div>}

    {/* ═══ PRIVILEGES ═══ */}
    {activeView === "privs" && <div>
      {!selectedRole && <div style={{ padding: 30, textAlign: "center", color: C.muted }}>Click a role from the Roles tab to view privileges</div>}
      {privLoading && <div style={{ padding: 20, textAlign: "center" }}><Spinner /> Loading privileges for {selectedRole}...</div>}
      {privData && <div>
        {/* Role attributes */}
        {privData.attributes && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
          <StatCard icon="👤" label="Role" value={privData.attributes.rolname} color={C.accent} />
          <StatCard icon="🔑" label="Login" value={privData.attributes.rolcanlogin ? "Yes" : "No"} color={privData.attributes.rolcanlogin ? C.green : C.muted} />
          <StatCard icon="👑" label="Superuser" value={privData.attributes.rolsuper ? "Yes" : "No"} color={privData.attributes.rolsuper ? C.red : C.muted} />
          <StatCard icon="📋" label="Member Of" value={privData.attributes.member_of?.length || 0} />
        </div>}

        {/* Member of badges */}
        {privData.attributes?.member_of?.length > 0 && <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 6 }}>Role Memberships</div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {privData.attributes.member_of.map(r => <Badge key={r} color={C.accent}>{r}</Badge>)}
          </div>
        </div>}

        {/* Comment */}
        {privData.attributes?.comment && <div style={{ padding: "8px 14px", background: C.input, borderRadius: 6, fontSize: 12, color: C.text, marginBottom: 14, fontFamily: "'Source Code Pro',monospace" }}>{privData.attributes.comment}</div>}

        {/* Grant/Revoke Quick Actions */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 16 }}>
          {/* Grant/Revoke Privilege */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Grant / Revoke Privilege</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <select value={grantForm.action} onChange={e => setGrantForm({...grantForm, action: e.target.value})} style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
                <option>GRANT</option><option>REVOKE</option>
              </select>
              <select value={grantForm.privilege} onChange={e => setGrantForm({...grantForm, privilege: e.target.value})} style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
                {["SELECT","INSERT","UPDATE","DELETE","TRUNCATE","ALL","USAGE","EXECUTE","CREATE"].map(p => <option key={p}>{p}</option>)}
              </select>
              <span style={{ fontSize: 11, color: C.muted, alignSelf: "center" }}>ON</span>
              <select value={grantForm.objectType} onChange={e => setGrantForm({...grantForm, objectType: e.target.value})} style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
                {["ALL TABLES IN SCHEMA","ALL SEQUENCES IN SCHEMA","ALL FUNCTIONS IN SCHEMA","SCHEMA","DATABASE","TABLE"].map(t => <option key={t}>{t}</option>)}
              </select>
              <input value={grantForm.objectName} onChange={e => setGrantForm({...grantForm, objectName: e.target.value})} placeholder="public" style={{ width: 120, background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none" }} />
            </div>
            <button onClick={execGrant} style={{ padding: "5px 14px", borderRadius: 4, border: "none", background: grantForm.action === "GRANT" ? C.green : C.red, color: C.white, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>Execute {grantForm.action}</button>
          </div>

          {/* Role Membership */}
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Role Membership</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <select value={membershipForm.action} onChange={e => setMembershipForm({...membershipForm, action: e.target.value})} style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
                <option>GRANT</option><option>REVOKE</option>
              </select>
              <select value={membershipForm.targetRole} onChange={e => setMembershipForm({...membershipForm, targetRole: e.target.value})} style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
                {PG_ROLES.map(r => <option key={r}>{r}</option>)}
              </select>
            </div>
            <button onClick={execMembership} style={{ padding: "5px 14px", borderRadius: 4, border: "none", background: membershipForm.action === "GRANT" ? C.green : C.red, color: C.white, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>Execute</button>
          </div>
        </div>

        {/* Privilege tables */}
        {privData.schemas?.length > 0 && <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 6 }}>Schema Privileges</div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable rows={privData.schemas} fields={[{name:"schema"},{name:"usage"},{name:"create_priv"}]} /></div></div>}

        {privData.tables?.length > 0 && <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 6 }}>Table Privileges (first 50)</div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable rows={privData.tables} fields={[{name:"schemaname"},{name:"tablename"},{name:"select_priv"},{name:"insert_priv"},{name:"update_priv"},{name:"delete_priv"},{name:"truncate_priv"}]} /></div></div>}

        {privData.default_privs?.length > 0 && <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 6 }}>Default Privileges (Future Objects)</div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable rows={privData.default_privs} fields={[{name:"grantor"},{name:"schema"},{name:"object_type"},{name:"acl"}]} /></div></div>}

        <button onClick={() => loadPrivileges(selectedRole)} style={{ padding: "6px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer" }}>↻ Refresh</button>
      </div>}
    </div>}
  </div>;
}

// ─── Performance Insights Component (AWS PI-style) ───
function PerformanceInsights({ serverId }) {
  const [piData, setPiData] = useState(null);
  const [topSql, setTopSql] = useState(null);
  const [waitStats, setWaitStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [autoSample, setAutoSample] = useState(false);
  const [sliceBy, setSliceBy] = useState("wait"); // wait, sql, user, host, db
  const [sqlOrder, setSqlOrder] = useState("total_exec_time");
  const intervalRef = useRef(null);

  const WAIT_COLORS = { CPU: "#10b981", IO: "#3b82f6", Lock: "#ef4444", LWLock: "#f59e0b", Client: "#8b5cf6", IPC: "#06b6d4", BufferPin: "#ec4899", IdleInTransaction: "#ef4444", Other: "#64748b" };

  const sample = async () => {
    try {
      const r = await api(`/servers/${serverId}/pi/sample`);
      setPiData(r);
    } catch(e) {}
  };

  const loadTopSql = async () => {
    try { setTopSql(await api(`/servers/${serverId}/pi/top-sql?order=${sqlOrder}`)); } catch(e) { setTopSql({ error: e.message }); }
  };

  const loadWaits = async () => {
    try { setWaitStats(await api(`/servers/${serverId}/pi/wait-stats`)); } catch(e) {}
  };

  useEffect(() => { sample(); loadTopSql(); loadWaits(); }, [serverId]);

  // Auto-sampling
  useEffect(() => {
    if (autoSample) {
      intervalRef.current = setInterval(() => { sample(); loadWaits(); }, 10000);
    }
    return () => clearInterval(intervalRef.current);
  }, [autoSample, serverId]);

  // AAS Stacked Area Chart (SVG)
  const renderAASChart = () => {
    if (!piData?.history || piData.history.length < 2) return <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: C.muted, fontSize: 12 }}>Collecting samples... Enable auto-sample to build history.</div>;

    const history = piData.history;
    const maxVCPU = piData.maxVCPU || 8;
    const categories = Object.keys(WAIT_COLORS);
    const w = 800, h = 200, pad = 40;

    // Calculate max AAS for Y scale
    const maxAAS = Math.max(maxVCPU + 1, ...history.map(p => p.aas));

    // Build stacked values
    const points = history.map((p, i) => {
      const x = pad + (i / (history.length - 1)) * (w - pad * 2);
      const stacked = {};
      let cumulative = 0;
      for (const cat of categories) {
        const val = p.by_wait?.[cat] || 0;
        stacked[cat] = { bottom: cumulative, top: cumulative + val };
        cumulative += val;
      }
      return { x, stacked, aas: p.aas, ts: p.ts };
    });

    const yScale = (v) => h - pad - (v / maxAAS) * (h - pad * 2);

    // Max vCPU line Y
    const vcpuY = yScale(maxVCPU);

    return <svg width="100%" viewBox={`0 0 ${w} ${h}`} style={{ background: C.card, borderRadius: 8 }}>
      {/* Grid lines */}
      {[0, 2, 4, 6, 8, 10, 12, 16].filter(v => v <= maxAAS).map(v => (
        <g key={v}><line x1={pad} y1={yScale(v)} x2={w - pad} y2={yScale(v)} stroke={C.border} strokeWidth="0.5" />
          <text x={pad - 4} y={yScale(v) + 3} fontSize="9" fill={C.muted} textAnchor="end">{v}</text></g>
      ))}

      {/* Stacked areas */}
      {categories.map(cat => {
        const hasData = points.some(p => (p.stacked[cat]?.top || 0) > 0);
        if (!hasData) return null;
        const areaPath = points.map((p, i) => {
          const topY = yScale(p.stacked[cat].top);
          return `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${topY.toFixed(1)}`;
        }).join(" ") + points.slice().reverse().map((p) => {
          const bottomY = yScale(p.stacked[cat].bottom);
          return ` L ${p.x.toFixed(1)} ${bottomY.toFixed(1)}`;
        }).join("") + " Z";
        return <path key={cat} d={areaPath} fill={WAIT_COLORS[cat] + "66"} stroke={WAIT_COLORS[cat]} strokeWidth="1" />;
      })}

      {/* Max vCPU dashed line */}
      <line x1={pad} y1={vcpuY} x2={w - pad} y2={vcpuY} stroke={C.red} strokeWidth="1.5" strokeDasharray="6,4" />
      <text x={w - pad + 4} y={vcpuY + 3} fontSize="9" fill={C.red} fontWeight="600">Max vCPU ({maxVCPU})</text>

      {/* Current AAS indicator */}
      {points.length > 0 && <circle cx={points[points.length - 1].x} cy={yScale(points[points.length - 1].aas)} r="4" fill={C.accent} />}

      {/* Axis labels */}
      <text x={4} y={h / 2} fontSize="9" fill={C.muted} transform={`rotate(-90, 10, ${h / 2})`} textAnchor="middle">AAS</text>
      <text x={w / 2} y={h - 4} fontSize="9" fill={C.muted} textAnchor="middle">Time ({piData.history.length} samples)</text>
    </svg>;
  };

  // Slice breakdown bars
  const renderSlice = () => {
    if (!piData?.current) return null;
    const dataMap = { wait: piData.current.by_wait, sql: piData.current.by_sql, user: piData.current.by_user, host: piData.current.by_host, db: piData.current.by_db };
    const data = dataMap[sliceBy] || {};
    const sorted = Object.entries(data).sort((a, b) => b[1] - a[1]);
    const total = sorted.reduce((a, [, v]) => a + v, 0) || 1;

    return <div>
      {/* Stacked bar */}
      <div style={{ display: "flex", height: 28, borderRadius: 6, overflow: "hidden", marginBottom: 12, border: `1px solid ${C.border}` }}>
        {sorted.map(([key, val]) => {
          const pct = val / total * 100;
          const color = sliceBy === "wait" ? (WAIT_COLORS[key] || C.muted) : `hsl(${(sorted.indexOf([key, val]) || sorted.findIndex(s => s[0] === key)) * 47 % 360}, 60%, 55%)`;
          return pct > 0.5 ? <div key={key} title={`${key}: ${val} (${pct.toFixed(1)}%)`} style={{ width: `${pct}%`, background: color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: "#fff", fontWeight: 600, overflow: "hidden", whiteSpace: "nowrap", padding: "0 4px" }}>
            {pct > 8 ? key : ""}
          </div> : null;
        })}
      </div>
      {/* Detail list */}
      {sorted.map(([key, val], i) => {
        const pct = val / total * 100;
        const color = sliceBy === "wait" ? (WAIT_COLORS[key] || C.muted) : `hsl(${i * 47 % 360}, 60%, 55%)`;
        return <div key={key} style={{ display: "flex", alignItems: "center", gap: 10, padding: "5px 0", borderBottom: `1px solid ${C.border}10` }}>
          <div style={{ width: 10, height: 10, borderRadius: 2, background: color, flexShrink: 0 }} />
          <div style={{ flex: 1, fontSize: 12, color: C.text, fontFamily: "'Source Code Pro',monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{key}</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: C.heading, fontFamily: "'Source Code Pro',monospace", minWidth: 30, textAlign: "right" }}>{val}</div>
          <div style={{ width: 60 }}><Bar pct={pct} color={color} h={5} /></div>
          <div style={{ fontSize: 10, color: C.muted, minWidth: 40, textAlign: "right" }}>{pct.toFixed(1)}%</div>
        </div>;
      })}
    </div>;
  };

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    {/* Header */}
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>📈 Performance Insights</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>AWS-style database load analysis — Average Active Sessions, Wait Events, Top SQL</div></div>
      <div style={{ display: "flex", gap: 6 }}>
        <button onClick={sample} style={{ padding: "6px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer" }}>↻ Sample Now</button>
        <button onClick={() => setAutoSample(!autoSample)} style={{ padding: "6px 14px", borderRadius: 6, border: `1px solid ${autoSample ? C.green : C.border}`, background: autoSample ? C.green + "15" : "transparent", color: autoSample ? C.green : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
          {autoSample ? "⏸ Auto (10s)" : "▶ Auto Sample"}
        </button>
      </div>
    </div>

    {/* AAS Gauges + Wait Event Donut */}
    {piData?.current && <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 16, alignItems: "flex-start" }}>
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, display: "flex", gap: 14, alignItems: "center" }}>
        <Gauge value={piData.current.aas || 0} max={piData.maxVCPU || 16} label="Active Sessions" unit={`of ${piData.maxVCPU || "?"} vCPU`} thresholds={[50, 80]} colors={[C.green, C.yellow, C.red]} />
        <Gauge value={piData.current.connections?.active || piData.current.aas || 0} max={piData.current.connections?.max || 150} label="Connections" unit={`of ${piData.current.connections?.max || 150}`} thresholds={[50, 80]} />
        <Gauge value={parseFloat(piData.current.cache_hit_pct || 99)} max={100} label="Cache Hit %" unit="ratio" thresholds={[90, 95]} colors={[C.red, C.yellow, C.green]} />
      </div>
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14 }}>
        <DonutChart label="Wait Events" data={[
          { label: "CPU", value: piData.current.by_wait?.CPU || 0, color: C.green },
          { label: "IO", value: piData.current.by_wait?.IO || 0, color: C.accent },
          { label: "Lock", value: piData.current.by_wait?.Lock || 0, color: C.red },
          { label: "LWLock", value: piData.current.by_wait?.LWLock || 0, color: C.purple },
          { label: "BufferPin", value: piData.current.by_wait?.BufferPin || 0, color: C.yellow },
          { label: "Idle Txn", value: piData.current.by_wait?.IdleInTransaction || 0, color: C.cyan },
        ].filter(d => d.value > 0)} />
        {!Object.values(piData.current.by_wait || {}).some(v => v > 0) && <div style={{ fontSize: 11, color: C.muted, padding: "10px 0" }}>No active wait events</div>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <StatCard icon="⚡" label="CPU" value={piData.current.by_wait?.CPU || 0} color={C.green} />
        <StatCard icon="💾" label="IO Wait" value={piData.current.by_wait?.IO || 0} color={C.accent} />
        <StatCard icon="🔒" label="Lock Wait" value={piData.current.by_wait?.Lock || 0} color={(piData.current.by_wait?.Lock || 0) > 0 ? C.red : C.green} />
        <StatCard icon="⏳" label="Idle Txn" value={piData.current.by_wait?.IdleInTransaction || 0} color={(piData.current.by_wait?.IdleInTransaction || 0) > 0 ? C.red : C.green} />
      </div>
    </div>}

    {/* AAS Chart */}
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Database Load (Average Active Sessions)</div>
      <div style={{ display: "flex", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        {Object.entries(WAIT_COLORS).map(([cat, color]) => (
          <span key={cat} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: C.muted }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: color + "88", display: "inline-block" }} />{cat}
          </span>
        ))}
        <span style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10, color: C.red }}>
          <span style={{ width: 16, height: 0, borderTop: `2px dashed ${C.red}`, display: "inline-block" }} />Max vCPU
        </span>
      </div>
      {renderAASChart()}
    </div>

    {/* Multi-Dimensional Slicing */}
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>Database Load — Slice By</div>
        <div style={{ display: "flex", gap: 4 }}>
          {[["wait", "Wait Events"], ["sql", "Top SQL"], ["user", "Users"], ["host", "Hosts"], ["db", "Databases"]].map(([k, l]) => (
            <button key={k} onClick={() => setSliceBy(k)} style={{ padding: "4px 12px", borderRadius: 20, border: `1px solid ${sliceBy === k ? C.accent : C.border}`, background: sliceBy === k ? C.accent + "15" : "transparent", color: sliceBy === k ? C.accent : C.muted, fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
          ))}
        </div>
      </div>
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 }}>
        {renderSlice()}
      </div>
    </div>

    {/* Active Sessions Table */}
    {piData?.sessions && piData.sessions.length > 0 && <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Active Sessions ({piData.sessions.length})</div>
      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
        <DataTable rows={piData.sessions} fields={[{name:"pid"},{name:"usename"},{name:"datname"},{name:"load_category"},{name:"wait_event"},{name:"query_duration_sec"},{name:"query"}]} />
      </div>
    </div>}

    {/* Wait Event Details */}
    {waitStats?.waits && <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Wait Event Breakdown</div>
      <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
        <DataTable rows={waitStats.waits} fields={[{name:"wait_type"},{name:"wait_event"},{name:"sessions"},{name:"users"},{name:"databases"}]} />
      </div>
    </div>}

    {/* Top SQL */}
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>SQL Statistics (pg_stat_statements)</div>
        <div style={{ display: "flex", gap: 4 }}>
          {[["total_exec_time", "Total Time"], ["mean_exec_time", "Avg Latency"], ["calls", "Calls/sec"]].map(([k, l]) => (
            <button key={k} onClick={() => { setSqlOrder(k); setTimeout(loadTopSql, 0); }} style={{ padding: "4px 10px", borderRadius: 20, border: `1px solid ${sqlOrder === k ? C.accent : C.border}`, background: sqlOrder === k ? C.accent + "15" : "transparent", color: sqlOrder === k ? C.accent : C.muted, fontSize: 10, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
          ))}
          <button onClick={loadTopSql} style={{ padding: "4px 10px", borderRadius: 20, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 10, cursor: "pointer" }}>↻</button>
        </div>
      </div>

      {topSql?.error && <div style={{ padding: "10px 14px", background: C.yellow + "15", border: `1px solid ${C.yellow}40`, borderRadius: 8, fontSize: 12, color: C.yellow, marginBottom: 10 }}>{topSql.error}</div>}

      {topSql?.summary && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <StatCard icon="📊" label="Unique Queries" value={topSql.summary.total_queries} />
        <StatCard icon="🔢" label="Total Calls" value={parseInt(topSql.summary.total_calls || 0).toLocaleString()} />
        <StatCard icon="⏱" label="Total DB Time" value={`${(parseInt(topSql.summary.total_time_ms || 0) / 1000).toFixed(0)}s`} />
        <StatCard icon="📉" label="Avg Latency" value={`${topSql.summary.avg_latency_ms}ms`} />
      </div>}

      {topSql?.queries && <SQLTable rows={topSql.queries} onExplain={async (q) => {
        try {
          const r = await api(`/servers/${serverId}/explain`, { method: "POST", body: JSON.stringify({ query: q }) });
          alert(JSON.stringify(r.plan?.[0] || r.error, null, 2).substring(0, 2000));
        } catch(e) { alert("EXPLAIN failed: " + e.message); }
      }} />}
    </div>
  </div>;
}

// ─── CDC Pipeline Monitor Component ───
function CDCMonitor({ serverId, servers: allServers }) {
  const [replData, setReplData] = useState(null);
  const [subData, setSubData] = useState(null);
  const [healthData, setHealthData] = useState(null);
  const [rowCompare, setRowCompare] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeView, setActiveView] = useState("overview"); // overview, publisher, subscriber, compare, health, kafka
  const [cdcConfig, setCdcConfig] = useState({ subscriberServerId: "", connectUrl: "http://10.200.32.11:8083", publisherSchema: "public", subscriberSchema: "public" });
  const [kafkaData, setKafkaData] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [healthLoading, setHealthLoading] = useState(false);

  // Load config
  useEffect(() => { api("/cdc/config").then(c => { if (c && c.subscriberServerId) setCdcConfig(prev => ({...prev, ...c})); }); }, []);

  // Load publisher replication data
  const loadPublisher = async () => { setLoading(true); try { setReplData(await api(`/servers/${serverId}/cdc/replication`)); } catch(e) {} setLoading(false); };
  useEffect(() => { loadPublisher(); }, [serverId]);

  // Load subscriber data
  const loadSubscriber = async () => {
    if (!cdcConfig.subscriberServerId) return;
    try { setSubData(await api(`/servers/${cdcConfig.subscriberServerId}/cdc/subscriptions`)); } catch(e) {}
  };

  // Run row comparison
  const runCompare = async () => {
    if (!cdcConfig.subscriberServerId) return;
    setCompareLoading(true);
    try { setRowCompare(await api(`/servers/${serverId}/cdc/row-compare`, { method: "POST", body: JSON.stringify({ subscriberServerId: cdcConfig.subscriberServerId, tables: [], publisherSchema: cdcConfig.publisherSchema, subscriberSchema: cdcConfig.subscriberSchema }) })); } catch(e) {}
    setCompareLoading(false);
  };

  // Run health check
  const runHealth = async () => {
    setHealthLoading(true);
    try { setHealthData(await api(`/servers/${serverId}/cdc/health`, { method: "POST", body: JSON.stringify({ subscriberServerId: cdcConfig.subscriberServerId || undefined, connectUrl: cdcConfig.connectUrl || undefined }) })); } catch(e) {}
    setHealthLoading(false);
  };

  // Fetch Kafka connectors
  const loadKafka = async () => {
    if (!cdcConfig.connectUrl) return;
    try { setKafkaData(await api("/cdc/kafka-connect", { method: "POST", body: JSON.stringify({ connectUrl: cdcConfig.connectUrl, endpoint: "/connectors?expand=status&expand=info" }) })); } catch(e) { setKafkaData({ error: e.message }); }
  };

  // Save config
  const saveConfig = () => { api("/cdc/config", { method: "POST", body: JSON.stringify(cdcConfig) }); };

  const statusColor = { good: C.green, warning: C.yellow, critical: C.red, error: C.red, info: C.cyan };
  const gradeColors = { "A+": C.green, A: C.green, B: C.cyan, C: C.yellow, D: C.red, F: C.red };

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>🔄 CDC Pipeline Monitor</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>MSSQL → Kafka/Debezium → PostgreSQL → Logical Replication</div></div>
    </div>

    {/* Config bar */}
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, marginBottom: 14, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
      <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Subscriber Server</div>
        <select value={cdcConfig.subscriberServerId} onChange={e => setCdcConfig({...cdcConfig, subscriberServerId: e.target.value})}
          style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "6px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", minWidth: 200 }}>
          <option value="">Select subscriber...</option>
          {allServers?.map(s => <option key={s.id} value={s.id}>{s.name} ({s.host})</option>)}
        </select>
      </div>
      <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Kafka Connect URL</div>
        <input value={cdcConfig.connectUrl} onChange={e => setCdcConfig({...cdcConfig, connectUrl: e.target.value})} placeholder="http://10.89.7.3:8083"
          style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "6px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", width: 220 }} />
      </div>
      <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 3, fontWeight: 600, textTransform: "uppercase" }}>Publisher Schema</div>
        <input value={cdcConfig.publisherSchema} onChange={e => setCdcConfig({...cdcConfig, publisherSchema: e.target.value})} style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "6px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", width: 100 }} />
      </div>
      <button onClick={saveConfig} style={{ padding: "6px 14px", borderRadius: 6, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: C.accent, fontSize: 11, fontWeight: 600, cursor: "pointer" }}>💾 Save Config</button>
    </div>

    {/* View tabs */}
    <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
      {[["overview", "📊 Pipeline Health"], ["publisher", "📤 Publisher"], ["subscriber", "📥 Subscriber"], ["compare", "🔢 Row Compare"], ["kafka", "☁ Kafka Connectors"]].map(([k, l]) => (
        <button key={k} onClick={() => { setActiveView(k); if (k === "subscriber") loadSubscriber(); if (k === "kafka") loadKafka(); if (k === "overview") runHealth(); }}
          style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${activeView === k ? C.accent : C.border}`, background: activeView === k ? C.accent + "15" : C.card, color: activeView === k ? C.accent : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
      ))}
    </div>

    {/* ═══ PIPELINE HEALTH ═══ */}
    {activeView === "overview" && <div>
      <button onClick={runHealth} disabled={healthLoading} style={{ padding: "10px 22px", borderRadius: 8, border: "none", background: C.accent, color: C.white, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", marginBottom: 16 }}>
        {healthLoading ? <><Spinner /> Checking...</> : "🔍 Run Pipeline Health Check"}
      </button>
      {healthData && <div>
        <div style={{ display: "flex", gap: 20, alignItems: "center", marginBottom: 20, padding: 20, background: C.card, border: `1px solid ${C.border}`, borderRadius: 12 }}>
          <div style={{ width: 80, height: 80, borderRadius: "50%", border: `5px solid ${gradeColors[healthData.grade] || C.muted}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <div style={{ fontSize: 28, fontWeight: 800, color: gradeColors[healthData.grade], fontFamily: "'Montserrat',sans-serif", lineHeight: 1 }}>{healthData.grade}</div>
            <div style={{ fontSize: 11, color: C.muted }}>{healthData.pct}%</div>
          </div>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: C.heading }}>CDC Pipeline — {healthData.pct >= 95 ? "Healthy" : healthData.pct >= 80 ? "Minor Issues" : healthData.pct >= 60 ? "Needs Attention" : "Critical"}</div>
            <div style={{ fontSize: 12, color: C.muted }}>{healthData.score}/{healthData.maxScore} points across {healthData.checks.length} checks</div>
          </div>
        </div>
        {healthData.checks.map((c, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 16px", marginBottom: 4, borderRadius: 8, background: C.card, border: `1px solid ${C.border}`, borderLeft: `3px solid ${statusColor[c.status] || C.muted}` }}>
            <div style={{ width: 38, textAlign: "center", fontSize: 14, fontWeight: 800, color: statusColor[c.status], fontFamily: "'Source Code Pro',monospace" }}>{Math.round(c.score / c.max * 100)}%</div>
            <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>{c.name}</div>
              <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{c.detail}</div></div>
            <Badge color={statusColor[c.status] || C.muted}>{c.status}</Badge>
          </div>
        ))}
      </div>}
    </div>}

    {/* ═══ PUBLISHER ═══ */}
    {activeView === "publisher" && <div>
      {loading && <div style={{ padding: 20, textAlign: "center" }}><Spinner /></div>}
      {replData && <div>
        {/* WAL Info */}
        {replData.wal && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
          <StatCard icon="📀" label="WAL Level" value={replData.wal.wal_level} color={replData.wal.wal_level === "logical" ? C.green : C.yellow} />
          <StatCard icon="📂" label="WAL Files" value={`${replData.wal.wal_files} (${replData.wal.wal_size})`} />
          <StatCard icon="📍" label="Current LSN" value={replData.wal.current_lsn} />
          <StatCard icon="🔌" label="Max Senders" value={replData.wal.max_wal_senders} />
          <StatCard icon="🎰" label="Max Slots" value={replData.wal.max_replication_slots} />
        </div>}

        {/* Replication Slots */}
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>🎰 Replication Slots ({replData.slots?.length || 0})</div>
        {replData.slots?.length > 0 && <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", marginBottom: 16 }}>
          <DataTable rows={replData.slots} fields={[{name:"slot_name"},{name:"slot_type"},{name:"active"},{name:"retained_wal"},{name:"wal_status"},{name:"status_display"}]} />
        </div>}

        {/* Streaming Connections */}
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>📡 Streaming Replication ({replData.streaming?.length || 0})</div>
        {replData.streaming?.length > 0 && <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", marginBottom: 16 }}>
          <DataTable rows={replData.streaming} fields={[{name:"client_addr"},{name:"state"},{name:"replay_lag_bytes"},{name:"replay_lag_sec"},{name:"flush_lag_sec"},{name:"sync_state"}]} />
        </div>}

        {/* Publications */}
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>📰 Publications ({replData.publications?.length || 0})</div>
        {replData.publications?.length > 0 && <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", marginBottom: 16 }}>
          <DataTable rows={replData.publications} fields={[{name:"pubname"},{name:"puballtables"},{name:"pubinsert"},{name:"pubupdate"},{name:"pubdelete"},{name:"pubtruncate"}]} />
        </div>}
        {replData.pub_tables?.length > 0 && <div style={{ fontSize: 12, color: C.muted, marginBottom: 16 }}>{replData.pub_tables.length} tables published</div>}

        <button onClick={loadPublisher} style={{ padding: "6px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer" }}>↻ Refresh</button>
      </div>}
    </div>}

    {/* ═══ SUBSCRIBER ═══ */}
    {activeView === "subscriber" && <div>
      {!cdcConfig.subscriberServerId && <div style={{ padding: 30, textAlign: "center", color: C.muted }}>Select a subscriber server in the config bar above</div>}
      {subData && <div>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>📥 Subscriptions ({subData.subscriptions?.length || 0})</div>
        {subData.subscriptions?.length > 0 && <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", marginBottom: 16 }}>
          <DataTable rows={subData.subscriptions} fields={[{name:"subname"},{name:"subenabled"},{name:"subslotname"},{name:"subpublications"}]} />
        </div>}

        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>📊 Subscription Activity</div>
        {subData.sub_status?.length > 0 && <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", marginBottom: 16 }}>
          <DataTable rows={subData.sub_status} fields={[{name:"subname"},{name:"received_lsn"},{name:"latest_end_lsn"},{name:"last_activity"}]} />
        </div>}

        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>📋 Table Sync Status ({subData.sub_tables?.length || 0} tables)</div>
        {subData.sub_tables?.length > 0 && <div>
          <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            {["streaming", "synced", "table_sync_done", "data_copy", "init"].map(s => {
              const count = subData.sub_tables.filter(t => t.state === s).length;
              if (count === 0) return null;
              return <Badge key={s} color={s === "streaming" ? C.green : s === "synced" ? C.green : C.yellow}>{s}: {count}</Badge>;
            })}
          </div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable rows={subData.sub_tables} fields={[{name:"table_name"},{name:"state"},{name:"lsn"},{name:"subscription"}]} />
          </div>
        </div>}
      </div>}
    </div>}

    {/* ═══ ROW COMPARE ═══ */}
    {activeView === "compare" && <div>
      {!cdcConfig.subscriberServerId && <div style={{ padding: 30, textAlign: "center", color: C.muted }}>Select a subscriber server in the config bar above to compare rows</div>}
      {cdcConfig.subscriberServerId && <div>
        <button onClick={runCompare} disabled={compareLoading} style={{ padding: "10px 22px", borderRadius: 8, border: "none", background: C.accent, color: C.white, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", marginBottom: 16 }}>
          {compareLoading ? <><Spinner /> Comparing rows...</> : "🔢 Compare Publisher vs Subscriber Row Counts"}
        </button>

        {rowCompare && <div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
            <StatCard icon="📊" label="Total Tables" value={rowCompare.summary.total} />
            <StatCard icon="✅" label="Synced" value={rowCompare.summary.synced} color={C.green} />
            <StatCard icon="⏳" label="Behind" value={rowCompare.summary.behind} color={rowCompare.summary.behind > 0 ? C.yellow : C.green} />
            <StatCard icon="❌" label="Missing" value={rowCompare.summary.missing} color={rowCompare.summary.missing > 0 ? C.red : C.green} />
          </div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable rows={rowCompare.results} fields={[{name:"table"},{name:"publisher"},{name:"subscriber"},{name:"diff"},{name:"status"},{name:"pct"}]} />
          </div>
        </div>}
      </div>}
    </div>}

    {/* ═══ KAFKA CONNECTORS ═══ */}
    {activeView === "kafka" && <div>
      {!cdcConfig.connectUrl && <div style={{ padding: 30, textAlign: "center", color: C.muted }}>Enter Kafka Connect URL in the config bar above</div>}
      {cdcConfig.connectUrl && <div>
        <button onClick={loadKafka} style={{ padding: "8px 18px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.accent, fontSize: 12, fontWeight: 600, cursor: "pointer", marginBottom: 14 }}>↻ Refresh Connectors</button>

        {kafkaData?.error && <div style={{ padding: "12px 16px", background: C.red + "15", border: `1px solid ${C.red}40`, borderRadius: 8, fontSize: 13, color: C.red, marginBottom: 14 }}>Cannot reach Kafka Connect: {kafkaData.error}</div>}

        {kafkaData && !kafkaData.error && <div>
          {Object.entries(kafkaData).map(([name, info]) => {
            const state = info?.status?.connector?.state || "UNKNOWN";
            const tasks = info?.status?.tasks || [];
            const type = info?.info?.type || info?.status?.type || "?";
            const taskStates = tasks.map(t => t.state);
            const allRunning = state === "RUNNING" && taskStates.every(s => s === "RUNNING");
            return <div key={name} style={{ padding: "14px 18px", marginBottom: 8, borderRadius: 10, background: C.card, border: `1px solid ${C.border}`, borderLeft: `3px solid ${allRunning ? C.green : C.red}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: C.heading, fontFamily: "'Source Code Pro',monospace" }}>{name}</span>
                  <Badge color={type === "source" ? C.cyan : C.green}>{type}</Badge>
                  <Badge color={allRunning ? C.green : C.red}>{state}</Badge>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={async () => { await api("/cdc/kafka-connect", { method: "POST", body: JSON.stringify({ connectUrl: cdcConfig.connectUrl, endpoint: `/connectors/${name}/restart`, method: "POST" }) }); loadKafka(); }}
                    style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.yellow}44`, background: C.yellow + "15", color: C.yellow, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>↻ Restart</button>
                  <button onClick={async () => { if (confirm(`Pause connector ${name}?`)) { await api("/cdc/kafka-connect", { method: "POST", body: JSON.stringify({ connectUrl: cdcConfig.connectUrl, endpoint: `/connectors/${name}/pause`, method: "PUT" }) }); loadKafka(); }}}
                    style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.muted}44`, background: "transparent", color: C.muted, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>⏸ Pause</button>
                  <button onClick={async () => { await api("/cdc/kafka-connect", { method: "POST", body: JSON.stringify({ connectUrl: cdcConfig.connectUrl, endpoint: `/connectors/${name}/resume`, method: "PUT" }) }); loadKafka(); }}
                    style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>▶ Resume</button>
                </div>
              </div>
              {tasks.map((t, i) => (
                <div key={i} style={{ fontSize: 11, color: C.muted, fontFamily: "'Source Code Pro',monospace", padding: "2px 0" }}>
                  Task {t.id}: <span style={{ color: t.state === "RUNNING" ? C.green : C.red, fontWeight: 600 }}>{t.state}</span>
                  {t.trace && <span style={{ color: C.red }}> — {t.trace.split("\n")[0].substring(0, 80)}</span>}
                </div>
              ))}
            </div>;
          })}
        </div>}
      </div>}
    </div>}
  </div>;
}

// ─── Tuning Advisor Component (DBtune-style) ───
function TuningAdvisor({ serverId }) {
  const [score, setScore] = useState(null);
  const [scoreLoading, setScoreLoading] = useState(false);
  const [profile, setProfile] = useState(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [recommendations, setRecommendations] = useState(null);
  const [recoLoading, setRecoLoading] = useState(false);
  const [activeView, setActiveView] = useState("score"); // score, profile, recommendations

  const loadScore = async () => { setScoreLoading(true); try { setScore(await api(`/servers/${serverId}/tuning/score`)); } catch(e) {} setScoreLoading(false); };
  const loadProfile = async () => { setProfileLoading(true); try { const p = await api(`/servers/${serverId}/tuning/workload`); setProfile(p); return p; } catch(e) {} setProfileLoading(false); return null; };
  const getRecommendations = async () => {
    setRecoLoading(true);
    let p = profile;
    if (!p) p = await loadProfile();
    if (p) {
      try { const r = await api(`/servers/${serverId}/tuning/recommend`, { method: "POST", body: JSON.stringify({ profile: p }) }); setRecommendations(r.recommendations || r.error); } catch(e) { setRecommendations("Error: " + e.message); }
    }
    setRecoLoading(false);
  };

  useEffect(() => { loadScore(); }, [serverId]);

  const gradeColors = { A: C.green, B: C.cyan, C: C.yellow, D: C.red, F: C.red };

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>🎯 Tuning Advisor</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>DBtune-style workload analysis and configuration recommendations</div></div>
    </div>

    {/* View tabs */}
    <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
      {[["score", "📊 Tuning Score"], ["profile", "🔬 Workload Profile"], ["recommendations", "🧠 AI Recommendations"]].map(([k, l]) => (
        <button key={k} onClick={() => { setActiveView(k); if (k === "profile" && !profile) loadProfile(); if (k === "score" && !score) loadScore(); }}
          style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${activeView === k ? C.accent : C.border}`, background: activeView === k ? C.accent + "15" : C.card, color: activeView === k ? C.accent : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
      ))}
    </div>

    {/* ═══ TUNING SCORE ═══ */}
    {activeView === "score" && <div>
      {scoreLoading && <div style={{ padding: 30, textAlign: "center" }}><Spinner /> Running tuning checks...</div>}
      {score && <div>
        {/* Grade circle + summary */}
        <div style={{ display: "flex", gap: 20, alignItems: "center", marginBottom: 20, padding: 20, background: C.card, border: `1px solid ${C.border}`, borderRadius: 12 }}>
          <div style={{ width: 90, height: 90, borderRadius: "50%", border: `5px solid ${gradeColors[score.grade] || C.muted}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <div style={{ fontSize: 32, fontWeight: 800, color: gradeColors[score.grade], fontFamily: "'Montserrat',sans-serif", lineHeight: 1 }}>{score.grade}</div>
            <div style={{ fontSize: 12, color: C.muted, fontWeight: 600 }}>{score.pct}%</div>
          </div>
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, color: C.heading }}>
              {score.pct >= 90 ? "Excellent Configuration" : score.pct >= 80 ? "Good — Minor Tweaks Possible" : score.pct >= 70 ? "Fair — Several Improvements Available" : score.pct >= 50 ? "Needs Work — Significant Gains Possible" : "Poorly Tuned — Major Optimization Required"}
            </div>
            <div style={{ fontSize: 13, color: C.muted, marginTop: 4 }}>{score.score}/{score.maxScore} points across {score.checks.length} checks</div>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <Badge color={C.green}>{score.checks.filter(c => c.pct >= 80).length} optimal</Badge>
              <Badge color={C.yellow}>{score.checks.filter(c => c.pct >= 40 && c.pct < 80).length} improvable</Badge>
              <Badge color={C.red}>{score.checks.filter(c => c.pct < 40).length} critical</Badge>
            </div>
          </div>
          <button onClick={loadScore} style={{ marginLeft: "auto", padding: "8px 16px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer" }}>↻ Re-check</button>
        </div>

        {/* Individual checks */}
        {score.checks.map((c, i) => {
          const color = c.pct >= 80 ? C.green : c.pct >= 40 ? C.yellow : C.red;
          return <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", marginBottom: 4, borderRadius: 8, background: C.card, border: `1px solid ${C.border}`, borderLeft: `3px solid ${color}` }}>
            <div style={{ width: 40, textAlign: "center" }}>
              <div style={{ fontSize: 16, fontWeight: 800, color, fontFamily: "'Source Code Pro',monospace" }}>{c.pct}%</div>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>{c.name}</div>
              <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>Current: <span style={{ color: C.text, fontFamily: "'Source Code Pro',monospace" }}>{c.current}</span></div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 11, color: c.pct < 80 ? color : C.muted }}>{c.recommended}</div>
              <div style={{ fontSize: 10, color: C.muted }}>{c.score}/{c.max} pts</div>
            </div>
            <div style={{ width: 80 }}><Bar pct={c.pct} color={color} h={5} /></div>
          </div>;
        })}
      </div>}
    </div>}

    {/* ═══ WORKLOAD PROFILE ═══ */}
    {activeView === "profile" && <div>
      {profileLoading && <div style={{ padding: 30, textAlign: "center" }}><Spinner /> Collecting workload data...</div>}
      {profile && <div>
        {/* Workload classification */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
          <StatCard icon="📊" label="Workload Type" value={profile.workload?.classification || "Unknown"} color={C.accent} />
          <StatCard icon="📖" label="Read %" value={`${profile.workload?.read_pct || 0}%`} color={C.cyan} />
          <StatCard icon="✏️" label="Write %" value={`${profile.workload?.write_pct || 0}%`} color={C.yellow} />
          <StatCard icon="💀" label="Deadlocks" value={profile.workload?.total_deadlocks || 0} color={parseInt(profile.workload?.total_deadlocks) > 0 ? C.red : C.green} />
          <StatCard icon="📂" label="Temp Files" value={profile.workload?.total_temp_files || 0} color={parseInt(profile.workload?.total_temp_files) > 0 ? C.yellow : C.green} />
        </div>

        {/* Server info */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 10 }}>🖥 Server</div>
          <div style={{ fontSize: 12, color: C.text, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.8 }}>
            <div>Version: {profile.server?.pg_version} • Uptime: {String(profile.server?.uptime || "").split(".")[0]}</div>
            <div>Connections: {profile.server?.current_connections}/{profile.server?.max_connections} • Databases: {profile.databases?.length}</div>
            <div>Total Size: {(profile.total_size_bytes / 1024 / 1024).toFixed(0)} MB</div>
          </div>
        </div>

        {/* Current config */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 10 }}>⚙ Current Configuration ({profile.config?.length || 0} params)</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 6 }}>
            {profile.config?.map((c, i) => (
              <div key={i} style={{ padding: "6px 10px", borderRadius: 6, background: C.panel, border: `1px solid ${C.border}15`, fontSize: 11, fontFamily: "'Source Code Pro',monospace", display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: C.cyan }}>{c.name}</span>
                <span style={{ color: C.heading, fontWeight: 600 }}>{c.setting}{c.unit && c.unit !== "null" ? ` ${c.unit}` : ""}</span>
                <Badge color={c.change_type === "restart" ? C.yellow : C.green}>{c.change_type}</Badge>
              </div>
            ))}
          </div>
        </div>

        {/* Index health */}
        {profile.index_stats && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 10 }}>📑 Index & Table Health</div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <StatCard icon="🗑" label="Unused Indexes" value={`${profile.index_stats.unused_indexes} (${profile.index_stats.unused_index_size || "0 bytes"})`} color={parseInt(profile.index_stats.unused_indexes) > 0 ? C.yellow : C.green} />
            <StatCard icon="🔍" label="Seq Scan Tables" value={profile.index_stats.seq_scan_tables} color={parseInt(profile.index_stats.seq_scan_tables) > 5 ? C.yellow : C.green} />
            <StatCard icon="📦" label="Bloated Tables" value={profile.index_stats.bloated_tables} color={parseInt(profile.index_stats.bloated_tables) > 0 ? C.yellow : C.green} />
          </div>
        </div>}

        {/* Top queries */}
        {profile.top_queries?.length > 0 && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
          <div style={{ padding: "12px 16px", fontSize: 13, fontWeight: 600, color: C.heading, borderBottom: `1px solid ${C.border}` }}>⚡ Top Queries by Total Time ({profile.top_queries.length})</div>
          <DataTable rows={profile.top_queries} fields={[{name:"query"},{name:"calls"},{name:"total_ms"},{name:"avg_ms"},{name:"rows"},{name:"query_cache_hit"}]} />
        </div>}

        <button onClick={loadProfile} style={{ marginTop: 14, padding: "8px 16px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer" }}>↻ Refresh Profile</button>
      </div>}
    </div>}

    {/* ═══ AI RECOMMENDATIONS ═══ */}
    {activeView === "recommendations" && <div>
      <div style={{ marginBottom: 14, display: "flex", gap: 10, alignItems: "center" }}>
        <button onClick={getRecommendations} disabled={recoLoading}
          style={{ padding: "10px 24px", borderRadius: 8, border: "none", background: !recoLoading ? C.accent : C.border, color: !recoLoading ? C.white : C.muted, fontSize: 13, fontWeight: 700, cursor: !recoLoading ? "pointer" : "default", fontFamily: "inherit" }}>
          {recoLoading ? <><Spinner /> Analyzing workload with AI...</> : "🧠 Generate AI Recommendations"}
        </button>
        <span style={{ fontSize: 11, color: C.muted }}>Uses Claude to analyze your live workload profile and recommend optimal settings</span>
      </div>

      {recoLoading && <div style={{ padding: 30, textAlign: "center" }}><Spinner /> <span style={{ color: C.muted, marginLeft: 8 }}>Analyzing {profile?.config?.length || 0} parameters against your {profile?.workload?.classification || ""} workload...</span></div>}

      {recommendations && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <span style={{ fontSize: 14, fontWeight: 600, color: C.heading }}>AI Tuning Recommendations</span>
          <button onClick={() => navigator.clipboard.writeText(recommendations)} style={{ padding: "4px 12px", borderRadius: 4, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: C.accent, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>📋 Copy All</button>
        </div>
        <div style={{ fontSize: 13, color: C.text, lineHeight: 1.8, fontFamily: "'Source Code Pro',monospace", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{recommendations}</div>
      </div>}
    </div>}
  </div>;
}

// ─── SQL IDE Component ───
function SqlIDE({ serverId }) {
  const [sql, setSql] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [explResult, setExplResult] = useState(null);
  const [explLoading, setExplLoading] = useState(false);
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [showAC, setShowAC] = useState(false);
  const [acData, setAcData] = useState(null);
  const [acItems, setAcItems] = useState([]);
  const [acIdx, setAcIdx] = useState(0);
  const [showVQB, setShowVQB] = useState(false);
  const [vqbData, setVqbData] = useState(null);
  const [vqbSelected, setVqbSelected] = useState([]);
  const [vqbJoins, setVqbJoins] = useState([]);
  const [vqbColumns, setVqbColumns] = useState([]);
  const [vqbWhere, setVqbWhere] = useState("");
  const [vqbOrder, setVqbOrder] = useState("");
  const [vqbLimit, setVqbLimit] = useState("");
  const [showSnippets, setShowSnippets] = useState(false);
  const editorRef = useRef(null);

  // Load autocomplete data
  useEffect(() => { api(`/servers/${serverId}/sql/autocomplete`).then(setAcData).catch(() => {}); }, [serverId]);
  useEffect(() => { api(`/servers/${serverId}/history`).then(setHistory).catch(() => setHistory([])); }, [serverId]);

  // Run query
  const runQuery = async () => {
    if (!sql.trim()) return;
    setLoading(true); setResult(null); setExplResult(null);
    try {
      const r = await api(`/servers/${serverId}/query`, { method: "POST", body: JSON.stringify({ sql }) });
      setResult(r);
      await api(`/servers/${serverId}/history`, { method: "POST", body: JSON.stringify({ sql, duration: r.duration, rowCount: r.rowCount, error: r.error }) });
      setHistory(await api(`/servers/${serverId}/history`));
    } catch(e) { setResult({ error: e.message }); }
    setLoading(false);
  };

  // EXPLAIN
  const runExplain = async () => {
    if (!sql.trim()) return;
    setExplLoading(true); setResult(null);
    try { setExplResult(await api(`/servers/${serverId}/explain`, { method: "POST", body: JSON.stringify({ sql }) })); } catch(e) { setExplResult({ error: e.message }); }
    setExplLoading(false);
  };

  // Format SQL
  const formatSQL = async () => {
    if (!sql.trim()) return;
    try { const r = await api(`/servers/${serverId}/sql/format`, { method: "POST", body: JSON.stringify({ sql }) }); if (r.formatted) setSql(r.formatted); } catch(e) {}
  };

  // Autocomplete logic
  const handleKeyDown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.shiftKey) { e.preventDefault(); runQuery(); return; }
    if (e.key === "Enter" && e.shiftKey && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runExplain(); return; }

    // Tab = accept autocomplete
    if (e.key === "Tab" && showAC && acItems.length > 0) {
      e.preventDefault();
      insertCompletion(acItems[acIdx]);
      return;
    }
    // Arrow navigation in autocomplete
    if (showAC && e.key === "ArrowDown") { e.preventDefault(); setAcIdx(i => Math.min(i + 1, acItems.length - 1)); return; }
    if (showAC && e.key === "ArrowUp") { e.preventDefault(); setAcIdx(i => Math.max(i - 1, 0)); return; }
    if (e.key === "Escape") { setShowAC(false); return; }
    // Ctrl+Space = trigger autocomplete
    if (e.key === " " && e.ctrlKey) { e.preventDefault(); triggerAC(); return; }
  };

  const handleInput = (e) => {
    const val = e.target.value;
    setSql(val);
    // Auto-trigger on . (table.column) or after 2+ chars
    const cursor = e.target.selectionStart;
    const textBefore = val.substring(0, cursor);
    const lastWord = textBefore.match(/([\w.]+)$/)?.[1] || "";
    if (lastWord.includes(".") || lastWord.length >= 2) {
      triggerACFor(lastWord);
    } else {
      setShowAC(false);
    }
  };

  const triggerAC = () => {
    const el = editorRef.current;
    if (!el) return;
    const textBefore = sql.substring(0, el.selectionStart);
    const lastWord = textBefore.match(/([\w.]+)$/)?.[1] || "";
    triggerACFor(lastWord);
  };

  const triggerACFor = (word) => {
    if (!acData || word.length < 1) { setShowAC(false); return; }
    const lower = word.toLowerCase();
    const items = [];

    // If contains dot: table.column completion
    if (lower.includes(".")) {
      const [tbl] = lower.split(".");
      const colWord = lower.split(".").slice(1).join(".");
      // Find matching table
      for (const [key, cols] of Object.entries(acData.columns || {})) {
        if (key.toLowerCase().endsWith("." + tbl) || key.toLowerCase() === tbl) {
          for (const col of cols) {
            if (!colWord || col.name.toLowerCase().startsWith(colWord)) {
              items.push({ text: col.name, type: "column", detail: col.type, insert: col.name });
            }
          }
        }
      }
    } else {
      // Tables
      for (const t of (acData.tables || [])) {
        if (t.name.toLowerCase().startsWith(lower)) items.push({ text: t.name, type: t.type, detail: t.schema, insert: t.schema === "public" ? t.name : `${t.schema}.${t.name}` });
      }
      // Functions
      for (const f of (acData.functions || [])) {
        if (f.name.toLowerCase().startsWith(lower)) items.push({ text: `${f.name}()`, type: f.type, detail: f.args ? `(${f.args})` : "()", insert: `${f.name}(` });
      }
      // Keywords
      for (const kw of (acData.keywords || [])) {
        if (kw.toLowerCase().startsWith(lower)) items.push({ text: kw, type: "keyword", detail: "", insert: kw + " " });
      }
    }

    setAcItems(items.slice(0, 15));
    setAcIdx(0);
    setShowAC(items.length > 0);
  };

  const insertCompletion = (item) => {
    const el = editorRef.current;
    if (!el) return;
    const cursor = el.selectionStart;
    const textBefore = sql.substring(0, cursor);
    const textAfter = sql.substring(cursor);
    const lastWord = textBefore.match(/([\w.]+)$/)?.[1] || "";
    const newText = textBefore.substring(0, textBefore.length - lastWord.length) + item.insert + textAfter;
    setSql(newText);
    setShowAC(false);
    setTimeout(() => { const pos = cursor - lastWord.length + item.insert.length; el.setSelectionRange(pos, pos); el.focus(); }, 0);
  };

  // Visual Query Builder — generate SQL
  const generateVQB = () => {
    if (vqbSelected.length === 0) return;
    const cols = vqbColumns.length > 0 ? vqbColumns.join(",\n  ") : "*";
    let query = `SELECT\n  ${cols}\nFROM ${vqbSelected[0]}`;
    for (const j of vqbJoins) { query += `\n${j.type} ${j.table} ON ${j.on}`; }
    if (vqbWhere.trim()) query += `\nWHERE ${vqbWhere}`;
    if (vqbOrder.trim()) query += `\nORDER BY ${vqbOrder}`;
    if (vqbLimit.trim()) query += `\nLIMIT ${vqbLimit}`;
    query += ";";
    setSql(query);
    setShowVQB(false);
  };

  // Load VQB data
  useEffect(() => { if (showVQB) api(`/servers/${serverId}/sql/relationships`).then(setVqbData).catch(() => {}); }, [showVQB]);

  const typeColors = { table: C.accent, view: C.cyan, matview: C.purple, function: C.green, procedure: C.green, keyword: C.yellow, column: C.text };

  // SQL Snippets
  const SNIPPETS = [
    { label: "SELECT basic", sql: "SELECT *\nFROM table_name\nWHERE condition\nORDER BY column\nLIMIT 100;" },
    { label: "SELECT with JOIN", sql: "SELECT t1.*, t2.column\nFROM table1 t1\nINNER JOIN table2 t2 ON t1.id = t2.t1_id\nWHERE t1.active = true\nORDER BY t1.created_at DESC;" },
    { label: "CTE query", sql: "WITH cte AS (\n  SELECT column1, column2\n  FROM source_table\n  WHERE condition\n)\nSELECT *\nFROM cte\nWHERE column1 > 100;" },
    { label: "INSERT", sql: "INSERT INTO table_name (col1, col2, col3)\nVALUES ('val1', 'val2', 'val3')\nRETURNING *;" },
    { label: "UPDATE", sql: "UPDATE table_name\nSET column1 = 'new_value',\n    updated_at = NOW()\nWHERE id = 1\nRETURNING *;" },
    { label: "CREATE TABLE", sql: "CREATE TABLE IF NOT EXISTS schema.table_name (\n  id SERIAL PRIMARY KEY,\n  name VARCHAR(100) NOT NULL,\n  email VARCHAR(200) UNIQUE,\n  status VARCHAR(20) DEFAULT 'active',\n  created_at TIMESTAMP DEFAULT NOW(),\n  updated_at TIMESTAMP DEFAULT NOW()\n);" },
    { label: "CREATE FUNCTION", sql: "CREATE OR REPLACE FUNCTION schema.function_name(\n  p_param1 INTEGER,\n  p_param2 TEXT DEFAULT NULL\n)\nRETURNS TABLE (id INTEGER, result TEXT)\nLANGUAGE plpgsql\nAS $$\nBEGIN\n  RETURN QUERY\n  SELECT t.id, t.name\n  FROM my_table t\n  WHERE t.id = p_param1;\nEND;\n$$;" },
    { label: "CREATE INDEX", sql: "CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_table_column\n  ON schema.table_name (column1, column2)\n  WHERE active = true;" },
    { label: "GRANT permissions", sql: "-- Read-only user\nGRANT CONNECT ON DATABASE mydb TO readonly_user;\nGRANT USAGE ON SCHEMA public TO readonly_user;\nGRANT SELECT ON ALL TABLES IN SCHEMA public TO readonly_user;\nALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO readonly_user;" },
    { label: "EXPLAIN ANALYZE", sql: "EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)\nSELECT *\nFROM table_name\nWHERE column = 'value';" },
    { label: "Table stats", sql: "SELECT schemaname || '.' || relname AS table_name,\n  n_live_tup AS live_rows,\n  n_dead_tup AS dead_rows,\n  pg_size_pretty(pg_total_relation_size(relid)) AS total_size,\n  last_autovacuum, last_autoanalyze\nFROM pg_stat_user_tables\nORDER BY pg_total_relation_size(relid) DESC;" },
    { label: "Active queries", sql: "SELECT pid, usename, datname, state,\n  now() - query_start AS duration,\n  left(query, 100) AS query\nFROM pg_stat_activity\nWHERE state = 'active'\n  AND backend_type = 'client backend'\nORDER BY duration DESC;" },
  ];

  return <div>
    {/* Toolbar */}
    <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap", alignItems: "center" }}>
      <button onClick={runQuery} disabled={!sql.trim() || loading} style={{ padding: "7px 18px", borderRadius: 6, border: "none", background: sql.trim() && !loading ? C.green : C.border, color: sql.trim() ? C.white : C.muted, fontSize: 12, fontWeight: 700, cursor: sql.trim() ? "pointer" : "default", fontFamily: "inherit" }}>{loading ? <Spinner /> : "▶ Run"}</button>
      <button onClick={runExplain} disabled={!sql.trim() || explLoading} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.cyan}44`, background: C.cyan + "15", color: sql.trim() ? C.cyan : C.muted, fontSize: 12, fontWeight: 600, cursor: sql.trim() ? "pointer" : "default", fontFamily: "inherit" }}>{explLoading ? <Spinner /> : "🔍 EXPLAIN"}</button>
      <div style={{ width: 1, height: 20, background: C.border }} />
      <button onClick={formatSQL} disabled={!sql.trim()} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: sql.trim() ? "pointer" : "default", fontFamily: "inherit" }}>✨ Format</button>
      <button onClick={() => setShowSnippets(!showSnippets)} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${showSnippets ? C.accent : C.border}`, background: showSnippets ? C.accent + "15" : "transparent", color: showSnippets ? C.accent : C.muted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>📝 Snippets</button>
      <button onClick={() => setShowVQB(!showVQB)} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${showVQB ? C.purple : C.border}`, background: showVQB ? C.purple + "15" : "transparent", color: showVQB ? C.purple : C.muted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>🏗 Query Builder</button>
      <div style={{ width: 1, height: 20, background: C.border }} />
      <button onClick={() => { setSql(""); setResult(null); setExplResult(null); }} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>Clear</button>
      <button onClick={() => setShowHistory(!showHistory)} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${showHistory ? C.accent : C.border}`, background: showHistory ? C.accent + "15" : "transparent", color: showHistory ? C.accent : C.muted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>📜 History ({history.length})</button>
      <span style={{ fontSize: 10, color: C.muted, marginLeft: "auto" }}>Ctrl+Enter = Run • Ctrl+Shift+Enter = EXPLAIN • Ctrl+Space = Autocomplete</span>
    </div>

    {/* Snippets panel */}
    {showSnippets && <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
      {SNIPPETS.map((s, i) => (
        <button key={i} onClick={() => { setSql(s.sql); setShowSnippets(false); }} style={{ padding: "5px 12px", borderRadius: 20, border: `1px solid ${C.border}`, background: C.card, color: C.muted, fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>{s.label}</button>
      ))}
    </div>}

    {/* Visual Query Builder */}
    {showVQB && vqbData && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 10 }}>🏗 Visual Query Builder</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Select Tables (click to add)</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, maxHeight: 120, overflowY: "auto" }}>
            {vqbData.tables?.map(t => (
              <button key={t.name} onClick={() => { if (!vqbSelected.includes(t.name)) setVqbSelected([...vqbSelected, t.name]); }}
                style={{ padding: "4px 10px", borderRadius: 4, border: `1px solid ${vqbSelected.includes(t.name) ? C.accent : C.border}`, background: vqbSelected.includes(t.name) ? C.accent + "20" : "transparent", color: vqbSelected.includes(t.name) ? C.accent : C.muted, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>{t.name}</button>
            ))}
          </div>
          {vqbSelected.length > 0 && <div style={{ marginTop: 6 }}>
            <span style={{ fontSize: 10, color: C.muted }}>Selected: </span>
            {vqbSelected.map((t, i) => <Badge key={t} color={C.accent}>{t} <span style={{ cursor: "pointer" }} onClick={() => setVqbSelected(vqbSelected.filter(x => x !== t))}>×</span></Badge>)}
          </div>}
        </div>
        <div>
          <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Select Columns (click to add)</div>
          <div style={{ maxHeight: 120, overflowY: "auto" }}>
            {vqbSelected.map(tbl => {
              const tblData = vqbData.tables?.find(t => t.name === tbl);
              return tblData?.columns?.map(col => (
                <button key={`${tbl}.${col.name}`} onClick={() => {
                  const full = vqbSelected.length > 1 ? `${tbl}.${col.name}` : col.name;
                  if (!vqbColumns.includes(full)) setVqbColumns([...vqbColumns, full]);
                }} style={{ padding: "2px 8px", margin: "1px 2px", borderRadius: 3, border: `1px solid ${C.border}`, background: "transparent", color: C.text, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>
                  {col.pk && <span style={{ color: C.yellow }}>🔑</span>} {tbl}.{col.name} <span style={{ color: C.muted }}>{col.type}</span>
                </button>
              ));
            })}
          </div>
          {vqbColumns.length > 0 && <div style={{ marginTop: 4, fontSize: 10, color: C.muted }}>Columns: {vqbColumns.join(", ")} <button onClick={() => setVqbColumns([])} style={{ background: "none", border: "none", color: C.red, cursor: "pointer", fontSize: 10 }}>clear</button></div>}
        </div>
      </div>
      {/* Joins */}
      {vqbSelected.length > 1 && <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Joins</div>
        {vqbData.relationships?.filter(r => vqbSelected.includes(r.from_table) && vqbSelected.includes(r.to_table)).map((r, i) => (
          <div key={i} style={{ fontSize: 11, color: C.cyan, fontFamily: "'Source Code Pro',monospace", padding: "2px 0" }}>
            FK: {r.from_table}.{r.from_column} → {r.to_table}.{r.to_column}
            <button onClick={() => setVqbJoins([...vqbJoins, { type: "INNER JOIN", table: r.to_table, on: `${r.from_table}.${r.from_column} = ${r.to_table}.${r.to_column}` }])}
              style={{ marginLeft: 8, padding: "1px 8px", borderRadius: 3, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 10, cursor: "pointer" }}>+ Add Join</button>
          </div>
        ))}
      </div>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 10 }}>
        <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 2, fontWeight: 600 }}>WHERE</div><input value={vqbWhere} onChange={e => setVqbWhere(e.target.value)} placeholder="status = 'active'" style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} /></div>
        <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 2, fontWeight: 600 }}>ORDER BY</div><input value={vqbOrder} onChange={e => setVqbOrder(e.target.value)} placeholder="created_at DESC" style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} /></div>
        <div><div style={{ fontSize: 10, color: C.muted, marginBottom: 2, fontWeight: 600 }}>LIMIT</div><input value={vqbLimit} onChange={e => setVqbLimit(e.target.value)} placeholder="100" style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 4, padding: "5px 8px", color: C.text, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} /></div>
      </div>
      <button onClick={generateVQB} disabled={vqbSelected.length === 0} style={{ padding: "7px 18px", borderRadius: 6, border: "none", background: vqbSelected.length > 0 ? C.purple : C.border, color: vqbSelected.length > 0 ? C.white : C.muted, fontSize: 12, fontWeight: 600, cursor: vqbSelected.length > 0 ? "pointer" : "default" }}>Generate SQL →</button>
    </div>}

    <div style={{ display: "flex", gap: 12 }}>
      {/* Editor with autocomplete */}
      <div style={{ flex: 1, position: "relative" }}>
        <textarea ref={editorRef} value={sql} onChange={handleInput} onKeyDown={handleKeyDown}
          placeholder="Write SQL here... (Ctrl+Space for autocomplete)"
          rows={10}
          style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px", color: C.text, fontSize: 13, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.6, resize: "vertical", outline: "none", boxSizing: "border-box", tabSize: 2 }} />

        {/* Autocomplete dropdown */}
        {showAC && acItems.length > 0 && <div style={{ position: "absolute", top: "100%", left: 16, zIndex: 100, background: C.panel, border: `1px solid ${C.borderHi}`, borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,0.12)", maxHeight: 260, overflowY: "auto", width: 340, marginTop: -4 }}>
          {acItems.map((item, i) => (
            <div key={i} onClick={() => insertCompletion(item)}
              style={{ padding: "6px 12px", cursor: "pointer", display: "flex", alignItems: "center", gap: 8, background: i === acIdx ? C.accent + "20" : "transparent", borderBottom: `1px solid ${C.border}10` }}
              onMouseEnter={() => setAcIdx(i)}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: typeColors[item.type] || C.muted, flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: C.heading, fontFamily: "'Source Code Pro',monospace", fontWeight: 600 }}>{item.text}</span>
              <span style={{ fontSize: 10, color: C.muted, marginLeft: "auto" }}>{item.type}{item.detail ? ` • ${item.detail}` : ""}</span>
            </div>
          ))}
          <div style={{ padding: "4px 12px", fontSize: 10, color: C.muted, borderTop: `1px solid ${C.border}` }}>Tab to accept • ↑↓ to navigate • Esc to close</div>
        </div>}

        {/* Results */}
        {explResult && !explResult.error && <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: C.cyan, marginBottom: 8 }}>EXPLAIN ANALYZE — {explResult.duration}ms</div>
          <ExplainTree plan={explResult.plan} />
          <details style={{ marginTop: 8 }}>
            <summary style={{ fontSize: 11, color: C.muted, cursor: "pointer" }}>Raw text plan</summary>
            <pre style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: 10, fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace", overflow: "auto", marginTop: 4, whiteSpace: "pre-wrap" }}>{explResult.textPlan}</pre>
          </details>
        </div>}
        {explResult?.error && <div style={{ marginTop: 12, padding: "10px 14px", background: C.red + "15", border: `1px solid ${C.red}40`, borderRadius: 8, fontSize: 12, color: C.red, fontFamily: "'Source Code Pro',monospace" }}>{explResult.error}</div>}
        {result?.error && <div style={{ marginTop: 12, padding: "10px 14px", background: C.red + "15", border: `1px solid ${C.red}40`, borderRadius: 8, fontSize: 12, color: C.red, fontFamily: "'Source Code Pro',monospace" }}>{result.error}</div>}
        {result?.rows && <div style={{ marginTop: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 11, color: C.muted }}>{result.rowCount} rows • {result.duration}ms</span>
            <button onClick={() => {
              if (result.rows?.length > 0) {
                const cols = result.fields ? result.fields.map(f => f.name) : Object.keys(result.rows[0]);
                const csv = [cols.join(","), ...result.rows.map(r => cols.map(c => { const v = r[c]; return v === null ? "" : String(v).includes(",") ? `"${String(v)}"` : String(v); }).join(","))].join("\n");
                const blob = new Blob([csv], { type: "text/csv" }); const url = URL.createObjectURL(blob);
                const a = document.createElement("a"); a.href = url; a.download = `query-result-${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(url);
              }
            }} style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>📥 Export CSV</button>
          </div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable fields={result.fields} rows={result.rows} />
          </div>
        </div>}
      </div>

      {/* History sidebar */}
      {showHistory && <div style={{ width: 260, minWidth: 260, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: 10, overflowY: "auto", maxHeight: "calc(100vh - 200px)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: C.heading }}>History</span>
          {history.length > 0 && <button onClick={async () => { await api(`/servers/${serverId}/history`, { method: "DELETE" }); setHistory([]); }} style={{ padding: "2px 6px", borderRadius: 3, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 10, cursor: "pointer" }}>Clear</button>}
        </div>
        {history.length === 0 && <div style={{ color: C.muted, fontSize: 11, textAlign: "center", padding: 16 }}>No queries yet</div>}
        {history.map((h, i) => (
          <div key={i} onClick={() => setSql(h.sql)} style={{ padding: "6px 8px", marginBottom: 3, borderRadius: 5, background: C.card, border: `1px solid ${C.border}`, cursor: "pointer", transition: "all 0.1s" }}
            onMouseEnter={e => e.currentTarget.style.borderColor = C.accent + "55"} onMouseLeave={e => e.currentTarget.style.borderColor = C.border}>
            <div style={{ fontSize: 10, color: C.text, fontFamily: "'Source Code Pro',monospace", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginBottom: 3 }}>{h.sql}</div>
            <div style={{ display: "flex", gap: 6, fontSize: 9, color: C.muted }}><span>{h.duration}ms</span><span>{h.rowCount} rows</span><span>{new Date(h.ts).toLocaleTimeString()}</span></div>
          </div>
        ))}
      </div>}
    </div>
  </div>;
}

// ─── Backup Manager Component ───
function BackupMonitor({ serverId }) {
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);
  const [logInput, setLogInput] = useState("");
  const [logResult, setLogResult] = useState(null);
  const [logLoading, setLogLoading] = useState(false);
  const [showScript, setShowScript] = useState(null);
  const [copied, setCopied] = useState("");
  const [tools, setTools] = useState(null);
  const [genResult, setGenResult] = useState(null);
  const [genLoading, setGenLoading] = useState(false);
  const [backupType, setBackupType] = useState("single_db");
  const [backupOpts, setBackupOpts] = useState({ format: "custom", compression: 5, parallelJobs: 4, backupDir: "/var/lib/pgsql/17/backups", database: "" });
  const [restorePointName, setRestorePointName] = useState("");
  const [restorePointMsg, setRestorePointMsg] = useState(null);
  const [activeSection, setActiveSection] = useState("run"); // run, analysis, log

  const load = async () => { setLoading(true); try { setAnalysis(await api(`/servers/${serverId}/backup/analysis`)); setTools(await api("/backup/tools-check")); } catch(e) {} setLoading(false); };
  useEffect(() => { load(); }, [serverId]);

  const generateCommand = async () => {
    setGenLoading(true);
    try {
      const r = await api(`/servers/${serverId}/backup/generate-command`, { method: "POST", body: JSON.stringify({ type: backupType, options: backupOpts }) });
      setGenResult(r);
    } catch(e) { setGenResult({ error: e.message }); }
    setGenLoading(false);
  };

  const createRestorePoint = async () => {
    if (!restorePointName.trim()) return;
    try {
      const r = await api(`/servers/${serverId}/backup/restore-point`, { method: "POST", body: JSON.stringify({ name: restorePointName }) });
      setRestorePointMsg(r.success ? `✅ Restore point "${restorePointName}" created at LSN ${r.lsn}` : `❌ ${r.error}`);
      setRestorePointName("");
    } catch(e) { setRestorePointMsg(`❌ ${e.message}`); }
  };

  const analyzeLog = async () => { if (!logInput.trim()) return; setLogLoading(true); try { setLogResult(await api(`/servers/${serverId}/backup/analyze-log`, { method: "POST", body: JSON.stringify({ logContent: logInput }) })); } catch(e) {} setLogLoading(false); };
  const copyText = (text, label) => { navigator.clipboard.writeText(text); setCopied(label); setTimeout(() => setCopied(""), 2000); };
  const sevColor = { critical: C.red, warning: C.yellow, info: C.cyan };

  if (loading && !analysis) return <div style={{ padding: 30, textAlign: "center" }}><Spinner /> Analyzing backup configuration...</div>;

  const BACKUP_TYPES = [
    { id: "single_db", label: "Single Database", icon: "🗄", desc: "Logical backup of one database" },
    { id: "single_db_schema", label: "Schema Only", icon: "📐", desc: "DDL only — tables, indexes, constraints (no data)" },
    { id: "single_db_data", label: "Data Only", icon: "📊", desc: "Data only — INSERT/COPY statements (no DDL)" },
    { id: "single_db_objects", label: "Per-Object Export", icon: "📂", desc: "Separate files for tables, functions, views, sequences, triggers" },
    { id: "all_databases", label: "All Databases", icon: "🏢", desc: "Full script to backup every database" },
    { id: "roles_only", label: "Roles & Users", icon: "👤", desc: "Export all roles, users, and privileges" },
    { id: "globals_only", label: "Globals", icon: "🌐", desc: "Roles + tablespaces (no database data)" },
    { id: "pg_basebackup", label: "Physical (pg_basebackup)", icon: "💿", desc: "Full cluster binary backup — fastest for large DBs" },
    { id: "incremental", label: "Incremental (pgBackRest)", icon: "📈", desc: "Full + differential + incremental backup setup" },
    { id: "pitr_setup", label: "PITR Setup", icon: "⏰", desc: "Point-in-Time Recovery — WAL archiving + recovery guide" },
    { id: "restore", label: "Restore Database", icon: "♻️", desc: "Generate restore commands from backup file" },
  ];

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>💾 Backup Manager</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>Logical, Physical, Incremental, PITR — all backup types</div></div>
    </div>

    {/* Section Tabs */}
    <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
      {[["run", "🔄 Run Backup"], ["analysis", "📊 Analysis"], ["log", "📋 Log Analyzer"]].map(([k, l]) => (
        <button key={k} onClick={() => setActiveSection(k)} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${activeSection === k ? C.accent : C.border}`, background: activeSection === k ? C.accent + "15" : C.card, color: activeSection === k ? C.accent : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
      ))}
    </div>

    {/* ═══ RUN BACKUP SECTION ═══ */}
    {activeSection === "run" && <div>
      {/* Tool availability */}
      {tools && <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
        {Object.entries(tools).map(([cmd, info]) => (
          <Badge key={cmd} color={info.available ? C.green : C.red}>{cmd} {info.available ? "✓" : "✗"}</Badge>
        ))}
      </div>}

      {/* Backup Type Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 8, marginBottom: 16 }}>
        {BACKUP_TYPES.map(bt => (
          <button key={bt.id} onClick={() => setBackupType(bt.id)} style={{
            padding: "12px 14px", borderRadius: 8, border: `1px solid ${backupType === bt.id ? C.accent : C.border}`,
            background: backupType === bt.id ? C.accent + "12" : C.card, cursor: "pointer", textAlign: "left", fontFamily: "inherit", transition: "all 0.15s",
          }}>
            <div style={{ fontSize: 14, marginBottom: 4 }}>{bt.icon} <span style={{ fontWeight: 600, color: backupType === bt.id ? C.accent : C.heading, fontSize: 13 }}>{bt.label}</span></div>
            <div style={{ fontSize: 11, color: C.muted, lineHeight: 1.4 }}>{bt.desc}</div>
          </button>
        ))}
      </div>

      {/* Options */}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 10 }}>⚙ Options</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 10 }}>
          {["single_db", "single_db_schema", "single_db_data", "single_db_objects", "restore"].includes(backupType) && <div>
            <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Database</div>
            <select value={backupOpts.database} onChange={e => setBackupOpts({...backupOpts, database: e.target.value})} style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
              <option value="">Current DB</option>
              {analysis?.databases?.map(d => <option key={d.datname} value={d.datname}>{d.datname} ({d.size})</option>)}
            </select>
          </div>}
          <div>
            <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Format</div>
            <select value={backupOpts.format} onChange={e => setBackupOpts({...backupOpts, format: e.target.value})} style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none" }}>
              <option value="custom">Custom (-Fc) — recommended</option>
              <option value="plain">Plain SQL (-Fp)</option>
              <option value="directory">Directory (-Fd) — parallel</option>
              <option value="tar">Tar (-Ft)</option>
            </select>
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Compression (0-9)</div>
            <input type="number" min="0" max="9" value={backupOpts.compression} onChange={e => setBackupOpts({...backupOpts, compression: parseInt(e.target.value) || 0})} style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} />
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Parallel Jobs</div>
            <input type="number" min="1" max="16" value={backupOpts.parallelJobs} onChange={e => setBackupOpts({...backupOpts, parallelJobs: parseInt(e.target.value) || 1})} style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} />
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Backup Directory</div>
            <input value={backupOpts.backupDir} onChange={e => setBackupOpts({...backupOpts, backupDir: e.target.value})} style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} />
          </div>
          {backupType === "restore" && <div>
            <div style={{ fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Backup File Path</div>
            <input value={backupOpts.backupFile || ""} onChange={e => setBackupOpts({...backupOpts, backupFile: e.target.value})} placeholder="/backups/2026-03-09/MasterDB.dump" style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" }} />
          </div>}
        </div>
        <button onClick={generateCommand} disabled={genLoading} style={{ marginTop: 12, padding: "10px 24px", borderRadius: 6, border: "none", background: C.accent, color: C.white, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
          {genLoading ? <><Spinner /> Generating...</> : "🔄 Generate Backup Command"}
        </button>
      </div>

      {/* Generated Result */}
      {genResult && !genResult.error && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden", marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 14px", borderBottom: `1px solid ${C.border}`, alignItems: "center" }}>
          <div><span style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>{genResult.description}</span></div>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => copyText(genResult.script || genResult.commands.join("\n"), "cmd")} style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: copied === "cmd" ? C.green : C.accent, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>{copied === "cmd" ? "✓ Copied" : "📋 Copy"}</button>
            <button onClick={() => { const content = genResult.script || genResult.commands.join("\n"); const blob = new Blob([content], { type: "text/x-shellscript" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `${genResult.type}_backup.sh`; a.click(); URL.revokeObjectURL(url); }}
              style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>💾 Save .sh</button>
          </div>
        </div>
        <pre style={{ padding: 14, margin: 0, fontSize: 11, lineHeight: 1.6, color: C.text, fontFamily: "'Source Code Pro',monospace", overflowX: "auto", maxHeight: 500, overflowY: "auto", whiteSpace: "pre-wrap" }}>{genResult.script || genResult.commands.join("\n")}</pre>
      </div>}
      {genResult?.error && <div style={{ padding: "10px 14px", background: C.red + "15", border: `1px solid ${C.red}40`, borderRadius: 8, fontSize: 12, color: C.red }}>{genResult.error}</div>}

      {/* PITR Restore Point */}
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>⏰ Create Named Restore Point (PITR)</div>
        <div style={{ fontSize: 11, color: C.muted, marginBottom: 10 }}>Create a named point you can recover to later. Run before migrations, deployments, or risky operations.</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input value={restorePointName} onChange={e => setRestorePointName(e.target.value)} placeholder="before_migration_v2" onKeyDown={e => e.key === "Enter" && createRestorePoint()}
            style={{ flex: 1, background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 13, fontFamily: "'Source Code Pro',monospace", outline: "none" }} />
          <button onClick={createRestorePoint} disabled={!restorePointName.trim()} style={{ padding: "8px 18px", borderRadius: 6, border: "none", background: restorePointName.trim() ? C.green : C.border, color: restorePointName.trim() ? C.white : C.muted, fontSize: 12, fontWeight: 600, cursor: restorePointName.trim() ? "pointer" : "default", fontFamily: "inherit" }}>Create</button>
        </div>
        {restorePointMsg && <div style={{ marginTop: 8, fontSize: 12, color: restorePointMsg.startsWith("✅") ? C.green : C.red }}>{restorePointMsg}</div>}
      </div>
    </div>}

    {/* ═══ ANALYSIS SECTION ═══ */}
    {activeSection === "analysis" && analysis && <div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
        <StatCard icon="📦" label="Total Size" value={analysis.totalSize.pretty} />
        <StatCard icon="🗄" label="Databases" value={analysis.databases.length} />
        <StatCard icon="📝" label="Archive Mode" value={analysis.settings.archive_mode || "off"} color={analysis.settings.archive_mode === "on" ? C.green : C.red} />
        <StatCard icon="📀" label="WAL Level" value={analysis.settings.wal_level || "?"} color={C.cyan} />
        {analysis.walInfo && <StatCard icon="📂" label="WAL Files" value={`${analysis.walInfo.files} (${analysis.walInfo.total})`} />}
      </div>

      {analysis.issues.length > 0 && <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>⚠️ Issues</div>
        {analysis.issues.map((iss, i) => (
          <div key={i} style={{ padding: "12px 16px", marginBottom: 6, borderRadius: 8, background: C.card, border: `1px solid ${C.border}`, borderLeft: `3px solid ${sevColor[iss.severity]}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>{iss.severity === "critical" ? "🔴" : iss.severity === "warning" ? "⚠️" : "ℹ️"} {iss.title}</div>
            <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>{iss.detail}</div>
            {iss.fix && <div style={{ marginTop: 6, position: "relative" }}>
              <button onClick={() => copyText(iss.fix, `fix-${i}`)} style={{ position: "absolute", top: 4, right: 4, padding: "2px 8px", borderRadius: 4, border: `1px solid ${C.border}`, background: C.panel, color: copied === `fix-${i}` ? C.green : C.muted, fontSize: 10, cursor: "pointer" }}>{copied === `fix-${i}` ? "✓" : "Copy"}</button>
              <pre style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", fontSize: 11, color: C.green, fontFamily: "'Source Code Pro',monospace", margin: 0, overflow: "auto", whiteSpace: "pre-wrap" }}>{iss.fix}</pre>
            </div>}
          </div>
        ))}
      </div>}

      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 12 }}>Database Size Distribution</div>
        {analysis.databases.map((d, i) => (
          <div key={i} style={{ marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}>
              <span style={{ color: C.text, fontFamily: "'Source Code Pro',monospace" }}>{d.datname}</span>
              <span style={{ color: C.muted }}>{d.size} ({d.pct_of_total}%)</span>
            </div>
            <Bar pct={d.pct_of_total} color={d.pct_of_total > 50 ? C.yellow : C.accent} />
          </div>
        ))}
      </div>
    </div>}

    {/* ═══ LOG ANALYZER SECTION ═══ */}
    {activeSection === "log" && <div>
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>📋 Backup Log Analyzer</div>
        <div style={{ fontSize: 12, color: C.muted, marginBottom: 10 }}>Paste your backup log or <code style={{ color: C.accent }}>ls -la</code> output</div>
        <textarea value={logInput} onChange={e => setLogInput(e.target.value)} rows={10} placeholder="Paste backup log contents or ls -la output..."
          style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 8, padding: 12, color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.6, resize: "vertical", outline: "none", boxSizing: "border-box" }} />
        <button onClick={analyzeLog} disabled={!logInput.trim() || logLoading} style={{ marginTop: 8, padding: "8px 18px", borderRadius: 6, border: "none", background: logInput.trim() ? C.accent : C.border, color: logInput.trim() ? C.white : C.muted, fontSize: 13, fontWeight: 600, cursor: logInput.trim() ? "pointer" : "default", fontFamily: "inherit" }}>{logLoading ? "Analyzing..." : "🔍 Analyze"}</button>
        {logResult && <div style={{ marginTop: 16 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
            <StatCard icon={logResult.summary.failed > 0 ? "🔴" : "🟢"} label="Status" value={logResult.summary.failed > 0 ? "FAILED" : "OK"} color={logResult.summary.failed > 0 ? C.red : C.green} />
            <StatCard icon="✅" label="Succeeded" value={logResult.summary.succeeded} color={C.green} />
            <StatCard icon="❌" label="Failed" value={logResult.summary.failed} color={logResult.summary.failed > 0 ? C.red : C.green} />
            {logResult.summary.totalSize && <StatCard icon="💾" label="Size" value={logResult.summary.totalSize} />}
          </div>
          <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
            <DataTable rows={logResult.entries} fields={[{name:"db"},{name:"status"},{name:"size"},{name:"duration"},{name:"time"}]} />
          </div>
        </div>}
      </div>
    </div>}
  </div>;
}

// ─── Schema Compare Component ───
function SchemaCompare({ serverId }) {
  const [mode, setMode] = useState("upload"); // upload, results, export
  const [projectFiles, setProjectFiles] = useState({});
  const [fileCount, setFileCount] = useState(0);
  const [schema, setSchema] = useState("public");
  const [comparing, setComparing] = useState(false);
  const [results, setResults] = useState(null);
  const [selected, setSelected] = useState(null);
  const [liveSchema, setLiveSchema] = useState(null);
  const [extracting, setExtracting] = useState(false);
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterCategory, setFilterCategory] = useState("all");
  const [exporting, setExporting] = useState(false);
  const [exportData, setExportData] = useState(null);

  // Handle file uploads
  const handleFiles = async (files) => {
    const newFiles = { ...projectFiles };
    for (const file of files) {
      if (file.name.endsWith(".sql")) {
        const text = await file.text();
        const path = file.webkitRelativePath || file.name;
        newFiles[path] = text;
      }
    }
    setProjectFiles(newFiles);
    setFileCount(Object.keys(newFiles).length);
  };

  // Handle paste
  const handlePaste = (name, content) => {
    setProjectFiles({ ...projectFiles, [name]: content });
    setFileCount(Object.keys(projectFiles).length + 1);
  };

  // Extract live schema
  const extractLive = async () => {
    setExtracting(true);
    try { setLiveSchema(await api(`/servers/${serverId}/schema/extract?schema=${schema}`)); } catch(e) {}
    setExtracting(false);
  };

  // Run comparison
  const runCompare = async () => {
    if (Object.keys(projectFiles).length === 0) return;
    setComparing(true);
    try {
      const r = await api(`/servers/${serverId}/schema/compare`, { method: "POST", body: JSON.stringify({ projectFiles, schema }) });
      setResults(r);
      setMode("results");
    } catch(e) { alert("Compare failed: " + e.message); }
    setComparing(false);
  };

  // Export live schema as project
  const exportProject = async () => {
    setExporting(true);
    try { setExportData(await api(`/servers/${serverId}/schema/export-project?schema=${schema}`)); setMode("export"); } catch(e) {}
    setExporting(false);
  };

  const statusColors = { identical: C.green, modified: C.yellow, project_only: C.cyan, server_only: C.red };
  const statusIcons = { identical: "✅", modified: "🔶", project_only: "➕", server_only: "⚠️" };
  const statusLabels = { identical: "Identical", modified: "Modified", project_only: "Project Only", server_only: "Server Only" };
  const catIcons = { tables: "▦", functions: "ƒ", views: "👁", materialized_views: "📊", triggers: "⚡", sequences: "🔢", extensions: "🧩", types: "🏷" };

  // Filtered results
  const filtered = results?.results?.filter(r =>
    (filterStatus === "all" || r.status === filterStatus) &&
    (filterCategory === "all" || r.category === filterCategory)
  ) || [];

  // Simple line-by-line diff
  const renderDiff = (textA, textB) => {
    if (!textA && !textB) return null;
    const linesA = (textA || "-- (not in project)").split("\n");
    const linesB = (textB || "-- (not on server)").split("\n");
    const maxLines = Math.max(linesA.length, linesB.length);
    return <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0, fontSize: 11, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.6, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
      <div style={{ padding: "8px 10px", background: C.cyan + "10", borderBottom: `1px solid ${C.border}`, borderRight: `1px solid ${C.border}`, fontSize: 10, fontWeight: 700, color: C.cyan }}>📂 PROJECT (Git)</div>
      <div style={{ padding: "8px 10px", background: C.green + "10", borderBottom: `1px solid ${C.border}`, fontSize: 10, fontWeight: 700, color: C.green }}>🖥 SERVER (Live)</div>
      <div style={{ maxHeight: 500, overflowY: "auto", borderRight: `1px solid ${C.border}` }}>
        {linesA.map((line, i) => {
          const match = i < linesB.length && line.trim() === linesB[i]?.trim();
          return <div key={i} style={{ padding: "1px 8px", background: !textA ? C.red + "08" : match ? "transparent" : C.yellow + "12", borderBottom: `1px solid ${C.border}15`, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
            <span style={{ color: C.muted, marginRight: 8, display: "inline-block", width: 28, textAlign: "right", fontSize: 10 }}>{i + 1}</span>
            <span style={{ color: match ? C.text : C.yellow }}>{line}</span>
          </div>;
        })}
      </div>
      <div style={{ maxHeight: 500, overflowY: "auto" }}>
        {linesB.map((line, i) => {
          const match = i < linesA.length && line.trim() === linesA[i]?.trim();
          return <div key={i} style={{ padding: "1px 8px", background: !textB ? C.red + "08" : match ? "transparent" : C.green + "12", borderBottom: `1px solid ${C.border}15`, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
            <span style={{ color: C.muted, marginRight: 8, display: "inline-block", width: 28, textAlign: "right", fontSize: 10 }}>{i + 1}</span>
            <span style={{ color: match ? C.text : C.green }}>{line}</span>
          </div>;
        })}
      </div>
    </div>;
  };

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>🔀 Schema Compare</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>Compare Git project files with live PostgreSQL schema</div></div>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <span style={{ fontSize: 11, color: C.muted }}>Schema:</span>
        <input value={schema} onChange={e => setSchema(e.target.value)} style={{ width: 100, background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "5px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none" }} />
      </div>
    </div>

    {/* Mode tabs */}
    <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
      {[["upload", "📂 Upload & Compare"], ["results", `📊 Results ${results ? `(${results.summary?.total || 0})` : ""}`], ["export", "⬇ Export Live Schema"]].map(([k, l]) => (
        <button key={k} onClick={() => setMode(k)} style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${mode === k ? C.accent : C.border}`, background: mode === k ? C.accent + "15" : C.card, color: mode === k ? C.accent : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
      ))}
    </div>

    {/* ═══ UPLOAD MODE ═══ */}
    {mode === "upload" && <div>
      {/* Drop zone */}
      <div style={{ border: `2px dashed ${C.border}`, borderRadius: 10, padding: 30, textAlign: "center", marginBottom: 14, background: C.card }}
        onDragOver={e => { e.preventDefault(); e.currentTarget.style.borderColor = C.accent; }}
        onDragLeave={e => e.currentTarget.style.borderColor = C.border}
        onDrop={e => { e.preventDefault(); e.currentTarget.style.borderColor = C.border; handleFiles(e.dataTransfer.files); }}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>📂</div>
        <div style={{ fontSize: 14, fontWeight: 600, color: C.heading, marginBottom: 6 }}>Drop SQL files or folder here</div>
        <div style={{ fontSize: 12, color: C.muted, marginBottom: 14 }}>Supports: tables/*.sql, functions/*.sql, views/*.sql, etc.</div>
        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
          <label style={{ padding: "8px 18px", borderRadius: 6, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: C.accent, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            📁 Select Files
            <input type="file" multiple accept=".sql" style={{ display: "none" }} onChange={e => handleFiles(e.target.files)} />
          </label>
          <label style={{ padding: "8px 18px", borderRadius: 6, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            📁 Select Folder
            <input type="file" webkitdirectory="" directory="" style={{ display: "none" }} onChange={e => handleFiles(e.target.files)} />
          </label>
        </div>
      </div>

      {/* Manual add */}
      <details style={{ marginBottom: 14 }}>
        <summary style={{ fontSize: 12, color: C.accent, cursor: "pointer", fontWeight: 600 }}>+ Paste SQL manually</summary>
        <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "200px 1fr", gap: 8 }}>
          <input id="pasteFileName" placeholder="tables/users.sql" style={{ background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none" }} />
          <div style={{ display: "flex", gap: 6 }}>
            <textarea id="pasteSqlContent" placeholder="CREATE TABLE..." rows={3} style={{ flex: 1, background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 10px", color: C.text, fontSize: 12, fontFamily: "'Source Code Pro',monospace", outline: "none", resize: "vertical" }} />
            <button onClick={() => { const n = document.getElementById("pasteFileName").value; const c = document.getElementById("pasteSqlContent").value; if (n && c) handlePaste(n, c); }}
              style={{ padding: "8px 14px", borderRadius: 6, border: "none", background: C.accent, color: C.white, fontSize: 12, fontWeight: 600, cursor: "pointer", alignSelf: "flex-start" }}>Add</button>
          </div>
        </div>
      </details>

      {/* Files loaded */}
      {fileCount > 0 && <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14, marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>{fileCount} SQL files loaded</span>
          <button onClick={() => { setProjectFiles({}); setFileCount(0); }} style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 11, cursor: "pointer" }}>Clear all</button>
        </div>
        <div style={{ maxHeight: 200, overflowY: "auto" }}>
          {Object.keys(projectFiles).map(f => (
            <div key={f} style={{ padding: "3px 8px", fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace", borderBottom: `1px solid ${C.border}15` }}>
              📄 {f} <span style={{ color: C.muted }}>({projectFiles[f].length} chars)</span>
            </div>
          ))}
        </div>
      </div>}

      <button onClick={runCompare} disabled={fileCount === 0 || comparing}
        style={{ padding: "12px 28px", borderRadius: 8, border: "none", background: fileCount > 0 && !comparing ? C.accent : C.border, color: fileCount > 0 ? C.white : C.muted, fontSize: 14, fontWeight: 700, cursor: fileCount > 0 ? "pointer" : "default", fontFamily: "inherit" }}>
        {comparing ? <><Spinner /> Comparing...</> : `🔀 Compare ${fileCount} files with ${schema} schema`}
      </button>
    </div>}

    {/* ═══ RESULTS MODE ═══ */}
    {mode === "results" && results && <div>
      {/* Summary */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <StatCard icon="📊" label="Total Objects" value={results.summary.total} />
        <StatCard icon="✅" label="Identical" value={results.summary.identical} color={C.green} />
        <StatCard icon="🔶" label="Modified" value={results.summary.modified} color={C.yellow} />
        <StatCard icon="➕" label="Project Only" value={results.summary.project_only} color={C.cyan} />
        <StatCard icon="⚠️" label="Server Only" value={results.summary.server_only} color={C.red} />
      </div>

      {/* Filters */}
      <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        {[["all", "All"], ["modified", "🔶 Modified"], ["project_only", "➕ Project Only"], ["server_only", "⚠️ Server Only"], ["identical", "✅ Identical"]].map(([k, l]) => (
          <button key={k} onClick={() => setFilterStatus(k)} style={{ padding: "5px 12px", borderRadius: 20, border: `1px solid ${filterStatus === k ? (statusColors[k] || C.accent) : C.border}`, background: filterStatus === k ? (statusColors[k] || C.accent) + "15" : "transparent", color: filterStatus === k ? (statusColors[k] || C.accent) : C.muted, fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l} {k !== "all" ? `(${results.results.filter(r => r.status === k).length})` : ""}</button>
        ))}
        <span style={{ color: C.border, alignSelf: "center" }}>|</span>
        {["all", ...new Set(results.results.map(r => r.category))].map(k => (
          <button key={k} onClick={() => setFilterCategory(k)} style={{ padding: "5px 12px", borderRadius: 20, border: `1px solid ${filterCategory === k ? C.accent : C.border}`, background: filterCategory === k ? C.accent + "15" : "transparent", color: filterCategory === k ? C.accent : C.muted, fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>{k === "all" ? "All Types" : `${catIcons[k] || "•"} ${k}`}</button>
        ))}
      </div>

      {/* Split: Object list + Diff viewer */}
      <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", gap: 12 }}>
        {/* Object list */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden", maxHeight: "calc(100vh - 300px)", overflowY: "auto" }}>
          {filtered.map((r, i) => (
            <div key={i} onClick={() => setSelected(r)} style={{
              padding: "8px 12px", cursor: "pointer", borderBottom: `1px solid ${C.border}15`, transition: "all 0.1s",
              background: selected === r ? C.accent + "15" : "transparent",
              borderLeft: `3px solid ${statusColors[r.status]}`,
            }} onMouseEnter={e => { if (selected !== r) e.currentTarget.style.background = C.panel; }} onMouseLeave={e => { if (selected !== r) e.currentTarget.style.background = "transparent"; }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 12 }}>{catIcons[r.category] || "•"}</span>
                <span style={{ fontSize: 12, fontWeight: 600, color: C.heading, fontFamily: "'Source Code Pro',monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{r.name}</span>
                <span style={{ fontSize: 10, color: statusColors[r.status] }}>{statusIcons[r.status]}</span>
              </div>
              <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>{r.category} • {statusLabels[r.status]}</div>
            </div>
          ))}
          {filtered.length === 0 && <div style={{ padding: 20, textAlign: "center", color: C.muted, fontSize: 12 }}>No objects match filters</div>}
        </div>

        {/* Diff viewer */}
        <div>
          {!selected && <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 300, color: C.muted, fontSize: 13, background: C.card, borderRadius: 10, border: `1px solid ${C.border}` }}>← Select an object to view diff</div>}
          {selected && <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 16 }}>{catIcons[selected.category]}</span>
                <span style={{ fontSize: 14, fontWeight: 700, color: C.heading }}>{selected.name}</span>
                <Badge color={statusColors[selected.status]}>{statusLabels[selected.status]}</Badge>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {selected.serverDDL && <button onClick={() => { navigator.clipboard.writeText(selected.serverDDL); }} style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>Copy Server DDL</button>}
                {selected.projectDDL && <button onClick={() => { navigator.clipboard.writeText(selected.projectDDL); }} style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.cyan}44`, background: C.cyan + "15", color: C.cyan, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>Copy Project DDL</button>}
              </div>
            </div>
            {renderDiff(selected.projectDDL, selected.serverDDL)}
          </div>}
        </div>
      </div>
    </div>}

    {/* ═══ EXPORT MODE ═══ */}
    {mode === "export" && <div>
      <div style={{ marginBottom: 14 }}>
        <button onClick={exportProject} disabled={exporting} style={{ padding: "10px 24px", borderRadius: 8, border: "none", background: C.accent, color: C.white, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
          {exporting ? <><Spinner /> Extracting...</> : `⬇ Export ${schema} schema as project files`}
        </button>
      </div>

      {exportData && <div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
          {Object.entries(exportData.counts || {}).map(([cat, count]) => (
            <Badge key={cat} color={C.accent}>{catIcons[cat] || "•"} {cat}: {count}</Badge>
          ))}
        </div>

        <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
          <button onClick={() => {
            // Download as ZIP-like structure (individual files)
            for (const [path, content] of Object.entries(exportData.files)) {
              const blob = new Blob([content], { type: "text/sql" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a"); a.href = url; a.download = path.replace(/\//g, "_"); a.click();
              URL.revokeObjectURL(url);
            }
          }} style={{ padding: "8px 16px", borderRadius: 6, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>💾 Download All Files</button>
          <button onClick={() => {
            const all = Object.entries(exportData.files).map(([p, c]) => `-- ═══ ${p} ═══\n${c}`).join("\n\n");
            navigator.clipboard.writeText(all);
          }} style={{ padding: "8px 16px", borderRadius: 6, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: C.accent, fontSize: 12, fontWeight: 600, cursor: "pointer" }}>📋 Copy All as Single File</button>
        </div>

        {/* File tree */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, maxHeight: 500, overflowY: "auto" }}>
          {Object.entries(exportData.files).map(([path, content]) => (
            <details key={path}>
              <summary style={{ padding: "8px 14px", cursor: "pointer", borderBottom: `1px solid ${C.border}15`, fontSize: 12, color: C.text, fontFamily: "'Source Code Pro',monospace" }}>📄 {path} <span style={{ color: C.muted }}>({content.length} chars)</span></summary>
              <pre style={{ padding: "8px 14px", margin: 0, fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace", background: C.input, borderBottom: `1px solid ${C.border}`, whiteSpace: "pre-wrap", maxHeight: 300, overflow: "auto" }}>{content}</pre>
            </details>
          ))}
        </div>
      </div>}
    </div>}
  </div>;
}

// ─── FDW Manager Component ───
function FDWManager({ serverId }) {
  const [fdwData, setFdwData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showModal, setShowModal] = useState(null);
  const [form, setForm] = useState({});
  const [actionMsg, setActionMsg] = useState(null);
  const [ddlScript, setDdlScript] = useState(null);
  const [ddlLoading, setDdlLoading] = useState(false);

  const load = async () => { setLoading(true); try { setFdwData(await api(`/servers/${serverId}/fdw`)); } catch(e) {} setLoading(false); };
  useEffect(() => { load(); }, [serverId]);

  const doAction = async (endpoint, body, confirmMsg) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setActionMsg(null);
    try {
      const r = await api(`/servers/${serverId}/fdw/${endpoint}`, { method: "POST", body: JSON.stringify(body) });
      if (r.success) { setActionMsg({ type: "ok", text: `Success${r.sql ? ": " + r.sql : ""}` }); load(); }
      else setActionMsg({ type: "err", text: r.error });
    } catch(e) { setActionMsg({ type: "err", text: e.message }); }
  };

  const inputStyle = { width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 13, fontFamily: "'Source Code Pro',monospace", outline: "none", boxSizing: "border-box" };
  const labelStyle = { fontSize: 10, color: C.muted, marginBottom: 4, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", display: "block" };

  if (loading && !fdwData) return <div style={{ padding: 30, textAlign: "center" }}><Spinner /> Loading FDW data...</div>;

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    {/* Action bar */}
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
      <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>🔗 Foreign Data Wrapper Manager</h3>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>Manage foreign servers, tables, and user mappings</div></div>
      <div style={{ display: "flex", gap: 6 }}>
        <button onClick={() => { setShowModal("server"); setForm({ name: "", fdw: "tds_fdw", options: "host '10.200.10.62', port '1433', database 'MasterDB', tds_version '7.4'" }); }} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Foreign Server</button>
        <button onClick={() => { setShowModal("table"); setForm({ schema: "public", tableName: "", server: fdwData?.servers?.[0]?.name || "", columns: "", options: "" }); }} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: C.accent, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ Foreign Table</button>
        <button onClick={() => { setShowModal("mapping"); setForm({ localUser: "CURRENT_USER", server: fdwData?.servers?.[0]?.name || "", remoteUser: "", remotePassword: "" }); }} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.purple}44`, background: C.purple + "15", color: C.purple, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>+ User Mapping</button>
        <button onClick={() => { setShowModal("import"); setForm({ remoteSchema: "dbo", server: fdwData?.servers?.[0]?.name || "", localSchema: "public", limitTo: "" }); }} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.cyan}44`, background: C.cyan + "15", color: C.cyan, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>⬇ Import Schema</button>
        <button onClick={load} style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>↻ Refresh</button>
        <button onClick={async () => { setDdlLoading(true); try { const r = await api(`/servers/${serverId}/fdw/generate-ddl`); setDdlScript(r); } catch(e) {} setDdlLoading(false); }}
          style={{ padding: "7px 14px", borderRadius: 6, border: `1px solid ${C.yellow}44`, background: C.yellow + "15", color: C.yellow, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
          {ddlLoading ? "Generating..." : "📜 Script All DDL"}
        </button>
      </div>
    </div>

    {actionMsg && <div style={{ padding: "8px 14px", marginBottom: 12, borderRadius: 6, background: actionMsg.type === "ok" ? C.green + "15" : C.red + "15", border: `1px solid ${actionMsg.type === "ok" ? C.green : C.red}40`, fontSize: 12, color: actionMsg.type === "ok" ? C.green : C.red, fontFamily: "'Source Code Pro',monospace" }}>{actionMsg.text}</div>}

    {/* DDL Script Viewer */}
    {ddlScript && <div style={{ marginBottom: 20, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", borderBottom: `1px solid ${C.border}` }}>
        <div>
          <span style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>📜 Generated DDL Script</span>
          {ddlScript.counts && <span style={{ fontSize: 11, color: C.muted, marginLeft: 10 }}>{ddlScript.counts.fdws} FDWs • {ddlScript.counts.servers} servers • {ddlScript.counts.mappings} mappings • {ddlScript.counts.tables} tables</span>}
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => { navigator.clipboard.writeText(ddlScript.ddl); setActionMsg({ type: "ok", text: "DDL copied to clipboard!" }); setTimeout(() => setActionMsg(null), 2000); }}
            style={{ padding: "4px 12px", borderRadius: 4, border: `1px solid ${C.accent}44`, background: C.accent + "15", color: C.accent, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>📋 Copy All</button>
          <button onClick={() => { const blob = new Blob([ddlScript.ddl], { type: "text/sql" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `fdw-ddl-${new Date().toISOString().slice(0,10)}.sql`; a.click(); URL.revokeObjectURL(url); }}
            style={{ padding: "4px 12px", borderRadius: 4, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>💾 Save .sql</button>
          <button onClick={() => setDdlScript(null)} style={{ padding: "4px 10px", borderRadius: 4, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 11, cursor: "pointer" }}>×</button>
        </div>
      </div>
      <pre style={{ padding: 16, margin: 0, fontSize: 12, lineHeight: 1.7, color: C.text, fontFamily: "'Source Code Pro',monospace", overflowX: "auto", maxHeight: 500, overflowY: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{ddlScript.ddl}</pre>
    </div>}

    {/* Foreign Data Wrappers */}
    {fdwData?.fdws?.length > 0 && <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Installed FDWs</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {fdwData.fdws.map(f => <Badge key={f.name} color={C.accent}>{f.name}</Badge>)}
      </div>
    </div>}

    {/* Foreign Servers */}
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Foreign Servers ({fdwData?.servers?.length || 0})</div>
      {fdwData?.servers?.length === 0 && <div style={{ padding: 16, textAlign: "center", color: C.muted, fontSize: 13, background: C.card, borderRadius: 8, border: `1px solid ${C.border}` }}>No foreign servers configured</div>}
      {fdwData?.servers?.map(s => (
        <div key={s.name} style={{ padding: "12px 16px", marginBottom: 6, borderRadius: 8, background: C.card, border: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: C.heading, fontFamily: "'Source Code Pro',monospace" }}>{s.name}</span>
              <Badge color={C.accent}>{s.fdw}</Badge>
              {s.version && <Badge color={C.muted}>{s.version}</Badge>}
            </div>
            <div style={{ fontSize: 12, color: C.muted, marginTop: 4, fontFamily: "'Source Code Pro',monospace" }}>{s.options || "No options set"}</div>
          </div>
          <button onClick={() => doAction("drop-server", { name: s.name, cascade: true }, `DROP SERVER ${s.name} CASCADE? This will remove all foreign tables using this server.`)}
            style={{ padding: "4px 10px", borderRadius: 4, border: `1px solid ${C.red}44`, background: C.red + "15", color: C.red, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>Drop</button>
        </div>
      ))}
    </div>

    {/* User Mappings */}
    {fdwData?.mappings?.length > 0 && <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>User Mappings ({fdwData.mappings.length})</div>
      {fdwData.mappings.map((m, i) => (
        <div key={i} style={{ padding: "8px 14px", marginBottom: 4, borderRadius: 6, background: C.card, border: `1px solid ${C.border}`, fontSize: 12, fontFamily: "'Source Code Pro',monospace", display: "flex", alignItems: "center", gap: 10 }}>
          <Badge color={C.purple}>{String(m.local_user)}</Badge>
          <span style={{ color: C.muted }}>→</span>
          <Badge color={C.accent}>{m.server}</Badge>
          <span style={{ color: C.muted, flex: 1 }}>{m.options}</span>
        </div>
      ))}
    </div>}

    {/* Foreign Tables */}
    <div>
      <div style={{ fontSize: 13, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Foreign Tables ({fdwData?.tables?.length || 0})</div>
      {fdwData?.tables?.length === 0 && <div style={{ padding: 16, textAlign: "center", color: C.muted, fontSize: 13, background: C.card, borderRadius: 8, border: `1px solid ${C.border}` }}>No foreign tables. Use "+ Foreign Table" or "⬇ Import Schema" to add tables.</div>}
      {fdwData?.tables?.map((t, i) => {
        const cols = typeof t.columns === "string" ? t.columns : (Array.isArray(t.columns) ? t.columns : []);
        return <div key={i} style={{ padding: "14px 16px", marginBottom: 6, borderRadius: 8, background: C.card, border: `1px solid ${C.border}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: C.heading, fontFamily: "'Source Code Pro',monospace" }}>{t.schema}.{t.table_name || t.foreign_table}</span>
              <span style={{ color: C.muted }}>→</span>
              <Badge color={C.cyan}>{t.server}</Badge>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => doAction("drop-table", { schema: t.schema, tableName: t.table_name || t.foreign_table }, `DROP FOREIGN TABLE ${t.schema}.${t.table_name || t.foreign_table}?`)}
                style={{ padding: "3px 10px", borderRadius: 4, border: `1px solid ${C.red}44`, background: C.red + "15", color: C.red, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>Drop</button>
            </div>
          </div>
          {/* Columns */}
          <div style={{ fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.6 }}>
            {Array.isArray(cols) ? cols.map((c, j) => (
              <span key={j} style={{ display: "inline-block", padding: "1px 8px", marginRight: 4, marginBottom: 4, borderRadius: 4, background: C.panel, border: `1px solid ${C.border}` }}>
                <span style={{ color: C.cyan }}>{c.name}</span> <span style={{ color: C.muted }}>{c.type}</span>
                {c.options && <span style={{ color: C.yellow }}> ({c.options})</span>}
              </span>
            )) : <span style={{ color: C.muted }}>{String(cols)}</span>}
          </div>
          {t.table_options && <div style={{ fontSize: 11, color: C.yellow, marginTop: 4 }}>Options: {t.table_options}</div>}
        </div>;
      })}
    </div>

    {/* Modals */}
    {showModal && <div style={{ position: "fixed", inset: 0, background: "#00000044", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setShowModal(null)}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 28, width: showModal === "table" ? 560 : 460 }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, marginBottom: 20, fontFamily: "'Montserrat',sans-serif" }}>
          {showModal === "server" ? "Create Foreign Server" : showModal === "table" ? "Create Foreign Table" : showModal === "mapping" ? "Create User Mapping" : "Import Foreign Schema"}
        </h3>

        {showModal === "server" && <div style={{ display: "grid", gap: 12 }}>
          <div><label style={labelStyle}>Server Name</label><input value={form.name || ""} onChange={e => setForm({...form, name: e.target.value})} placeholder="mssql_server" style={inputStyle} /></div>
          <div><label style={labelStyle}>FDW</label><select value={form.fdw || "tds_fdw"} onChange={e => setForm({...form, fdw: e.target.value})} style={inputStyle}>
            {(fdwData?.fdws || []).map(f => <option key={f.name} value={f.name}>{f.name}</option>)}
          </select></div>
          <div><label style={labelStyle}>Options</label><textarea value={form.options || ""} onChange={e => setForm({...form, options: e.target.value})} rows={3} placeholder="host '10.200.10.62', port '1433', database 'MasterDB', tds_version '7.4'" style={{...inputStyle, resize: "vertical"}} /></div>
        </div>}

        {showModal === "table" && <div style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 12 }}>
            <div><label style={labelStyle}>Schema</label><input value={form.schema || "public"} onChange={e => setForm({...form, schema: e.target.value})} style={inputStyle} /></div>
            <div><label style={labelStyle}>Table Name</label><input value={form.tableName || ""} onChange={e => setForm({...form, tableName: e.target.value})} placeholder="remote_users" style={inputStyle} /></div>
          </div>
          <div><label style={labelStyle}>Foreign Server</label><select value={form.server || ""} onChange={e => setForm({...form, server: e.target.value})} style={inputStyle}>
            {(fdwData?.servers || []).map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select></div>
          <div><label style={labelStyle}>Columns (SQL format)</label><textarea value={form.columns || ""} onChange={e => setForm({...form, columns: e.target.value})} rows={5} placeholder="id integer OPTIONS (column_name 'UserID'),&#10;name varchar(100) OPTIONS (column_name 'UserName'),&#10;email varchar(200)" style={{...inputStyle, resize: "vertical"}} /></div>
          <div><label style={labelStyle}>Table Options (optional)</label><input value={form.options || ""} onChange={e => setForm({...form, options: e.target.value})} placeholder="schema_name 'dbo', table_name 'Users'" style={inputStyle} /></div>
        </div>}

        {showModal === "mapping" && <div style={{ display: "grid", gap: 12 }}>
          <div><label style={labelStyle}>Local User</label><input value={form.localUser || "CURRENT_USER"} onChange={e => setForm({...form, localUser: e.target.value})} style={inputStyle} /></div>
          <div><label style={labelStyle}>Foreign Server</label><select value={form.server || ""} onChange={e => setForm({...form, server: e.target.value})} style={inputStyle}>
            {(fdwData?.servers || []).map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select></div>
          <div><label style={labelStyle}>Remote Username</label><input value={form.remoteUser || ""} onChange={e => setForm({...form, remoteUser: e.target.value})} placeholder="sa" style={inputStyle} /></div>
          <div><label style={labelStyle}>Remote Password</label><input type="password" value={form.remotePassword || ""} onChange={e => setForm({...form, remotePassword: e.target.value})} style={inputStyle} /></div>
        </div>}

        {showModal === "import" && <div style={{ display: "grid", gap: 12 }}>
          <div><label style={labelStyle}>Foreign Server</label><select value={form.server || ""} onChange={e => setForm({...form, server: e.target.value})} style={inputStyle}>
            {(fdwData?.servers || []).map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select></div>
          <div><label style={labelStyle}>Remote Schema</label><input value={form.remoteSchema || "dbo"} onChange={e => setForm({...form, remoteSchema: e.target.value})} placeholder="dbo" style={inputStyle} /></div>
          <div><label style={labelStyle}>Local Schema</label><input value={form.localSchema || "public"} onChange={e => setForm({...form, localSchema: e.target.value})} placeholder="public" style={inputStyle} /></div>
          <div><label style={labelStyle}>Limit To (optional, comma-separated tables)</label><input value={form.limitTo || ""} onChange={e => setForm({...form, limitTo: e.target.value})} placeholder="Users, Orders, Products" style={inputStyle} /></div>
        </div>}

        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 20 }}>
          <button onClick={() => setShowModal(null)} style={{ padding: "8px 18px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 13, fontFamily: "inherit", cursor: "pointer" }}>Cancel</button>
          <button onClick={() => {
            if (showModal === "server") doAction("create-server", form);
            else if (showModal === "table") doAction("create-table", form);
            else if (showModal === "mapping") doAction("create-mapping", form);
            else if (showModal === "import") doAction("import-schema", form);
            setShowModal(null);
          }} style={{ padding: "8px 18px", borderRadius: 6, border: "none", background: C.accent, color: C.white, fontSize: 13, fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}>
            {showModal === "import" ? "Import" : "Create"}
          </button>
        </div>
      </div>
    </div>}
  </div>;
}

// ─── TABS ───
const TABS = [
  { id: "overview", label: "Overview", icon: "◈" },
  { id: "perf_insights", label: "Perf Insights", icon: "📈" },
  { id: "profiler", label: "Profiler", icon: "🔬" },
  { id: "connections", label: "Connections", icon: "⬡" },
  { id: "databases", label: "Databases", icon: "▤" },
  { id: "tables", label: "Tables", icon: "▦" },
  { id: "indexes", label: "Indexes", icon: "📑" },
  { id: "object_browser", label: "Objects", icon: "🗂" },
  { id: "functions", label: "Functions", icon: "ƒ" },
  { id: "replication", label: "Replication", icon: "⇌" },
  { id: "cdc", label: "CDC Pipeline", icon: "🔄" },
  { id: "locks", label: "Locks", icon: "🔒" },
  { id: "wait_events", label: "Wait Events", icon: "⏳" },
  { id: "file_io", label: "File I/O", icon: "💾" },
  { id: "bloat", label: "Bloat", icon: "📦" },
  { id: "maintenance", label: "Maintenance", icon: "🔧" },
  { id: "slow_queries", label: "Slow Queries", icon: "⚡" },
  { id: "extensions", label: "Extensions", icon: "🧩" },
  { id: "fdw", label: "FDW Manager", icon: "🔗" },
  { id: "roles", label: "Roles", icon: "👤" },
  { id: "backup_status", label: "Backup/Server", icon: "🏠" },
  { id: "backup_mgr", label: "Backup Manager", icon: "💾" },
  { id: "health", label: "Health Report", icon: "❤️" },
  { id: "autofix", label: "AI Auto-Fix", icon: "🤖" },
  { id: "rca_agent", label: "RCA Agent", icon: "🔍" },
  { id: "tuning", label: "Tuning Advisor", icon: "🎯" },
  { id: "schema_compare", label: "Schema Compare", icon: "🔀" },
  { id: "ai_chat", label: "AI Chat", icon: "💬" },
  { id: "settings", label: "Settings", icon: "⚙" },
  { id: "sql", label: "SQL Editor", icon: "▷" },
];

// ─── MAIN APP ───
export default function App() {
  const [servers, setServers] = useState([]);
  const [selectedServer, setSelectedServer] = useState(null);
  const [activeTab, setActiveTab] = useState("overview");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [connStatus, setConnStatus] = useState({});
  const [showAddServer, setShowAddServer] = useState(false);
  const [editServer, setEditServer] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [fleetMode, setFleetMode] = useState(true);
  const [fleetData, setFleetData] = useState(null);
  const [fleetLoading, setFleetLoading] = useState(false);
  const [sqlInput, setSqlInput] = useState("");
  const [sqlResult, setSqlResult] = useState(null);
  const [sqlLoading, setSqlLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [metricsData, setMetricsData] = useState(null);
  const [queryHistoryList, setQueryHistoryList] = useState([]);
  const [databases, setDatabases] = useState([]);
  const [explainResult, setExplainResult] = useState(null);
  const [explainLoading, setExplainLoading] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [aiChat, setAiChat] = useState([]);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiKeyStatus, setAiKeyStatus] = useState({});
  const [autoFixIssues, setAutoFixIssues] = useState(null);
  const [autoFixLoading, setAutoFixLoading] = useState(false);
  const [aiMode, setAiMode] = useState("chat"); // chat, optimize, generate, playbook, migration, docs, capacity
  const [aiResult, setAiResult] = useState(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [fixingIds, setFixingIds] = useState(new Set());
  const refreshRef = useRef(null);

  // Load servers
  useEffect(() => { api("/servers").then(setServers); }, []);

  // Fetch fleet status
  const fetchFleet = useCallback(async () => {
    setFleetLoading(true);
    try { setFleetData(await api("/fleet/status")); } catch (e) { /* ignore */ }
    setFleetLoading(false);
  }, []);

  useEffect(() => { if (fleetMode) fetchFleet(); }, [fleetMode]);

  // Fetch monitor data
  // Fetch monitor data (only for generic monitoring tabs)
  const CUSTOM_TABS = new Set(["cdc", "fdw", "backup_mgr", "health", "autofix", "ai_chat", "schema_compare", "tuning", "sql", "perf_insights", "roles", "profiler", "rca_agent"]);
  const fetchData = useCallback(async (tab) => {
    if (!selectedServer || CUSTOM_TABS.has(tab)) return;
    setLoading(true); setError(null);
    try {
      const res = await api(`/servers/${selectedServer}/monitor/${tab}`);
      if (res.error) setError(res.error);
      else setData(res);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }, [selectedServer]);

  useEffect(() => { if (selectedServer && !fleetMode && !CUSTOM_TABS.has(activeTab)) fetchData(activeTab); }, [selectedServer, activeTab, fleetMode]);

  // Auto-refresh + metrics
  useEffect(() => {
    if (autoRefresh && selectedServer && !fleetMode) {
      refreshRef.current = setInterval(() => {
        if (!CUSTOM_TABS.has(activeTab)) fetchData(activeTab);
        api(`/servers/${selectedServer}/metrics`).then(setMetricsData).catch(() => {});
      }, 10000);
    }
    return () => clearInterval(refreshRef.current);
  }, [autoRefresh, selectedServer, activeTab, fleetMode]);

  // Load databases & history when server changes
  useEffect(() => {
    if (selectedServer && !fleetMode) {
      api(`/servers/${selectedServer}/databases`).then(setDatabases).catch(() => setDatabases([]));
      api(`/servers/${selectedServer}/history`).then(setQueryHistoryList).catch(() => setQueryHistoryList([]));
      api(`/servers/${selectedServer}/metrics`).then(setMetricsData).catch(() => {});
    }
  }, [selectedServer, fleetMode]);

  // Load AI key status
  useEffect(() => { api("/ai/key-status").then(setAiKeyStatus).catch(() => {}); }, []);

  // AI Chat send
  const sendAiChat = async () => {
    if (!selectedServer || !aiInput.trim() || aiLoading) return;
    const msg = aiInput.trim();
    setAiChat(c => [...c, { role: "user", content: msg }]);
    setAiInput(""); setAiLoading(true);
    try {
      const res = await api(`/servers/${selectedServer}/ai/chat`, { method: "POST", body: JSON.stringify({ message: msg, history: aiChat }) });
      setAiChat(c => [...c, { role: "assistant", content: res.response || res.error }]);
    } catch(e) { setAiChat(c => [...c, { role: "assistant", content: "Error: " + e.message }]); }
    setAiLoading(false);
  };

  // Load auto-fix issues
  const loadAutoFix = async () => {
    if (!selectedServer) return;
    setAutoFixLoading(true);
    try { setAutoFixIssues(await api(`/servers/${selectedServer}/ai/auto-detect`)); } catch(e) {}
    setAutoFixLoading(false);
  };

  // Execute a fix
  const executeFix = async (issue) => {
    setFixingIds(s => new Set([...s, issue.id]));
    try {
      await api(`/servers/${selectedServer}/ai/fix`, { method: "POST", body: JSON.stringify({ fix: issue.fix }) });
      setTimeout(loadAutoFix, 1000);
    } catch(e) { alert("Fix failed: " + e.message); }
    setFixingIds(s => { const n = new Set(s); n.delete(issue.id); return n; });
  };

  // AI multi-purpose tool
  const runAiTool = async (mode, input) => {
    setAiLoading(true); setAiResult(null);
    try {
      const endpoints = {
        optimize: `/servers/${selectedServer}/ai/optimize`,
        generate: `/servers/${selectedServer}/ai/generate-sql`,
        playbook: `/servers/${selectedServer}/ai/playbook`,
        migration: `/servers/${selectedServer}/ai/migration`,
        runbook: `/servers/${selectedServer}/ai/documentation`,
        architecture: `/servers/${selectedServer}/ai/documentation`,
        disaster_recovery: `/servers/${selectedServer}/ai/documentation`,
      };
      const bodies = {
        optimize: { sql: input },
        generate: { prompt: input },
        playbook: { incident: input },
        migration: { description: input },
        runbook: { type: "runbook" },
        architecture: { type: "architecture" },
        disaster_recovery: { type: "disaster_recovery" },
      };
      const res = await api(endpoints[mode], { method: "POST", body: JSON.stringify(bodies[mode]) });
      setAiResult(res.response || res.error);
    } catch(e) { setAiResult("Error: " + e.message); }
    setAiLoading(false);
  };

  // Periodic metrics collection (separate from tab refresh)
  useEffect(() => {
    if (selectedServer && !fleetMode) {
      const metricsInterval = setInterval(() => {
        api(`/servers/${selectedServer}/metrics`).then(setMetricsData).catch(() => {});
      }, 10000);
      return () => clearInterval(metricsInterval);
    }
  }, [selectedServer, fleetMode]);

  // Test connection
  const testConnection = async (id) => {
    setConnStatus(s => ({ ...s, [id]: { testing: true } }));
    const res = await api(`/servers/${id}/test`, { method: "POST" });
    setConnStatus(s => ({ ...s, [id]: res }));
  };

  // Server CRUD
  const handleSaveServer = async (f) => {
    if (editServer) {
      await api(`/servers/${editServer.id}`, { method: "PUT", body: JSON.stringify(f) });
    } else {
      await api("/servers", { method: "POST", body: JSON.stringify(f) });
    }
    setServers(await api("/servers"));
    setShowAddServer(false); setEditServer(null);
  };

  const handleDeleteServer = async (id) => {
    await api(`/servers/${id}`, { method: "DELETE" });
    setServers(await api("/servers"));
    if (selectedServer === id) { setSelectedServer(null); setFleetMode(true); }
  };

  // SQL execution + history
  const runSQL = async () => {
    if (!selectedServer || !sqlInput.trim()) return;
    setSqlLoading(true); setExplainResult(null);
    try {
      const res = await api(`/servers/${selectedServer}/query`, { method: "POST", body: JSON.stringify({ sql: sqlInput }) });
      setSqlResult(res);
      // Save to history
      await api(`/servers/${selectedServer}/history`, { method: "POST", body: JSON.stringify({ sql: sqlInput, duration: res.duration, rowCount: res.rowCount, error: res.error }) });
      setQueryHistoryList(await api(`/servers/${selectedServer}/history`));
    } catch (e) { setSqlResult({ error: e.message }); }
    setSqlLoading(false);
  };

  // EXPLAIN ANALYZE
  const runExplain = async () => {
    if (!selectedServer || !sqlInput.trim()) return;
    setExplainLoading(true); setSqlResult(null);
    try {
      const res = await api(`/servers/${selectedServer}/explain`, { method: "POST", body: JSON.stringify({ sql: sqlInput }) });
      setExplainResult(res);
    } catch (e) { setExplainResult({ error: e.message }); }
    setExplainLoading(false);
  };

  // Switch database
  const switchDatabase = async (dbName) => {
    if (!selectedServer) return;
    await api(`/servers/${selectedServer}/switch-db`, { method: "POST", body: JSON.stringify({ database: dbName }) });
    setServers(await api("/servers"));
    setData(null);
    fetchData(activeTab);
    setDatabases(await api(`/servers/${selectedServer}/databases`));
  };

  // Group servers
  const groupedServers = servers.reduce((acc, s) => {
    if (!acc[s.group]) acc[s.group] = [];
    acc[s.group].push(s);
    return acc;
  }, {});

  const selectedServerData = servers.find(s => s.id === selectedServer);

  return <div style={{ display: "flex", height: "100vh", background: darkMode ? "#121218" : C.bg, fontFamily: "'Montserrat',system-ui,sans-serif", color: darkMode ? "#d0d0d0" : C.text, overflow: "hidden", "--card-bg": darkMode ? "#1e1e2e" : "#fff", "--border": darkMode ? "#333350" : "#e0e0e0", "--muted": darkMode ? "#777" : "#888", "--heading": darkMode ? "#e8e8f0" : "#1a1a2e", "--input-bg": darkMode ? "#2a2a3e" : "#f5f5f5" }}>
    <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&family=Source+Code+Pro:wght@400;500;600&display=swap" rel="stylesheet" />
    <style>{`@keyframes spin{to{transform:rotate(360deg)}} @keyframes fadeIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}} ::-webkit-scrollbar{width:6px} ::-webkit-scrollbar-track{background:${C.bg}} ::-webkit-scrollbar-thumb{background:#bbb;border-radius:3px} ::selection{background:${C.accent}33} textarea:focus,input:focus{border-color:${C.accent}66!important}`}</style>

    {/* ═══ SIDEBAR — Server Tree ═══ */}
    <div style={{ width: sidebarOpen ? 260 : 0, minWidth: sidebarOpen ? 260 : 0, background: C.sidebar, borderRight: `1px solid ${C.sidebar}`, display: "flex", flexDirection: "column", transition: "all 0.3s", overflow: "hidden" }}>
      {/* Logo */}
      <div style={{ padding: "14px 14px", borderBottom: `1px solid #2a2a44`, display: "flex", alignItems: "center", gap: 10 }}>
        <svg width="34" height="34" viewBox="0 0 36 36"><circle cx="18" cy="18" r="16" fill={C.accent}/><circle cx="18" cy="18" r="11" fill={C.navy}/><text x="18" y="23" textAnchor="middle" fill="#fff" fontSize="13" fontWeight="800" fontFamily="Montserrat,sans-serif">YS</text>{[0,45,90,135,180,225,270,315].map(a => <rect key={a} x="16" y="0" width="4" height="5" rx="1" fill={C.accent} transform={`rotate(${a} 18 18)`}/>)}</svg>
        <div><div style={{ fontSize: 14, fontWeight: 700, color: C.white, letterSpacing: "0.01em" }}>DBA Coworker</div>
          <div style={{ fontSize: 10, color: C.accent }}>AI-Powered Assistant</div></div>
      </div>

      {/* Fleet Button */}
      <button onClick={() => { setFleetMode(true); setSelectedServer(null); }}
        style={{ margin: "10px 8px 4px", padding: "9px 12px", borderRadius: 6, border: "none", background: fleetMode ? C.accent + "30" : "transparent", color: fleetMode ? C.accent : "#aaa", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", textAlign: "left", display: "flex", alignItems: "center", gap: 8 }}>
        <span>🌐</span> Fleet Overview
      </button>

      {/* Server Tree */}
      <div style={{ flex: 1, overflowY: "auto", padding: "4px 8px" }}>
        {Object.entries(groupedServers).map(([group, srvs]) => (
          <div key={group} style={{ marginBottom: 6 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: "#777", textTransform: "uppercase", letterSpacing: "0.08em", padding: "8px 8px 4px" }}>{group}</div>
            {srvs.map(s => {
              const isActive = selectedServer === s.id && !fleetMode;
              const fleet = fleetData?.find(f => f.id === s.id);
              return <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px", borderRadius: 6, cursor: "pointer", background: isActive ? C.accent + "25" : "transparent", marginBottom: 1, transition: "all 0.15s" }}
                onClick={() => { setSelectedServer(s.id); setFleetMode(false); setActiveTab("overview"); }}
                onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = "#2a2a44"; }}
                onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = "transparent"; }}>
                <div style={{ width: 7, height: 7, borderRadius: "50%", background: fleet?.status === "online" ? C.green : fleet?.status === "offline" ? C.red : "#666", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: isActive ? 600 : 400, color: isActive ? C.accent : "#ccc", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</div>
                  <div style={{ fontSize: 10, color: "#777" }}>{s.host}:{s.port}</div>
                </div>
              </div>;
            })}
          </div>
        ))}
      </div>

      {/* Add Server */}
      <div style={{ padding: "10px 8px", borderTop: `1px solid #2a2a44` }}>
        <button onClick={() => setShowAddServer(true)} style={{ width: "100%", padding: "8px", borderRadius: 6, border: `1px dashed #444`, background: "transparent", color: "#888", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>+ Register Server</button>
      </div>
    </div>

    {/* ═══ MAIN PANEL ═══ */}
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
      {/* Top Bar */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 16px", borderBottom: `1px solid ${darkMode ? "#333" : C.border}`, background: darkMode ? "#1e1e2e" : C.panel, flexShrink: 0, height: 48 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button onClick={() => setSidebarOpen(!sidebarOpen)} style={{ background: "none", border: `1px solid ${C.border}`, color: C.muted, cursor: "pointer", padding: "4px 7px", borderRadius: 5, fontSize: 14, lineHeight: 1 }}>☰</button>
          {fleetMode ? <span style={{ fontSize: 14, fontWeight: 600, color: C.heading }}>🌐 Fleet Overview</span>
            : selectedServerData && <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 8, height: 8, borderRadius: "50%", background: connStatus[selectedServer]?.connected ? C.green : C.muted }} />
              <span style={{ fontSize: 14, fontWeight: 600, color: C.heading }}>{selectedServerData.name}</span>
              <span style={{ fontSize: 11, color: C.muted }}>{selectedServerData.host}:{selectedServerData.port}/</span>
              {databases.length > 1 ? <select value={selectedServerData.database} onChange={e => switchDatabase(e.target.value)}
                style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 4, padding: "1px 4px", color: C.cyan, fontSize: 11, fontFamily: "'Source Code Pro',monospace", outline: "none", cursor: "pointer" }}>
                {databases.map(db => <option key={db.datname} value={db.datname}>{db.datname} ({db.size})</option>)}
              </select> : <span style={{ fontSize: 11, color: C.cyan }}>{selectedServerData.database}</span>}
            </div>}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {!fleetMode && selectedServer && <>
            <button onClick={() => testConnection(selectedServer)} style={{ padding: "4px 12px", borderRadius: 5, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>
              {connStatus[selectedServer]?.testing ? <Spinner /> : "Test Connection"}
            </button>
            <button onClick={() => fetchData(activeTab)} style={{ padding: "4px 12px", borderRadius: 5, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>↻ Refresh</button>
            <button onClick={() => setAutoRefresh(!autoRefresh)} style={{ padding: "4px 12px", borderRadius: 5, border: `1px solid ${autoRefresh ? C.green : C.border}`, background: autoRefresh ? C.green + "15" : "transparent", color: autoRefresh ? C.green : C.muted, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>{autoRefresh ? "⏸ Auto" : "▶ Auto 10s"}</button>
            <button onClick={() => setEditServer(selectedServerData)} style={{ padding: "4px 10px", borderRadius: 5, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 11, cursor: "pointer" }}>⚙</button>
          </>}
          <button onClick={() => setDarkMode(!darkMode)} style={{ padding: "4px 10px", borderRadius: 5, border: `1px solid ${C.border}`, background: darkMode ? C.accent + "20" : "transparent", color: darkMode ? C.accent : C.muted, fontSize: 13, cursor: "pointer" }} title="Toggle dark mode">{darkMode ? "☀️" : "🌙"}</button>
        </div>
      </div>

      {/* Tabs */}
      {!fleetMode && selectedServer && <div style={{ display: "flex", borderBottom: `1px solid ${darkMode ? "#333" : C.border}`, background: darkMode ? "#1e1e2e" : C.panel, overflowX: "auto", flexShrink: 0, padding: "0 8px" }}>
        {TABS.map(t => <button key={t.id} onClick={() => setActiveTab(t.id)}
          style={{ padding: "8px 13px", border: "none", borderBottom: `2px solid ${activeTab === t.id ? C.accent : "transparent"}`, background: "transparent", color: activeTab === t.id ? C.accent : C.muted, fontSize: 11, fontWeight: activeTab === t.id ? 700 : 400, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", transition: "all 0.15s", display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ fontSize: 12 }}>{t.icon}</span>{t.label}
        </button>)}
      </div>}

      {/* Content */}
      <div style={{ flex: 1, overflowY: "auto", padding: 16, background: darkMode ? "#121218" : C.bg }}>
        {/* Fleet Mode */}
        {fleetMode && <FleetView data={fleetData} loading={fleetLoading} onRefresh={fetchFleet} onSelect={(id) => { setSelectedServer(id); setFleetMode(false); setActiveTab("overview"); }} onAddServer={() => setShowAddServer(true)} />}

        {/* Server Selected */}
        {!fleetMode && !selectedServer && <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: C.muted, fontSize: 14 }}>← Select a server from the sidebar</div>}

        {!fleetMode && selectedServer && <>
          {/* Connection status banner */}
          {connStatus[selectedServer]?.connected === false && <div style={{ padding: "10px 16px", background: C.red + "15", border: `1px solid ${C.red}40`, borderRadius: 8, marginBottom: 12, fontSize: 13, color: C.red }}>
            ⚠️ Connection failed: {connStatus[selectedServer]?.error} — Check host, port, credentials, and pg_hba.conf
          </div>}
          {connStatus[selectedServer]?.connected && <div style={{ padding: "8px 16px", background: C.green + "10", border: `1px solid ${C.green}30`, borderRadius: 8, marginBottom: 12, fontSize: 12, color: C.green, display: "flex", gap: 16, fontFamily: "'Source Code Pro',monospace" }}>
            ✓ Connected ({connStatus[selectedServer]?.latency}ms) • {connStatus[selectedServer]?.database} • {connStatus[selectedServer]?.user}
          </div>}

          {loading && <div style={{ padding: 40, textAlign: "center" }}><Spinner /> <span style={{ marginLeft: 8, color: C.muted }}>Loading...</span></div>}
          {error && <div style={{ padding: "12px 16px", background: C.red + "15", border: `1px solid ${C.red}40`, borderRadius: 8, fontSize: 13, color: C.red }}>Error: {error}</div>}

          {/* Overview Tab with Real-time Graphs */}
          {activeTab === "overview" && data?.rows?.[0] && !loading && <div style={{ animation: "fadeIn 0.3s ease" }}>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
              <StatCard icon="⬡" label="Connections" value={data.rows[0].total_connections} />
              <StatCard icon="⚡" label="Active Queries" value={data.rows[0].active_queries} color={C.green} />
              <StatCard icon="⏳" label="Idle in Txn" value={data.rows[0].idle_in_txn} color={parseInt(data.rows[0].idle_in_txn) > 2 ? C.red : C.green} />
              <StatCard icon="🔒" label="Lock Waits" value={data.rows[0].lock_waits} color={parseInt(data.rows[0].lock_waits) > 0 ? C.yellow : C.green} />
              <StatCard icon="💾" label="Cache Hit %" value={`${data.rows[0].cache_hit_pct}%`} color={parseFloat(data.rows[0].cache_hit_pct) >= 99 ? C.green : C.yellow} />
              <StatCard icon="📦" label="DB Size" value={data.rows[0].db_size} />
              <StatCard icon="⇌" label="Repl Clients" value={data.rows[0].replication_clients} />
              <StatCard icon="🎰" label="Inactive Slots" value={data.rows[0].inactive_slots} color={parseInt(data.rows[0].inactive_slots) > 0 ? C.red : C.green} />
            </div>
            {/* Real-time Graphs */}
            {metricsData?.history && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12, marginBottom: 16 }}>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px" }}>
                <MiniChart data={metricsData.history} dataKey="connections" color={C.accent} label="Connections" />
              </div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px" }}>
                <MiniChart data={metricsData.history} dataKey="tps" color={C.green} label="Transactions/sec" />
              </div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px" }}>
                <MiniChart data={metricsData.history} dataKey="cache_hit" color={C.cyan} label="Cache Hit %" />
              </div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px" }}>
                <MiniChart data={metricsData.history} dataKey="active" color={C.yellow} label="Active Queries" />
              </div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px" }}>
                <MiniChart data={metricsData.history} dataKey="idle_txn" color={C.red} label="Idle in Transaction" />
              </div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "14px 16px" }}>
                <MiniChart data={metricsData.history} dataKey="locks" color={C.purple} label="Lock Waits" />
              </div>
            </div>}
            <div style={{ fontSize: 11, color: C.muted }}>{metricsData?.history ? `${metricsData.history.length} data points • ` : ""}Query took {data.duration}ms • {new Date().toLocaleTimeString()}{autoRefresh ? " • Auto-refreshing every 10s" : " • Enable Auto to see live graphs"}</div>
          </div>}

          {/* Replication Dashboard */}
          {activeTab === "replication" && data && !loading && <div style={{ animation: "fadeIn 0.3s ease" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div><h3 style={{ fontSize: 16, fontWeight: 700, color: C.heading, margin: 0 }}>⇌ Replication Dashboard</h3>
                <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{data.role === "standby" ? "Standby / Replica" : "Primary"} — Health: {data.health?.grade} ({data.health?.pct}%)</div></div>
              <button onClick={() => fetchData("replication")} style={{ padding: "6px 14px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer" }}>↻ Refresh</button>
            </div>

            {/* Health Grade */}
            {data.health && <div style={{ display: "flex", gap: 16, alignItems: "center", marginBottom: 16, padding: 16, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10 }}>
              <div style={{ width: 70, height: 70, borderRadius: "50%", border: `4px solid ${data.health.pct >= 90 ? C.green : data.health.pct >= 70 ? C.yellow : C.red}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                <div style={{ fontSize: 24, fontWeight: 800, color: data.health.pct >= 90 ? C.green : data.health.pct >= 70 ? C.yellow : C.red, lineHeight: 1 }}>{data.health.grade}</div>
                <div style={{ fontSize: 10, color: C.muted }}>{data.health.pct}%</div>
              </div>
              <div style={{ flex: 1 }}>
                {data.health.checks.map((c, i) => <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", borderBottom: i < data.health.checks.length - 1 ? `1px solid ${C.border}` : "none" }}>
                  <span style={{ fontSize: 14, width: 20 }}>{c.status === "good" ? "✅" : c.status === "warning" ? "⚠️" : "🔴"}</span>
                  <span style={{ fontWeight: 600, fontSize: 12, color: C.heading, minWidth: 140 }}>{c.name}</span>
                  <span style={{ fontSize: 11, color: C.muted, flex: 1 }}>{c.detail}</span>
                  <Badge color={c.status === "good" ? C.green : c.status === "warning" ? C.yellow : C.red}>{c.score}/{c.max}</Badge>
                </div>)}
              </div>
            </div>}

            {/* WAL Info Cards */}
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
              <StatCard icon={data.isStandby ? "📥" : "📤"} label="Role" value={data.isStandby ? "STANDBY" : "PRIMARY"} color={C.accent} />
              <StatCard icon="📀" label="WAL Level" value={data.wal?.wal_level || "?"} color={data.wal?.wal_level === "logical" ? C.green : C.yellow} />
              {!data.isStandby && <><StatCard icon="📍" label="Current LSN" value={data.wal?.current_lsn || "?"} />
                <StatCard icon="📂" label="WAL Files" value={`${data.wal?.wal_file_count || 0}`} />
                <StatCard icon="💾" label="WAL Size" value={data.wal?.total_wal_size || "?"} /></>}
              {data.isStandby && <><StatCard icon="📍" label="Receive LSN" value={data.wal?.receive_lsn || "?"} />
                <StatCard icon="🔄" label="Replay LSN" value={data.wal?.replay_lsn || "?"} />
                <StatCard icon="⏱" label="Replay Delay" value={`${data.wal?.replay_delay_sec || 0}s`} color={data.wal?.replay_delay_sec > 10 ? C.red : C.green} />
                <StatCard icon="📊" label="Replay Lag" value={data.wal?.replay_lag || "0"} /></>}
            </div>

            {/* WAL Receiver (Standby) */}
            {data.walReceiver?.length > 0 && <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.heading, marginBottom: 8 }}>📥 WAL Receiver — Connection to Primary</div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                <DataTable rows={data.walReceiver} fields={[{name:"sender_host"},{name:"sender_port"},{name:"status"},{name:"slot_name"},{name:"received_lsn"},{name:"last_msg_age_sec"}]} />
              </div>
            </div>}

            {/* Streaming Connections (Primary) */}
            {data.streaming?.length > 0 && <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.heading, marginBottom: 8 }}>📡 Streaming Replication — Connected Standbys ({data.streaming.length})</div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                <DataTable rows={data.streaming} fields={[{name:"client_addr"},{name:"application_name"},{name:"state"},{name:"sync_state"},{name:"replay_lag_bytes"},{name:"replay_lag_sec"},{name:"write_lag_sec"},{name:"flush_lag_sec"}]} />
              </div>
            </div>}

            {/* Replication Slots */}
            {data.slots?.length > 0 && <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.heading, marginBottom: 8 }}>🎰 Replication Slots ({data.slots.length})</div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                <DataTable rows={data.slots} fields={[{name:"slot_name"},{name:"slot_type"},{name:"active"},{name:"retained_wal"},{name:"wal_status"},{name:"status_display"}]} />
              </div>
            </div>}

            {/* Publications */}
            {data.publications?.length > 0 && <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.heading, marginBottom: 8 }}>📰 Publications ({data.publications.length})</div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                <DataTable rows={data.publications} fields={[{name:"pubname"},{name:"table_count"},{name:"puballtables"},{name:"pubinsert"},{name:"pubupdate"},{name:"pubdelete"},{name:"pubtruncate"}]} />
              </div>
              {data.pubTables?.length > 0 && <details style={{ marginTop: 6 }}><summary style={{ fontSize: 11, color: C.muted, cursor: "pointer" }}>Published tables ({data.pubTables.length})</summary>
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden", marginTop: 4 }}>
                  <DataTable rows={data.pubTables} fields={[{name:"pubname"},{name:"schemaname"},{name:"tablename"}]} />
                </div></details>}
            </div>}

            {/* Subscriptions */}
            {data.subscriptions?.length > 0 && <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.heading, marginBottom: 8 }}>📥 Subscriptions ({data.subscriptions.length})</div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                <DataTable rows={data.subscriptions} fields={[{name:"subname"},{name:"subenabled"},{name:"subslotname"},{name:"subpublications"}]} />
              </div>
              {data.subStats?.length > 0 && <div style={{ marginTop: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 4 }}>Subscription Activity</div>
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                  <DataTable rows={data.subStats} fields={[{name:"subname"},{name:"received_lsn"},{name:"latest_end_lsn"},{name:"msg_age_sec"}]} />
                </div>
              </div>}
              {data.subWorkers?.filter(w => w.last_error_count > 0).length > 0 && <div style={{ marginTop: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: C.red, marginBottom: 4 }}>⚠️ Subscription Errors</div>
                <div style={{ background: C.card, border: `1px solid ${C.red}40`, borderRadius: 8, overflow: "hidden" }}>
                  <DataTable rows={data.subWorkers.filter(w => w.last_error_count > 0)} fields={[{name:"subname"},{name:"table_name"},{name:"last_error_count"},{name:"last_error_message"}]} />
                </div>
              </div>}
            </div>}

            {/* Conflicts */}
            {data.conflicts?.length > 0 && data.conflicts[0]?.confl_deadlock > 0 && <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.red, marginBottom: 8 }}>💥 Replication Conflicts</div>
              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, overflow: "hidden" }}>
                <DataTable rows={data.conflicts} fields={[{name:"datname"},{name:"confl_tablespace"},{name:"confl_lock"},{name:"confl_snapshot"},{name:"confl_bufferpin"},{name:"confl_deadlock"}]} />
              </div>
            </div>}

            {/* No replication data */}
            {!data.slots?.length && !data.streaming?.length && !data.walReceiver?.length && !data.publications?.length && !data.subscriptions?.length && <div style={{ padding: 30, textAlign: "center", color: C.muted }}>
              No active replication configured on this server. Set up streaming replication or logical replication to see data here.
            </div>}
          </div>}

          {/* Data Tabs */}
          {["connections", "databases", "tables", "indexes", "locks", "bloat", "slow_queries", "settings", "wal",
            "wait_events", "file_io", "object_browser", "functions", "extensions", "roles", "maintenance", "backup_status", "server_info", "tablespace"].includes(activeTab) && data && !loading && <div style={{ animation: "fadeIn 0.3s ease" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
              <div style={{ fontSize: 11, color: C.muted }}>{data.rows?.length || 0} rows • {data.duration}ms</div>
              <div style={{ display: "flex", gap: 6 }}>
                {/* Export CSV */}
                <button onClick={async () => {
                  const tab = activeTab;
                  const link = document.createElement("a");
                  link.href = `/api/servers/${selectedServer}/export`;
                  try {
                    const res = await fetch(`/api/servers/${selectedServer}/export`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sql: data.rows ? `SELECT * FROM (${""}) q` : "" }) });
                  } catch(e) {}
                  // Simple CSV from current data
                  if (data.rows?.length > 0) {
                    const cols = data.fields ? data.fields.map(f => f.name) : Object.keys(data.rows[0]);
                    const csv = [cols.join(","), ...data.rows.map(r => cols.map(c => { const v = r[c]; return v === null ? "" : String(v).includes(",") ? `"${String(v)}"` : String(v); }).join(","))].join("\n");
                    const blob = new Blob([csv], { type: "text/csv" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a"); a.href = url; a.download = `poura-dba-${activeTab}-${new Date().toISOString().slice(0,10)}.csv`; a.click();
                    URL.revokeObjectURL(url);
                  }
                }} style={{ padding: "4px 12px", borderRadius: 5, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 11, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>📥 Export CSV</button>
              </div>
            </div>

            {/* Kill button for connections tab */}
            {activeTab === "connections" && data.rows?.length > 0 && <div style={{ marginBottom: 12, padding: "8px 12px", background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, fontSize: 12, color: C.muted, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ color: C.heading, fontWeight: 600 }}>Actions:</span>
              <span>Click a PID to cancel/terminate →</span>
              {data.rows.filter(r => r.state === "active" || r.state === "idle in transaction").slice(0, 10).map(r => (
                <div key={r.pid} style={{ display: "inline-flex", gap: 4 }}>
                  <button onClick={async () => { if(confirm(`Cancel query on PID ${r.pid}?`)) { await api(`/servers/${selectedServer}/action/kill`, { method: "POST", body: JSON.stringify({ pid: r.pid }) }); fetchData(activeTab); }}}
                    style={{ padding: "2px 8px", borderRadius: 4, border: `1px solid ${C.yellow}44`, background: C.yellow + "15", color: C.yellow, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>
                    Cancel {r.pid}
                  </button>
                  <button onClick={async () => { if(confirm(`TERMINATE PID ${r.pid}? This will disconnect the client.`)) { await api(`/servers/${selectedServer}/action/kill`, { method: "POST", body: JSON.stringify({ pid: r.pid, terminate: true }) }); fetchData(activeTab); }}}
                    style={{ padding: "2px 8px", borderRadius: 4, border: `1px solid ${C.red}44`, background: C.red + "15", color: C.red, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>
                    Kill
                  </button>
                </div>
              ))}
            </div>}

            {/* Maintenance actions for maintenance/tables tab */}
            {(activeTab === "maintenance" || activeTab === "tables") && data.rows?.length > 0 && <div style={{ marginBottom: 12, padding: "10px 14px", background: C.card, border: `1px solid ${C.border}`, borderRadius: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Quick Maintenance Actions</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {data.rows.filter(r => r.table_name && (parseFloat(r.bloat_pct) > 10 || parseInt(r.dead_rows || r.n_dead_tup || 0) > 5000)).slice(0, 8).map(r => {
                  const tbl = r.table_name;
                  return <div key={tbl} style={{ display: "flex", gap: 4, alignItems: "center", padding: "4px 8px", background: C.panel, borderRadius: 6, border: `1px solid ${C.border}` }}>
                    <span style={{ fontSize: 11, color: C.text, fontFamily: "'Source Code Pro',monospace" }}>{tbl}</span>
                    <button onClick={async () => { const r = await api(`/servers/${selectedServer}/action/vacuum`, { method: "POST", body: JSON.stringify({ table: tbl, analyze: true }) }); alert(r.success ? `VACUUM ANALYZE done (${r.duration}ms)` : `Error: ${r.error}`); fetchData(activeTab); }}
                      style={{ padding: "1px 6px", borderRadius: 3, border: `1px solid ${C.green}44`, background: C.green + "15", color: C.green, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>VACUUM</button>
                    <button onClick={async () => { const r = await api(`/servers/${selectedServer}/action/analyze`, { method: "POST", body: JSON.stringify({ table: tbl }) }); alert(r.success ? `ANALYZE done (${r.duration}ms)` : `Error: ${r.error}`); fetchData(activeTab); }}
                      style={{ padding: "1px 6px", borderRadius: 3, border: `1px solid ${C.cyan}44`, background: C.cyan + "15", color: C.cyan, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>ANALYZE</button>
                    <button onClick={async () => { if(confirm(`REINDEX ${tbl}? This may lock the table.`)) { const r = await api(`/servers/${selectedServer}/action/reindex`, { method: "POST", body: JSON.stringify({ table: tbl }) }); alert(r.success ? `REINDEX done (${r.duration}ms)` : `Error: ${r.error}`); fetchData(activeTab); }}}
                      style={{ padding: "1px 6px", borderRadius: 3, border: `1px solid ${C.yellow}44`, background: C.yellow + "15", color: C.yellow, fontSize: 10, cursor: "pointer", fontFamily: "'Source Code Pro',monospace" }}>REINDEX</button>
                  </div>;
                })}
              </div>
            </div>}

            <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, overflow: "hidden" }}>
              <DataTable fields={data.fields} rows={data.rows} emptyMsg={activeTab === "locks" ? "✅ No lock waits detected" : activeTab === "slow_queries" ? "pg_stat_statements extension may not be enabled" : activeTab === "wait_events" ? "✅ No sessions waiting" : "No data"} />
            </div>
          </div>}

          {/* FDW Manager Tab */}
          {activeTab === "fdw" && selectedServer && <FDWManager serverId={selectedServer} />}

          {/* Performance Insights Tab */}
          {activeTab === "perf_insights" && selectedServer && <PerformanceInsights serverId={selectedServer} />}

          {/* Performance Profiler Tab */}
          {activeTab === "profiler" && selectedServer && <Profiler serverId={selectedServer} />}

          {/* Role Manager Tab */}
          {activeTab === "roles" && selectedServer && <RoleManager serverId={selectedServer} />}

          {/* CDC Pipeline Monitor Tab */}
          {activeTab === "cdc" && selectedServer && <CDCMonitor serverId={selectedServer} servers={servers} />}

          {/* Schema Compare Tab */}
          {activeTab === "schema_compare" && selectedServer && <SchemaCompare serverId={selectedServer} />}

          {/* Tuning Advisor Tab */}
          {activeTab === "tuning" && selectedServer && <TuningAdvisor serverId={selectedServer} />}

          {/* RCA Agent Tab */}
          {activeTab === "rca_agent" && selectedServer && <RCAAgent serverId={selectedServer} />}

          {/* Backup Manager Tab */}
          {activeTab === "backup_mgr" && selectedServer && <BackupMonitor serverId={selectedServer} />}

          {/* Health Report Tab */}
          {activeTab === "health" && selectedServer && <div style={{ animation: "fadeIn 0.3s ease" }}>
            <HealthReport serverId={selectedServer} />
          </div>}

          {/* AI Auto-Fix Tab */}
          {activeTab === "autofix" && selectedServer && <div style={{ animation: "fadeIn 0.3s ease" }}>
            {/* API Key Check */}
            {!aiKeyStatus.configured && <div style={{ padding: 24, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, textAlign: "center", marginBottom: 16 }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: C.heading, marginBottom: 8 }}>🔑 API Key Required</div>
              <div style={{ fontSize: 13, color: C.muted, marginBottom: 16 }}>Enter your Anthropic API key to enable AI features</div>
              <input id="akInput" type="password" placeholder="sk-ant-api03-..." style={{ width: 340, background: C.input, border: `1px solid ${C.border}`, borderRadius: 6, padding: "10px 14px", color: C.text, fontSize: 13, fontFamily: "'Source Code Pro',monospace", outline: "none", marginRight: 8 }} />
              <button onClick={async () => { const k = document.getElementById("akInput").value; const r = await api("/ai/key", { method: "POST", body: JSON.stringify({ key: k }) }); if (r.ok) { setAiKeyStatus({ configured: true }); loadAutoFix(); } }} style={{ padding: "10px 20px", borderRadius: 6, border: "none", background: C.accent, color: C.white, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Save Key</button>
            </div>}

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div><h3 style={{ fontSize: 18, fontWeight: 700, color: C.heading, margin: 0, fontFamily: "'Montserrat',sans-serif" }}>🤖 AI Auto-Fix Engine</h3>
                <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>Scans your server for issues and offers one-click fixes</div></div>
              <button onClick={loadAutoFix} disabled={autoFixLoading} style={{ padding: "8px 18px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.accent, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                {autoFixLoading ? <><Spinner /> Scanning...</> : "🔍 Scan for Issues"}
              </button>
            </div>

            {autoFixIssues?.issues && <div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
                <StatCard icon="🔴" label="Critical" value={autoFixIssues.issues.filter(i => i.severity === "critical").length} color={C.red} />
                <StatCard icon="⚠️" label="Warning" value={autoFixIssues.issues.filter(i => i.severity === "warning").length} color={C.yellow} />
                <StatCard icon="ℹ️" label="Info" value={autoFixIssues.issues.filter(i => i.severity === "info").length} color={C.cyan} />
              </div>

              {autoFixIssues.issues.length === 0 && <div style={{ padding: 30, textAlign: "center", background: C.green + "10", borderRadius: 10, border: `1px solid ${C.green}30` }}>
                <div style={{ fontSize: 20, marginBottom: 6 }}>✅</div>
                <div style={{ fontSize: 15, fontWeight: 600, color: C.green }}>All Clear!</div>
                <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>No issues detected on this server</div>
              </div>}

              {autoFixIssues.issues.map(issue => (
                <div key={issue.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", marginBottom: 6, borderRadius: 8, background: C.card, border: `1px solid ${C.border}`, borderLeft: `3px solid ${issue.severity === "critical" ? C.red : issue.severity === "warning" ? C.yellow : C.cyan}` }}>
                  <span style={{ fontSize: 18 }}>{issue.severity === "critical" ? "🔴" : issue.severity === "warning" ? "⚠️" : "ℹ️"}</span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: C.heading }}>{issue.title}</div>
                    {issue.detail && <div style={{ fontSize: 11, color: C.muted, marginTop: 2, fontFamily: "'Source Code Pro',monospace" }}>{issue.detail}</div>}
                  </div>
                  {issue.fix && <button onClick={() => { if(issue.fix.action === "tab") { setActiveTab(issue.fix.tab); } else if(confirm(`Execute: ${issue.fix.label}?`)) { executeFix(issue); }}}
                    disabled={fixingIds.has(issue.id)}
                    style={{ padding: "6px 14px", borderRadius: 6, border: `1px solid ${C.green}44`, background: C.green + "15", color: fixingIds.has(issue.id) ? C.muted : C.green, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'Source Code Pro',monospace", whiteSpace: "nowrap" }}>
                    {fixingIds.has(issue.id) ? <Spinner /> : issue.fix.label}
                  </button>}
                </div>
              ))}
            </div>}

            {/* AI Tools Section */}
            <div style={{ marginTop: 28, borderTop: `1px solid ${C.border}`, paddingTop: 20 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.heading, marginBottom: 12 }}>🧠 AI-Powered DBA Tools</div>
              <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                {[["optimize", "⚡ Query Optimizer"], ["generate", "📝 SQL Generator"], ["playbook", "📋 Incident Playbook"], ["migration", "🔄 Migration Helper"]].map(([m, l]) => (
                  <button key={m} onClick={() => { setAiMode(m); setAiResult(null); setAiPrompt(""); }}
                    style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${aiMode === m ? C.accent : C.border}`, background: aiMode === m ? C.accent + "15" : C.card, color: aiMode === m ? C.accent : C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                {[["runbook", "📖 Generate Runbook"], ["architecture", "🏗 Architecture Doc"], ["disaster_recovery", "🆘 DR Plan"]].map(([m, l]) => (
                  <button key={m} onClick={() => { setAiMode(m); runAiTool(m, ""); }}
                    style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${C.border}`, background: C.card, color: C.muted, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
                ))}
              </div>

              {["optimize", "generate", "playbook", "migration"].includes(aiMode) && <div>
                <textarea value={aiPrompt} onChange={e => setAiPrompt(e.target.value)} rows={4}
                  placeholder={aiMode === "optimize" ? "Paste your SQL query to optimize..." : aiMode === "generate" ? "Describe the SQL you need in plain English..." : aiMode === "playbook" ? "Describe the incident (e.g., 'replication lag increasing')..." : "Describe the migration (e.g., 'add phone column to users table')..."}
                  style={{ width: "100%", background: C.input, border: `1px solid ${C.border}`, borderRadius: 8, padding: 14, color: C.text, fontSize: 13, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.6, resize: "vertical", outline: "none", boxSizing: "border-box", marginBottom: 10 }} />
                <button onClick={() => runAiTool(aiMode, aiPrompt)} disabled={!aiPrompt.trim() || aiLoading}
                  style={{ padding: "9px 22px", borderRadius: 6, border: "none", background: aiPrompt.trim() && !aiLoading ? C.accent : C.border, color: aiPrompt.trim() && !aiLoading ? C.white : C.muted, fontSize: 13, fontWeight: 600, cursor: aiPrompt.trim() ? "pointer" : "default", fontFamily: "inherit" }}>
                  {aiLoading ? <><Spinner /> Processing...</> : "🚀 Run"}
                </button>
              </div>}

              {aiLoading && !aiResult && <div style={{ padding: 30, textAlign: "center" }}><Spinner /> <span style={{ marginLeft: 8, color: C.muted }}>AI is analyzing your server...</span></div>}
              {aiResult && <div style={{ marginTop: 16, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 20 }}>
                <div style={{ fontSize: 13, color: C.text, lineHeight: 1.8, fontFamily: "'Source Code Pro',monospace", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{aiResult}</div>
              </div>}
            </div>
          </div>}

          {/* AI Chat Tab */}
          {activeTab === "ai_chat" && selectedServer && <div style={{ animation: "fadeIn 0.3s ease", display: "flex", flexDirection: "column", height: "calc(100vh - 160px)" }}>
            {!aiKeyStatus.configured && <div style={{ padding: 20, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, textAlign: "center" }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: C.heading, marginBottom: 8 }}>🔑 Set up your API key in the AI Auto-Fix tab first</div>
            </div>}

            {/* Chat Messages */}
            <div style={{ flex: 1, overflowY: "auto", padding: "4px 0", marginBottom: 12 }}>
              {aiChat.length === 0 && <div style={{ textAlign: "center", padding: 40 }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>💬</div>
                <div style={{ fontSize: 16, fontWeight: 600, color: C.heading, marginBottom: 6 }}>Chat with DBA Coworker</div>
                <div style={{ fontSize: 13, color: C.muted, maxWidth: 400, margin: "0 auto", lineHeight: 1.5 }}>Ask anything about your live server — I have full context of your connections, bloat, replication, settings, and more.</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 20 }}>
                  {["Why is my cache hit ratio low?", "Which tables need VACUUM?", "Are my config settings optimal for 64GB RAM?", "Generate a replication health check script", "What indexes should I add?"].map((q, i) => (
                    <button key={i} onClick={() => setAiInput(q)} style={{ padding: "6px 14px", borderRadius: 20, border: `1px solid ${C.border}`, background: C.card, color: C.muted, fontSize: 11, cursor: "pointer", fontFamily: "inherit" }}>{q}</button>
                  ))}
                </div>
              </div>}
              {aiChat.map((msg, i) => (
                <div key={i} style={{ display: "flex", gap: 10, marginBottom: 14, flexDirection: msg.role === "user" ? "row-reverse" : "row" }}>
                  <div style={{ width: 30, height: 30, borderRadius: 8, background: msg.role === "user" ? `linear-gradient(135deg,${C.accent},#60a5fa)` : `linear-gradient(135deg,${C.green},#34d399)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: C.white, flexShrink: 0, fontFamily: "'Montserrat',sans-serif" }}>
                    {msg.role === "user" ? "V" : "PG"}
                  </div>
                  <div style={{ flex: 1, maxWidth: "80%", background: msg.role === "user" ? C.accent + "15" : C.card, border: `1px solid ${msg.role === "user" ? C.accent + "33" : C.border}`, borderRadius: 10, padding: "12px 16px", fontSize: 13, lineHeight: 1.7, color: C.text, fontFamily: "'Source Code Pro',monospace", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                    {msg.content}
                  </div>
                </div>
              ))}
              {aiLoading && <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
                <div style={{ width: 30, height: 30, borderRadius: 8, background: `linear-gradient(135deg,${C.green},#34d399)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color: C.white, fontFamily: "'Montserrat',sans-serif" }}>PG</div>
                <div style={{ padding: "12px 16px" }}><Spinner /> <span style={{ marginLeft: 6, fontSize: 12, color: C.muted }}>Analyzing your server...</span></div>
              </div>}
            </div>

            {/* Chat Input */}
            <div style={{ display: "flex", gap: 10 }}>
              <textarea value={aiInput} onChange={e => setAiInput(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendAiChat(); } }}
                placeholder="Ask about your server... (Enter to send)"
                rows={2} style={{ flex: 1, background: C.input, border: `1px solid ${C.border}`, borderRadius: 10, padding: "10px 14px", color: C.text, fontSize: 13, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.5, resize: "none", outline: "none", boxSizing: "border-box" }} />
              <button onClick={sendAiChat} disabled={!aiInput.trim() || aiLoading}
                style={{ width: 44, height: 44, borderRadius: 10, border: "none", background: aiInput.trim() && !aiLoading ? C.accent : C.border, color: aiInput.trim() ? C.white : C.muted, fontSize: 18, cursor: aiInput.trim() ? "pointer" : "default", flexShrink: 0 }}>↑</button>
            </div>
          </div>}

          {/* SQL IDE — Full Development Environment */}
          {activeTab === "sql" && <div style={{ animation: "fadeIn 0.3s ease" }}>
            <SqlIDE serverId={selectedServer} />
          </div>}
        </>}
      </div>
    </div>

    {/* Modals */}
    {(showAddServer || editServer) && <ServerModal server={editServer} onSave={handleSaveServer} onCancel={() => { setShowAddServer(false); setEditServer(false); }} onDelete={(id) => { handleDeleteServer(id); setEditServer(false); }} />}
  </div>;
}

// ─── Fleet Overview ───
function FleetView({ data, loading, onRefresh, onSelect, onAddServer }) {
  if (loading && !data) return <div style={{ padding: 40, textAlign: "center" }}><Spinner /> <span style={{ marginLeft: 8, color: C.muted }}>Scanning fleet...</span></div>;

  // Empty state — no servers registered
  if (!data || data.length === 0) return <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "60vh", animation: "fadeIn 0.4s ease" }}>
    <div style={{ textAlign: "center", maxWidth: 460 }}>
      <div style={{ width: 72, height: 72, borderRadius: 16, background: `linear-gradient(135deg,${C.accent},#60a5fa)`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 800, color: C.white, fontFamily: "'Montserrat',sans-serif", margin: "0 auto 20px" }}>PG</div>
      <h2 style={{ fontSize: 22, fontWeight: 700, color: C.heading, margin: "0 0 8px", fontFamily: "'Montserrat',sans-serif" }}>Welcome to DBA Coworker</h2>
      <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.6, margin: "0 0 28px" }}>Register your first PostgreSQL server to start monitoring.<br />Just like pgAdmin — enter your host, port, and credentials.</p>
      <button onClick={onAddServer} style={{ padding: "12px 28px", borderRadius: 8, border: "none", background: C.accent, color: C.white, fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", transition: "all 0.2s" }}>
        + Register Server
      </button>
      <div style={{ marginTop: 24, padding: 16, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, textAlign: "left" }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: C.heading, marginBottom: 8 }}>Quick tip — create a read-only monitoring user:</div>
        <pre style={{ fontSize: 11, color: C.cyan, fontFamily: "'Source Code Pro',monospace", lineHeight: 1.6, margin: 0 }}>CREATE ROLE poura_monitor LOGIN PASSWORD 'your_pass';{"\n"}GRANT pg_monitor TO poura_monitor;</pre>
      </div>
    </div>
  </div>;

  const online = data?.filter(s => s.status === "online") || [];
  const offline = data?.filter(s => s.status === "offline") || [];
  const groups = {};
  data?.forEach(s => { if (!groups[s.group]) groups[s.group] = []; groups[s.group].push(s); });

  return <div style={{ animation: "fadeIn 0.3s ease" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: C.heading, margin: 0, fontFamily: "'Montserrat',sans-serif" }}>Fleet Status</h2>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{data?.length || 0} servers configured</div>
      </div>
      <button onClick={onRefresh} style={{ padding: "6px 16px", borderRadius: 6, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
        {loading ? <Spinner /> : "↻ Refresh Fleet"}
      </button>
    </div>

    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 24 }}>
      <StatCard icon="🟢" label="Online" value={online.length} color={C.green} />
      <StatCard icon="🔴" label="Offline" value={offline.length} color={offline.length > 0 ? C.red : C.green} />
      <StatCard icon="📊" label="Total Connections" value={online.reduce((a, s) => a + (s.connections || 0), 0)} />
      <StatCard icon="⏱" label="Avg Latency" value={online.length > 0 ? `${Math.round(online.reduce((a, s) => a + (s.latency || 0), 0) / online.length)}ms` : "-"} />
    </div>

    {Object.entries(groups).map(([group, srvs]) => (
      <div key={group} style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: C.muted, textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
          <div style={{ width: 10, height: 2, background: srvs[0]?.color || C.accent, borderRadius: 1 }} />{group}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 10 }}>
          {srvs.map(s => (
            <div key={s.id} onClick={() => onSelect(s.id)} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "16px 18px", cursor: "pointer", transition: "all 0.2s", borderLeft: `3px solid ${s.color || C.accent}` }}
              onMouseEnter={e => e.currentTarget.style.borderColor = C.borderHi} onMouseLeave={e => e.currentTarget.style.borderColor = C.border}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: C.heading }}>{s.name}</div>
                <Badge color={s.status === "online" ? C.green : C.red}>{s.status}</Badge>
              </div>
              {s.status === "online" ? <div style={{ display: "flex", gap: 16, fontSize: 11, color: C.muted, fontFamily: "'Source Code Pro',monospace" }}>
                <span>PG {s.version}</span>
                <span>{s.connections} conns</span>
                <span>{s.latency}ms</span>
              </div> : <div style={{ fontSize: 11, color: C.red, fontFamily: "'Source Code Pro',monospace" }}>{s.error?.substring(0, 60)}</div>}
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>;
}
