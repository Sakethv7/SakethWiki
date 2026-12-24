import { useState, useEffect, useRef } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";

const API = `http://${window.location.hostname}:8001`;

// ── marked config ─────────────────────────────────────────────────────────────
marked.setOptions({ breaks: false, gfm: true });

// ── Mermaid ───────────────────────────────────────────────────────────────────

function sanitizeMermaid(chart) {
  // Flatten newlines inside flowchart node labels [...]
  let out = chart.replace(/\[([^\]]*)\]/g, (_, inner) => `[${inner.replace(/\\n|\n/g, " ")}]`);
  // Flatten newlines inside sequence diagram note text (note over X: ...)
  out = out.replace(/(note\s+(?:over|left of|right of)\s+[^:]+:\s*)([^\n]+(?:\n(?!(?:note|end|loop|alt|else|opt|par|and|rect|activate|deactivate|\w+--?>>|\w+->))[^\n]+)*)/gi,
    (_, prefix, body) => prefix + body.replace(/\n/g, " "));
  return out;
}

let _mermaidReady = false;
let _mermaidLib = null;
async function ensureMermaid() {
  if (!_mermaidLib) {
    _mermaidLib = (await import("mermaid")).default;
  }
  if (!_mermaidReady) {
    _mermaidLib.initialize({
      startOnLoad: false,
      securityLevel: "antiscript",
      theme: "base",
      themeVariables: {
        background: "#fafaf9",
        primaryColor: "#f5f0eb",
        primaryTextColor: "#1a1a1a",
        primaryBorderColor: "transparent",
        lineColor: "#999999",
        secondaryColor: "#f5f0eb",
        tertiaryColor: "#f0ede8",
        edgeLabelBackground: "#ece8e3",
        clusterBkg: "#f0ede8",
        clusterBorder: "#d6cfc8",
        titleColor: "#1a1a1a",
        fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif",
        fontSize: "14px",
      },
    });
    _mermaidReady = true;
  }
  return _mermaidLib;
}

async function validateMermaidRender(chart) {
  if (!chart) return;
  const mermaid = await ensureMermaid();
  const tmp = document.createElement("div");
  tmp.style.position = "absolute"; tmp.style.visibility = "hidden";
  document.body.appendChild(tmp);
  try {
    await mermaid.render(`diagram-validation-${Math.random().toString(36).slice(2)}`, sanitizeMermaid(chart), tmp);
  } finally {
    try { document.body.removeChild(tmp); } catch {}
  }
}

// Wide diagrams are never shrunk below this share of their natural size. They scroll instead.
const DIAGRAM_MIN_SCALE = 0.75;

function svgNaturalWidth(svg) {
  const m = svg.match(/viewBox="[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+[\d.]+"/);
  return m ? parseFloat(m[1]) : 0;
}

function DiagramModal({ svg, natural, onClose }) {
  const [zoom, setZoom] = useState(1);
  const fit = () => setZoom(Math.max(0.2, Math.min(3, (window.innerWidth - 96) / natural)));
  useEffect(() => {
    function onKey(e) { if (e.key === "Escape") onClose(); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const btn = "px-2.5 py-1 border border-stone-300 rounded-lg text-xs text-stone-700 hover:bg-stone-100";
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-label="Diagram" className="bg-white rounded-2xl shadow-xl w-full max-w-[95vw] max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-stone-100">
          <button className={btn} onClick={() => setZoom(z => Math.max(0.2, +(z - 0.25).toFixed(2)))} aria-label="Zoom out">−</button>
          <span className="text-xs text-stone-500 w-12 text-center">{Math.round(zoom * 100)}%</span>
          <button className={btn} onClick={() => setZoom(z => Math.min(3, +(z + 0.25).toFixed(2)))} aria-label="Zoom in">+</button>
          <button className={btn} onClick={() => setZoom(1)}>100%</button>
          <button className={btn} onClick={fit}>Fit width</button>
          <span className="flex-1" />
          <button onClick={onClose} aria-label="Close" className="text-stone-400 hover:text-stone-700 text-xl leading-none">×</button>
        </div>
        <div className="overflow-auto p-4">
          <div style={{ width: natural * zoom }} className="[&_svg]:w-full [&_svg]:h-auto [&_svg]:!max-w-none" dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
      </div>
    </div>
  );
}

function MermaidDiagram({ chart }) {
  const uid = useRef(`md-${Math.random().toString(36).slice(2)}`);
  const boxRef = useRef(null);
  const [svg, setSvg] = useState("");
  const [rawFallback, setRawFallback] = useState(false);
  const [boxW, setBoxW] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!chart) return;
    setSvg(""); setRawFallback(false);
    const clean = sanitizeMermaid(chart);
    const tmp = document.createElement("div");
    tmp.style.position = "absolute"; tmp.style.visibility = "hidden";
    document.body.appendChild(tmp);
    ensureMermaid()
      .then((mermaid) => mermaid.render(uid.current, clean, tmp))
      .then(({ svg: s }) => setSvg(s))
      .catch(() => setRawFallback(true))
      .finally(() => { try { document.body.removeChild(tmp); } catch {} });
  }, [chart]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, [svg]);

  if (!chart) return null;
  if (rawFallback) return (
    <pre className="text-xs text-stone-500 bg-stone-50 border border-stone-200 rounded-xl p-3 overflow-x-auto whitespace-pre-wrap">{chart}</pre>
  );
  if (!svg) return <div className="text-xs text-stone-400 py-2">Rendering diagram…</div>;

  const natural = svgNaturalWidth(svg);
  const inner = Math.max(boxW - 32, 0);                       // box padding
  const shown = natural && inner ? Math.max(Math.min(natural, inner), natural * DIAGRAM_MIN_SCALE) : 0;
  const wide = natural && inner && natural > inner;
  return (
    <div className="relative">
      <div ref={boxRef} className="w-full overflow-x-auto rounded-xl bg-stone-50 border border-stone-100 p-4">
        <div style={shown ? { width: shown } : undefined} className="[&_svg]:w-full [&_svg]:h-auto [&_svg]:!max-w-none"
          dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      {wide && (
        <button onClick={() => setExpanded(true)} aria-label="Expand diagram"
          className="absolute top-2 right-2 px-2 py-1 bg-white/90 border border-stone-200 rounded-lg text-[11px] text-stone-600 hover:bg-white shadow-sm">
          Expand
        </button>
      )}
      {expanded && <DiagramModal svg={svg} natural={natural} onClose={() => setExpanded(false)} />}
    </div>
  );
}

// ── helpers ───────────────────────────────────────────────────────────────────

async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      headers: { "Content-Type": "application/json" },
      ...opts,
    });
  } catch (e) {
    if (e?.message?.includes("Failed to fetch")) {
      throw new Error(`Backend offline at ${API}. Start backend on port 8001.`);
    }
    throw e;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    const detail = err.detail;
    const message = typeof detail === "string" ? detail
      : detail?.message ? detail.message
      : detail ? JSON.stringify(detail)
      : res.statusText;
    const failure = new Error(message);
    failure.status = res.status;
    failure.detail = detail;
    throw failure;
  }
  if (res.status === 204) return null;
  return res.json();
}

// Semantic color groups — all Tailwind classes present in source so JIT keeps them
const GROUP_COLORS = {
  // AI / ML
  models:     "bg-indigo-50 text-indigo-600 ring-indigo-200",
  training:   "bg-orange-50 text-orange-600 ring-orange-200",
  attention:  "bg-rose-50 text-rose-600 ring-rose-200",
  inference:  "bg-cyan-50 text-cyan-600 ring-cyan-200",
  memory:     "bg-amber-50 text-amber-600 ring-amber-200",
  data:       "bg-sky-50 text-sky-600 ring-sky-200",
  agents:     "bg-violet-50 text-violet-600 ring-violet-200",
  ops:        "bg-emerald-50 text-emerald-600 ring-emerald-200",
  meta:       "bg-stone-100 text-stone-500 ring-stone-200",
  // DSA
  dsa:        "bg-blue-50 text-blue-600 ring-blue-200",
  // System Design
  sysdesign:  "bg-teal-50 text-teal-600 ring-teal-200",
  // Humanities
  humanities: "bg-purple-50 text-purple-600 ring-purple-200",
  // Science
  science:    "bg-lime-50 text-lime-700 ring-lime-200",
  // Finance
  finance:    "bg-green-50 text-green-700 ring-green-200",
};
const DEFAULT_TAG_COLOR = "bg-stone-100 text-stone-500 ring-stone-200";

// Context — App owns tagGroups state; all children read from here
import { createContext, useContext } from "react";
const TagGroupsContext = createContext({});

async function fetchTagGroups() {
  try {
    return await fetch(`${API}/tag-colors`).then(r => r.json());
  } catch (_) {
    return {};
  }
}

function TagPill({ tag }) {
  const tagGroups = useContext(TagGroupsContext);
  const cls = GROUP_COLORS[tagGroups[tag]] || DEFAULT_TAG_COLOR;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ring-1 ${cls}`}>
      {tag}
    </span>
  );
}

// Keep in sync with backend VALID_TAGS in main.py
const VALID_TAGS = [
  // AI / ML
  "RAG", "Agents", "Serving", "MLOps", "LLM", "Inference",
  "VectorDB", "Attention", "KVCache", "Quantization",
  "FineTuning", "Embeddings", "Agentic",
  // DSA
  "Graphs", "Trees", "DynamicProgramming", "Heaps", "BinarySearch",
  "Sorting", "Arrays", "LinkedLists", "HashMaps", "Recursion",
  // System Design
  "Databases", "Caching", "LoadBalancing", "APIs", "Queues",
  "Microservices", "Networking", "Distributed",
  // Tech / Engineering
  "Engineering", "Systems", "DevTools", "Product", "Security",
  // Humanities
  "History", "Geopolitics", "Politics", "Geography", "Philosophy",
  "Culture", "IR",
  // Science
  "Physics", "Math", "Chemistry", "Biology", "Statistics",
  // Finance / Business
  "Finance", "Investing", "Business", "Startups", "Economics",
  // Meta
  "Productivity", "Learning", "Health", "Mental-models", "Career",
];

const CHAT_NOTE_TYPES = [
  { id: "nuance", label: "Nuance", tone: "amber" },
  { id: "correction", label: "Correction", tone: "red" },
  { id: "contradiction", label: "Contradiction", tone: "violet" },
  { id: "example", label: "Example", tone: "emerald" },
];

// ── INGEST TAB ────────────────────────────────────────────────────────────────

// ── Conflict review (capture-time comparison with the closest existing page) ──

const BAND_META = {
  duplicate: { label: "Already in wiki", chip: "bg-stone-100 text-stone-600 border-stone-200", bar: "bg-stone-50 border-stone-200 text-stone-700" },
  overlap:   { label: "Adds to a page", chip: "bg-sky-50 text-sky-700 border-sky-200", bar: "bg-sky-50 border-sky-200 text-sky-800" },
  conflict:  { label: "Conflicts with a page", chip: "bg-amber-50 text-amber-700 border-amber-200", bar: "bg-amber-50 border-amber-300 text-amber-900" },
  distinct:  { label: "New topic", chip: "bg-emerald-50 text-emerald-700 border-emerald-200", bar: "bg-emerald-50 border-emerald-200 text-emerald-800" },
  unknown:   { label: "Not compared", chip: "bg-stone-100 text-stone-500 border-stone-200", bar: "bg-stone-50 border-stone-200 text-stone-600" },
};
const VERDICT_META = {
  same:      { label: "same", cls: "bg-stone-100 text-stone-600 border-stone-200" },
  new:       { label: "new", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  changed:   { label: "changed", cls: "bg-amber-50 text-amber-700 border-amber-300" },
  conflicts: { label: "conflicts", cls: "bg-red-50 text-red-700 border-red-300" },
};
// Bands that need a human decision before the clip touches a page.
function needsReview(report) {
  return !!report && ["duplicate", "overlap", "conflict"].includes(report.band) && !!report.target_page;
}

// Word-overlap score at which a target page counts as a strong match. Below it the review
// screen warns and suggests nothing. Backend floor for any target is CANDIDATE_FLOOR (0.50).
const STRONG_MATCH = 0.6;
function isStrongMatch(report) {
  return (report?.match_score ?? 0) >= STRONG_MATCH;
}

// Riskiest claims first, so a reviewer sees what changes before what repeats.
const VERDICT_ORDER = { conflicts: 0, changed: 1, new: 2, same: 3 };
function sortClaims(claims) {
  return [...claims].sort((a, b) => (VERDICT_ORDER[a.verdict] ?? 4) - (VERDICT_ORDER[b.verdict] ?? 4));
}
function summaryLine(claims) {
  const n = claims.filter(c => c.verdict === "new").length;
  const hot = claims.filter(c => c.verdict === "changed" || c.verdict === "conflicts").length;
  const same = claims.filter(c => c.verdict === "same").length;
  const parts = [`${n} new claim${n === 1 ? "" : "s"}`, `${hot} change${hot === 1 ? "s" : ""} or conflict${hot === 1 ? "s" : ""} with the page`];
  if (same) parts.push(`${same} already on the page`);
  return parts.join(". ") + ".";
}

function BandBadge({ report }) {
  if (!report || !BAND_META[report.band] || report.band === "distinct") return null;
  const meta = BAND_META[report.band];
  return (
    <span title={report.reason} className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${meta.chip}`}>
      {meta.label}{report.target_page && report.band !== "unknown" ? ` · ${report.target_page}` : ""}
    </span>
  );
}

function ConflictBanner({ report, onReview }) {
  if (!report || report.band === "distinct") return null;
  const meta = BAND_META[report.band] || BAND_META.unknown;
  return (
    <div className={`rounded-xl border px-3 py-2.5 flex items-start gap-3 ${meta.bar}`}>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-semibold">{meta.label}</div>
        <div className="text-xs mt-0.5 opacity-90">{report.reason}</div>
      </div>
      {needsReview(report) && onReview && (
        <button onClick={onReview} className="shrink-0 px-3 py-1.5 bg-white border border-current rounded-lg text-xs font-semibold hover:bg-white/70">
          Review side-by-side
        </button>
      )}
    </div>
  );
}

// progress, onLater and autoRefresh are set only by ResolveWalkthrough.
function ConflictReviewModal({ item, extraBody, onClose, onResolved, progress, onLater, autoRefresh }) {
  const [report, setReport] = useState(item.conflict_report);
  const [busy, setBusy] = useState("");          // "" | action name | "refresh"
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [showPage, setShowPage] = useState(false);
  const [pageText, setPageText] = useState(null);
  const [preview, setPreview] = useState(null);  // merge preview: { old_body, merged_body, target_hash }
  const [mergeText, setMergeText] = useState("");
  const claims = report.claims || [];
  const counts = claims.reduce((acc, c) => ({ ...acc, [c.verdict]: (acc[c.verdict] || 0) + 1 }), {});
  const meta = BAND_META[report.band] || BAND_META.unknown;

  useEffect(() => {
    if (!showPage || pageText !== null) return;
    api(`/page/${report.target_page}`)
      .then(d => setPageText(d.content || ""))
      .catch(e => setPageText(`Could not load page: ${e.message}`));
  }, [showPage]);

  async function resolve(action) {
    setBusy(action); setError("");
    try {
      if (action === "skip") {
        await api(`/approve/${item.id}`, { method: "POST", body: JSON.stringify({ approved: false }) });
      } else {
        await api(`/approve/${item.id}`, { method: "POST", body: JSON.stringify({ ...extraBody, approved: true, resolution: action }) });
      }
      onResolved(action);
    } catch (e) {
      if (e.status === 409 && e.detail?.error === "report_stale") setStale(true);
      else setError(e.message || "Action failed");
      setBusy(""); setConfirmReplace(false);
    }
  }

  async function openMergePreview() {
    setBusy("merge"); setError("");
    try {
      const data = await api(`/queue/${item.id}/merge_preview`, { method: "POST" });
      setPreview(data); setMergeText(data.merged_body);
    } catch (e) { setError(e.detail?.reason || e.message || "Merge preview failed"); }
    setBusy("");
  }

  async function approveMerge() {
    setBusy("merge_approve"); setError("");
    try {
      await api(`/approve/${item.id}`, { method: "POST", body: JSON.stringify({ ...extraBody, approved: true, resolution: "merge", merged_body: mergeText, merge_target_hash: preview.target_hash }) });
      onResolved("merge");
    } catch (e) {
      if (e.status === 409 && e.detail?.error === "report_stale") { setStale(true); setPreview(null); }
      else setError(e.message || "Merge failed");
      setBusy("");
    }
  }

  async function refresh() {
    setBusy("refresh"); setError("");
    try {
      const data = await api(`/queue/${item.id}/compare`, { method: "POST" });
      setReport(data.conflict_report); setStale(false); setPageText(null);
    } catch (e) { setError(e.message || "Refresh failed"); }
    setBusy("");
  }

  // An earlier clip in the walkthrough may have changed this clip's page. Refresh without a click.
  useEffect(() => {
    if (stale && autoRefresh) refresh();
  }, [stale]);

  useEffect(() => {
    function onKey(e) {
      if (e.target.closest?.("input, textarea")) return;
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // A weak page match gets no dark "suggested" button: one click would write to a page that may be unrelated.
  const rec = isStrongMatch(report) ? report.recommended : null;
  const newPage = item.suggested_page || "a new page";
  const actions = [
    { id: "append", label: `Add to ${report.target_page}`, hint: "Adds a new section. Updates the page summary." },
    { id: "keep_both", label: `Create new page ${newPage}`, hint: "Saves the clip as a new page and links the two. A number is added to the name if it is taken." },
    { id: "merge", label: `Merge into ${report.target_page}`, hint: "The model rewrites the page so each fact appears once. You read the result before anything is written. The old page is archived first." },
    { id: "replace", label: `Replace ${report.target_page}`, hint: "Old page is archived first (meta/replaced)." },
    { id: "skip", label: "Skip clip", hint: "Rejects the clip. Nothing is written." },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-label="Review clip against existing page"
        className="bg-white rounded-2xl shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-5 pt-4 pb-3 border-b border-stone-100 flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {progress && <span className="text-[11px] font-semibold text-stone-500">Clip {progress.n} of {progress.total}</span>}
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${meta.chip}`}>{meta.label}</span>
              <span className="text-sm font-semibold text-stone-900 truncate">{item.title}</span>
            </div>
            <p className="text-xs text-stone-500 mt-1">{report.reason}</p>
            {claims.length > 0 && <p className="text-xs font-medium text-stone-800 mt-1">{summaryLine(claims)}</p>}
            {report.target_page && (
              <p className={`text-xs mt-1 ${isStrongMatch(report) ? "text-stone-400" : "text-amber-700"}`}>
                {isStrongMatch(report)
                  ? `Page match ${(report.match_score ?? 0).toFixed(2)}.`
                  : `Weak match (${(report.match_score ?? 0).toFixed(2)}). The page may not be about this clip. Check the target before you add.`}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5 mt-2">
              {Object.entries(counts).map(([v, n]) => (
                <span key={v} className={`text-[10px] px-1.5 py-0.5 rounded border ${VERDICT_META[v]?.cls || ""}`}>{n} {VERDICT_META[v]?.label || v}</span>
              ))}
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-stone-400 hover:text-stone-700 text-xl leading-none">×</button>
        </div>

        {preview && (
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2">
            <p className="text-xs text-stone-600">Merged text for <span className="font-mono">{report.target_page}</span>. Edit it if needed. Nothing is written until you approve. The old page is archived first.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">Page now</div>
                <pre className="text-[11px] leading-relaxed whitespace-pre-wrap bg-stone-50 border border-stone-200 rounded-xl p-3 h-80 overflow-y-auto text-stone-700">{preview.old_body}</pre>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wide text-stone-400 mb-1">After merge{(preview.notes || [])[0] ? ` · ${preview.notes[0]}` : ""}</div>
                <textarea aria-label="Merged page text" value={mergeText} onChange={e => setMergeText(e.target.value)}
                  className="w-full text-[11px] leading-relaxed font-mono bg-white border border-stone-300 rounded-xl p-3 h-80 resize-none" />
              </div>
            </div>
          </div>
        )}

        {!preview && <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {stale && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center gap-3">
              <span className="flex-1">The page changed after this was compared. Refresh so you decide on current text.</span>
              <button onClick={refresh} disabled={busy === "refresh"} className="px-3 py-1.5 bg-white border border-amber-400 rounded-lg font-semibold hover:bg-amber-100 disabled:opacity-50">
                {busy === "refresh" ? "Comparing…" : "Refresh comparison"}
              </button>
            </div>
          )}

          <div className="hidden md:grid grid-cols-[1fr_72px_1fr] gap-3 text-[10px] uppercase tracking-wide text-stone-400 px-1">
            <span>On the page · <span className="font-mono normal-case">{report.target_page}</span></span>
            <span className="text-center">Result</span>
            <span>New clip</span>
          </div>

          {claims.length === 0 ? (
            <p className="text-sm text-stone-600">
              {report.band === "duplicate"
                ? "Almost every term in this clip is already on the page, so it was not compared claim by claim."
                : "No claim-level detail for this comparison."}
            </p>
          ) : sortClaims(claims).map((c, i) => {
            const v = VERDICT_META[c.verdict] || VERDICT_META.new;
            const hot = c.verdict === "changed" || c.verdict === "conflicts";
            return (
              <div key={i} className={`grid grid-cols-1 md:grid-cols-[1fr_72px_1fr] gap-2 md:gap-3 rounded-xl border p-3 ${hot ? "border-amber-300 bg-amber-50/40" : "border-stone-200"}`}>
                <div className="text-xs text-stone-600 min-w-0">
                  {c.page_quote ? <q className="not-italic border-l-2 border-stone-300 pl-2 block">{c.page_quote}</q>
                    : <span className="text-stone-300">Not on the page</span>}
                </div>
                <div className="md:text-center">
                  <span className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border ${v.cls}`}>{v.label}</span>
                </div>
                <div className="text-xs text-stone-900 min-w-0">{c.claim}</div>
              </div>
            );
          })}

          <button onClick={() => setShowPage(v => !v)} className="text-xs text-orange-600 hover:underline">
            {showPage ? "Hide full page" : "Read full page"}
          </button>
          {showPage && (
            <pre className="text-[11px] leading-relaxed whitespace-pre-wrap bg-stone-50 border border-stone-200 rounded-xl p-3 max-h-64 overflow-y-auto text-stone-700">
              {pageText === null ? "Loading…" : pageText}
            </pre>
          )}
        </div>}

        <div className="px-5 py-3 border-t border-stone-100 space-y-2">
          {error && <p className="text-xs text-red-600">{error}</p>}
          {confirmReplace && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              This overwrites <span className="font-mono">{report.target_page}</span>. The old page is copied to <span className="font-mono">_wiki/meta/replaced/</span> first. Press Replace again to confirm.
            </p>
          )}
          {preview ? (
            <div className="flex flex-wrap gap-2 justify-end">
              <button onClick={() => setPreview(null)} disabled={!!busy}
                className="px-3.5 py-2 rounded-xl text-sm font-medium text-stone-500 hover:bg-stone-100 disabled:opacity-40 mr-auto">Cancel merge</button>
              <button onClick={approveMerge} disabled={!!busy || !mergeText.trim()}
                className="px-3.5 py-2 rounded-xl text-sm font-medium bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-40">
                {busy === "merge_approve" ? "Working…" : "Approve merge"}
              </button>
            </div>
          ) : (
          <div className="flex flex-wrap gap-2 justify-end">
            {onLater && (
              <button onClick={onLater} disabled={!!busy}
                title="Leaves the clip in the queue. Nothing is written."
                className="px-3.5 py-2 rounded-xl text-sm font-medium text-stone-500 hover:bg-stone-100 disabled:opacity-40 mr-auto">
                Decide later
              </button>
            )}
            {actions.map(a => {
              const isRec = a.id === rec || (report.band === "duplicate" && a.id === "skip");
              const isReplace = a.id === "replace";
              const base = "px-3.5 py-2 rounded-xl text-sm font-medium disabled:opacity-40 ";
              const tone = isRec ? "bg-stone-900 text-white hover:bg-stone-800"
                : a.id === "skip" ? "border border-red-200 text-red-600 hover:bg-red-50"
                : isReplace && confirmReplace ? "bg-amber-500 text-white hover:bg-amber-600"
                : "border border-stone-300 text-stone-800 hover:bg-stone-100";
              return (
                <button key={a.id} title={a.hint} disabled={!!busy || stale}
                  onClick={() => a.id === "merge" ? openMergePreview() : isReplace && !confirmReplace ? setConfirmReplace(true) : resolve(a.id)}
                  className={base + tone}>
                  {busy === a.id ? "Working…" : isReplace && confirmReplace ? "Confirm replace" : a.label}
                  {isRec && busy !== a.id && <span className="ml-1.5 text-[10px] opacity-70">suggested</span>}
                </button>
              );
            })}
          </div>
          )}
          <p className="text-[10px] text-stone-400 text-right">Nothing is written until you pick an action. Esc closes.</p>
        </div>
      </div>
    </div>
  );
}

// Steps through clips that need review, one per screen. Writes go through the
// same /approve route as the single-clip modal. See docs/bulk-resolve-walkthrough/.
function ResolveWalkthrough({ items, onFinished }) {
  // Same-page clips sit next to each other, so a stale report refreshes once per page.
  const [list] = useState(() => [...items].sort((a, b) => (a.conflict_report.target_page || "").localeCompare(b.conflict_report.target_page || "")));
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState({});   // id -> { status: "done" | "rejected" | "left", action }

  const count = (status) => Object.values(results).filter(r => r.status === status).length;
  const summary = { done: count("done"), rejected: count("rejected"), left: list.length - count("done") - count("rejected") };

  function advance(id, status, action) {
    setResults(prev => ({ ...prev, [id]: { status, action } }));
    setIndex(i => i + 1);
  }

  function outcome(item) {
    const r = results[item.id];
    const target = item.conflict_report.target_page;
    if (r?.status === "rejected") return "Rejected";
    if (r?.status === "done") {
      return { append: `Added to ${target}`, replace: `Replaced ${target}`, keep_both: `Created new page ${item.suggested_page || ""}`.trim(), merge: `Merged into ${target}` }[r.action] || "Saved";
    }
    return "Left in the queue";
  }

  if (index >= list.length) {
    return (
      <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
        <div role="dialog" aria-label="Resolve summary" className="bg-white rounded-2xl shadow-xl w-full max-w-md p-5 space-y-3">
          <div className="text-sm font-semibold text-stone-900">Resolve finished</div>
          <p className="text-sm text-stone-700">
            {summary.done} saved, {summary.rejected} rejected, {summary.left} left in the queue.
          </p>
          <ul aria-label="Result for each clip" className="max-h-64 overflow-y-auto divide-y divide-stone-100 border border-stone-200 rounded-xl">
            {list.map(item => (
              <li key={item.id} className="px-3 py-2 text-xs">
                <div className="font-medium text-stone-800 truncate">{item.title}</div>
                <div className={results[item.id]?.status === "done" ? "text-emerald-700" : "text-stone-500"}>{outcome(item)}</div>
              </li>
            ))}
          </ul>
          <div className="flex justify-end">
            <button onClick={() => onFinished(summary, results)} className="px-3.5 py-2 rounded-xl text-sm font-medium bg-stone-900 text-white hover:bg-stone-800">Done</button>
          </div>
        </div>
      </div>
    );
  }

  const item = list[index];
  return (
    <ConflictReviewModal
      key={item.id}
      item={item}
      progress={{ n: index + 1, total: list.length }}
      autoRefresh
      onLater={() => advance(item.id, "left")}
      onClose={() => onFinished(summary, results)}
      onResolved={(action) => advance(item.id, action === "skip" ? "rejected" : "done", action)}
    />
  );
}

function QueueSection({ onApproved, onExtractPreview }) {
  const [items, setItems] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [approvingId, setApprovingId] = useState(null);
  const [extractingId, setExtractingId] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [batchResult, setBatchResult] = useState(null);
  const [extractError, setExtractError] = useState(null); // { id, message }
  const [lastAction, setLastAction] = useState(null); // { type: 'saved'|'skipped', title, time }
  const [reviewItem, setReviewItem] = useState(null);     // item open in ConflictReviewModal
  const [walkItems, setWalkItems] = useState(null);       // frozen list for ResolveWalkthrough

  const readyIds = items.filter(item => !item.pending_extraction && !item.extraction_error).map(item => item.id);
  const allReadySelected = readyIds.length > 0 && readyIds.every(id => selectedIds.has(id));
  const reviewableItems = items.filter(item => !item.pending_extraction && !item.extraction_error && needsReview(item.conflict_report));
  const resolvableSelected = reviewableItems.filter(item => selectedIds.has(item.id));

  async function finishWalkthrough(summary) {
    setWalkItems(null);
    await loadQueue();
    if (summary.done > 0) onApproved?.();
    if (summary.done + summary.rejected > 0) {
      setLastAction({ type: summary.done > 0 ? "saved" : "skipped", title: `${summary.done} resolved, ${summary.rejected} rejected`, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
    }
  }

  async function loadQueue() {
    try {
      const data = await api("/queue");
      const queued = data.items || [];
      setItems(queued);
      const currentIds = new Set(queued.map(item => item.id));
      setSelectedIds(previous => new Set([...previous].filter(id => currentIds.has(id))));
      setLoaded(true);
    } catch {}
  }

  useEffect(() => {
    loadQueue();
    // Poll every 3s while anything is still extracting, otherwise every 10s
    let interval = setInterval(async () => {
      const data = await api("/queue").catch(() => ({ items: [] }));
      const queued = data.items || [];
      setItems(queued);
      setLoaded(true);
      // Switch to slow poll once nothing is pending
      if (!queued.some(i => i.pending_extraction)) {
        clearInterval(interval);
        interval = setInterval(loadQueue, 10000);
      }
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const currentIds = new Set(items.map(item => item.id));
    setSelectedIds(previous => new Set([...previous].filter(id => currentIds.has(id))));
  }, [items]);

  async function handleReject(id) {
    const title = items.find(i => i.id === id)?.title || "item";
    setApprovingId(id);
    setActionError("");
    try {
      await api(`/approve/${id}`, { method: "POST", body: JSON.stringify({ approved: false }) });
      await loadQueue();
      if (expandedId === id) setExpandedId(null);
      setLastAction({ type: "skipped", title, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
    } catch (e) {
      setActionError(e.message || "Reject failed");
    }
    setApprovingId(null);
  }

  async function handleApprove(id) {
    const queued = items.find(i => i.id === id);
    if (needsReview(queued?.conflict_report)) { setReviewItem(queued); return; }
    const title = queued?.title || "item";
    setApprovingId(id);
    setActionError("");
    try {
      await api(`/approve/${id}`, { method: "POST", body: JSON.stringify({ approved: true }) });
      await loadQueue();
      onApproved?.();
      if (expandedId === id) setExpandedId(null);
      setLastAction({ type: "saved", title, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
    } catch (e) {
      setActionError(e.message || "Approval failed");
    }
    setApprovingId(null);
  }

  function toggleSelected(id) {
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setBatchResult(null);
  }

  async function handleBatchDecision(approved) {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const selectedItems = items.filter(item => selectedIds.has(item.id));
    if (approved && selectedItems.some(item => item.pending_extraction || item.extraction_error)) {
      setActionError("Pending or failed extractions cannot be approved. Remove them from the selection or reject them.");
      return;
    }
    if (approved && selectedItems.some(item => needsReview(item.conflict_report))) {
      setActionError("Some selected clips overlap or conflict with an existing page. Use Resolve selected to choose an action for each one.");
      return;
    }
    const verb = approved ? "approve" : "reject";
    if (!window.confirm(`${verb[0].toUpperCase()}${verb.slice(1)} ${ids.length} selected wiki candidate${ids.length === 1 ? "" : "s"}?`)) return;

    setBatchBusy(true);
    setActionError("");
    setBatchResult(null);
    try {
      const data = await api("/queue/batch-decision", {
        method: "POST",
        body: JSON.stringify({ item_ids: ids, approved }),
      });
      const succeeded = new Set((data.results || []).filter(result => result.success).map(result => result.item_id));
      setSelectedIds(previous => new Set([...previous].filter(id => !succeeded.has(id))));
      setBatchResult(data);
      if (approved && data.completed_count > 0) onApproved?.();
      if (data.failed_count > 0) {
        const failures = (data.results || []).filter(result => !result.success).map(result => result.message).join("; ");
        setActionError(failures || `${data.failed_count} item(s) failed`);
      }
      await loadQueue();
    } catch (e) {
      setActionError(e.message || `Bulk ${verb} failed`);
    }
    setBatchBusy(false);
  }

  async function handleQuickSave(item) {
    // Extract + save in one shot, no preview shown
    setExtractingId(item.id);
    setExtractError(null);
    try {
      await api(`/approve/${item.id}`, { method: "POST", body: JSON.stringify({ approved: false }) });
      const data = await api("/ingest-direct", { method: "POST", body: JSON.stringify({ url: item.url, force: true }) });
      await loadQueue();
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      const title = data.title || item.url;
      // ADR 7: Save now does not write a clip that needs a decision
      if (data.queued === false) setLastAction({ type: "duplicate", title: `${title} (already in ${data.page || "your wiki"})`, time });
      else if (data.needs_review) setLastAction({ type: "review", title, time });
      else setLastAction({ type: "saved", title, time });
    } catch (e) {
      try { await api("/queue-url", { method: "POST", body: JSON.stringify({ url: item.url, force: true }) }); } catch (_) {}
      await loadQueue();
      setExtractError({ id: item.id, message: e.message || "Quick save failed" });
    }
    setExtractingId(null);
  }

  async function handleExtract(item) {
    // For Share Sheet items: run extraction first, show preview in IngestTab
    setExtractingId(item.id);
    setExtractError(null);
    try {
      // First reject from queue so it doesn't show as duplicate
      await api(`/approve/${item.id}`, { method: "POST", body: JSON.stringify({ approved: false }) });
      // Now re-ingest with force to get preview
      const data = await api("/ingest", { method: "POST", body: JSON.stringify({ url: item.url, force: true }) });
      onExtractPreview?.(data);
      await loadQueue();
    } catch (e) {
      // Re-queue the item as pending_extraction so it's not lost
      try {
        await api("/queue-url", { method: "POST", body: JSON.stringify({ url: item.url, force: true }) });
      } catch (_) {}
      await loadQueue();
      setExtractError({ id: item.id, message: e.message || "Extraction failed" });
    }
    setExtractingId(null);
  }

  return (
    <div className="space-y-2">
      {/* Always-visible status bar */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <div className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${
            items.length > 0 ? "bg-orange-50 text-orange-600 ring-1 ring-orange-200" : "bg-stone-100 text-stone-400"
          }`}>
            <span className={`w-1.5 h-1.5 rounded-full ${items.length > 0 ? "bg-orange-400 animate-pulse" : "bg-stone-300"}`} />
            Queue: {loaded ? items.length : "…"}
          </div>
          {lastAction && (
            <span className={`text-xs ${lastAction.type === "saved" ? "text-emerald-600" : lastAction.type === "review" ? "text-amber-600" : "text-stone-400"}`}>
              {{ saved: "✓ Saved", review: "Needs your review", duplicate: "Not saved" }[lastAction.type] || "Skipped"} · {lastAction.title.slice(0, 30)}{lastAction.title.length > 30 ? "…" : ""} · {lastAction.time}
            </span>
          )}
        </div>
        <button onClick={loadQueue} className="text-xs text-stone-400 hover:text-stone-600">↺</button>
      </div>
      {extractError && (
        <div className="flex items-start gap-2 bg-red-50 border border-red-100 text-red-600 rounded-xl px-3 py-2 text-xs">
          <span className="shrink-0 font-semibold">Extract failed:</span>
          <span className="flex-1">{extractError.message} — URL re-queued, try again.</span>
          <button onClick={() => setExtractError(null)} className="shrink-0 text-red-400 hover:text-red-600">✕</button>
        </div>
      )}
      {actionError && (
        <div className="flex items-start gap-2 bg-red-50 border border-red-100 text-red-600 rounded-xl px-3 py-2 text-xs">
          <span className="flex-1">{actionError}</span>
          <button onClick={() => setActionError("")} className="shrink-0 text-red-400 hover:text-red-600">✕</button>
        </div>
      )}
      {batchResult && (
        <div className={`rounded-xl px-3 py-2 text-xs border ${batchResult.failed_count ? "bg-amber-50 border-amber-100 text-amber-700" : "bg-emerald-50 border-emerald-100 text-emerald-700"}`}>
          {batchResult.completed_count} {batchResult.decision}, {batchResult.failed_count} failed.
        </div>
      )}
      {items.length > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
          <span className="text-xs font-medium text-stone-600">{selectedIds.size} selected</span>
          <label className="flex items-center gap-1.5 text-xs text-stone-600 cursor-pointer">
            <input type="checkbox" checked={allReadySelected} disabled={batchBusy || readyIds.length === 0}
              onChange={() => setSelectedIds(allReadySelected ? new Set() : new Set(readyIds))}
              aria-label="Select all ready clips"
              className="h-4 w-4 rounded border-stone-300 accent-orange-500 disabled:opacity-40" />
            All ready
          </label>
          <button onClick={() => setSelectedIds(new Set())} disabled={batchBusy || selectedIds.size === 0}
            className="text-xs text-stone-400 hover:text-stone-700 disabled:opacity-40">Clear</button>
          <div className="flex-1" />
          {reviewableItems.length > 0 && (
            <button onClick={() => setWalkItems(resolvableSelected.length > 0 ? resolvableSelected : reviewableItems)} disabled={batchBusy}
              className="px-3 py-1.5 border border-stone-900 text-stone-900 rounded-lg text-xs font-semibold hover:bg-stone-100 disabled:opacity-40">
              {resolvableSelected.length > 0 ? `Resolve selected (${resolvableSelected.length})` : `Resolve all (${reviewableItems.length})`}
            </button>
          )}
          <button onClick={() => handleBatchDecision(false)} disabled={batchBusy || selectedIds.size === 0}
            className="px-3 py-1.5 border border-red-200 text-red-600 rounded-lg text-xs font-medium hover:bg-red-50 disabled:opacity-40">
            Reject selected
          </button>
          <button onClick={() => handleBatchDecision(true)} disabled={batchBusy || selectedIds.size === 0}
            className="px-3 py-1.5 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 disabled:opacity-40">
            {batchBusy ? "Working…" : "Approve selected"}
          </button>
        </div>
      )}
      {items.length === 0 && loaded && !lastAction && (
        <p className="text-xs text-stone-400 px-1">Nothing in queue — paste a URL above to ingest.</p>
      )}
      {items.map(item => {
        const title = item.title || item.url || "Untitled";
        const isExpanded = expandedId === item.id;
        const isPending = item.pending_extraction;
        const isBusy = approvingId === item.id || extractingId === item.id;
        const isSelected = selectedIds.has(item.id);
        const bullets = item.summary || [];
        const tags = item.tags || [];
        const page = item.suggested_page || "";

        return (
          <div key={item.id} className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${isSelected ? "border-orange-300 ring-1 ring-orange-100" : "border-stone-200"}`}>
            <div className="px-4 py-3 flex items-start gap-3 cursor-pointer" onClick={() => setExpandedId(isExpanded ? null : item.id)}>
              <input type="checkbox" checked={isSelected} aria-label={`Select ${title}`}
                onClick={(event) => event.stopPropagation()} onChange={() => toggleSelected(item.id)} disabled={batchBusy}
                className="mt-1 h-4 w-4 rounded border-stone-300 accent-orange-500 disabled:opacity-40" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  {isPending && (
                    <span className="flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">
                      <svg className="w-2.5 h-2.5 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                      Extracting…
                    </span>
                  )}
                  {item.extraction_error && !isPending && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-red-100 text-red-600">Fetch failed</span>
                  )}
                  <span className="text-sm font-medium text-stone-800 truncate">{title}</span>
                  <BandBadge report={item.conflict_report} />
                </div>
                {page && page !== "unprocessed" && <span className="text-xs font-mono text-stone-400">/{page}</span>}
              </div>
              {!isPending && !item.extraction_error && (
                <button onClick={(event) => { event.stopPropagation(); handleApprove(item.id); }} disabled={isBusy || batchBusy}
                  className="shrink-0 px-2.5 py-1.5 bg-stone-900 text-white rounded-lg text-[11px] font-semibold hover:bg-stone-800 disabled:opacity-40">
                  {approvingId === item.id ? "Saving…" : needsReview(item.conflict_report) ? "Resolve" : "Approve"}
                </button>
              )}
              <button onClick={(event) => { event.stopPropagation(); handleReject(item.id); }} disabled={isBusy || batchBusy}
                className="shrink-0 px-2.5 py-1.5 border border-red-200 text-red-600 rounded-lg text-[11px] font-medium hover:bg-red-50 disabled:opacity-40">
                Reject
              </button>
              <svg className={`w-4 h-4 text-stone-400 shrink-0 mt-1.5 transition-transform ${isExpanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7"/></svg>
            </div>

            {isExpanded && (
              <div className="border-t border-stone-100">
                {!isPending && item.conflict_report && item.conflict_report.band !== "distinct" && (
                  <div className="px-4 pt-3"><ConflictBanner report={item.conflict_report} onReview={() => setReviewItem(item)} /></div>
                )}
                {isPending ? (
                  <div className="px-4 py-3 text-xs text-stone-500">
                    <span className="font-mono text-stone-400 break-all">{item.url}</span>
                    <p className="mt-1.5 text-amber-700">Tap "Extract" to fetch and preview the content before saving.</p>
                  </div>
                ) : (
                  <>
                    {bullets.length > 0 && (
                      <ul className="px-4 py-3 space-y-1.5">
                        {bullets.map((b, i) => (
                          <li key={i} className="flex items-start gap-2 text-xs text-stone-600">
                            <span className="shrink-0 w-4 h-4 rounded-full bg-orange-50 text-orange-500 text-[10px] font-semibold flex items-center justify-center mt-0.5">{i+1}</span>
                            {b}
                          </li>
                        ))}
                      </ul>
                    )}
                    {tags.length > 0 && (
                      <div className="px-4 pb-3 flex gap-1 flex-wrap">
                        {tags.map(t => <TagPill key={t} tag={t} />)}
                      </div>
                    )}
                  </>
                )}
                <div className="px-4 py-3 border-t border-stone-100 bg-stone-50/40 flex gap-2">
                  {isPending ? (
                    <>
                      <button onClick={() => handleQuickSave(item)} disabled={isBusy || batchBusy}
                        className="flex-1 py-2 bg-stone-900 text-white rounded-xl text-xs font-semibold hover:bg-stone-800 disabled:opacity-40 transition-colors">
                        {extractingId === item.id ? (
                          <span className="flex items-center justify-center gap-1.5">
                            <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                            Saving…
                          </span>
                        ) : "Save now"}
                      </button>
                      <button onClick={() => handleExtract(item)} disabled={isBusy || batchBusy}
                        className="px-3 py-2 border border-stone-200 text-stone-600 rounded-xl text-xs font-medium hover:bg-stone-50 disabled:opacity-40 transition-colors">
                        Preview
                      </button>
                    </>
                  ) : (
                    <>
                    <button
                      onClick={() => onExtractPreview?.({
                        id: item.id,
                        diff_preview: {
                          title: item.title || "",
                          summary: item.summary || [],
                          tags: item.tags || [],
                          suggested_page: item.suggested_page || "",
                          suggested_wikilinks: item.suggested_wikilinks || [],
                          diagram: item.diagram || "",
                          source_verdict: item.source_verdict || "ingest",
                          educational_core: item.educational_core || [],
                          discarded_context: item.discarded_context || [],
                          knowledge_shape: item.knowledge_shape || "none",
                          diagram_plan: item.diagram_plan || {},
                        }
                      })}
                      className="px-3 py-2 border border-orange-200 text-orange-600 rounded-xl text-xs font-medium hover:bg-orange-50 transition-colors">
                      Review
                    </button>
                    <button onClick={() => handleApprove(item.id)} disabled={isBusy || batchBusy}
                      className="flex-1 py-2 bg-stone-900 text-white rounded-xl text-xs font-semibold hover:bg-stone-800 disabled:opacity-40 transition-colors">
                      {approvingId === item.id ? "Saving…" : "Save to wiki"}
                    </button>
                    </>
                  )}
                  <button onClick={() => handleReject(item.id)} disabled={isBusy || batchBusy}
                    className="px-4 py-2 border border-stone-200 text-stone-500 rounded-xl text-xs font-medium hover:bg-stone-50 disabled:opacity-40 transition-colors">
                    Skip
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {walkItems && <ResolveWalkthrough items={walkItems} onFinished={finishWalkthrough} />}
      {reviewItem && (
        <ConflictReviewModal
          item={reviewItem}
          onClose={() => setReviewItem(null)}
          onResolved={async (action) => {
            const done = reviewItem;
            setReviewItem(null);
            await loadQueue();
            if (action !== "skip") onApproved?.();
            setLastAction({ type: action === "skip" ? "skipped" : "saved", title: done.title || "item", time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
          }}
        />
      )}
    </div>
  );
}

function HistorySection({ onOpenPage }) {
  const [entries, setEntries] = useState([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    api("/history?limit=15").then(d => setEntries(d.entries || [])).catch(() => {});
  }, [open]);

  return (
    <div>
      <button onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 text-xs text-stone-400 hover:text-stone-600 px-1 transition-colors">
        <svg className={`w-3 h-3 transition-transform ${open ? "rotate-90" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7"/></svg>
        Recent saves
      </button>
      {open && (
        <div className="mt-2 space-y-1">
          {entries.length === 0 && <p className="text-xs text-stone-400 px-1">No history yet.</p>}
          {entries.filter(e => e.type !== "delete").map((e, i) => {
            const writtenTo = e.written_to || "";
            const writtenMatch = writtenTo.match(/^_wiki\/([^/]+)\/([^/]+)\.md$/);
            const page = writtenMatch ? writtenMatch[2] : "";
            const pageFolder = writtenMatch ? writtenMatch[1] : "";
            const tagsArr = e.tags ? e.tags.replace(/^\[|\]$/g, "").split(",").map(t => t.trim()).filter(Boolean) : [];
            const label = e.type === "ingest"
              ? page || e.source.split("/").pop() || "untitled"
              : e.type === "consolidate" ? `merge: ${e.merged}`
              : e.type === "insight" ? `Q: ${e.question.slice(0, 50)}`
              : e.type;
            return (
              <div key={i} className="flex items-start gap-2.5 px-3 py-2 bg-white border border-stone-100 rounded-xl text-xs">
                <span className="shrink-0 text-stone-300 font-mono">{e.ts.slice(5)}</span>
                {page ? (
                  <button type="button" onClick={() => onOpenPage?.(page, pageFolder)}
                    className="flex-1 min-w-0 text-left text-orange-600 hover:text-orange-700 hover:underline truncate"
                    title={`Open ${page} in Browse`}>
                    {label}
                  </button>
                ) : (
                  <span className="flex-1 text-stone-600 truncate">{label}</span>
                )}
                {tagsArr.slice(0, 2).map(t => (
                  <span key={t} className="shrink-0 text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-500 rounded-full">{t}</span>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function looksLikeQuestion(text) {
  if (!text) return false;
  const t = text.trim().toLowerCase();
  // Short text (no URL, no newlines) that reads like a question
  if (t.startsWith("http://") || t.startsWith("https://")) return false;
  if (t.includes("\n")) return false; // multi-line = likely notes/article
  if (t.length > 200) return false;   // long = likely content to capture
  if (t.endsWith("?")) return true;
  if (/^(what|how|why|when|who|where|explain|tell me|define|what's|whats|is there|can you|does|do |did |will |should )/.test(t)) return true;
  return false;
}

function looksLikeMarkdownClip(text) {
  if (!text) return false;
  const t = text.trim();
  if (!t) return false;
  const heading = /^#{1,6}\s+/m.test(t);
  const linkRef = /\[[^\]]+\]\([^)]+\)/.test(t);
  const bullet = /^[-*]\s+/m.test(t) || /^\d+\.\s+/m.test(t);
  const codeFence = /```/.test(t);
  const frontmatter = /^---\n[\s\S]*?\n---\n/m.test(t);
  const longEnough = t.length > 180;
  return frontmatter || (longEnough && ((heading && bullet) || (heading && linkRef) || (bullet && linkRef) || codeFence));
}

function IngestTab({ onApproved, onSwitchToChat, onOpenPage }) {
  const [input, setInput] = useState("");
  const [images, setImages] = useState([]);
  const [userNotes, setUserNotes] = useState("");
  const [showQr, setShowQr] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState(null);
  const [edits, setEdits] = useState(null);
  const [error, setError] = useState("");
  const [approving, setApproving] = useState(false);
  const [done, setDone] = useState(null);
  const [duplicate, setDuplicate] = useState(null);   // capture skipped: already in the wiki
  const [reviewOpen, setReviewOpen] = useState(false);
  const [openThread, setOpenThread] = useState(false);
  const [questionNudge, setQuestionNudge] = useState(false);
  const fileRef = useRef();
  const [queueKey, setQueueKey] = useState(0);
  const [ontologyTags, setOntologyTags] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [processingInbox, setProcessingInbox] = useState(false);
  const [inboxStatus, setInboxStatus] = useState(null);
  const [savingImage, setSavingImage] = useState(false);
  const [savedImages, setSavedImages] = useState(null);
  const [regeneratingMode, setRegeneratingMode] = useState(null);
  const [diagramCandidate, setDiagramCandidate] = useState(null);
  const [diagramIntent, setDiagramIntent] = useState("faithful_source");
  const [polishing, setPolishing] = useState(false);
  const [expanding, setExpanding] = useState(false);
  const [expandOpen, setExpandOpen] = useState(false);
  const [expandDirection, setExpandDirection] = useState("");

  useEffect(() => {
    api("/tag-ontology").then(d => setOntologyTags(Object.keys(d))).catch(() => {});
  }, []);

  // Document-level paste: catches Cmd+V even when textarea isn't focused
  useEffect(() => {
    async function onDocPaste(e) {
      const items = Array.from(e.clipboardData?.items || []);
      const imgItems = items.filter(i => i.type.startsWith("image/"));
      if (!imgItems.length) return;
      e.preventDefault();
      const files = imgItems.map(i => i.getAsFile()).filter(Boolean);
      const newImgs = await Promise.all(files.map((f, i) =>
        readFileAsImage(Object.assign(f, { name: f.name || `screenshot-${i + 1}.png` }))
      ));
      setImages(prev => [...prev, ...newImgs]);
    }
    document.addEventListener("paste", onDocPaste);
    return () => document.removeEventListener("paste", onDocPaste);
  }, []);


  function readFileAsImage(file) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const result = ev.target.result;
        const mediaType = result.split(";")[0].split(":")[1] || "image/png";
        const data = result.split(",")[1];
        resolve({ data, mediaType, name: file.name, previewUrl: result });
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleImageUpload(e) {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    const newImgs = await Promise.all(files.map(readFileAsImage));
    setImages(prev => [...prev, ...newImgs]);
    e.target.value = "";
  }

  async function handlePaste(e) {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItems = items.filter(i => i.type.startsWith("image/"));
    if (!imgItems.length) return;
    e.preventDefault();
    const files = imgItems.map(i => i.getAsFile()).filter(Boolean);
    const newImgs = await Promise.all(files.map((f, i) =>
      readFileAsImage(Object.assign(f, { name: f.name || `screenshot-${i + 1}.png` }))
    ));
    setImages(prev => [...prev, ...newImgs]);
  }

  async function handleClipboardPaste() {
    try {
      const items = await navigator.clipboard.read();
      const imgs = [];
      for (const item of items) {
        const imgType = item.types.find(t => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], `screenshot-${Date.now()}.png`, { type: imgType });
          imgs.push(await readFileAsImage(file));
        }
      }
      if (imgs.length) {
        setImages(prev => [...prev, ...imgs]);
      } else {
        setError("No image in clipboard — copy a screenshot first.");
        setTimeout(() => setError(""), 3000);
      }
    } catch (e) {
      if (e.name === "NotAllowedError" || e.name === "SecurityError") {
        fileRef.current?.click();
      } else {
        setError("Clipboard read failed — try dragging or attaching a file.");
        setTimeout(() => setError(""), 3000);
      }
    }
  }

  function removeImage(idx) { setImages(prev => prev.filter((_, i) => i !== idx)); }

  async function handleProcess(force = false) {
    if (!input.trim() && !images.length) return;
    setError(""); setPreview(null); setDone(null); setDuplicate(null); setQuestionNudge(false);

    // Intercept question-like text — don't waste an ingest call on it
    if (!images.length && looksLikeQuestion(input)) {
      setQuestionNudge(true);
      return;
    }

    setLoading(true);
    try {
      const processStarted = performance.now();
      const timedApi = async (label, path, options) => {
        const started = performance.now();
        const result = await api(path, options);
        return { label, result, ms: Math.round(performance.now() - started) };
      };
      const body = {};
      const trimmed = input.trim();
      const firstLine = trimmed.split("\n")[0].trim();
      let data;
      if (!images.length && looksLikeMarkdownClip(trimmed)) {
        const timed = await timedApi("ingest_markdown", "/ingest-markdown", {
          method: "POST",
          body: JSON.stringify({ markdown: trimmed, force }),
        });
        data = timed.result;
        data.client_latency = {
          total_ms: Math.round(performance.now() - processStarted),
          stage_ms: { [timed.label]: timed.ms },
        };
      } else {
        if (firstLine.startsWith("http://") || firstLine.startsWith("https://")) body.url = firstLine;
        else if (trimmed) body.text = trimmed;
        if (force) body.force = true;

        if (images.length) {
          body.images = images.map(({ data, mediaType }) => ({ data, mediaType }));
          body.source_type = "lecture";
          if (userNotes.trim()) body.user_notes = userNotes.trim();

          // Vision ingest must receive the images even when text is present.
          // Store assets separately so the final note can still embed originals.
          const [ingestTimed, imageTimed] = await Promise.all([
            timedApi("ingest_request", "/ingest", { method: "POST", body: JSON.stringify(body) }),
            timedApi("store_image_request", "/store-image", { method: "POST", body: JSON.stringify({ images: images.map(({ data, mediaType }) => ({ data, mediaType })) }) }),
          ]);
          const ingestData = ingestTimed.result;
          const imageData = imageTimed.result;
          ingestData.client_latency = {
            total_ms: Math.round(performance.now() - processStarted),
            stage_ms: {
              [ingestTimed.label]: ingestTimed.ms,
              [imageTimed.label]: imageTimed.ms,
            },
          };
          const embeds = (imageData.saved || []).map(s => s.obsidian_embed);
          if (embeds.length && ingestData.diff_preview) {
            ingestData.diff_preview.summary = [...(ingestData.diff_preview.summary || []), ...embeds];
          }
          data = ingestData;
          setImages([]);
        } else {
          const timed = await timedApi("ingest_request", "/ingest", { method: "POST", body: JSON.stringify(body) });
          data = timed.result;
          data.client_latency = {
            total_ms: Math.round(performance.now() - processStarted),
            stage_ms: { [timed.label]: timed.ms },
          };
        }
      }
      if (data.queued === false) { setDuplicate(data); return; }
      setPreview(data); setEdits(null);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  async function handleProcessInbox() {
    setProcessingInbox(true);
    setError("");
    try {
      const data = await api("/inbox/process", { method: "POST", body: JSON.stringify({ limit: 25 }) });
      setInboxStatus(data);
      if (data.queued_count > 0) {
        setDone(`Queued ${data.queued_count} clip${data.queued_count > 1 ? "s" : ""} from inbox`);
        setQueueKey(k => k + 1);
      } else {
        const skipped = data.skipped?.length || 0;
        if (skipped > 0) setDone(`No new clips queued (${skipped} skipped as already processed)`);
        else setDone("No markdown clips found in scanned inbox folders");
      }
      if (data.errors?.length) {
        setError(`Inbox processing errors: ${data.errors.slice(0, 2).map(e => e.file).join(", ")}`);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setProcessingInbox(false);
    }
  }

  async function handleApprove(approved) {
    if (!preview) return;
    if (approved && needsReview(preview.conflict_report)) { setReviewOpen(true); return; }
    setApproving(true); setError("");
    try {
      const body = { approved, open_thread: approved && openThread };
      if (approved && edits) {
        // Normalize tags before saving
        try {
          const norm = await api("/normalize-tags", { method: "POST", body: JSON.stringify({ tags: edits.tags }) });
          body.edits = { ...edits, tags: norm.normalized };
        } catch {
          body.edits = edits;
        }
      }
      const data = await api(`/approve/${preview.id}`, { method: "POST", body: JSON.stringify(body) });
      const evoLabels = { extends: "🔵 extends understanding", refines: "🟡 refines understanding", supersedes: "🟠 supersedes old info", duplicates: "⚪ duplicate", contradicts: "🔴 contradiction flagged" };
      const evoMsg = data.evolution_type ? ` · ${evoLabels[data.evolution_type] || data.evolution_type}` : "";
      const doneMsg = approved
        ? `Saved to ${data.file_written}${evoMsg}${data.deep_dive_tagged ? " · 🔍 tagged for deeper research" : ""}`
        : "Skipped.";
      setDone(doneMsg);
      setPreview(null); setEdits(null); setInput(""); setImages([]); setUserNotes(""); setOpenThread(false);
      if (approved) {
        onApproved?.();
        // Fire-and-forget: update maturity score for the saved page
        if (data.file_written) {
          const pageName = data.file_written.replace(/^.*\//, "").replace(/\.md$/, "");
          api(`/calculate-maturity/${encodeURIComponent(pageName)}`, { method: "POST" }).catch(() => {});
        }
      }
      setQueueKey(k => k + 1);
    } catch (e) { setError(e.message); }
    finally { setApproving(false); }
  }

  function handlePreviewResolved(action) {
    setReviewOpen(false);
    setDone(action === "skip" ? "Skipped." : `Saved (${{ append: "added to page", replace: "page replaced, old copy archived", keep_both: "kept as a new page", merge: "merged into page, old copy archived" }[action]})`);
    setPreview(null); setEdits(null); setInput(""); setImages([]); setUserNotes(""); setOpenThread(false);
    if (action !== "skip") onApproved?.();
    setQueueKey(k => k + 1);
  }

  function startEditing() {
    const d = preview.diff_preview;
    setEdits({
      title: d.title,
      summary: [...d.summary],
      suggested_page: d.suggested_page,
      suggested_wikilinks: [...d.suggested_wikilinks],
      tags: [...d.tags],
      diagram: d.diagram || "",
      source_verdict: d.source_verdict || "ingest",
      educational_core: [...(d.educational_core || [])],
      discarded_context: [...(d.discarded_context || [])],
      knowledge_shape: d.knowledge_shape || "none",
      diagram_plan: d.diagram_plan || {},
    });
  }
  function setEdit(field, value) { setEdits(e => ({ ...e, [field]: value })); }
  const display = edits || preview?.diff_preview;
  const serverLatency = preview?.latency || null;
  const clientLatency = preview?.client_latency || null;

  async function handlePolish() {
    if (!display) return;
    setPolishing(true);
    setError("");
    try {
      const data = await api("/rewrite-notes", {
        method: "POST",
        body: JSON.stringify({
          bullets: display.summary,
          title: display.title || "",
        }),
      });
      // Update bullets in-place — don't open full edit mode / expose diagram textarea
      if (edits) {
        setEdits(e => ({ ...e, summary: data.bullets }));
      } else {
        setPreview(p => ({ ...p, diff_preview: { ...p.diff_preview, summary: data.bullets } }));
      }
    } catch (e) { setError(e.message); }
    finally { setPolishing(false); }
  }

  async function handleExpand() {
    if (!display || !expandDirection.trim()) return;
    setExpanding(true);
    setError("");
    try {
      const data = await api("/expand-notes", {
        method: "POST",
        body: JSON.stringify({
          bullets: display.summary,
          title: display.title || "",
          direction: expandDirection.trim(),
        }),
      });
      if (edits) {
        setEdits(e => ({ ...e, summary: data.bullets }));
      } else {
        setPreview(p => ({ ...p, diff_preview: { ...p.diff_preview, summary: data.bullets } }));
      }
      setExpandOpen(false);
      setExpandDirection("");
    } catch (e) { setError(e.message); }
    finally { setExpanding(false); }
  }

  async function handleSaveImage() {
    if (!images.length) return;
    setSavingImage(true); setError("");
    try {
      const data = await api("/store-image", {
        method: "POST",
        body: JSON.stringify({ images: images.map(({ data, mediaType }) => ({ data, mediaType })) }),
      });
      setSavedImages(data.saved);
      setImages([]);
    } catch (e) { setError(e.message); }
    finally { setSavingImage(false); }
  }

  async function handleRegenerate(mode) {
    if (!preview?.id) return;
    setRegeneratingMode(mode);
    setError("");
    try {
      if (mode === "diagram") {
        const display = preview.diff_preview || preview;
        const data = await api(`/queue/${preview.id}/diagram-regenerations`, {
          method: "POST",
          body: JSON.stringify({
            expected_revision: display.revision || 0,
            idempotency_key: crypto.randomUUID(),
            intent: diagramIntent,
          }),
        });
        setDiagramCandidate(data.candidate);
        setPreview({ ...preview, diff_preview: { ...display, revision: data.revision } });
        setDone("Validated diagram candidate created — select it to use it");
        setQueueKey(k => k + 1);
        return;
      }
      const data = await api(`/queue/regenerate/${preview.id}`, {
        method: "POST",
        body: JSON.stringify({ mode }),
      });
      setPreview({ ...preview, diff_preview: data.diff_preview });
      if (edits) setEdits(null);
      setDone(mode === "diagram" ? "Diagram regenerated" : "Wiki extraction regenerated");
      setQueueKey(k => k + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setRegeneratingMode(null);
    }
  }

  async function handleSelectDiagramCandidate() {
    if (!preview?.id || !diagramCandidate) return;
    setRegeneratingMode("select-diagram"); setError("");
    try {
      await validateMermaidRender(diagramCandidate.diagram);
      const display = preview.diff_preview || preview;
      const data = await api(`/queue/${preview.id}/diagram-selection`, {
        method: "POST",
        body: JSON.stringify({ expected_revision: display.revision || 0, candidate_id: diagramCandidate.id }),
      });
      setPreview({ ...preview, diff_preview: { ...display, ...data.diff_preview, revision: data.revision } });
      setDiagramCandidate(null);
      setDone("Diagram candidate selected — review before saving to wiki");
      setQueueKey(k => k + 1);
    } catch (e) { setError(e.message); }
    finally { setRegeneratingMode(null); }
  }

  return (
    <div className="space-y-5">
      {done && (
        <div className="flex items-center gap-2.5 bg-emerald-50 border border-emerald-100 text-emerald-700 rounded-2xl px-4 py-3 text-sm">
          <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/></svg>
          <span className="font-medium">{done}</span>
        </div>
      )}

      <div
        className={`bg-white rounded-2xl border shadow-sm overflow-hidden transition-colors ${dragOver ? "border-orange-400 ring-2 ring-orange-200" : "border-stone-200"}`}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={async e => {
          e.preventDefault(); setDragOver(false);
          const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith("image/"));
          if (!files.length) return;
          const newImgs = await Promise.all(files.map((f, i) =>
            readFileAsImage(Object.assign(f, { name: f.name || `image-${i + 1}.png` }))
          ));
          setImages(prev => [...prev, ...newImgs]);
        }}
      >
        {dragOver && (
          <div className="flex items-center justify-center gap-2 h-28 text-orange-500 text-sm font-medium pointer-events-none">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
            Drop image to capture
          </div>
        )}
        {!dragOver && (
        <textarea
          className="w-full h-28 px-4 pt-4 text-sm text-stone-800 placeholder-stone-400 resize-none focus:outline-none"
          placeholder="Paste URL, markdown clip, notes, or screenshot"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={handlePaste}
        />
        )}

        {images.length > 0 && (
          <>
            <div className="flex flex-wrap gap-2 px-4 pb-3">
              {images.map((img, i) => (
                <div key={i} className="relative group w-16 h-16 rounded-xl overflow-hidden border border-stone-200 cursor-pointer"
                  onClick={() => window.open(img.previewUrl, "_blank")}>
                  <img src={img.previewUrl} alt={img.name} className="w-full h-full object-cover" />
                  <button onClick={e => { e.stopPropagation(); removeImage(i); }}
                    className="absolute top-0.5 right-0.5 bg-stone-900/70 text-white rounded-full w-4 h-4 text-[10px] hidden group-hover:flex items-center justify-center">
                    ×
                  </button>
                </div>
              ))}
              {/* Paste another via clipboard */}
              <button onClick={handleClipboardPaste} title="Paste image from clipboard (or click to browse)"
                className="w-16 h-16 rounded-xl border-2 border-dashed border-stone-200 text-stone-300 hover:border-orange-300 hover:text-orange-400 transition-colors flex items-center justify-center text-xl">
                +
              </button>
            </div>
            {/* Your understanding field — shown when images are attached */}
            <div className="px-4 pb-3 border-t border-stone-100 pt-3">
              <label className="block text-[11px] font-semibold text-stone-400 uppercase tracking-wide mb-1.5">
                Your understanding <span className="font-normal normal-case">(optional — helps AI fill gaps)</span>
              </label>
              <textarea
                className="w-full h-16 text-sm text-stone-800 placeholder-stone-400 resize-none focus:outline-none focus:ring-1 focus:ring-orange-300 rounded-xl border border-stone-200 px-3 py-2 bg-white"
                placeholder="What do you already understand about this? e.g. 'I know KV cache stores keys/values but not why it's slow for long contexts'"
                value={userNotes}
                onChange={e => setUserNotes(e.target.value)}
              />
            </div>
          </>
        )}

        <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-stone-100 bg-stone-50/50">
          <div className="flex items-center gap-2">
            {/* Primary: clipboard paste */}
            <button onClick={handleClipboardPaste}
              className="flex items-center gap-1.5 text-xs text-stone-500 hover:text-orange-600 transition-colors font-medium">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg>
              {images.length ? `${images.length} img` : "Paste image"}
            </button>
            {/* Secondary: file picker */}
            <button onClick={() => fileRef.current.click()} title="Browse files"
              className="text-stone-400 hover:text-stone-600 transition-colors">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13"/></svg>
            </button>
            <button onClick={handleProcessInbox} disabled={processingInbox}
              className="text-xs text-stone-500 hover:text-orange-600 transition-colors font-medium disabled:opacity-40">
              {processingInbox ? "Scanning inbox…" : "Process inbox clips"}
            </button>
            {/* QR code for mobile upload */}
            <button onClick={() => setShowQr(q => !q)} title="Upload from phone"
              className="text-xs text-stone-500 hover:text-orange-600 transition-colors font-medium flex items-center gap-1">
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg>
              Mobile
            </button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={handleImageUpload} />

          <div className="flex items-center gap-2">
            {images.length > 0 && (
              <button onClick={handleSaveImage} disabled={savingImage}
                className="px-4 py-2 bg-stone-700 text-white rounded-xl text-sm font-medium hover:bg-stone-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-sm">
                {savingImage ? (
                  <span className="flex items-center gap-2">
                    <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                    Saving…
                  </span>
                ) : "Save image"}
              </button>
            )}
            <button onClick={() => handleProcess()} disabled={loading || (!input.trim() && !images.length)}
              className="px-5 py-2 bg-orange-500 text-white rounded-xl text-sm font-medium hover:bg-orange-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-sm">
              {loading ? (
                <span className="flex items-center gap-2">
                  <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                  {"Processing…"}
                </span>
              ) : "Process"}
            </button>
          </div>
        </div>
      </div>

      {savedImages && savedImages.length > 0 && (
        <div className="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-stone-700">Saved {savedImages.length} image{savedImages.length > 1 ? "s" : ""} to vault</span>
            <button onClick={() => setSavedImages(null)} className="text-stone-400 hover:text-stone-600 text-lg leading-none">×</button>
          </div>
          {savedImages.map((img, i) => (
            <div key={i} className="flex items-start gap-3 p-3 bg-stone-50 rounded-xl">
              <div className="text-lg">🖼️</div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-stone-700 truncate">{img.filename}</div>
                {img.caption && <div className="text-xs text-stone-500 mt-0.5">{img.caption}</div>}
                <button
                  onClick={() => navigator.clipboard.writeText(img.obsidian_embed)}
                  className="mt-1.5 text-[11px] font-mono bg-stone-200 hover:bg-orange-100 hover:text-orange-700 text-stone-600 px-2 py-0.5 rounded-md transition-colors">
                  {img.obsidian_embed}
                </button>
              </div>
            </div>
          ))}
          <p className="text-[11px] text-stone-400">Click the embed path to copy it, then paste into any note.</p>
        </div>
      )}

      {showQr && (
        <div className="bg-white border border-stone-200 rounded-2xl p-4 flex flex-col items-center gap-3 shadow-sm">
          <div className="flex items-center justify-between w-full">
            <span className="text-sm font-semibold text-stone-700">📱 Mobile upload</span>
            <button onClick={() => setShowQr(false)} className="text-stone-400 hover:text-stone-600 text-lg leading-none">×</button>
          </div>
          <img src={`${API}/qr-code`} alt="QR code for mobile upload" className="w-40 h-40 rounded-xl" />
          <p className="text-xs text-stone-500 text-center">Scan with your phone — take photos of lecture slides and they'll queue here automatically.</p>
        </div>
      )}

      {questionNudge && (
        <div className="flex items-center justify-between gap-3 bg-stone-50 border border-stone-200 rounded-2xl px-4 py-3">
          <div className="flex items-center gap-2.5">
            <svg className="w-4 h-4 text-stone-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"/></svg>
            <span className="text-sm text-stone-600">That looks like a question — ask your wiki in <span className="font-medium">Chat</span> instead.</span>
          </div>
          <button onClick={() => { onSwitchToChat?.(); setQuestionNudge(false); }}
            className="shrink-0 text-xs px-3 py-1.5 bg-stone-900 text-white rounded-xl font-medium hover:bg-stone-700 transition-colors">
            Go to Chat
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 bg-red-50 border border-red-100 text-red-600 rounded-2xl px-4 py-3 text-sm">
          <svg className="w-4 h-4 mt-0.5 shrink-0" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd"/></svg>
          <span>{error}</span>
        </div>
      )}

      {duplicate && (
        <div className="bg-stone-50 border border-stone-200 rounded-2xl px-4 py-3 space-y-2">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold text-stone-800">Already in your wiki</div>
              <p className="text-xs text-stone-600 mt-0.5">{duplicate.message}</p>
            </div>
            <button onClick={() => setDuplicate(null)} aria-label="Dismiss" className="text-stone-400 hover:text-stone-700 text-lg leading-none">×</button>
          </div>
          {(duplicate.matches || []).slice(0, 3).map((m, i) => (
            <div key={i} className="grid md:grid-cols-2 gap-2 text-xs">
              <div className="text-stone-900">{m.claim}</div>
              {m.page_quote && <q className="not-italic border-l-2 border-stone-300 pl-2 text-stone-500">{m.page_quote}</q>}
            </div>
          ))}
          <div className="flex gap-2 justify-end">
            {duplicate.page && onOpenPage && (
              <button onClick={() => onOpenPage(duplicate.page)} className="px-3 py-1.5 border border-stone-300 rounded-lg text-xs text-stone-800 hover:bg-stone-100">
                Open {duplicate.page}
              </button>
            )}
            <button onClick={() => handleProcess(true)} disabled={loading}
              className="px-3 py-1.5 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 disabled:opacity-40">
              {loading ? "Processing…" : "Add anyway"}
            </button>
          </div>
          <p className="text-[10px] text-stone-400 text-right">Your text is still in the box. Nothing was dropped.</p>
        </div>
      )}

      {inboxStatus && (
        <div className="bg-stone-50 border border-stone-200 rounded-xl px-3 py-2.5 text-xs text-stone-600">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>Queued: <span className="font-medium text-stone-800">{inboxStatus.queued_count || 0}</span></span>
            <span>Skipped: <span className="font-medium text-stone-800">{inboxStatus.skipped?.length || 0}</span></span>
            <span>Errors: <span className="font-medium text-stone-800">{inboxStatus.errors?.length || 0}</span></span>
          </div>
          {Array.isArray(inboxStatus.scan_dirs) && inboxStatus.scan_dirs.length > 0 && (
            <p className="mt-1.5 text-[11px] text-stone-500">
              Scanned: {inboxStatus.scan_dirs.join(" • ")}
            </p>
          )}
        </div>
      )}

      {!preview && <QueueSection key={queueKey} onApproved={() => { onApproved?.(); setQueueKey(k => k + 1); }} onExtractPreview={(data) => { setPreview(data); setEdits(null); setQueueKey(k => k + 1); }} />}
      {!preview && <HistorySection onOpenPage={onOpenPage} />}

      {preview && display && (
        <div className="bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden">

          {/* Sliced content banner */}
          {preview.sliced && preview.slice_count > 1 && (
            <div className="flex items-start gap-2.5 px-5 py-3 bg-violet-50 border-b border-violet-100">
              <span className="text-violet-500 text-sm leading-none mt-0.5">⎇</span>
              <div className="flex-1 min-w-0">
                <span className="text-xs font-semibold text-violet-700">Split into {preview.slice_count} notes</span>
                <p className="text-xs text-violet-500 mt-0.5">
                  Reviewing note 1 — {preview.slice_count - 1} more queued below:{" "}
                  {(preview.slice_titles || []).map((t, i) => (
                    <span key={i} className="italic">{i > 0 ? ", " : ""}{t}</span>
                  ))}
                </p>
              </div>
            </div>
          )}

          {preview.conflict_report && preview.conflict_report.band !== "distinct" && (
            <div className="px-5 pt-4"><ConflictBanner report={preview.conflict_report} onReview={() => setReviewOpen(true)} /></div>
          )}
          {reviewOpen && (
            <ConflictReviewModal
              item={{ id: preview.id, title: display.title, conflict_report: preview.conflict_report }}
              extraBody={{ open_thread: openThread, ...(edits ? { edits } : {}) }}
              onClose={() => setReviewOpen(false)}
              onResolved={handlePreviewResolved}
            />
          )}

          {/* Share Sheet badge — only shown if background extraction hasn't finished yet */}
          {preview.pending_extraction && (
            <div className="flex items-center gap-2 px-5 py-2.5 bg-amber-50 border-b border-amber-100">
              <svg className="w-3 h-3 text-amber-500 animate-spin shrink-0" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
              <span className="text-xs text-amber-700 font-medium">Extracting in background — check back in a moment</span>
            </div>
          )}

          {/* Title bar */}
          <div className="px-5 pt-5 pb-4 border-b border-stone-100">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                {edits ? (
                  <input className="w-full text-base font-semibold text-stone-900 border border-orange-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-300"
                    value={edits.title} onChange={e => setEdit("title", e.target.value)} />
                ) : (
                  <h3 className="text-base font-semibold text-stone-900 leading-snug">{display.title}</h3>
                )}
                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  {edits ? (
                    <input className="text-xs font-mono border border-orange-200 rounded-lg px-2 py-0.5 focus:outline-none focus:ring-1 focus:ring-orange-300 w-44"
                      value={edits.suggested_page} onChange={e => setEdit("suggested_page", e.target.value)} />
                  ) : (
                    <span className="text-xs font-mono text-stone-500 bg-stone-100 px-2 py-0.5 rounded-md">/{display.suggested_page}</span>
                  )}
                  {/* Depth badge */}
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                    display.summary.length >= 7 ? "bg-violet-50 text-violet-600" :
                    display.summary.length >= 4 ? "bg-blue-50 text-blue-600" :
                    "bg-stone-100 text-stone-500"
                  }`}>
                    {display.summary.length >= 7 ? "Deep read" : display.summary.length >= 4 ? "Article" : "Quick note"} · {display.summary.length} insights
                  </span>
                </div>
              </div>
              <button onClick={() => edits ? setEdits(null) : startEditing()}
                className={`shrink-0 text-xs px-3 py-1.5 rounded-lg border font-medium transition-colors ${edits ? "border-stone-200 text-stone-500 hover:bg-stone-50" : "border-orange-200 text-orange-600 hover:bg-orange-50"}`}>
                {edits ? "Cancel" : "Edit"}
              </button>
            </div>
          </div>

          <div className="px-5 py-4 space-y-5">
            {(serverLatency || clientLatency) && (
              <div className="rounded-xl border border-stone-200 bg-white px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider">Latency</p>
                  {clientLatency && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                      client {clientLatency.total_ms}ms
                    </span>
                  )}
                  {serverLatency && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-stone-100 text-stone-700">
                      server {serverLatency.total_ms}ms
                    </span>
                  )}
                  {serverLatency?.image_count > 0 && (
                    <span className="text-xs text-stone-500">{serverLatency.image_count} image{serverLatency.image_count > 1 ? "s" : ""}</span>
                  )}
                </div>
                <div className="mt-2 grid md:grid-cols-2 gap-2">
                  {serverLatency?.stage_ms && Object.entries(serverLatency.stage_ms).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([stage, ms]) => (
                    <div key={stage} className="flex justify-between gap-3 text-xs">
                      <span className="text-stone-500 truncate">{stage}</span>
                      <span className="font-medium text-stone-800">{ms}ms</span>
                    </div>
                  ))}
                  {clientLatency?.stage_ms && Object.entries(clientLatency.stage_ms).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([stage, ms]) => (
                    <div key={stage} className="flex justify-between gap-3 text-xs">
                      <span className="text-blue-500 truncate">{stage}</span>
                      <span className="font-medium text-blue-700">{ms}ms</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(display.source_verdict || display.knowledge_shape || (display.educational_core || []).length > 0 || (display.discarded_context || []).length > 0) && (
              <div className="rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-3 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider">Curation</p>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                    display.source_verdict === "source_only" ? "bg-amber-50 text-amber-700" :
                    display.source_verdict === "reject" ? "bg-red-50 text-red-600" :
                    "bg-emerald-50 text-emerald-700"
                  }`}>
                    {display.source_verdict || "ingest"}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-white border border-stone-200 text-stone-600">
                    {display.knowledge_shape || "none"}
                  </span>
                  {display.diagram_plan && (
                    <span className="text-xs text-stone-500">
                      Diagram: {display.diagram_plan.needed ? (display.diagram_plan.type || "planned") : "not needed"}
                    </span>
                  )}
                </div>
                {display.diagram_plan?.reason && (
                  <p className="text-xs text-stone-500 leading-relaxed">{display.diagram_plan.reason}</p>
                )}
                {((display.educational_core || []).length > 0 || (display.discarded_context || []).length > 0) && (
                  <div className="grid md:grid-cols-2 gap-3">
                    {(display.educational_core || []).length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-1.5">Keep</p>
                        <ul className="space-y-1">
                          {display.educational_core.slice(0, 5).map((x, i) => (
                            <li key={i} className="text-xs text-stone-700 leading-relaxed">{x}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {(display.discarded_context || []).length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-1.5">Discard</p>
                        <ul className="space-y-1">
                          {display.discarded_context.slice(0, 5).map((x, i) => (
                            <li key={i} className="text-xs text-stone-500 leading-relaxed">{x}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Summary bullets */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider">Key insights</p>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => { setExpandOpen(o => !o); setExpandDirection(""); }}
                    disabled={expanding || polishing}
                    title="Add new bullets in a direction you specify"
                    className="text-xs px-2 py-0.5 rounded-lg border border-emerald-200 text-emerald-600 hover:bg-emerald-50 disabled:opacity-40 transition-colors"
                  >
                    + Expand
                  </button>
                  <button
                    onClick={handlePolish}
                    disabled={polishing || expanding}
                    title="Rewrite as neutral technical notes (Lilian Weng style)"
                    className="text-xs px-2 py-0.5 rounded-lg border border-violet-200 text-violet-600 hover:bg-violet-50 disabled:opacity-40 transition-colors flex items-center gap-1"
                  >
                    {polishing
                      ? <><svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg> Rewriting…</>
                      : "✦ Polish"}
                  </button>
                </div>
              </div>
              {expandOpen && (
                <div className="mb-3 flex gap-2 items-center">
                  <input
                    autoFocus
                    type="text"
                    value={expandDirection}
                    onChange={e => setExpandDirection(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") handleExpand(); if (e.key === "Escape") setExpandOpen(false); }}
                    placeholder="What should I add? e.g. 'add a point about gradient accumulation'"
                    className="flex-1 text-xs border border-emerald-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-300 placeholder-stone-400"
                  />
                  <button
                    onClick={handleExpand}
                    disabled={expanding || !expandDirection.trim()}
                    className="text-xs px-3 py-1.5 bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 disabled:opacity-40 transition-colors flex items-center gap-1"
                  >
                    {expanding ? <><svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg> Adding…</> : "Add"}
                  </button>
                </div>
              )}
              <ul className="space-y-2.5">
                {display.summary.map((b, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-orange-50 text-orange-500 text-xs font-semibold flex items-center justify-center mt-0.5">{i + 1}</span>
                    {edits ? (
                      <textarea className="flex-1 text-sm border border-orange-200 rounded-lg px-2.5 py-1.5 resize-none focus:outline-none focus:ring-1 focus:ring-orange-300 leading-relaxed" rows={2}
                        value={edits.summary[i]}
                        onChange={e => { const s = [...edits.summary]; s[i] = e.target.value; setEdit("summary", s); }} />
                    ) : <span className="text-sm text-stone-700 leading-relaxed flex-1">{b}</span>}
                  </li>
                ))}
                {edits && (
                  <li>
                    <button onClick={() => setEdit("summary", [...edits.summary, ""])}
                      className="text-xs text-orange-500 hover:text-orange-600 flex items-center gap-1">
                      <span>+</span> Add insight
                    </button>
                  </li>
                )}
              </ul>
            </div>

            {/* Tags + wikilinks row */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5 items-center">
                {display.tags.map((t) => (
                  <span key={t} className="relative group">
                    <TagPill tag={t} />
                    {edits && (
                      <button onClick={() => setEdit("tags", edits.tags.filter(x => x !== t))}
                        className="absolute -top-1 -right-1 bg-stone-700 text-white rounded-full w-3.5 h-3.5 text-[9px] hidden group-hover:flex items-center justify-center">×</button>
                    )}
                  </span>
                ))}
                {edits && (
                  <select className="text-xs border border-stone-200 rounded-full px-2 py-0.5 text-stone-600 bg-white"
                    defaultValue=""
                    onChange={e => { const v = e.target.value; if (v && !edits.tags.includes(v)) setEdit("tags", [...edits.tags, v]); e.target.value = ""; }}>
                    <option value="">+ tag</option>
                    {Array.from(new Set([...ontologyTags, ...VALID_TAGS])).filter(t => !edits.tags.includes(t)).sort().map(t => <option key={t}>{t}</option>)}
                  </select>
                )}
              </div>

              {(edits || display.suggested_wikilinks.length > 0) && (
                edits ? (
                  <input className="w-full text-xs border border-orange-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-orange-300"
                    placeholder="related-concept, another-concept"
                    value={edits.suggested_wikilinks.join(", ")}
                    onChange={e => setEdit("suggested_wikilinks", e.target.value.split(",").map(s => s.trim()).filter(Boolean))} />
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {display.suggested_wikilinks.map(w => (
                      <span key={w} className="text-xs font-mono text-stone-400 bg-stone-50 border border-stone-200 px-2 py-0.5 rounded-lg">[[{w}]]</span>
                    ))}
                  </div>
                )
              )}
            </div>

            {/* References */}
            {!edits && display.references && display.references.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider">Links in this content</p>
                <div className="flex flex-col gap-1">
                  {display.references.map((ref, i) => {
                    let label = ref;
                    try { label = new URL(ref).hostname.replace(/^www\./, ""); } catch (_) {}
                    const isYT = ref.includes("youtube.com") || ref.includes("youtu.be");
                    const isGH = ref.includes("github.com");
                    const icon = isYT ? "▶" : isGH ? "⌥" : "↗";
                    return (
                      <a key={i} href={ref} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-2 text-xs text-stone-600 hover:text-orange-600 transition-colors">
                        <span className="text-stone-400">{icon}</span>
                        <span className="truncate">{label}</span>
                      </a>
                    );
                  })}
                </div>
                {display.references.filter(r => /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(r)).length > 0 && (
                  <div className="pt-2">
                    <p className="text-[11px] text-stone-400 mb-1">Image links found in clip</p>
                    <div className="flex flex-wrap gap-2">
                      {display.references.filter(r => /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(r)).slice(0, 4).map((img) => (
                        <a key={img} href={img} target="_blank" rel="noopener noreferrer" className="block">
                          <img src={img} alt="clip reference" className="w-16 h-16 object-cover rounded-lg border border-stone-200" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Diagram */}
            {(display.diagram || edits) && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-stone-400 uppercase tracking-wider">Concept diagram</p>
                <div className="rounded-xl overflow-hidden border border-stone-100 bg-stone-50">
                  {edits ? (
                    <div className="space-y-2 p-3">
                      <textarea className="w-full text-xs font-mono border border-orange-200 rounded-lg px-3 py-2 resize-y focus:outline-none focus:ring-1 focus:ring-orange-300 bg-white"
                        rows={6} value={edits.diagram}
                        onChange={e => setEdit("diagram", e.target.value)}
                        placeholder="flowchart TD&#10;  A[Start] --> B[End]" />
                      {edits.diagram && <MermaidDiagram chart={edits.diagram} />}
                    </div>
                  ) : (
                    <div className="p-3">
                      <MermaidDiagram chart={display.diagram} />
                    </div>
                  )}
                </div>
              </div>
            )}
            {diagramCandidate && (
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold text-emerald-800">Validated diagram candidate · {diagramCandidate.diagram_plan?.type || "structure"}</p>
                  <button onClick={handleSelectDiagramCandidate} disabled={!!regeneratingMode || approving}
                    className="text-xs px-3 py-1.5 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-40">
                    {regeneratingMode === "select-diagram" ? "Selecting…" : "Use this diagram"}
                  </button>
                </div>
                {diagramCandidate.diagram ? <MermaidDiagram chart={diagramCandidate.diagram} /> : <p className="text-xs text-emerald-800">This source does not need a diagram. Select to remove the current one.</p>}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="px-5 py-4 border-t border-stone-100 bg-stone-50/40 space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <button
                onClick={() => handleRegenerate("full")}
                disabled={!!regeneratingMode || approving}
                className="text-xs px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-40"
              >
                {regeneratingMode === "full" ? "Regenerating wiki…" : "Regenerate wiki"}
              </button>
              <button
                onClick={() => handleRegenerate("diagram")}
                disabled={!!regeneratingMode || approving}
                className="text-xs px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-40"
              >
                {regeneratingMode === "diagram" ? "Regenerating diagram…" : "Regenerate diagram"}
              </button>
              <select value={diagramIntent} onChange={e => setDiagramIntent(e.target.value)} disabled={!!regeneratingMode || approving}
                className="text-xs rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-stone-600">
                <option value="faithful_source">Faithful source</option>
                <option value="explain_mechanism">Explain mechanism</option>
                <option value="compare_alternatives">Compare alternatives</option>
              </select>
            </div>
            <label className="flex items-center gap-2.5 cursor-pointer select-none group">
              <div className={`w-8 h-4 rounded-full transition-colors ${openThread ? "bg-orange-500" : "bg-stone-200"}`}
                onClick={() => setOpenThread(v => !v)}>
                <div className={`w-3.5 h-3.5 bg-white rounded-full shadow transition-transform mt-0.5 ml-0.5 ${openThread ? "translate-x-3.5" : ""}`} />
              </div>
              <span className="text-xs text-stone-500 group-hover:text-stone-700 transition-colors">
                Flag for deeper research <span className="text-stone-400">(adds 🔍 tag)</span>
              </span>
            </label>
            <div className="flex gap-2">
              <button onClick={() => handleApprove(true)} disabled={approving}
                className="flex-1 py-2.5 bg-stone-900 text-white rounded-xl text-sm font-semibold hover:bg-stone-800 disabled:opacity-40 transition-colors">
                {approving ? "Saving…" : "Save to wiki"}
              </button>
              <button onClick={() => handleApprove(false)} disabled={approving}
                className="px-5 py-2.5 border border-stone-200 text-stone-500 rounded-xl text-sm font-medium hover:bg-stone-50 disabled:opacity-40 transition-colors">
                Skip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── CHAT TAB ──────────────────────────────────────────────────────────────────

function ChatTab({ prefill, onOpenPage }) {
  const [readingPage, setReadingPage] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  // "Ask about it in Chat" from the topic of the day: fill the box, don't send.
  useEffect(() => { if (prefill?.text) setInput(prefill.text); }, [prefill]);
  const [loading, setLoading] = useState(false);
  const [thinking, setThinking] = useState("");
  const [savedIdx, setSavedIdx] = useState(new Set());
  const [noteDrafts, setNoteDrafts] = useState({});
  const [savedNotes, setSavedNotes] = useState(new Set());
  const bottomRef = useRef();

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, thinking]);

  async function handleSend() {
    if (!input.trim() || loading) return;
    const userMsg = input.trim();
    setInput("");
    setMessages(prev => [...prev, { role: "user", content: userMsg }]);
    setLoading(true); setThinking("Searching wiki…");
    try {
      const history = messages.map(m => ({ role: m.role, content: m.content }));
      const data = await api("/chat", { method: "POST", body: JSON.stringify({ message: userMsg, history }) });
      setThinking("");
      setMessages(prev => [...prev, { role: "assistant", content: data.answer, sources: data.sources, pages_read: data.pages_read, knowledge_card: data.knowledge_card || null, question: userMsg }]);
    } catch (e) {
      setThinking("");
      setMessages(prev => [...prev, { role: "assistant", content: `Error: ${e.message}`, sources: [], isError: true }]);
    } finally { setLoading(false); }
  }

  async function handleSaveAnswer(msg, idx) {
    try {
      await api("/save-answer", { method: "POST", body: JSON.stringify({ question: msg.question || "Chat insight", answer: msg.content, sources: msg.sources || [], pages_read: msg.pages_read || [] }) });
      setSavedIdx(prev => new Set([...prev, idx]));
    } catch (e) { alert(`Save failed: ${e.message}`); }
  }

  function updateNoteDraft(idx, patch) {
    setNoteDrafts(prev => ({
      ...prev,
      [idx]: { note_type: "nuance", note: "", ...(prev[idx] || {}), ...patch },
    }));
  }

  async function handleSaveNote(msg, idx) {
    const draft = noteDrafts[idx] || { note_type: "nuance", note: "" };
    if (!draft.note?.trim()) return;
    try {
      await api("/chat-notes", {
        method: "POST",
        body: JSON.stringify({
          note_type: draft.note_type || "nuance",
          note: draft.note,
          question: msg.question || "Chat note",
          answer_excerpt: (msg.content || "").slice(0, 1200),
          sources: msg.sources || [],
          pages_read: msg.pages_read || [],
        }),
      });
      setSavedNotes(prev => new Set([...prev, idx]));
      updateNoteDraft(idx, { note: "" });
    } catch (e) {
      alert(`Note save failed: ${e.message}`);
    }
  }

  function handleKey(e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto space-y-4 min-h-0 pb-2">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full pt-16 space-y-3">
            <div className="w-10 h-10 bg-stone-100 rounded-2xl flex items-center justify-center">
              <svg className="w-5 h-5 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"/></svg>
            </div>
            <p className="text-sm text-stone-400">Ask anything about your knowledge base</p>
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"} gap-1`}>
            {msg.role === "user" ? (
              <div className="max-w-[78%] bg-orange-500 text-white text-sm px-4 py-2.5 rounded-2xl rounded-tr-sm leading-relaxed">
                {msg.content}
              </div>
            ) : (
              <div className="w-full space-y-2">
                {msg.isError ? (
                  <div className="text-sm text-red-500 bg-red-50 border border-red-100 rounded-2xl px-4 py-3">
                    {msg.content}
                  </div>
                ) : (
                  <div
                    className="text-sm text-stone-800 leading-relaxed prose prose-sm max-w-none
                      prose-headings:text-stone-900 prose-headings:font-semibold prose-headings:mt-3 prose-headings:mb-1
                      prose-h1:text-base prose-h2:text-sm prose-h3:text-xs prose-h3:uppercase prose-h3:tracking-wide prose-h3:text-stone-500
                      prose-p:my-1.5 prose-p:text-stone-700
                      prose-strong:text-stone-900 prose-strong:font-semibold
                      prose-ul:my-1.5 prose-ul:pl-4 prose-ol:my-1.5 prose-ol:pl-4
                      prose-li:my-0.5 prose-li:text-stone-700
                      prose-code:text-orange-600 prose-code:bg-orange-50 prose-code:rounded prose-code:px-1 prose-code:text-xs
                      prose-a:text-orange-500 prose-a:no-underline hover:prose-a:underline"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(msg.content)) }}
                  />
                )}
                {msg.knowledge_card && <KnowledgeCard card={msg.knowledge_card} />}
                <div className="flex items-center gap-2 flex-wrap">
                  {msg.pages_read?.length > 0 && (
                    <div className="flex items-center gap-1 flex-wrap flex-1">
                      {msg.pages_read.map(p => (
                        <button key={p} onClick={() => setReadingPage(p)} title="Read this source"
                          className="text-[11px] text-stone-500 font-mono bg-stone-100 px-1.5 py-0.5 rounded-md hover:bg-orange-50 hover:text-orange-700">[[{p}]]</button>
                      ))}
                    </div>
                  )}
                  {!msg.isError && (
                    <button onClick={() => handleSaveAnswer(msg, i)} disabled={savedIdx.has(i)}
                      className={`ml-auto shrink-0 text-xs px-2.5 py-1 rounded-full border transition-colors whitespace-nowrap ${
                        savedIdx.has(i) ? "border-emerald-200 text-emerald-600 bg-emerald-50" : "border-stone-200 text-stone-400 hover:border-stone-300 hover:text-stone-600"
                      }`}>
                      {savedIdx.has(i) ? "✓ Saved" : "Save to wiki"}
                    </button>
                  )}
                </div>
                {!msg.isError && (
                  <div className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 space-y-2">
                    <div className="flex items-center gap-1 flex-wrap">
                      {CHAT_NOTE_TYPES.map(type => {
                        const active = (noteDrafts[i]?.note_type || "nuance") === type.id;
                        return (
                          <button key={type.id} onClick={() => updateNoteDraft(i, { note_type: type.id })}
                            className={`text-[11px] px-2 py-1 rounded-md border transition-colors ${
                              active ? "bg-white border-stone-300 text-stone-800 shadow-sm" : "border-transparent text-stone-400 hover:text-stone-700"
                            }`}>
                            {type.label}
                          </button>
                        );
                      })}
                      {savedNotes.has(i) && <span className="ml-auto text-[11px] text-emerald-600">Saved to traces</span>}
                    </div>
                    <div className="flex gap-2">
                      <textarea
                        value={noteDrafts[i]?.note || ""}
                        onChange={e => updateNoteDraft(i, { note: e.target.value })}
                        placeholder="Add nuance, correction, contradiction, or example..."
                        className="flex-1 min-h-[42px] max-h-28 resize-y rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs text-stone-700 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-200"
                      />
                      <button onClick={() => handleSaveNote(msg, i)} disabled={!noteDrafts[i]?.note?.trim()}
                        className="self-end shrink-0 rounded-lg bg-stone-900 px-3 py-2 text-xs font-medium text-white disabled:opacity-30">
                        Add note
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {thinking && (
          <div className="flex justify-start items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-stone-100 flex items-center justify-center shrink-0">
              <svg className="w-3.5 h-3.5 text-stone-500 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
            </div>
            <span className="text-sm text-stone-400">{thinking}</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="mt-3 bg-white border border-stone-200 rounded-2xl shadow-sm overflow-hidden">
        <textarea
          className="w-full px-4 pt-3 pb-2 text-sm text-stone-800 placeholder-stone-400 resize-none focus:outline-none"
          rows={2}
          placeholder="Ask your wiki…"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKey}
        />
        <div className="flex justify-end px-3 py-2 border-t border-stone-100 bg-stone-50/50">
          <button onClick={handleSend} disabled={!input.trim() || loading}
            className="px-4 py-1.5 bg-orange-500 text-white rounded-xl text-sm font-medium hover:bg-orange-600 disabled:opacity-40 transition-colors">
            Send
          </button>
        </div>
      </div>
      {readingPage && (
        <PageReaderModal name={readingPage} onClose={() => setReadingPage(null)}
          onOpenPage={name => { setReadingPage(null); onOpenPage?.(name); }} />
      )}
    </div>
  );
}

// ── CONCEPT PAGE VIEW ─────────────────────────────────────────────────────────

const EVO_COLORS = {
  "🔵": "bg-blue-50 border-blue-200 text-blue-800",
  "🟡": "bg-amber-50 border-amber-200 text-amber-800",
  "🟠": "bg-orange-50 border-orange-200 text-orange-800",
  "🔴": "bg-red-50 border-red-200 text-red-800",
  "⚪": "bg-stone-50 border-stone-200 text-stone-600",
};
const EVO_LABELS = { "🔵": "extends", "🟡": "refines", "🟠": "supersedes", "🔴": "contradicts", "⚪": "duplicate" };

function KnowledgeGapsModal({ pageName, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState(new Set());

  useEffect(() => {
    api(`/knowledge-gaps/${pageName}`, { method: "POST" })
      .then(d => { setData(d); setLoading(false); })
      .catch(e => { setError(e.message); setLoading(false); });
  }, [pageName]);

  function toggleReveal(i) {
    setRevealed(prev => { const n = new Set(prev); n.has(i) ? n.delete(i) : n.add(i); return n; });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-10 px-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl flex flex-col max-h-[85vh] mb-10">
        <div className="flex items-center justify-between px-5 py-3 border-b border-stone-100 shrink-0">
          <div>
            <span className="text-sm font-semibold text-stone-700">Knowledge Gaps — {pageName}</span>
            <p className="text-xs text-stone-400 mt-0.5">What your notes raise but don't fully answer</p>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-600 transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading && (
            <div className="flex items-center gap-2 text-sm text-stone-400 py-8 justify-center">
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
              Finding gaps in your notes…
            </div>
          )}
          {error && <p className="text-sm text-red-500">{error}</p>}
          {data && (
            <>
              {/* Gap questions */}
              {data.gaps?.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-400 mb-2">Open questions your notes can't answer</p>
                  <div className="space-y-2">
                    {data.gaps.map((gap, i) => (
                      <div key={i} className="border border-amber-100 rounded-xl overflow-hidden">
                        <button onClick={() => toggleReveal(i)}
                          className="w-full flex items-start justify-between gap-3 px-4 py-2.5 text-left hover:bg-amber-50 transition-colors">
                          <span className="text-sm text-stone-700">{gap.q}</span>
                          <svg className={`w-4 h-4 text-stone-400 shrink-0 mt-0.5 transition-transform ${revealed.has(i) ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7"/></svg>
                        </button>
                        {revealed.has(i) && (
                          <div className="px-4 py-2.5 bg-amber-50 border-t border-amber-100 text-sm text-stone-600">
                            {gap.why}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {/* Prerequisites */}
              {data.prerequisites?.length > 0 && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-400 mb-1.5">Prerequisites to understand first</p>
                  <div className="flex flex-wrap gap-1.5">
                    {data.prerequisites.map(p => (
                      <span key={p} className="text-xs px-2.5 py-1 bg-stone-100 text-stone-600 rounded-lg">{p}</span>
                    ))}
                  </div>
                </div>
              )}
              {/* Diagram */}
              {data.diagram && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-stone-400 mb-1.5">Concept map</p>
                  <MermaidDiagram chart={data.diagram} />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function EditModal({ pageName, rawContent, onClose, onSaved }) {
  const [draft, setDraft] = useState(() => {
    // Strip frontmatter for editing
    if (rawContent && rawContent.startsWith("---")) {
      const end = rawContent.indexOf("---", 3);
      if (end !== -1) return rawContent.slice(end + 3).replace(/^\n/, "");
    }
    return rawContent || "";
  });
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState("");

  async function handleSave() {
    setSaving(true);
    try {
      await api(`/edit-page/${pageName}`, { method: "POST", body: JSON.stringify({ updated_content: draft }) });
      setToast("Saved ✓");
      setTimeout(() => { setToast(""); onSaved(); }, 1000);
    } catch (e) {
      setToast(`Error: ${e.message}`);
      setTimeout(() => setToast(""), 3000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-10 px-4">
      <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-stone-100 shrink-0">
          <span className="text-sm font-semibold text-stone-700">Edit — {pageName}</span>
          <div className="flex items-center gap-2">
            <button onClick={() => setPreview(p => !p)}
              className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${preview ? "bg-stone-100 border-stone-300 text-stone-700" : "border-stone-200 text-stone-500 hover:bg-stone-50"}`}>
              {preview ? "Editor" : "Preview"}
            </button>
            <button onClick={handleSave} disabled={saving}
              className="text-xs px-3 py-1.5 rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-50 transition-colors">
              {saving ? "Saving…" : "Save"}
            </button>
            <button onClick={onClose} className="text-stone-400 hover:text-stone-600 text-lg leading-none px-1">✕</button>
          </div>
        </div>
        {/* Body */}
        <div className="flex-1 overflow-hidden">
          {preview ? (
            <div className="h-full overflow-y-auto p-5 prose prose-sm max-w-none text-stone-800"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(draft)) }} />
          ) : (
            <textarea
              className="w-full h-full resize-none p-5 font-mono text-xs text-stone-800 focus:outline-none"
              value={draft}
              onChange={e => setDraft(e.target.value)}
              spellCheck={false}
            />
          )}
        </div>
        {toast && (
          <div className="px-5 py-2 text-xs text-center border-t border-stone-100 text-emerald-600 font-medium">{toast}</div>
        )}
      </div>
    </div>
  );
}

// ── EVOLUTION TIMELINE MODAL ─────────────────────────────────────────────────

const EVO_TYPE_LABEL = {
  extends: { icon: "➕", label: "Extended" },
  refines: { icon: "✏️", label: "Refined" },
  supersedes: { icon: "🔄", label: "Superseded" },
  contradicts: { icon: "⚡", label: "Contradicted" },
  duplicates: { icon: "🔁", label: "Duplicate" },
};

function EvolutionTimelineModal({ pageName, onClose }) {
  const [events, setEvents] = useState(null);

  useEffect(() => {
    api(`/page-history/${encodeURIComponent(pageName)}`)
      .then(d => setEvents(d.events || []))
      .catch(() => setEvents([]));
  }, [pageName]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md mx-4 max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100">
          <div>
            <h3 className="text-sm font-semibold text-stone-800">Evolution Timeline</h3>
            <p className="text-xs text-stone-400 mt-0.5">{pageName}</p>
          </div>
          <button onClick={onClose} className="text-stone-400 hover:text-stone-700 text-xl leading-none">×</button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {events === null ? (
            <p className="text-sm text-stone-400 text-center py-8">Loading…</p>
          ) : events.length === 0 ? (
            <p className="text-sm text-stone-400 text-center py-8">No trace history yet — approve more items to build a timeline.</p>
          ) : (
            <ol className="relative border-l border-stone-200 space-y-6 ml-2">
              {events.map((ev, i) => {
                const meta = EVO_TYPE_LABEL[ev.evolution_type] || { icon: "📌", label: ev.evolution_type };
                const date = ev.ts ? ev.ts.slice(0, 10) : "—";
                const shortSrc = ev.source?.length > 60 ? ev.source.slice(0, 57) + "…" : ev.source;
                return (
                  <li key={i} className="ml-4">
                    <span className="absolute -left-2 flex items-center justify-center w-4 h-4 bg-orange-100 rounded-full ring-2 ring-white text-[10px]">
                      {meta.icon}
                    </span>
                    <div className="flex items-baseline gap-2 mb-0.5">
                      <span className="text-xs font-semibold text-stone-700">{meta.label}</span>
                      <span className="text-[10px] text-stone-400">{date}</span>
                    </div>
                    {ev.evolution_reason && (
                      <p className="text-xs text-stone-600 leading-relaxed mb-1">{ev.evolution_reason}</p>
                    )}
                    <p className="text-[10px] text-stone-400 truncate">{shortSrc}</p>
                    {ev.tags?.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {ev.tags.map(t => (
                          <span key={t} className="text-[10px] bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded">{t}</span>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

function ConceptPageView({ page }) {
  const [expandedSections, setExpandedSections] = useState(new Set([0]));
  const [showTimeline, setShowTimeline] = useState(false);
  const [maturity, setMaturity] = useState(page.understanding_maturity);
  const [recalculating, setRecalculating] = useState(false);

  async function recalcMaturity() {
    setRecalculating(true);
    try {
      const d = await api(`/calculate-maturity/${encodeURIComponent(page.name)}`, { method: "POST" });
      setMaturity(d.understanding_maturity);
    } catch {}
    finally { setRecalculating(false); }
  }

  const toggleSection = i => setExpandedSections(prev => {
    const n = new Set(prev); n.has(i) ? n.delete(i) : n.add(i); return n;
  });

  const evoColor = EVO_COLORS[page.evolution_badge] || EVO_COLORS["🔵"];
  const tags = Array.isArray(page.tags) ? page.tags : [];
  const sections = page.sections || [];
  const activeSections = sections.filter(s => !s.superseded);
  const supersededSections = sections.filter(s => s.superseded);

  return (
    <div className="space-y-4 pb-6">
      {showTimeline && <EvolutionTimelineModal pageName={page.name} onClose={() => setShowTimeline(false)} />}
      {/* Understanding block */}
      <div className={`rounded-2xl border p-4 ${evoColor}`}>
        <div className="flex items-start justify-between gap-3 mb-2">
          <button
            onClick={() => setShowTimeline(true)}
            className="flex items-center gap-2 hover:opacity-75 transition-opacity"
            title="View evolution timeline"
          >
            <span className="text-lg">{page.evolution_badge}</span>
            <span className="text-sm font-semibold uppercase tracking-wide opacity-70">Current understanding</span>
          </button>
          <div className="flex items-center gap-1.5 shrink-0">
            {maturity !== undefined && (
              <>
                <div className="flex items-center gap-1 px-2 py-1 bg-white/50 rounded-lg">
                  <span className="text-xs font-medium text-stone-700">Maturity {maturity}/100</span>
                  <div className="w-16 h-1.5 bg-stone-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-colors ${
                        maturity >= 70 ? "bg-emerald-500" :
                        maturity >= 50 ? "bg-amber-500" :
                        "bg-red-500"
                      }`}
                      style={{ width: `${maturity}%` }}
                    />
                  </div>
                  <button
                    onClick={recalcMaturity}
                    disabled={recalculating}
                    aria-label="Recalculate maturity score"
                    title="Recalculate maturity from backlinks, sources, revisions, activity, and contradictions"
                    className="ml-0.5 text-stone-400 hover:text-stone-600 disabled:opacity-40 transition-colors"
                  >
                    <svg className={`w-3 h-3 ${recalculating ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                  </button>
                </div>
                <span className="text-xs opacity-50">·</span>
              </>
            )}
            {maturity === undefined && (
              <>
                <button
                  onClick={recalcMaturity}
                  disabled={recalculating}
                  className="text-xs px-2 py-1 bg-white/50 rounded-lg text-stone-500 hover:text-stone-700 disabled:opacity-40"
                  title="Calculate maturity score"
                >
                    {recalculating ? "…" : "Calculate maturity"}
                </button>
                <span className="text-xs opacity-50">·</span>
              </>
            )}
            <span className="text-xs opacity-60">v{page.understanding_version}</span>
            <span className="text-xs opacity-50">·</span>
            <span className="text-xs opacity-60">{page.entry_count} {page.entry_count === 1 ? "source" : "sources"}</span>
          </div>
        </div>
        <p className="text-lg leading-relaxed font-medium">
          {page.current_understanding || "No understanding captured yet."}
        </p>
        {page.evolution_note && (
          <p className="text-xs mt-2 opacity-60 italic">{page.evolution_note}</p>
        )}
      </div>

      {/* Tags */}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map(t => <TagPill key={t} tag={t} />)}
        </div>
      )}

      {/* Any standalone diagrams (not in a section) */}
      {page.diagrams?.length > 0 && activeSections.every(s => !s.diagram) && (
        <div className="rounded-xl border border-stone-100 bg-stone-50 p-3">
          <p className="text-xs font-medium text-stone-500 mb-2">Diagram</p>
          <MermaidDiagram chart={page.diagrams[0]} />
        </div>
      )}

      {/* Source sections */}
      {activeSections.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-stone-400 uppercase tracking-wide mb-2">Evidence ({activeSections.length})</p>
          <div className="space-y-2">
            {activeSections.map((sec, i) => (
              <div key={i} className="rounded-xl border border-stone-100 bg-white overflow-hidden">
                <button onClick={() => toggleSection(i)}
                  className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-stone-50 transition-colors text-left">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base font-medium text-stone-700 truncate">
                      {sec.url ? <a href={sec.url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="hover:text-orange-600 transition-colors">{sec.title || sec.url}</a> : (sec.title || "Source")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ml-2">
                    {sec.date && <span className="text-[10px] text-stone-400">{sec.date}</span>}
                    <svg className={`w-3.5 h-3.5 text-stone-400 transition-transform ${expandedSections.has(i) ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7"/></svg>
                  </div>
                </button>
                {expandedSections.has(i) && (
                  <div className="px-4 pb-3 border-t border-stone-50 space-y-2">
                    {sec.bullets?.length > 0 && (
                      <ul className="space-y-2 mt-3">
                        {sec.bullets.map((b, j) => (
                          <li key={j} className="flex gap-2 text-base leading-relaxed text-stone-700">
                            <span className="text-orange-400 shrink-0 mt-0.5">•</span>
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {sec.key_insight && (
                      <p className="text-sm text-stone-600 border-l-2 border-orange-200 pl-3 italic mt-2">{sec.key_insight}</p>
                    )}
                    {sec.diagram && <MermaidDiagram chart={sec.diagram} />}
                    {sec.related?.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {sec.related.map(r => (
                          <span key={r} className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-500">[[{r}]]</span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Superseded sections — collapsed by default */}
      {supersededSections.length > 0 && (
        <details className="group">
          <summary className="text-xs text-stone-400 cursor-pointer hover:text-stone-600 transition-colors list-none flex items-center gap-1">
            <svg className="w-3 h-3 group-open:rotate-90 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7"/></svg>
            {supersededSections.length} superseded {supersededSections.length === 1 ? "entry" : "entries"}
          </summary>
          <div className="mt-2 space-y-2 border-l-2 border-amber-200 pl-3">
            {supersededSections.map((sec, i) => (
              <div key={i} className="rounded-xl border border-amber-100 bg-amber-50/50 px-4 py-2.5">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xs font-medium text-amber-700 opacity-70">{sec.title || "Source"}</span>
                  {sec.date && <span className="text-[10px] text-amber-400">{sec.date}</span>}
                </div>
                {sec.superseded_reason && <p className="text-xs text-amber-600 italic">Superseded: {sec.superseded_reason}</p>}
                {sec.key_insight && <p className="text-xs text-stone-400 mt-1 line-through">{sec.key_insight}</p>}
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Backlinks */}
      {page.backlinks?.length > 0 && (
        <div className="pt-3 mt-3 border-t border-stone-100">
          <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-1.5">Referenced by</p>
          <div className="flex flex-wrap gap-1">
            {page.backlinks.map(bl => (
              <span key={bl} className="text-[11px] px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-600 border border-indigo-100">[[{bl}]]</span>
            ))}
          </div>
        </div>
      )}

      {/* Quick note */}
      <QuickNoteInline pageName={page.name} />

      {/* Follow-up reads */}
      <FollowUpReads pageName={page.name || page.pageName} onOpenPage={page._onOpenPage} />
    </div>
  );
}

function QuickNoteInline({ pageName }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!note.trim()) return;
    setSaving(true);
    try {
      await api("/quick-note", { method: "POST", body: JSON.stringify({ page: pageName, note }) });
      setNote(""); setOpen(false);
    } catch (e) { alert(e.message); }
    finally { setSaving(false); }
  }

  return (
    <div className="pt-3 mt-3 border-t border-stone-100">
      {!open ? (
        <button onClick={() => setOpen(true)}
          className="text-xs text-stone-400 hover:text-stone-600 flex items-center gap-1.5 transition-colors">
          <span className="text-base leading-none">💭</span> Add a quick thought
        </button>
      ) : (
        <div className="space-y-2">
          <textarea
            autoFocus
            className="w-full text-sm border border-stone-200 rounded-xl px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-300 bg-white"
            rows={3}
            placeholder="Something you realised, a connection, a question…"
            value={note}
            onChange={e => setNote(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(); }}
          />
          <div className="flex gap-2">
            <button onClick={save} disabled={saving || !note.trim()}
              className="text-xs px-3 py-1.5 bg-stone-900 text-white rounded-lg hover:bg-stone-800 disabled:opacity-40 transition-colors">
              {saving ? "Saving…" : "Save ⌘↵"}
            </button>
            <button onClick={() => { setOpen(false); setNote(""); }}
              className="text-xs px-3 py-1.5 border border-stone-200 text-stone-500 rounded-lg hover:bg-stone-50 transition-colors">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function FollowUpReads({ pageName, onOpenPage }) {
  const [suggestions, setSuggestions] = useState(null);

  useEffect(() => {
    if (!pageName) return;
    const history = JSON.parse(localStorage.getItem("sw_read_history") || "[]")
      .filter(n => n !== pageName).slice(0, 5);
    const qs = history.length ? `?recently_read=${history.join(",")}` : "";
    api(`/follow-up/${pageName}${qs}`)
      .then(d => setSuggestions(d.suggestions || []))
      .catch(() => setSuggestions([]));
  }, [pageName]);

  if (!suggestions || suggestions.length === 0) return null;

  return (
    <div className="pt-4 mt-4 border-t border-stone-100">
      <p className="text-[10px] font-semibold text-stone-400 uppercase tracking-wider mb-2.5">Continue reading</p>
      <div className="space-y-1.5">
        {suggestions.map(s => (
          <button key={s.name} onClick={() => onOpenPage?.(s.name)}
            className="w-full text-left flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-stone-100 hover:border-orange-200 hover:bg-orange-50/40 transition-all group">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-stone-800 truncate group-hover:text-orange-700">{s.title}</span>
                <span className="shrink-0 text-[10px] text-stone-400 bg-stone-100 px-1.5 py-0.5 rounded-full">{s.entry_count}</span>
              </div>
              <p className="text-[10px] text-stone-400 mt-0.5">{s.reason}</p>
            </div>
            <svg className="w-3.5 h-3.5 text-stone-300 group-hover:text-orange-400 shrink-0 transition-colors" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7"/>
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── KNOWLEDGE CARD (Chat) ──────────────────────────────────────────────────────

function KnowledgeCard({ card }) {
  const [expanded, setExpanded] = useState(false);
  const evoColor = EVO_COLORS[card.evolution_badge] || EVO_COLORS["🔵"];
  const tags = Array.isArray(card.tags) ? card.tags : [];
  const sections = card.sections || [];

  return (
    <div className="mt-3 rounded-2xl border border-stone-200 overflow-hidden bg-white">
      {/* Understanding header */}
      <div className={`px-4 py-3 border-b ${evoColor}`}>
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-1.5">
            <span>{card.evolution_badge || "🔵"}</span>
            <span className="text-xs font-semibold">{card.title}</span>
          </div>
          <span className="text-[10px] opacity-60">v{card.understanding_version} · {card.entry_count} sources</span>
        </div>
        <p className="text-xs leading-relaxed">{card.current_understanding || "No current understanding yet."}</p>
        {card.evolution_note && <p className="text-[10px] mt-1 opacity-60 italic">{card.evolution_note}</p>}
      </div>

      {/* Tags */}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1 px-4 py-2 border-b border-stone-100">
          {tags.map(t => <TagPill key={t} tag={t} />)}
        </div>
      )}

      {/* Expand toggle for sources + diagrams */}
      <button onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center justify-between px-4 py-2 text-xs text-stone-400 hover:text-stone-600 hover:bg-stone-50 transition-colors">
        <span>{sections.length} source{sections.length !== 1 ? "s" : ""}{card.diagrams?.length ? ` · ${card.diagrams.length} diagram${card.diagrams.length > 1 ? "s" : ""}` : ""}</span>
        <svg className={`w-3.5 h-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7"/></svg>
      </button>

      {expanded && (
        <div className="px-4 pb-3 space-y-3 border-t border-stone-50">
          {/* Diagrams */}
          {card.diagrams?.map((d, i) => (
            <MermaidDiagram key={i} chart={d} />
          ))}
          {/* Source timeline */}
          {sections.filter(s => !s.superseded).map((sec, i) => (
            <div key={i} className="border-l-2 border-stone-100 pl-3 py-1">
              <div className="flex items-center gap-2 mb-1">
                {sec.url
                  ? <a href={sec.url} target="_blank" rel="noreferrer" className="text-xs font-medium text-orange-600 hover:underline truncate">{sec.title || sec.url}</a>
                  : <span className="text-xs font-medium text-stone-600">{sec.title || "Source"}</span>}
                {sec.date && <span className="text-[10px] text-stone-400 shrink-0">{sec.date}</span>}
              </div>
              {sec.key_insight && <p className="text-xs text-stone-500 italic">{sec.key_insight}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── BROWSE TAB ────────────────────────────────────────────────────────────────

// Stable key from item text — survives re-runs (same suggestion = same key)
function _healthKey(text) {
  let h = 0;
  for (let i = 0; i < Math.min(text.length, 120); i++) {
    h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  }
  return "hk_" + Math.abs(h).toString(36);
}

// localStorage helpers — persist acked/applied items across sessions
const LS_HEALTH = "sw_health_acked";
function loadHealthAcked() {
  try { return JSON.parse(localStorage.getItem(LS_HEALTH) || "{}"); } catch { return {}; }
}
function saveHealthAcked(map) {
  try { localStorage.setItem(LS_HEALTH, JSON.stringify(map)); } catch {}
}

// Build a flat list of all AUTO-APPLICABLE actions from a lint report.
// missing_connections are intentionally excluded — /fix-page can't insert wikilinks,
// so showing Apply for them was misleading. They display as read-only hints.
function buildActions(report, onFix, existingPages = new Set()) {
  const pageExists = slug => existingPages.size === 0 || existingPages.has(slug);
  const actions = [];
  (report.quick_wins || []).forEach((w, i) => {
    const pageMatches = [...w.matchAll(/\[\[([^\]]+)\]\]/g)].map(m => m[1]);
    const wl = w.toLowerCase();
    const isMerge = wl.includes("merge");
    const isCreate = wl.includes("create") || wl.includes("stub") || wl.includes("new page");
    // Only treat as fix if it's about normalizing existing links/structure (not adding new content)
    const isFix = !isCreate && (wl.includes("standardis") || wl.includes("kebab") || wl.includes("sort") || wl.includes("recount"));
    if (isMerge && pageMatches.length >= 2 && pageExists(pageMatches[0]) && pageExists(pageMatches[1])) {
      actions.push({ key: `win-${i}`, type: "merge", label: w, source: pageMatches[0], target: pageMatches[1] });
    } else if (isFix && pageMatches[0] && onFix && pageExists(pageMatches[0])) {
      actions.push({ key: `win-${i}`, type: "fix", label: w, page: pageMatches[0] });
    }
  });
  (report.inconsistencies || []).forEach((inc, i) => {
    const pages = Array.isArray(inc.pages) ? inc.pages : [inc.pages];
    if (pages.length === 2 && pageExists(pages[0]) && pageExists(pages[1])) {
      actions.push({ key: `inc-${i}`, type: "merge", label: `Merge ${pages[0]} + ${pages[1]}: ${inc.issue}`, source: pages[0], target: pages[1] });
    }
  });
  // missing_connections: now auto-applicable via /add-link
  (report.missing_connections || []).forEach((c, i) => {
    if (pageExists(c.from_page)) {
      actions.push({ key: `conn-${i}`, type: "add-link", label: `${c.from_page}->${c.to_page}:${c.reason}`, from_page: c.from_page, to_page: c.to_page });
    }
  });
  // suggested_articles: auto-create stub pages via /create-stub
  (report.suggested_articles || []).forEach((a, i) => {
    const slug = a.title.toLowerCase().replace(/\s+/g, "-").replace(/[^\w-]/g, "");
    if (!pageExists(slug)) {
      actions.push({ key: `art-${i}`, type: "create-stub", label: `article:${a.title}`, slug, reason: a.reason });
    }
  });
  return actions;
}

function LintPanel({ onClose, onConsolidate, onFix }) {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(new Set());
  // ackedMap: { stableKey: { status: "applied"|"noted", date: "YYYY-MM-DD" } }
  // persisted to localStorage so it survives refreshes and re-runs
  const [ackedMap, setAckedMap] = useState(() => loadHealthAcked());
  const [applyingAll, setApplyingAll] = useState(false);
  const [applyProgress, setApplyProgress] = useState({ done: 0, total: 0 });
  const [currentKey, setCurrentKey] = useState(null);
  const [existingPages, setExistingPages] = useState(new Set());

  function markAcked(text, status) {
    const key = _healthKey(text);
    const date = new Date().toISOString().slice(0, 10);
    setAckedMap(prev => {
      const next = { ...prev, [key]: { status, date } };
      saveHealthAcked(next);
      return next;
    });
  }
  function isAcked(text) { return !!ackedMap[_healthKey(text)]; }
  function ackedInfo(text) { return ackedMap[_healthKey(text)] || null; }

  // Load cached result immediately on open — no Sonnet call
  useEffect(() => {
    fetch(`${API}/lint`)
      .then(r => r.status === 204 ? null : r.json())
      .then(data => { if (data) setReport(data); })
      .catch(() => {});
    // Fetch known page slugs so we can filter out actions on non-existent pages
    fetch(`${API}/pages?folder=cs`)
      .then(r => r.json())
      .then(d => setExistingPages(new Set((d.pages || []).map(p => p.name))))
      .catch(() => {});
  }, []);

  // Reset selections when report changes (but keep ackedMap — it's content-keyed)
  useEffect(() => {
    setSelected(new Set());
  }, [report]);

  async function runLint(save = false, force_refresh = false) {
    setRunning(true); setError("");
    try {
      const data = await api("/lint", { method: "POST", body: JSON.stringify({ save, force_refresh }) });
      setReport(data);
      if (save) setSaved(true);
    } catch (e) { setError(e.message); }
    finally { setRunning(false); setSaving(false); }
  }

  const scoreColor = s => s >= 80 ? "text-emerald-600" : s >= 60 ? "text-amber-600" : "text-red-500";
  const scoreBg = s => s >= 80 ? "bg-emerald-50 border-emerald-100" : s >= 60 ? "bg-amber-50 border-amber-100" : "bg-red-50 border-red-100";

  const actions = report ? buildActions(report, onFix, existingPages) : [];
  const pendingActions = actions.filter(a => !isAcked(a.label));
  const allSelected = pendingActions.length > 0 && pendingActions.every(a => selected.has(a.key));

  function toggleAction(key) {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(pendingActions.map(a => a.key)));
    }
  }

  async function applySelected() {
    const toApply = actions.filter(a => selected.has(a.key) && !isAcked(a.label));
    const total = toApply.length;
    setApplyingAll(true);
    setApplyProgress({ done: 0, total });
    const failures = [];
    for (const action of toApply) {
      setCurrentKey(action.key);
      try {
        if (action.type === "merge") {
          await api("/consolidate", { method: "POST", body: JSON.stringify({ source: action.source, target: action.target }) });
        } else if (action.type === "fix") {
          await api(`/fix-page/${encodeURIComponent(action.page)}`, { method: "POST" });
        } else if (action.type === "add-link") {
          await api("/add-link", { method: "POST", body: JSON.stringify({ from_page: action.from_page, to_page: action.to_page }) });
        } else if (action.type === "create-stub") {
          await api("/create-stub", { method: "POST", body: JSON.stringify({ slug: action.slug, reason: action.reason }) });
        }
        markAcked(action.label, "applied");
        setSelected(prev => { const n = new Set(prev); n.delete(action.key); return n; });
        setApplyProgress(prev => ({ ...prev, done: prev.done + 1 }));
      } catch (e) {
        failures.push(`• ${action.label}: ${e.message}`);
        setApplyProgress(prev => ({ ...prev, done: prev.done + 1 }));
        // Continue applying remaining actions
      }
    }
    setCurrentKey(null);
    setApplyingAll(false);
    if (failures.length > 0) {
      alert(`${total - failures.length}/${total} applied.\n\nFailed:\n${failures.join("\n")}`);
    }
  }

  return (
    <div className="bg-white border border-stone-200 rounded-2xl shadow-sm overflow-hidden mb-4 flex flex-col max-h-[60vh]">
      <div className="flex items-center justify-between px-4 py-3 border-b border-stone-100 bg-stone-50/50 shrink-0">
        <div>
          <h3 className="text-sm font-semibold text-stone-800">Wiki Health Check</h3>
          {report?.ran_at && !running && (
            <p className={`text-[10px] mt-0.5 ${report.from_cache ? "text-amber-600" : "text-stone-400"}`}>
              {report.from_cache && "📦 "} {report.from_cache ? "Cached " : "Last "}run {report.ran_at}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => runLint(false, false)} disabled={running}
            className="text-xs px-2.5 py-1 rounded-lg border border-stone-200 text-stone-500 hover:bg-stone-50 disabled:opacity-40 transition-colors"
            title={report?.from_cache ? "Use cached report from last 24h" : "Run health check"}>
            {running ? (
              <span className="flex items-center gap-1">
                <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
                Scanning…
              </span>
            ) : report ? "Re-run" : "Run"}
          </button>
          {report?.from_cache && (
            <button onClick={() => runLint(false, true)} disabled={running}
              className="text-xs px-2.5 py-1 rounded-lg border border-amber-200 text-amber-600 hover:bg-amber-50 disabled:opacity-40 transition-colors"
              title="Force refresh: re-run Sonnet scan, bypass cache">
              🔄 Force
            </button>
          )}
          <button onClick={onClose} className="w-6 h-6 flex items-center justify-center text-stone-400 hover:text-stone-600 rounded-lg hover:bg-stone-100 text-xs">✕</button>
        </div>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto flex-1">
        {!report && !running && (
          <p className="text-xs text-stone-500">No report yet — hit Run to scan all concept pages.</p>
        )}
        {error && <p className="text-xs text-red-500">{error}</p>}

        {report && (
          <div className="space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border ${scoreBg(report.health_score)}`}>
                <span className={`text-xl font-bold ${scoreColor(report.health_score)}`}>{report.health_score}</span>
                <span className="text-xs text-stone-500">/ 100 · {report.pages_scanned} pages</span>
              </div>
            </div>

            {report.category_scores && Object.keys(report.category_scores).length > 0 && (
              <div>
                <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">By category</p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(report.category_scores).sort((a, b) => b[1] - a[1]).map(([group, score]) => (
                    <div key={group} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs ${scoreBg(score)}`}>
                      <span className="text-stone-500 capitalize">{group}</span>
                      <span className={`font-bold ${scoreColor(score)}`}>{score}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Legend */}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-stone-400 border-t border-stone-100 pt-2">
              <span>⚡ 🔗 📝 — checkbox = auto-applied via Apply button</span>
              <span>⚠ 🏝 — mark done after you fix manually</span>
            </div>

            {report.quick_wins?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-stone-600 mb-1.5">⚡ Quick wins <span className="font-normal text-stone-400 ml-1">— auto-applicable</span></p>
                <ul className="space-y-1.5">
                  {report.quick_wins.map((w, i) => {
                    const key = `win-${i}`;
                    const action = actions.find(a => a.key === key);
                    const acked = ackedInfo(action ? action.label : w);
                    const isDone = !!acked;
                    return (
                      <li key={i} className={`text-xs flex items-start gap-2 ${isDone ? "opacity-40" : "text-stone-600"}`}>
                        {action && !isDone ? (
                          <input type="checkbox" checked={selected.has(key)} onChange={() => toggleAction(key)}
                            className="mt-0.5 shrink-0 accent-orange-500 cursor-pointer" />
                        ) : <span className="w-3.5 shrink-0" />}
                        <span className={`flex-1 ${isDone ? "line-through" : ""}`}>• {w}</span>
                        {isDone
                          ? <span className="shrink-0 text-emerald-600 text-[10px] whitespace-nowrap">✓ {acked.status} {acked.date}</span>
                          : !action && <button onClick={() => markAcked(w, "noted")} className="shrink-0 text-[10px] text-stone-400 hover:text-stone-600 border border-stone-200 rounded px-1">Mark done</button>
                        }
                        {currentKey === key && <span className="shrink-0 text-orange-500 text-[10px]">running…</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {report.inconsistencies?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-red-600 mb-1.5">⚠ Inconsistencies <span className="font-normal text-stone-400 ml-1">— edit pages manually, then mark done</span></p>
                <ul className="space-y-1.5">
                  {report.inconsistencies.map((inc, i) => {
                    const pages = Array.isArray(inc.pages) ? inc.pages : [inc.pages];
                    const key = `inc-${i}`;
                    const action = actions.find(a => a.key === key);
                    const itemText = `${pages.join("+")}:${inc.issue}`;
                    const acked = ackedInfo(action ? action.label : itemText);
                    const isDone = !!acked;
                    return (
                      <li key={i} className={`text-xs flex items-start gap-2 ${isDone ? "opacity-40" : "text-stone-600"}`}>
                        {action && !isDone ? (
                          <input type="checkbox" checked={selected.has(key)} onChange={() => toggleAction(key)}
                            className="mt-0.5 shrink-0 accent-orange-500 cursor-pointer" />
                        ) : <span className="w-3.5 shrink-0" />}
                        <span className={`flex-1 ${isDone ? "line-through" : ""}`}><span className="font-medium">{pages.join(" + ")}</span>: {inc.issue}</span>
                        {isDone
                          ? <span className="shrink-0 text-emerald-600 text-[10px] whitespace-nowrap">✓ {acked.status} {acked.date}</span>
                          : <button onClick={() => markAcked(action ? action.label : itemText, "noted")} className="shrink-0 text-[10px] text-stone-400 hover:text-stone-600 border border-stone-200 rounded px-1">Mark done</button>
                        }
                        {currentKey === key && <span className="shrink-0 text-orange-500 text-[10px]">merging…</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {report.missing_connections?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-stone-600 mb-1.5">🔗 Missing connections <span className="font-normal text-stone-400 ml-1">— auto-inserts See also: [[link]] into the page</span></p>
                <ul className="space-y-1.5">
                  {report.missing_connections.map((c, i) => {
                    const key = `conn-${i}`;
                    const action = actions.find(a => a.key === key);
                    const itemText = `${c.from_page}->${c.to_page}:${c.reason}`;
                    const acked = ackedInfo(action ? action.label : itemText);
                    const isDone = !!acked;
                    return (
                      <li key={i} className={`text-xs flex items-start gap-2 ${isDone ? "opacity-40" : "text-stone-600"}`}>
                        {action && !isDone ? (
                          <input type="checkbox" checked={selected.has(key)} onChange={() => toggleAction(key)}
                            className="mt-0.5 shrink-0 accent-orange-500 cursor-pointer" />
                        ) : <span className="w-3.5 shrink-0" />}
                        <span className={`flex-1 ${isDone ? "line-through" : ""}`}><span className="font-mono">[[{c.from_page}]]</span> → <span className="font-mono">[[{c.to_page}]]</span>: {c.reason}</span>
                        {isDone
                          ? <span className="shrink-0 text-emerald-600 text-[10px] whitespace-nowrap">✓ {acked.status} {acked.date}</span>
                          : !action && <button onClick={() => markAcked(itemText, "noted")} className="shrink-0 text-[10px] text-stone-400 hover:text-stone-600 border border-stone-200 rounded px-1">Mark done</button>
                        }
                        {currentKey === key && <span className="shrink-0 text-orange-500 text-[10px]">linking…</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {report.suggested_articles?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-stone-600 mb-1.5">📝 Suggested articles <span className="font-normal text-stone-400 ml-1">— creates a stub page so the concept exists; fill via Capture later</span></p>
                <ul className="space-y-1">
                  {report.suggested_articles.map((a, i) => {
                    const key = `art-${i}`;
                    const action = actions.find(ac => ac.key === key);
                    const itemText = `article:${a.title}`;
                    const acked = ackedInfo(action ? action.label : itemText);
                    const isDone = !!acked;
                    return (
                      <li key={i} className={`text-xs flex items-start gap-2 ${isDone ? "opacity-40" : "text-stone-600"}`}>
                        {action && !isDone ? (
                          <input type="checkbox" checked={selected.has(key)} onChange={() => toggleAction(key)}
                            className="mt-0.5 shrink-0 accent-orange-500 cursor-pointer" />
                        ) : <span className="w-3.5 shrink-0" />}
                        <span className={`flex-1 ${isDone ? "line-through" : ""}`}><span className="font-medium">{a.title}</span>: {a.reason}</span>
                        {isDone
                          ? <span className="shrink-0 text-emerald-600 text-[10px] whitespace-nowrap">✓ {acked.status} {acked.date}</span>
                          : !action && <button onClick={() => markAcked(itemText, "noted")} className="shrink-0 text-[10px] text-stone-400 hover:text-stone-600 border border-stone-200 rounded px-1">Mark done</button>
                        }
                        {currentKey === key && <span className="shrink-0 text-orange-500 text-[10px]">creating…</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {report.orphaned_pages?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-stone-600 mb-1.5">🏝 Orphaned pages <span className="font-normal text-stone-400 ml-1">— add [[links]] to them from other pages</span></p>
                <div className="flex flex-wrap gap-1.5">
                  {report.orphaned_pages.map((p, i) => {
                    const itemText = `orphan:${p}`;
                    const acked = ackedInfo(itemText);
                    return acked ? (
                      <span key={i} className="text-[10px] bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-0.5 font-mono text-emerald-600 line-through opacity-50">{p}</span>
                    ) : (
                      <button key={i} onClick={() => markAcked(itemText, "noted")}
                        className="text-xs bg-stone-100 border border-stone-200 rounded-lg px-2 py-0.5 font-mono text-stone-500 hover:bg-orange-50 hover:border-orange-200 hover:text-orange-700 transition-colors"
                        title="Click to mark as acknowledged">
                        {p}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button onClick={() => { setSaving(true); runLint(true); }} disabled={saving || saved}
              className={`text-xs px-3 py-1.5 rounded-xl border transition-colors ${saved ? "border-emerald-200 text-emerald-600 bg-emerald-50" : "border-stone-200 text-stone-600 hover:bg-stone-50"}`}>
              {saved ? "✓ Saved to wiki" : saving ? "Saving…" : "Save report to wiki"}
            </button>
          </div>
        )}
      </div>

      {/* Sticky batch action footer — only shown when report has actionable items */}
      {actions.length > 0 && (
        <div className="shrink-0 border-t border-stone-100 bg-stone-50/80 px-4 py-2.5 flex items-center justify-between gap-3">
          <button onClick={toggleSelectAll}
            className="text-xs text-stone-500 hover:text-stone-700 underline underline-offset-2 whitespace-nowrap">
            {allSelected ? "Deselect all" : `Select all (${pendingActions.length})`}
          </button>
          <button
            onClick={applySelected}
            disabled={selected.size === 0 || applyingAll}
            className="text-xs px-3 py-1.5 rounded-xl bg-orange-500 text-white font-medium hover:bg-orange-600 disabled:opacity-40 transition-colors whitespace-nowrap">
            {applyingAll
              ? `Applying… (${applyProgress.done}/${applyProgress.total})`
              : selected.size > 0
                ? `Apply selected (${selected.size})`
                : "Apply selected"}
          </button>
        </div>
      )}
    </div>
  );
}

function ConsolidateModal({ pages, prefill, onClose, onDone, force = false }) {
  const [source, setSource] = useState(prefill?.source || "");
  const [target, setTarget] = useState(prefill?.target || "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(null); // dry-run result, shown before anything is written

  const body = extra => JSON.stringify({ source, target, ...(force ? { force: true } : {}), ...extra });

  async function handlePreview() {
    if (!source || !target || source === target) return;
    setLoading(true); setError("");
    try {
      setDraft(await api("/consolidate", { method: "POST", body: body({ dry_run: true }) }));
    } catch (e) { setError(e.message); }
    setLoading(false);
  }

  async function handleApply() {
    setLoading(true); setError("");
    try {
      await api("/consolidate", { method: "POST", body: body({ merged: draft.preview, source_sha: draft.source_sha, target_sha: draft.target_sha }) });
      onDone();
    } catch (e) { setError(e.message); setLoading(false); }
  }

  // A merged page far shorter than its two inputs usually means the LLM output was cut off.
  const keptPct = draft ? Math.round((draft.merged_chars / Math.max(1, draft.input_chars)) * 100) : null;
  const pick = setter => e => { setter(e.target.value); setDraft(null); };

  return (
    <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className={`bg-white rounded-2xl shadow-xl border border-stone-200 p-5 w-full ${draft ? "max-w-2xl" : "max-w-sm"} space-y-4`}>
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-stone-900">{draft ? "Review merge" : "Merge pages"}</h3>
          <button onClick={onClose} className="w-6 h-6 flex items-center justify-center text-stone-400 hover:text-stone-600 rounded-lg hover:bg-stone-100 text-xs">✕</button>
        </div>

        {!draft ? (
          <>
            <p className="text-xs text-stone-500">An LLM drafts SOURCE merged into TARGET. You review the draft before anything is saved. Applying deletes SOURCE; both originals are backed up first.</p>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-stone-600">Source (will be deleted)</label>
              <select value={source} onChange={pick(setSource)}
                className="w-full border border-stone-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 bg-white">
                <option value="">— select page —</option>
                {pages.filter(p => p.name !== target).map(p => (
                  <option key={p.name} value={p.name}>{p.title}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-stone-600">Target (kept, merged into)</label>
              <select value={target} onChange={pick(setTarget)}
                className="w-full border border-stone-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 bg-white">
                <option value="">— select page —</option>
                {pages.filter(p => p.name !== source).map(p => (
                  <option key={p.name} value={p.name}>{p.title}</option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <>
            <p className="text-xs text-stone-500">
              <span className="font-medium text-stone-700">{draft.source}</span> → <span className="font-medium text-stone-700">{draft.target}</span>.
              {" "}Merged page is {draft.merged_chars.toLocaleString()} characters, {keptPct}% of the two originals combined.
            </p>
            {keptPct < 60 && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                The draft is much shorter than the two pages together. Content may have been dropped or cut off. Read it carefully before applying.
              </p>
            )}
            <pre className="text-xs text-stone-700 bg-stone-50 border border-stone-200 rounded-xl p-3 max-h-96 overflow-auto whitespace-pre-wrap">{draft.preview}</pre>
          </>
        )}

        {error && <p className="text-xs text-red-500">{error}</p>}

        <div className="flex gap-2">
          <button onClick={draft ? () => setDraft(null) : onClose} disabled={loading}
            className="flex-1 py-2.5 border border-stone-200 rounded-xl text-sm text-stone-600 hover:bg-stone-50 transition-colors">
            {draft ? "Back" : "Cancel"}
          </button>
          {!draft ? (
            <button onClick={handlePreview} disabled={!source || !target || source === target || loading}
              className="flex-1 py-2.5 bg-orange-500 text-white rounded-xl text-sm font-medium hover:bg-orange-600 disabled:opacity-40 transition-colors">
              {loading ? "Drafting…" : "Preview merge"}
            </button>
          ) : (
            <button onClick={handleApply} disabled={loading}
              className="flex-1 py-2.5 bg-orange-500 text-white rounded-xl text-sm font-medium hover:bg-orange-600 disabled:opacity-40 transition-colors">
              {loading ? "Applying…" : "Apply merge"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── KNOWLEDGE GRAPH ───────────────────────────────────────────────────────────

const TAG_COLORS_GRAPH = {
  Agents:"#f97316", Agentic:"#fb923c", LLM:"#8b5cf6", RAG:"#06b6d4",
  Inference:"#10b981", KVCache:"#0ea5e9", Attention:"#6366f1",
  Embeddings:"#ec4899", MLOps:"#84cc16", Serving:"#14b8a6",
  Engineering:"#64748b", Systems:"#94a3b8",
};

function GraphPanel({ onClose, onOpenPage }) {
  const canvasRef = useRef(null);
  const [graphData, setGraphData] = useState(null);
  const [hovered, setHovered] = useState(null);   // tooltip only — never triggers canvas re-init
  const hoveredRef = useRef(null);                 // canvas draw reads this (no re-init on hover)
  const simRef = useRef(null);

  useEffect(() => {
    api("/graph").then(d => setGraphData(d)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!graphData || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const W = canvas.width = canvas.offsetWidth;
    const H = canvas.height = canvas.offsetHeight;
    const ctx = canvas.getContext("2d");

    // Init node positions
    const nodes = graphData.nodes.map(n => ({
      ...n,
      x: W / 2 + (Math.random() - 0.5) * W * 0.6,
      y: H / 2 + (Math.random() - 0.5) * H * 0.6,
      vx: 0, vy: 0,
    }));
    const nodeMap = Object.fromEntries(nodes.map(n => [n.id, n]));
    const edges = graphData.edges
      .map(e => ({ source: nodeMap[e.source], target: nodeMap[e.target] }))
      .filter(e => e.source && e.target);

    let frame;
    const REPULSION = 3500, SPRING = 0.04, DAMPING = 0.82, CENTER = 0.012;

    function tick() {
      // Center gravity
      nodes.forEach(n => { n.vx += (W/2 - n.x) * CENTER; n.vy += (H/2 - n.y) * CENTER; });
      // Repulsion
      for (let i = 0; i < nodes.length; i++) for (let j = i+1; j < nodes.length; j++) {
        const dx = nodes[j].x - nodes[i].x, dy = nodes[j].y - nodes[i].y;
        const d2 = Math.max(dx*dx + dy*dy, 100);
        const f = REPULSION / d2;
        nodes[i].vx -= dx*f; nodes[i].vy -= dy*f;
        nodes[j].vx += dx*f; nodes[j].vy += dy*f;
      }
      // Spring edges
      edges.forEach(({ source: s, target: t }) => {
        const dx = t.x - s.x, dy = t.y - s.y;
        const d = Math.sqrt(dx*dx + dy*dy) || 1;
        const f = (d - 120) * SPRING;
        const fx = (dx/d)*f, fy = (dy/d)*f;
        s.vx += fx; s.vy += fy; t.vx -= fx; t.vy -= fy;
      });
      // Integrate
      nodes.forEach(n => {
        n.vx *= DAMPING; n.vy *= DAMPING;
        n.x = Math.max(30, Math.min(W-30, n.x + n.vx));
        n.y = Math.max(30, Math.min(H-30, n.y + n.vy));
      });
    }

    function draw() {
      ctx.clearRect(0, 0, W, H);
      // Edges
      edges.forEach(({ source: s, target: t }) => {
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(t.x, t.y);
        ctx.strokeStyle = "rgba(148,163,184,0.35)"; ctx.lineWidth = 1.5; ctx.stroke();
      });
      // Nodes
      nodes.forEach(n => {
        const r = Math.max(8, Math.min(18, 6 + n.entry_count * 2));
        const color = TAG_COLORS_GRAPH[n.tags?.[0]] || "#94a3b8";
        const isHov = hoveredRef.current?.id === n.id;
        ctx.beginPath(); ctx.arc(n.x, n.y, r + (isHov ? 3 : 0), 0, Math.PI*2);
        ctx.fillStyle = isHov ? color : color + "cc";
        ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
        // Label
        ctx.font = isHov ? "bold 10px system-ui" : "10px system-ui";
        ctx.fillStyle = isHov ? "#1e293b" : "#475569";
        ctx.textAlign = "center";
        const label = n.title.length > 16 ? n.title.slice(0,15)+"…" : n.title;
        ctx.fillText(label, n.x, n.y + r + 12);
      });
    }

    let iter = 0;
    function loop() {
      if (iter++ < 200) tick(); // settle
      draw();
      frame = requestAnimationFrame(loop);
    }
    frame = requestAnimationFrame(loop);
    simRef.current = { nodes, loop };

    // Mouse hover + click
    function getNode(mx, my) {
      return simRef.current?.nodes.find(n => {
        const r = Math.max(8, Math.min(18, 6 + n.entry_count * 2)) + 4;
        return (mx-n.x)**2 + (my-n.y)**2 < r*r;
      });
    }
    function onMove(e) {
      const rect = canvas.getBoundingClientRect();
      const n = getNode(e.clientX - rect.left, e.clientY - rect.top);
      hoveredRef.current = n || null;   // canvas draw (no re-render)
      setHovered(n || null);            // tooltip div only
      canvas.style.cursor = n ? "pointer" : "default";
    }
    function onClick(e) {
      const rect = canvas.getBoundingClientRect();
      const n = getNode(e.clientX - rect.left, e.clientY - rect.top);
      if (n) onOpenPage(n.id);
    }
    canvas.addEventListener("mousemove", onMove);
    canvas.addEventListener("click", onClick);
    return () => { cancelAnimationFrame(frame); canvas.removeEventListener("mousemove", onMove); canvas.removeEventListener("click", onClick); };
  }, [graphData]); // hoveredRef is a ref — changing it never triggers re-init

  return (
    <div className="mb-4 bg-white border border-violet-100 rounded-2xl overflow-hidden shadow-sm">
      <div className="flex items-center justify-between px-4 py-3 bg-violet-50 border-b border-violet-100">
        <span className="text-sm font-semibold text-violet-900">🕸 Knowledge Graph</span>
        <div className="flex items-center gap-3">
          <span className="text-xs text-violet-400">{graphData?.nodes.length ?? 0} pages · {graphData?.edges.length ?? 0} connections</span>
          <button onClick={onClose} className="text-violet-400 hover:text-violet-700 text-lg leading-none">×</button>
        </div>
      </div>
      <div className="relative">
        {!graphData && <div className="h-72 flex items-center justify-center text-sm text-stone-400">Loading graph…</div>}
        {graphData && <canvas ref={canvasRef} className="w-full h-72 block" style={{ height: 288 }} />}
        {hovered && (
          <div className="absolute bottom-3 left-3 bg-white/95 border border-stone-200 rounded-xl px-3 py-2 shadow-sm pointer-events-none">
            <p className="text-xs font-semibold text-stone-800">{hovered.title}</p>
            <p className="text-[10px] text-stone-400">{hovered.entry_count} source{hovered.entry_count !== 1 ? "s" : ""} · {hovered.tags?.join(", ")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ── INSIGHTS PANEL ────────────────────────────────────────────────────────────

function InsightsPanel({ onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    try {
      const d = await api("/system-insights");
      setData(d);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, []);

  async function runAnalysis() {
    setAnalyzing(true); setError("");
    try {
      const d = await api("/analyze-traces", { method: "POST" });
      await load();
    } catch (e) { setError(e.message); }
    finally { setAnalyzing(false); }
  }

  const SECTION_ICONS = {
    "Extraction Patterns": "📊",
    "Tag Confusion": "🏷️",
    "Duplicate Signals": "🔁",
    "Rejection Patterns": "🚫",
    "Prompt Hints": "💡",
    "Routing Recommendations": "🔀",
    "Architecture Recommendations": "🏗️",
  };

  return (
    <div className="mb-4 bg-white border border-indigo-100 rounded-2xl overflow-hidden shadow-sm">
      <div className="flex items-center justify-between px-4 py-3 bg-indigo-50 border-b border-indigo-100">
        <div>
          <span className="text-sm font-semibold text-indigo-900">🧠 System Learnings</span>
          {data?.last_analyzed && (
            <span className="ml-2 text-xs text-indigo-400">Last analyzed {data.last_analyzed}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-indigo-400">{data?.traces_count ?? 0} traces</span>
          <button onClick={runAnalysis} disabled={analyzing || (data?.traces_count ?? 0) < 3}
            className="text-xs px-3 py-1 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-40 transition-colors">
            {analyzing ? "Analyzing…" : "Run analysis"}
          </button>
          <button onClick={onClose} className="text-indigo-400 hover:text-indigo-700 text-lg leading-none">×</button>
        </div>
      </div>

      <div className="p-4">
        {loading && <p className="text-sm text-stone-400 text-center py-4">Loading…</p>}
        {error && <p className="text-xs text-red-500 mb-3">{error}</p>}

        {!loading && !data?.exists && (
          <div className="text-center py-6 space-y-2">
            <p className="text-sm text-stone-500">No analysis yet.</p>
            <p className="text-xs text-stone-400">
              {(data?.traces_count ?? 0) < 3
                ? `Need at least 3 traces — approve ${3 - (data?.traces_count ?? 0)} more item${3 - (data?.traces_count ?? 0) !== 1 ? "s" : ""} first`
                : "Click Run analysis to generate insights from your traces"}
            </p>
          </div>
        )}

        {!loading && data?.exists && data.sections && (
          <div className="space-y-4">
            {Object.entries(data.sections)
              .filter(([, items]) => items.length > 0)
              .map(([section, items]) => (
                <div key={section}>
                  <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-1.5">
                    {SECTION_ICONS[section] || "•"} {section}
                  </p>
                  <ul className="space-y-1">
                    {items.map((item, i) => (
                      <li key={i} className={`text-xs rounded-lg px-3 py-2 ${
                        section === "Prompt Hints" ? "bg-amber-50 text-amber-800 border border-amber-100" :
                        section === "Architecture Recommendations" ? "bg-indigo-50 text-indigo-800 border border-indigo-100" :
                        "bg-stone-50 text-stone-700"
                      }`}>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}

const FOLDERS = [
  { key: "recent", label: "🕐 Recent" },
  { key: "cs", label: "CS / ML" },
  { key: "science", label: "Science" },
  { key: "humanities", label: "Humanities" },
  { key: "sources", label: "Sources" },
  { key: "insights", label: "Insights" },
  { key: "open-threads", label: "🔍 Threads" },
];

function BrowseTab({ openTarget, active = true }) {
  const [folder, setFolder] = useState("cs");
  const [pages, setPages] = useState([]);
  const [pagesError, setPagesError] = useState(false);
  const [search, setSearch] = useState("");
  const [deepDiveFilter, setDeepDiveFilter] = useState(false);
  const [selected, setSelected] = useState(null);
  const [pageContent, setPageContent] = useState("");
  const [pageLoading, setPageLoading] = useState(false);
  const [showLint, setShowLint] = useState(false);
  const [showInsights, setShowInsights] = useState(false);
  const [reviewFilter, setReviewFilter] = useState(false);
  const [reviewPages, setReviewPages] = useState([]);
  const [consolidateModal, setConsolidateModal] = useState(null);
  const [fixing, setFixing] = useState({});
  const [deleting, setDeleting] = useState(null);
  const [closingThread, setClosingThread] = useState(false);
  const [sortBy, setSortBy] = useState("updated"); // "updated", "name", "entry_count"
  const [selectedTags, setSelectedTags] = useState(new Set()); // for tag filtering
  const [showTagFilter, setShowTagFilter] = useState(false);
  const [editModal, setEditModal] = useState(false);
  const [summaryModal, setSummaryModal] = useState(null); // page name or null
  const [ontologyTagList, setOntologyTagList] = useState([]); // canonical tags from ontology
  const [minMaturity, setMinMaturity] = useState(0); // maturity range filter (0 = off)
  const [polishTask, setPolishTask] = useState(null); // null | { task_id, status, pages_total, pages_done, bullets_done, current_page, message }
  const polishPollRef = useRef(null);

  useEffect(() => {
    api("/tag-ontology").then(d => setOntologyTagList(Object.keys(d))).catch(() => {});
  }, []);

  async function startVaultPolish() {
    if (!confirm("Rewrite all first-person POV bullets across the vault as neutral technical notes? This edits vault files directly.")) return;
    try {
      const { task_id } = await api("/vault/rewrite-pov-notes", { method: "POST" });
      setPolishTask({ task_id, status: "scanning", pages_total: 0, pages_done: 0, bullets_done: 0, current_page: null, message: null });
      polishPollRef.current = setInterval(async () => {
        try {
          const s = await api(`/vault/rewrite-pov-notes/status/${task_id}`);
          setPolishTask(s);
          if (s.status === "done") {
            clearInterval(polishPollRef.current);
            polishPollRef.current = null;
          }
        } catch {
          clearInterval(polishPollRef.current);
          polishPollRef.current = null;
        }
      }, 1500);
    } catch (e) {
      setPolishTask({ status: "done", message: `Error: ${e.message}` });
    }
  }

  function reloadPages(f = folder) {
    const url = f === "recent" ? `/vault/recent-pages` : `/pages?folder=${f}`;
    api(url).then(d => { setPages(d.pages); setPagesError(false); }).catch(() => setPagesError(true));
  }

  function switchFolder(f) {
    setFolder(f); setSelected(null); setSearch(""); setDeepDiveFilter(false); setReviewFilter(false); setSelectedTags(new Set()); setSortBy("updated"); reloadPages(f);
  }

  async function toggleReview() {
    if (reviewFilter) { setReviewFilter(false); return; }
    const d = await api("/review-queue?days=30").catch(() => ({ pages: [] }));
    setReviewPages(d.pages || []);
    setReviewFilter(true);
  }

  useEffect(() => {
    // Retry on mount — keeps retrying every 2s until pages load (handles slow app startup)
    let attempts = 0;
    const pagesUrl = folder === "recent" ? `/vault/recent-pages` : `/pages?folder=${folder}`;
    const tryLoad = () => {
      api(pagesUrl)
        .then(d => {
          setPagesError(false);
          if (d.pages?.length > 0) setPages(d.pages);
          else if (attempts++ < 15) setTimeout(tryLoad, 2000);
        })
        .catch(() => {
          if (attempts++ < 15) setTimeout(tryLoad, 2000);
          else setPagesError(true);
        });
    };
    tryLoad();
  }, [folder]);

  useEffect(() => {
    // Poll every 10s to pick up newly approved items
    const interval = setInterval(() => {
      const pagesUrl = folder === "recent" ? `/vault/recent-pages` : `/pages?folder=${folder}`;
      api(pagesUrl)
        .then(d => { if (d.pages) setPages(d.pages); })
        .catch(() => {});
    }, 10000);
    return () => clearInterval(interval);
  }, [folder]);

  const [parsedPage, setParsedPage] = useState(null);

  const _readStartRef = useRef({});

  // Log any page still open when Browse unmounts (tab switch) or the page is
  // unloaded; otherwise only page-to-page and Back navigation logged reads.
  // Sub-2s opens are skipped: they aren't reads, and StrictMode's dev-only
  // mount/unmount/mount would otherwise log a 0s read for every opened page.
  function flushReads() {
    for (const [page, start] of Object.entries(_readStartRef.current)) {
      const dur = Math.round((Date.now() - start) / 1000);
      if (dur < 2) continue;
      api("/log-read", { method: "POST", keepalive: true, body: JSON.stringify({ page, duration_seconds: dur }) }).catch(() => {});
    }
    _readStartRef.current = {};
  }

  useEffect(() => {
    window.addEventListener("pagehide", flushReads);
    return () => { window.removeEventListener("pagehide", flushReads); flushReads(); };
  }, []);

  // Browse stays mounted when another tab is shown: leaving the tab ends the
  // read; coming back to a still-open page starts a new one.
  const selectedRef = useRef(null);
  selectedRef.current = selected;
  useEffect(() => {
    if (!active) flushReads();
    else if (selectedRef.current && !_readStartRef.current[selectedRef.current]) {
      _readStartRef.current[selectedRef.current] = Date.now();
    }
  }, [active]);

  async function openPage(name) {
    setPageLoading(true);
    // Track reading history in localStorage (last 8 pages)
    const history = JSON.parse(localStorage.getItem("sw_read_history") || "[]")
      .filter(n => n !== name).slice(0, 7);
    history.unshift(name);
    localStorage.setItem("sw_read_history", JSON.stringify(history));

    // Log previous page's read duration before switching
    const prev = selected;
    if (prev && _readStartRef.current[prev]) {
      const dur = Math.round((Date.now() - _readStartRef.current[prev]) / 1000);
      if (dur >= 2) api("/log-read", { method: "POST", body: JSON.stringify({ page: prev, duration_seconds: dur }) }).catch(() => {});
      delete _readStartRef.current[prev];
    }
    _readStartRef.current[name] = Date.now();

    try {
      const data = await api(`/page/${name}`);
      setPageContent(data.content);
      const parsed = data.parsed ? { ...data.parsed, backlinks: data.backlinks || [], pageName: name, path: data.path } : null;
      setParsedPage(parsed);
      setSelected(name);
    } catch { setPageContent("Failed to load page."); setParsedPage(null); setSelected(name); }
    finally { setPageLoading(false); }
  }

  useEffect(() => {
    if (!openTarget) return;
    // A folder-only target (e.g. Dashboard's "open threads" link) shows that folder's list.
    if (!openTarget.name) { if (openTarget.folder) switchFolder(openTarget.folder); return; }
    if (openTarget.folder && folder !== openTarget.folder) setFolder(openTarget.folder);
    openPage(openTarget.name);
  }, [openTarget]); // a new object per request, so reopening the same page works

  async function handleRandom() {
    try {
      const data = await api("/random-concept");
      if (data.name) openPage(data.name);
    } catch {}
  }

  async function handleDelete(name, e) {
    e.stopPropagation();
    if (!window.confirm(`Delete [[${name}]] permanently?`)) return;
    setDeleting(name);
    try { await api(`/page/${name}`, { method: "DELETE" }); reloadPages(); }
    catch (err) { alert(`Delete failed: ${err.message}`); }
    finally { setDeleting(null); }
  }

  async function handleFix(name) {
    setFixing(p => ({ ...p, [name]: true }));
    try {
      const r = await api(`/fix-page/${name}`, { method: "POST" });
      alert(`Fixed [[${name}]]: ${r.wikilinks_fixed} wikilinks normalised, ${r.entry_count_updated} entries.`);
      reloadPages();
    } catch (e) { alert(`Fix failed: ${e.message}`); }
    finally { setFixing(p => ({ ...p, [name]: false })); }
  }

  async function handleCloseThread(name) {
    setClosingThread(true);
    try {
      await api(`/close-open-thread/${name}`, { method: "POST" });
      reloadPages();
      setSelected(null);
      setParsedPage(null);
    } catch (e) { alert(`Close thread failed: ${e.message}`); }
    finally { setClosingThread(false); }
  }

  const reviewPageNames = new Set(reviewPages.map(p => p.name));
  const filtered = (reviewFilter ? reviewPages : pages)
    .filter(p => !(folder === "insights" && p.name.includes("lint-report")))
    .filter(p => !deepDiveFilter || (p.tags || []).some(t => t.toLowerCase() === "deep-dive"))
    .filter(p => {
      const q = search.toLowerCase();
      return !q || p.title.toLowerCase().includes(q) || p.name.toLowerCase().includes(q) ||
        (p.tags || []).some(t => t.toLowerCase().includes(q));
    })
    .filter(p => {
      // Tag filter: if selectedTags is not empty, page must have at least one selected tag
      if (selectedTags.size === 0) return true;
      return (p.tags || []).some(t => selectedTags.has(t));
    })
    .filter(p => {
      // Maturity filter: only applies to concepts folder when minMaturity > 0
      if (!["cs", "science", "humanities"].includes(folder) || minMaturity === 0) return true;
      return (p.understanding_maturity ?? 0) >= minMaturity;
    })
    .sort((a, b) => {
      // Sorting
      if (sortBy === "name") {
        return (a.title || a.name).localeCompare(b.title || b.name);
      } else if (sortBy === "entry_count") {
        return (b.entry_count || 0) - (a.entry_count || 0);
      } else {
        // "updated" — use precise save time; date-only metadata ties all pages
        // saved on the same day and incorrectly falls back to directory order.
        const dateA = new Date(a.last_saved_at || a.last_updated || 0).getTime();
        const dateB = new Date(b.last_saved_at || b.last_updated || 0).getTime();
        return dateB - dateA;
      }
    });

  // Merge ontology canonical tags with tags actually present in vault pages
  const allTags = Array.from(new Set([
    ...ontologyTagList,
    ...pages.flatMap(p => p.tags || []),
  ])).sort();

  function parseContentChunks(md) {
    const parts = md.split(/```mermaid\n?([\s\S]*?)```/g);
    const chunks = [];
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 0) { if (parts[i].trim()) chunks.push({ type: "md", content: parts[i] }); }
      else chunks.push({ type: "mermaid", content: parts[i].trim() });
    }
    return chunks;
  }

  function renderMd(md) {
    return { __html: marked.parse(md) };
  }

  if (selected) {
    return (
      <div className="h-full flex flex-col">
        {/* Header */}
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-stone-100 shrink-0">
          <button onClick={() => {
            if (selected && _readStartRef.current[selected]) {
              const dur = Math.round((Date.now() - _readStartRef.current[selected]) / 1000);
              if (dur >= 2) api("/log-read", { method: "POST", body: JSON.stringify({ page: selected, duration_seconds: dur }) }).catch(() => {});
              delete _readStartRef.current[selected];
            }
            setSelected(null); setParsedPage(null);
          }}
            className="flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-800 transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7"/></svg>
            Back
          </button>
          <span className="text-stone-300 mx-1">/</span>
          <span className="text-sm font-medium text-stone-700 flex-1 truncate">{selected}</span>
          <div className="flex items-center gap-1">
            <OpenInMenu path={parsedPage?.path} />
            {["cs", "science", "humanities"].includes(folder) && (
              <>
                {parsedPage?.tags?.some(t => t.toLowerCase() === "deep-dive") && (
                  <button onClick={() => handleCloseThread(selected)} disabled={closingThread}
                    className="text-xs px-2.5 py-1 border border-emerald-200 text-emerald-600 rounded-lg hover:bg-emerald-50 disabled:opacity-40 transition-colors">
                    {closingThread ? "…" : "✓ Close thread"}
                  </button>
                )}
                <button onClick={() => handleFix(selected)} disabled={fixing[selected]}
                  className="text-xs px-2.5 py-1 border border-stone-200 text-stone-500 rounded-lg hover:bg-stone-50 disabled:opacity-40 transition-colors">
                  {fixing[selected] ? "…" : "Fix"}
                </button>
                <button onClick={() => setSummaryModal(selected)}
                  className="text-xs px-2.5 py-1 border border-amber-100 text-amber-600 rounded-lg hover:bg-amber-50 transition-colors">
                  Gaps
                </button>
                <button onClick={() => setEditModal(true)}
                  className="text-xs px-2.5 py-1 border border-blue-100 text-blue-500 rounded-lg hover:bg-blue-50 transition-colors">
                  Edit
                </button>
              </>
            )}
            <button onClick={() => {
              handleDelete(selected, { stopPropagation: () => {} });
              setSelected(null);
            }} className="text-xs px-2.5 py-1 border border-red-100 text-red-400 rounded-lg hover:bg-red-50 transition-colors">
              Delete
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {pageLoading ? (
            <div className="flex items-center gap-2 text-sm text-stone-400 pt-8 justify-center">
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
              Loading…
            </div>
          ) : parsedPage && ["cs", "science", "humanities"].includes(folder) ? (
            <ConceptPageView page={{ ...parsedPage, _onOpenPage: openPage }} />
          ) : (
            <div className="space-y-3">
              {parseContentChunks(pageContent).map((chunk, i) =>
                chunk.type === "mermaid"
                  ? <MermaidDiagram key={i} chart={chunk.content} />
                  : <div key={i} className="prose prose-sm max-w-none text-stone-800 prose-headings:text-stone-900 prose-a:text-orange-600 prose-code:text-orange-600 prose-code:bg-orange-50 prose-code:rounded prose-code:px-1"
                      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(chunk.content)) }} />
              )}
            </div>
          )}
        </div>

        {consolidateModal !== null && (
          <ConsolidateModal pages={pages} prefill={consolidateModal}
            onClose={() => setConsolidateModal(null)}
            onDone={() => { setConsolidateModal(null); setSelected(null); reloadPages(); }} />
        )}
        {editModal && (
          <EditModal
            pageName={selected}
            rawContent={pageContent}
            onClose={() => setEditModal(false)}
            onSaved={() => { setEditModal(false); openPage(selected); }}
          />
        )}
        {summaryModal && (
          <KnowledgeGapsModal pageName={summaryModal} onClose={() => setSummaryModal(null)} />
        )}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-base font-semibold text-stone-900">Knowledge Base</h2>
          <p className="text-xs text-stone-400 mt-0.5">{filtered.length} page{filtered.length !== 1 ? "s" : ""}{deepDiveFilter ? " flagged for deeper research" : reviewFilter ? " in the review queue (conflicts, no links, low maturity, stale)" : ` in ${folder}`}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          {["cs", "science", "humanities"].includes(folder) && (
            <>
              <button onClick={handleRandom}
                className="text-xs px-3 py-1.5 rounded-xl border border-stone-200 text-stone-500 hover:bg-stone-50 transition-colors">
                🎲 Random
              </button>
              <button onClick={() => setDeepDiveFilter(v => !v)} title="Show only pages you flagged for deeper research"
                className={`text-xs px-3 py-1.5 rounded-xl border transition-colors ${deepDiveFilter ? "bg-orange-500 text-white border-orange-500" : "border-orange-200 text-orange-500 hover:bg-orange-50"}`}>
                🔍 Deep-dive list
              </button>
              <button onClick={toggleReview} title="Pages with conflicts, no links, low maturity, or not revisited"
                className={`text-xs px-3 py-1.5 rounded-xl border transition-colors ${reviewFilter ? "bg-amber-500 text-white border-amber-500" : "border-amber-200 text-amber-600 hover:bg-amber-50"}`}>
                🕰 Review
              </button>
            </>
          )}
          <button onClick={() => { setShowInsights(v => !v); setShowLint(false); }} title="What the weekly analysis learned about your captures"
            className={`text-xs px-3 py-1.5 rounded-xl border transition-colors ${showInsights ? "bg-indigo-600 text-white border-indigo-600" : "border-indigo-200 text-indigo-500 hover:bg-indigo-50"}`}>
            🧠 System insights
          </button>
          <button onClick={() => { setShowLint(v => !v); setShowInsights(false); }} title="Scan the vault for broken links, duplicates and gaps"
            className={`text-xs px-3 py-1.5 rounded-xl border transition-colors ${showLint ? "bg-stone-900 text-white border-stone-900" : "border-stone-200 text-stone-500 hover:bg-stone-50"}`}>
            Health
          </button>
          <button
            onClick={startVaultPolish}
            disabled={polishTask?.status === "running" || polishTask?.status === "scanning"}
            title="Rewrite all first-person POV notes across the vault as neutral technical prose"
            className="text-xs px-3 py-1.5 rounded-xl border border-violet-200 text-violet-600 hover:bg-violet-50 disabled:opacity-40 transition-colors"
          >
            ✦ Polish vault
          </button>
        </div>
      </div>

      {polishTask && (
        <div className="mb-3 px-4 py-3 rounded-xl bg-violet-50 border border-violet-200 text-xs text-violet-800 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              {polishTask.status === "scanning" && "Scanning vault…"}
              {polishTask.status === "running" && "Polishing notes…"}
              {polishTask.status === "done" && (polishTask.message || "Done.")}
            </span>
            {polishTask.status === "done" && (
              <button onClick={() => setPolishTask(null)} className="text-violet-400 hover:text-violet-600 ml-2">×</button>
            )}
          </div>
          {polishTask.status !== "done" && polishTask.pages_total > 0 && (
            <>
              <div className="flex items-center justify-between text-violet-600">
                <span>
                  Page {polishTask.pages_done + 1} of {polishTask.pages_total}
                  {polishTask.current_page && <span className="font-mono ml-1 opacity-70"> · {polishTask.current_page}</span>}
                </span>
                <span>{polishTask.bullets_done} bullet{polishTask.bullets_done !== 1 ? "s" : ""} rewritten</span>
              </div>
              <div className="w-full bg-violet-200 rounded-full h-1 overflow-hidden">
                <div
                  className="bg-violet-500 h-1 rounded-full transition-all duration-500"
                  style={{ width: `${Math.round((polishTask.pages_done / polishTask.pages_total) * 100)}%` }}
                />
              </div>
            </>
          )}
          {polishTask.status !== "done" && polishTask.pages_total === 0 && (
            <div className="flex items-center gap-2 text-violet-500">
              <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/></svg>
              <span>Scanning for POV bullets…</span>
            </div>
          )}
        </div>
      )}

      {showInsights && (
        <InsightsPanel onClose={() => setShowInsights(false)} />
      )}

{showLint && (
        <LintPanel onClose={() => setShowLint(false)}
          onConsolidate={(s, t) => setConsolidateModal({ source: s, target: t })}
          onFix={name => handleFix(name)} />
      )}

      {consolidateModal !== null && (
        <ConsolidateModal pages={pages} prefill={consolidateModal}
          onClose={() => setConsolidateModal(null)}
          onDone={() => { setConsolidateModal(null); reloadPages(); }} />
      )}

      {/* Folder tabs */}
      <div className="flex gap-1 mb-3 bg-stone-100 rounded-xl p-1">
        {FOLDERS.map(f => (
          <button key={f.key} onClick={() => switchFolder(f.key)}
            className={`flex-1 text-xs py-1.5 rounded-lg font-medium transition-colors ${
              folder === f.key ? "bg-white text-stone-800 shadow-sm" : "text-stone-500 hover:text-stone-700"
            }`}>
            {f.label}
          </button>
        ))}
      </div>

      {/* Search and filters */}
      <div className="space-y-3 mb-3">
        {/* Search input */}
        <div className="relative">
          <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
          <input
            className="w-full pl-9 pr-4 py-2 bg-white border border-stone-200 rounded-xl text-sm placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-300"
            placeholder={`Search ${folder}…`}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        {/* Filter and sort controls */}
        <div className="flex gap-2">
          {/* Tag filter dropdown */}
          <div className="relative flex-1">
            <button
              onClick={() => setShowTagFilter(!showTagFilter)}
              className="w-full flex items-center justify-between px-3 py-2 bg-white border border-stone-200 rounded-xl text-sm text-stone-700 hover:border-stone-300 transition-colors"
            >
              <span className="flex items-center gap-1">
                🏷️ Tags
                {selectedTags.size > 0 && (
                  <span className="ml-1 text-xs bg-orange-100 text-orange-700 px-1.5 py-0.5 rounded">
                    {selectedTags.size}
                  </span>
                )}
              </span>
              <svg className={`w-4 h-4 transition-transform ${showTagFilter ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
              </svg>
            </button>
            {showTagFilter && allTags.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-stone-200 rounded-xl shadow-lg z-10 max-h-60 overflow-y-auto">
                <div className="p-2 space-y-1">
                  {allTags.map(tag => (
                    <label key={tag} className="flex items-center gap-2 px-2 py-1.5 hover:bg-stone-50 rounded cursor-pointer text-sm">
                      <input
                        type="checkbox"
                        checked={selectedTags.has(tag)}
                        onChange={e => {
                          const newTags = new Set(selectedTags);
                          if (e.target.checked) {
                            newTags.add(tag);
                          } else {
                            newTags.delete(tag);
                          }
                          setSelectedTags(newTags);
                        }}
                        className="w-4 h-4 rounded border-stone-300 text-orange-600 focus:ring-orange-200"
                      />
                      <span className="text-stone-700">{tag}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Sort dropdown */}
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value)}
            className="px-3 py-2 bg-white border border-stone-200 rounded-xl text-sm text-stone-700 hover:border-stone-300 transition-colors focus:outline-none focus:ring-2 focus:ring-orange-200"
          >
            <option value="updated">Updated</option>
            <option value="name">Name</option>
            <option value="entry_count">Entries</option>
          </select>
        </div>

        {/* Maturity range filter — only shown on domain folders */}
        {["cs", "science", "humanities"].includes(folder) && (
          <div className="flex items-center gap-3 px-3 py-2 bg-white border border-stone-200 rounded-xl">
            <span className="text-xs text-stone-500 whitespace-nowrap">Maturity ≥</span>
            <input
              type="range" min={0} max={100} step={10}
              value={minMaturity}
              onChange={e => setMinMaturity(Number(e.target.value))}
              className="flex-1 accent-orange-500"
            />
            <span className={`text-xs font-medium w-7 text-right ${minMaturity > 0 ? "text-orange-600" : "text-stone-400"}`}>
              {minMaturity > 0 ? minMaturity : "off"}
            </span>
          </div>
        )}
      </div>

      {/* Pages list */}
      <div className="flex-1 overflow-y-auto space-y-2">
        {filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center pt-12 space-y-3">
            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center ${pagesError ? "bg-red-50" : "bg-stone-100"}`}>
              <svg className={`w-5 h-5 ${pagesError ? "text-red-300" : "text-stone-300"}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
            </div>
            <p className={`text-sm ${pagesError ? "text-red-400" : "text-stone-400"}`}>
              {pagesError ? "Can't reach the backend — check it's running on :8001" : pages.length === 0 ? `No pages in ${folder} yet` : "No matches"}
            </p>
            {(pages.length === 0 || pagesError) && (
              <button onClick={() => reloadPages()} className="text-xs text-orange-500 hover:text-orange-600">
                Reload
              </button>
            )}
          </div>
        )}

        {filtered.map(page => (
          <div key={page.name}
            className="group bg-white border border-stone-200 rounded-2xl p-4 hover:border-stone-300 hover:shadow-sm transition-all cursor-pointer"
            onClick={() => openPage(page.name)}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="font-medium text-stone-900 text-sm truncate">{page.title}</span>
                  {page.entry_count > 0 && (
                    <span className="shrink-0 text-xs text-stone-400 bg-stone-100 px-1.5 py-0.5 rounded-full">
                      {page.entry_count}
                    </span>
                  )}
                </div>
                {page.tags?.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {page.tags.map(t => <TagPill key={t} tag={t} />)}
                  </div>
                )}
                {page.last_updated && (
                  <p className="text-xs text-stone-400 mt-1.5 flex items-center gap-2">
                    {page.last_updated}
                    {reviewFilter && page.days_since_update && (
                      <span className="text-amber-500 font-medium">{page.days_since_update}d ago</span>
                    )}
                    {folder === "recent" && page.folder && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-stone-100 text-stone-500 font-medium uppercase tracking-wide">{page.folder}</span>
                    )}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                onClick={e => e.stopPropagation()}>
                {["cs", "science", "humanities"].includes(folder) && (
                  <button onClick={() => handleFix(page.name)} disabled={fixing[page.name]}
                    title="Fix wikilinks" className="w-7 h-7 flex items-center justify-center text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-lg text-xs transition-colors">
                    {fixing[page.name] ? "…" : "✦"}
                  </button>
                )}
                <button
                  onClick={e => handleDelete(page.name, e)}
                  disabled={deleting === page.name}
                  title="Delete" className="w-7 h-7 flex items-center justify-center text-stone-400 hover:text-red-500 hover:bg-red-50 rounded-lg text-xs transition-colors">
                  {deleting === page.name ? "…" : "×"}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── DASHBOARD TAB ─────────────────────────────────────────────────────────────

function WaitingChips({ queueCount, threadCount, onGoCapture, onGoThreads }) {
  if (!queueCount && !threadCount) return null;
  const chip = "text-xs font-medium px-3 py-1.5 rounded-lg border transition-colors";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-stone-400">Waiting:</span>
      {queueCount > 0 && (
        <button onClick={onGoCapture} className={`${chip} bg-orange-50 border-orange-200 text-orange-700 hover:bg-orange-100`}>
          {queueCount} in queue →
        </button>
      )}
      {threadCount > 0 && (
        <button onClick={onGoThreads} className={`${chip} bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100`}>
          {threadCount} open thread{threadCount === 1 ? "" : "s"} →
        </button>
      )}
    </div>
  );
}

// "Needs attention": one list, every item actionable on the dashboard.
// Built server-side by GET /attention (no LLM): contradictions, likely
// duplicate pairs, and unlinked pages paired with their closest page.
function NeedsAttentionSection({ onMerge, onOpenPage, refreshKey }) {
  const [data, setData] = useState(null);
  const [comparing, setComparing] = useState(null); // { pair, kind }
  const [readingPage, setReadingPage] = useState(null);

  useEffect(() => {
    api("/attention")
      .then(setData)
      .catch(() => setData({ contradictions: [], pairs: [], orphans: [], counts: {} }));
  }, [refreshKey]);

  function decided(pair) {
    // Hide it right away; dismissing is remembered server-side. After a link,
    // the page gains a backlink and drops off the next load anyway.
    setData(prev => ({
      ...prev,
      pairs: prev.pairs.filter(p => p !== pair),
      orphans: prev.orphans.filter(p => p !== pair),
    }));
    setComparing(null);
    api("/consolidation-candidates/dismiss", { method: "POST", body: JSON.stringify({ source: pair.source, target: pair.target }) }).catch(() => {});
  }

  if (data === null) {
    return (
      <div className="bg-white border border-amber-200 rounded-xl p-4">
        <h3 className="text-sm font-semibold text-stone-900">Needs attention</h3>
        <p className="text-xs text-stone-400 mt-2">Checking your wiki…</p>
      </div>
    );
  }
  const total = data.contradictions.length + data.pairs.length + data.orphans.length;
  if (total === 0) return null;

  const Row = ({ onClick, title, detail, action }) => (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-stone-50 text-left group">
      <div className="flex-1 min-w-0">
        <div className="text-sm text-stone-700 truncate group-hover:text-orange-600">{title}</div>
        <div className="text-xs text-stone-400 truncate">{detail}</div>
      </div>
      <span className="shrink-0 text-xs font-medium px-3 py-1.5 rounded-lg border border-stone-200 text-stone-700 group-hover:bg-stone-100">{action}</span>
    </button>
  );
  const Group = ({ label, note, children }) => (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between px-2 pt-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-stone-400">{label}</span>
        {note && <span className="text-[10px] text-stone-400">{note}</span>}
      </div>
      {children}
    </div>
  );
  const similarity = pair => pair.reasons?.[0] && pair.reasons[0] !== "weak overlap only" ? pair.reasons.join(" · ") : "similar names or wording";

  return (
    <div className="bg-white border border-amber-200 rounded-xl p-4">
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-sm font-semibold text-stone-900">Needs attention</h3>
        <span className="text-xs text-amber-600 bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-lg">{total} to decide</span>
      </div>

      {data.contradictions.length > 0 && (
        <Group label="Contradictions">
          {data.contradictions.map(page => (
            <Row key={page.name} onClick={() => setReadingPage(page.name)}
              title={page.name} detail="Holds conflicting claims. Resolve them before adding more sources." action="Read" />
          ))}
        </Group>
      )}

      {data.pairs.length > 0 && (
        <Group label="Possible duplicates" note="merge, link, or dismiss">
          {data.pairs.map(pair => (
            <Row key={`d:${pair.source}:${pair.target}`} onClick={() => setComparing({ pair, kind: "duplicate" })}
              title={`${pair.source} · ${pair.target}`} detail={`${similarity(pair)} · ${pair.score}`} action="Compare" />
          ))}
        </Group>
      )}

      {data.orphans.length > 0 && (
        <Group label="No other page links here" note={data.counts?.unlinked_total > data.orphans.length ? `top ${data.orphans.length} of ${data.counts.unlinked_total}` : null}>
          {data.orphans.map(pair => (
            <Row key={`o:${pair.source}:${pair.target}`} onClick={() => setComparing({ pair, kind: "unlinked" })}
              title={pair.source} detail={`closest page: ${pair.target} · ${pair.score}`} action="Compare" />
          ))}
        </Group>
      )}

      {comparing && (
        <ComparePairModal pair={comparing.pair} kind={comparing.kind} mergeMax={data.merge_max_chars}
          onClose={() => setComparing(null)}
          onOpenPage={name => { setComparing(null); onOpenPage(name); }}
          onMerge={pair => { setComparing(null); onMerge(pair); }}
          onDecided={decided} />
      )}
      {readingPage && (
        <PageReaderModal name={readingPage} onClose={() => setReadingPage(null)}
          onOpenPage={name => { setReadingPage(null); onOpenPage(name); }} />
      )}
    </div>
  );
}

let _openAppsCache = null;

function OpenInMenu({ path }) {
  const [open, setOpen] = useState(false);
  const [apps, setApps] = useState(_openAppsCache || [{ key: "default", label: "Default app" }]);
  const [error, setError] = useState("");

  async function toggle() {
    setError("");
    setOpen(o => !o);
    if (!_openAppsCache) {
      try { _openAppsCache = (await api("/open-in-app/apps")).apps; setApps(_openAppsCache); } catch {}
    }
  }

  async function pick(key) {
    try {
      await api("/open-in-app", { method: "POST", body: JSON.stringify({ path, app: key }) });
      setOpen(false);
    } catch (e) { setError(e.message || "Open failed"); }
  }

  return (
    <div className="relative">
      <button onClick={toggle} disabled={!path}
        className="text-xs px-2.5 py-1 border border-stone-200 text-stone-500 rounded-lg hover:bg-stone-50 disabled:opacity-40 transition-colors">
        Open in…
      </button>
      {open && (
        <div className="absolute right-0 mt-1 z-50 w-40 bg-white border border-stone-200 rounded-lg shadow-lg py-1">
          {apps.map(a => (
            <button key={a.key} onClick={() => pick(a.key)}
              className="block w-full text-left text-xs px-3 py-1.5 text-stone-600 hover:bg-stone-50">{a.label}</button>
          ))}
          {error && <p className="text-xs text-red-500 px-3 py-1">{error}</p>}
        </div>
      )}
    </div>
  );
}

function PageReaderModal({ name, onClose, onOpenPage }) {
  const [current, setCurrent] = useState(name);
  const [data, setData] = useState(null);

  useEffect(() => {
    setData(null);
    api(`/page/${current}`).then(setData).catch(e => setData({ error: e.message || "Failed to load" }));
    // Count reading here the same way Browse does, so in-place readers
    // (dashboard, Revise, Chat sources) don't undercount "pages read".
    const started = Date.now();
    return () => {
      const dur = Math.round((Date.now() - started) / 1000);
      if (dur >= 2) api("/log-read", { method: "POST", keepalive: true, body: JSON.stringify({ page: current, duration_seconds: dur }) }).catch(() => {});
    };
  }, [current]);

  return (
    <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-stone-200 p-5 w-full max-w-3xl max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-stone-900 truncate">{current}</h3>
          <OpenInMenu path={data?.path} />
          <button onClick={onClose} className="w-6 h-6 flex items-center justify-center text-stone-400 hover:text-stone-600 rounded-lg hover:bg-stone-100 text-xs">✕</button>
        </div>
        {!data ? <p className="text-xs text-stone-400">Loading…</p>
          : data.error ? <p className="text-xs text-red-500">{data.error}</p>
          : <ConceptPageView key={current} page={{ ...data.parsed, name: current, pageName: current, backlinks: data.backlinks || [], _onOpenPage: setCurrent }} />}
        <button onClick={() => onOpenPage(current)} className="text-xs text-orange-600 hover:underline">Open in Browse to edit →</button>
      </div>
    </div>
  );
}

const _plainLinks = text => (text || "").replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, "$1");

function ComparePane({ page, other }) {
  if (!page) return <div className="text-xs text-stone-400 p-3">Loading…</div>;
  if (page.error) return <div className="text-xs text-red-500 p-3">{page.error}</div>;
  const p = page.parsed || {};
  const firstBullets = (p.sections || []).flatMap(sec => sec.bullets || []).slice(0, 3);
  const summary = p.current_understanding || firstBullets.join(" ");
  const sectionTitles = (p.sections || []).map(sec => sec.title).filter(Boolean);
  const untitled = (p.sections || []).length - sectionTitles.length;
  const linksToOther = (page.content || "").includes(`[[${other}]]`);
  return (
    <div className="border border-stone-200 rounded-xl p-3 space-y-2 min-w-0">
      <div>
        <div className="text-sm font-semibold text-stone-900">{p.title || page.name}</div>
        <div className="text-[11px] text-stone-400 break-all">{page.name}</div>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-stone-500">
        <span>{(page.content || "").length.toLocaleString()} chars</span>
        <span>{(page.backlinks || []).length} pages link here</span>
        <span>{(p.sections || []).length} section{(p.sections || []).length === 1 ? "" : "s"}</span>
        {p.understanding_maturity != null && <span>maturity {p.understanding_maturity}</span>}
        <span className={linksToOther ? "text-emerald-600" : ""}>{linksToOther ? "links to the other" : "doesn't link to the other"}</span>
      </div>
      <div>
        <div className="text-[10px] uppercase tracking-wide text-stone-400">{p.current_understanding ? "Summary" : "First notes (no summary)"}</div>
        <p className="text-xs text-stone-700 mt-0.5">{_plainLinks(summary) || "—"}</p>
      </div>
      <div>
        <div className="text-[10px] uppercase tracking-wide text-stone-400">Sections</div>
        <ul className="text-xs text-stone-700 mt-0.5 list-disc pl-4">
          {sectionTitles.map((t, i) => <li key={i}>{t}</li>)}
          {untitled > 0 && <li className="text-stone-400">{untitled} untitled</li>}
        </ul>
      </div>
      {(p.tags || []).length > 0 && (
        <div className="flex flex-wrap gap-1">{p.tags.map(t => <TagPill key={t} tag={t} />)}</div>
      )}
    </div>
  );
}

function ComparePairModal({ pair, kind = "duplicate", mergeMax, onClose, onOpenPage, onMerge, onDecided }) {
  const unlinked = kind === "unlinked";
  const [pages, setPages] = useState({});
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState("");
  // Full page is read inside the modal: navigating to Browse unmounted the
  // dashboard and lost the comparison.
  const [reading, setReading] = useState(null); // { name, data } | null
  useEffect(() => {
    if (!reading?.name) return;
    const started = Date.now();
    return () => {
      const dur = Math.round((Date.now() - started) / 1000);
      if (dur >= 2) api("/log-read", { method: "POST", keepalive: true, body: JSON.stringify({ page: reading.name, duration_seconds: dur }) }).catch(() => {});
    };
  }, [reading?.name]);

  async function readPage(name) {
    const cached = pages[name];
    if (cached && !cached.error) { setReading({ name, data: cached }); return; }
    setReading({ name, data: null });
    try { setReading({ name, data: await api(`/page/${name}`) }); }
    catch (e) { setReading({ name, data: { error: e.message || "Failed to load" } }); }
  }

  useEffect(() => {
    for (const name of [pair.source, pair.target]) {
      api(`/page/${name}`)
        .then(d => setPages(prev => ({ ...prev, [name]: d })))
        .catch(e => setPages(prev => ({ ...prev, [name]: { name, error: e.message || "Failed to load" } })));
    }
  }, [pair.source, pair.target]);

  const a = pages[pair.source], b = pages[pair.target];
  const loaded = a && b && !a.error && !b.error;
  const combined = loaded ? (a.content || "").length + (b.content || "").length : 0;
  const tooBig = loaded && mergeMax && combined > mergeMax;

  async function linkThem() {
    // Related but distinct: connect both ways (no LLM), then stop suggesting the pair.
    setLinking(true); setError("");
    try {
      for (const [from, to] of [[pair.source, pair.target], [pair.target, pair.source]]) {
        await api("/add-link", { method: "POST", body: JSON.stringify({ from_page: from, to_page: to }) });
      }
      onDecided(pair);
    } catch (e) { setError(e.message || "Linking failed"); setLinking(false); }
  }

  return (
    <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-stone-200 p-5 w-full max-w-4xl max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          {reading ? (
            <button onClick={() => setReading(null)} className="text-sm text-stone-600 hover:text-stone-900">← Back to compare</button>
          ) : (
            <h3 className="font-semibold text-stone-900">{unlinked ? "Nothing links to the left page. Link it to this one?" : "Same concept, related, or unrelated?"}</h3>
          )}
          <button onClick={onClose} className="w-6 h-6 flex items-center justify-center text-stone-400 hover:text-stone-600 rounded-lg hover:bg-stone-100 text-xs">✕</button>
        </div>

        {reading ? (
          <div className="min-w-0">
            {!reading.data ? <p className="text-xs text-stone-400">Loading…</p>
              : reading.data.error ? <p className="text-xs text-red-500">{reading.data.error}</p>
              : <ConceptPageView key={reading.name} page={{ ...reading.data.parsed, name: reading.name, pageName: reading.name, backlinks: reading.data.backlinks || [], _onOpenPage: readPage }} />}
            <button onClick={() => onOpenPage(reading.name)} className="text-xs text-stone-400 hover:text-stone-700">Open in Browse to edit (closes this comparison)</button>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[[pair.source, pair.target], [pair.target, pair.source]].map(([name, other]) => (
            <div key={name} className="space-y-1.5 min-w-0">
              <ComparePane page={pages[name]} other={other} />
              <button onClick={() => readPage(name)} className="text-xs text-orange-600 hover:underline">Read full page</button>
            </div>
          ))}
        </div>
        )}

        {!reading && <>
        <div className="text-xs text-stone-500 space-y-0.5">
          <p><span className="font-medium text-stone-700">Same concept</span>: you'd give them the same heading → Merge.</p>
          <p><span className="font-medium text-stone-700">Related</span>: one is part of the other, or a neighbour → Link them.</p>
          <p><span className="font-medium text-stone-700">Unrelated</span>: they only share words → {unlinked ? "Not related (shows its next-closest page)" : "Not a duplicate"}.</p>
        </div>

        {tooBig && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Too big to merge safely: {combined.toLocaleString()} characters together, limit {mergeMax.toLocaleString()}. The merged draft would be cut off. Link them instead, or trim one page first.
          </p>
        )}
        {error && <p className="text-xs text-red-500">{error}</p>}

        <div className="flex flex-wrap gap-2 justify-end">
          <button onClick={() => onDecided(pair)} disabled={linking}
            className="px-4 py-2 border border-stone-200 rounded-xl text-sm text-stone-600 hover:bg-stone-50">
            {unlinked ? "Not related" : "Not a duplicate"}
          </button>
          <button onClick={linkThem} disabled={!loaded || linking}
            className="px-4 py-2 border border-stone-300 rounded-xl text-sm text-stone-800 hover:bg-stone-100 disabled:opacity-40">
            {linking ? "Linking…" : "Link them"}
          </button>
          <button onClick={() => onMerge(pair)} disabled={!loaded || tooBig || linking}
            className="px-4 py-2 bg-orange-500 text-white rounded-xl text-sm font-medium hover:bg-orange-600 disabled:opacity-40">
            Merge…
          </button>
        </div>
        </>}
      </div>
    </div>
  );
}

function TrendLine({ current, previous, unit = "" }) {
  if (previous == null || current == null) return null;
  const diff = Math.round(current - previous);
  const text = diff === 0 ? "same as prev 30d" : `${diff > 0 ? "↑" : "↓"} ${Math.abs(diff)}${unit} vs prev 30d`;
  return <div className="text-[10px] text-stone-400 mt-1">{text}</div>;
}

function DashboardTab({ onOpenPage, onGoCapture, onAsk, active = true }) {
  const [stats, setStats] = useState(null);
  const [topic, setTopic] = useState(null);
  const [readingTopic, setReadingTopic] = useState(null);
  const [queueCount, setQueueCount] = useState(0);
  const [threadCount, setThreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [mergePair, setMergePair] = useState(null);
  const [tidyKey, setTidyKey] = useState(0);
  const [visits, setVisits] = useState(0);

  // Tabs stay mounted, so reload each time the dashboard is shown again;
  // otherwise its numbers would be stale after work in other tabs.
  useEffect(() => { if (active) setVisits(v => v + 1); }, [active]);

  useEffect(() => {
    if (!visits) return;
    async function loadStats() {
      try {
        const [dashboardData, queueData, threadData, revisionData] = await Promise.all([
          api("/dashboard-stats"),
          api("/queue").catch(() => null),
          api("/pages?folder=open-threads").catch(() => null),
          api("/revision/today?summary=1").catch(() => null),
        ]);
        setStats(dashboardData);
        setTopic(revisionData?.topic || null);
        setQueueCount(queueData?.items?.length || 0);
        setThreadCount(threadData?.pages?.length || 0);
      } catch (err) {
        console.error("Failed to load dashboard stats:", err);
      } finally {
        setLoading(false);
      }
    }
    loadStats();
  }, [visits, tidyKey]);

  if (loading) return <div className="text-stone-500 py-8">Loading learning metrics…</div>;
  if (!stats) return <div className="text-red-600 py-8">Failed to load dashboard stats.</div>;

  // Build a 16-week × 7-day heatmap grid (most recent week on the right)
  const heatmapWeeks = 16;
  const activityMap = stats.activity_by_date || {};
  const maxCell = Math.max(...Object.values(activityMap), 1);
  // Anchor: today (local)
  const today = new Date(); today.setHours(0,0,0,0);
  // Find the Sunday of the current week
  const todayDow = today.getDay(); // 0=Sun
  const gridEnd = new Date(today); gridEnd.setDate(today.getDate() - todayDow + 6); // Saturday of this week
  // Build columns: week 0 = oldest (left), week 15 = newest (right)
  const cols = [];
  for (let w = heatmapWeeks - 1; w >= 0; w--) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const cell = new Date(gridEnd);
      cell.setDate(gridEnd.getDate() - w * 7 - (6 - d));
      const key = cell.toISOString().slice(0, 10);
      const count = activityMap[key] || 0;
      const isFuture = cell > today;
      days.push({ key, count, isFuture, date: cell });
    }
    cols.push(days);
  }
  // Month labels: show month name when a col's Sunday crosses a month boundary
  const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function heatColor(count, isFuture) {
    if (isFuture) return "bg-stone-100";
    if (count === 0) return "bg-stone-100";
    const ratio = count / maxCell;
    if (ratio < 0.25) return "bg-orange-200";
    if (ratio < 0.5)  return "bg-orange-300";
    if (ratio < 0.75) return "bg-orange-400";
    return "bg-orange-500";
  }

  const approvalRate = stats.approval_rate == null ? null : Math.round(stats.approval_rate * 100);
  const periodDays = stats.period_days || 30;
  const heatmapLabel = `${stats.heatmap_days || heatmapWeeks * 7} days`;
  const recall = stats.recall || {};
  const prev = stats.previous;
  const prevRate = prev?.approval_rate == null ? null : Math.round(prev.approval_rate * 100);

  return (
    <div className="space-y-5 pb-8">
      <WaitingChips queueCount={queueCount} threadCount={threadCount}
        onGoCapture={onGoCapture} onGoThreads={() => onOpenPage(undefined, "open-threads")} />

      <TopicOfTheDayCard topic={topic} onRead={setReadingTopic} onAsk={onAsk} />
      {readingTopic && (
        <PageReaderModal name={readingTopic} onClose={() => setReadingTopic(null)}
          onOpenPage={name => { setReadingTopic(null); onOpenPage(name); }} />
      )}

      {/* Needs attention: the actionable section, so it leads */}
      {visits > 0 && <NeedsAttentionSection onMerge={setMergePair} onOpenPage={onOpenPage} refreshKey={`${visits}-${tidyKey}`} />}
      {mergePair && (
        <ConsolidateModal force
          pages={[{ name: mergePair.source, title: mergePair.source }, { name: mergePair.target, title: mergePair.target }]}
          prefill={{ source: mergePair.source, target: mergePair.target }}
          onClose={() => setMergePair(null)}
          onDone={() => { setMergePair(null); setTidyKey(k => k + 1); }} />
      )}

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white border border-stone-200 rounded-xl p-3 text-center">
          <div className="text-2xl font-bold text-orange-500">{stats.total_approved}</div>
          <div className="text-[10px] text-stone-500 mt-0.5 leading-tight">approved<br/>{periodDays}d</div>
          <TrendLine current={stats.total_approved} previous={prev?.total_approved} />
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3 text-center">
          <div className="text-2xl font-bold text-blue-500">{recall.pages_read ?? 0}</div>
          <div className="text-[10px] text-stone-500 mt-0.5 leading-tight">pages read<br/>{periodDays}d</div>
          <TrendLine current={recall.pages_read} previous={prev?.pages_read} />
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3 text-center">
          <div className="text-2xl font-bold text-purple-500">{recall.questions_asked ?? 0}</div>
          <div className="text-[10px] text-stone-500 mt-0.5 leading-tight">questions asked<br/>{periodDays}d</div>
          <TrendLine current={recall.questions_asked} previous={prev?.questions_asked} />
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3 text-center">
          <div className="text-2xl font-bold text-emerald-600">{recall.revisions ?? 0}</div>
          <div className="text-[10px] text-stone-500 mt-0.5 leading-tight">revised<br/>{periodDays}d</div>
          <TrendLine current={recall.revisions} previous={prev?.revisions} />
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3 text-center">
          <div className={`text-2xl font-bold ${approvalRate != null && approvalRate < 60 ? "text-amber-500" : "text-emerald-500"}`}>
            {approvalRate == null ? "n/a" : `${approvalRate}%`}
          </div>
          <div className="text-[10px] text-stone-500 mt-0.5 leading-tight">approval rate<br/>{periodDays}d</div>
          <TrendLine current={approvalRate} previous={prevRate} unit=" pts" />
        </div>
      </div>
      {/* Contribution heatmap */}
      <div className="bg-white border border-stone-200 rounded-xl p-4">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h3 className="text-sm font-semibold text-stone-900">Approved ingestion activity</h3>
          <span className="text-[10px] text-stone-400">{heatmapLabel}</span>
        </div>
        <div className="flex gap-1">
          {/* Day-of-week labels */}
          <div className="flex flex-col gap-0.5 mr-0.5">
            {DAY_LABELS.map((d, i) => (
              <div key={d} className={`h-3 text-[8px] text-stone-400 flex items-center ${i % 2 === 1 ? "opacity-100" : "opacity-0"}`} style={{width: 20}}>
                {d}
              </div>
            ))}
          </div>
          {/* Grid columns */}
          <div className="flex gap-0.5 flex-1 overflow-hidden">
            {cols.map((days, wi) => (
              <div key={wi} className="flex flex-col gap-0.5 flex-1">
                {days.map(({ key, count, isFuture }) => (
                  <div key={key}
                    title={count > 0 ? `${key}: ${count} ${count === 1 ? "entry" : "entries"}` : key}
                    className={`h-3 rounded-sm ${heatColor(count, isFuture)} cursor-default`} />
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-end gap-1 mt-2">
          <span className="text-[9px] text-stone-400">less</span>
          {["bg-stone-100","bg-orange-200","bg-orange-300","bg-orange-400","bg-orange-500"].map(c => (
            <div key={c} className={`w-2.5 h-2.5 rounded-sm ${c}`} />
          ))}
          <span className="text-[9px] text-stone-400">more</span>
        </div>
      </div>
    </div>
  );
}

// ── OPERATIONS TAB ───────────────────────────────────────────────────────────

function RiskBadge({ risk }) {
  const cls = risk === "high"
    ? "bg-red-50 text-red-700 ring-red-200"
    : risk === "medium"
      ? "bg-amber-50 text-amber-700 ring-amber-200"
      : "bg-emerald-50 text-emerald-700 ring-emerald-200";
  return <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1 ${cls}`}>{risk || "low"}</span>;
}

function StatusBadge({ status }) {
  const cls = status === "applied"
    ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
    : status === "rejected" || status === "apply_failed"
      ? "bg-red-50 text-red-700 ring-red-200"
      : "bg-stone-100 text-stone-600 ring-stone-200";
  return <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ring-1 ${cls}`}>{status || "candidate"}</span>;
}

function StatTile({ label, value, tone = "stone" }) {
  const cls = tone === "red"
    ? "border-red-100 bg-red-50 text-red-900"
    : tone === "amber"
      ? "border-amber-100 bg-amber-50 text-amber-900"
      : tone === "emerald"
        ? "border-emerald-100 bg-emerald-50 text-emerald-900"
        : "border-stone-200 bg-white text-stone-900";
  return (
    <div className={`rounded-lg border px-3 py-2 ${cls}`}>
      <p className="text-[10px] uppercase tracking-wide opacity-60">{label}</p>
      <p className="text-lg font-semibold mt-0.5">{value}</p>
    </div>
  );
}

function formatUsd(value, digits = 4) {
  return `$${Number(value || 0).toFixed(digits)}`;
}

function formatCostPerMillionTokens(costPerToken) {
  return `$${(Number(costPerToken || 0) * 1_000_000).toFixed(2)}`;
}

function estimatedCostSuffix(rate) {
  const pct = Math.round(Number(rate || 0) * 100);
  return pct > 0 ? ` · ${pct}% estimated` : "";
}

function summarizeActionCandidate(c) {
  const proposed = c.proposed_change || {};
  const evidence = c.evidence || {};
  const current = c.current_state || {};
  const result = c.eval_result || {};
  const evalReasons = Array.isArray(result.reasons) ? result.reasons : [];

  if (c.action === "add_alias") {
    return {
      change: `Add alias "${proposed.alias || ""}" -> ${proposed.canonical || c.target || ""}`,
      why: evidence.query
        ? `Search for "${evidence.query}" missed ${evidence.expected || proposed.canonical || c.target || ""}.`
        : c.reason,
      evidence: evidence.got?.length ? `Current top results: ${evidence.got.slice(0, 3).join(", ")}` : "",
      approval: `Approve writes this alias into aliases.json so future retrieval maps the query to ${proposed.canonical || c.target || ""}.`,
      eval: evalReasons.length
        ? evalReasons.join(" ")
        : "Eval checks that the alias and canonical page resolve safely before writing the alias.",
    };
  }

  if (c.action === "exclude_eval_case") {
    return {
      change: `Exclude eval case ${proposed.case_id || c.target || ""}`,
      why: evidence.query
        ? `The eval query "${evidence.query}" may be ambiguous or mislabeled.`
        : c.reason,
      evidence: evidence.expected ? `Expected ${evidence.expected}; got ${(evidence.got || []).slice(0, 3).join(", ") || "no match"}.` : "",
      approval: "Approve removes this case from replay scoring; it does not change wiki content.",
      eval: evalReasons.length ? evalReasons.join(" ") : "Eval checks that the case id is present before exclusion.",
    };
  }

  if (c.action === "increase_chat_context_budget") {
    return {
      change: `Increase chat context budget ${current.chat_context_budget || "?"} -> ${proposed.chat_context_budget || "?"}`,
      why: c.reason,
      evidence: "",
      approval: "Approve updates runtime settings for future chat retrieval context.",
      eval: evalReasons.length ? evalReasons.join(" ") : "Eval replays recent dropped-context events and checks the larger budget would reduce drops.",
    };
  }

  if (c.action === "increase_ingest_source_budget") {
    return {
      change: `Increase ingest source budget ${current.ingest_source_budget || "?"} -> ${proposed.ingest_source_budget || "?"}`,
      why: c.reason,
      evidence: "",
      approval: "Approve updates runtime settings for future source extraction.",
      eval: evalReasons.length ? evalReasons.join(" ") : "Eval replays recent low-coverage ingest events and checks the larger budget would reduce truncation.",
    };
  }

  if (c.action === "queue_page_review") {
    return {
      change: `Queue review for ${proposed.page || (proposed.pages || []).join(" vs ") || c.target || ""}`,
      why: c.reason,
      evidence: evidence.quality_summary || "",
      approval: "Approve creates a review request; it does not edit the page automatically.",
      eval: evalReasons.length ? evalReasons.join(" ") : "High-risk review requests wait for human approval instead of auto-applying.",
    };
  }

  if (c.action === "create_consolidation_candidate") {
    return {
      change: `Stage possible merge ${proposed.source || "source"} -> ${proposed.target || "target"}`,
      why: c.reason,
      evidence: evidence.quality_summary || proposed.rationale || "",
      approval: "Approve creates a consolidation request for review; it does not merge pages automatically.",
      eval: evalReasons.length ? evalReasons.join(" ") : "High-risk consolidation candidates wait for human approval instead of auto-applying.",
    };
  }

  return {
    change: c.title || c.action || "System action",
    why: c.reason || "No reason recorded.",
    evidence: evidence.quality_summary || "",
    approval: "Approve applies the proposed runtime/system change.",
    eval: evalReasons.length ? evalReasons.join(" ") : "No detailed eval explanation recorded.",
  };
}

function OperationCommand({ title, detail, output, danger, busy, onClick, disabled }) {
  const cls = danger
    ? "border-red-200 bg-red-50 text-red-900 hover:bg-red-100"
    : "border-stone-200 bg-white text-stone-800 hover:bg-stone-50";
  const subCls = danger ? "text-red-700" : "text-stone-500";
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={`${detail} ${output}`}
      className={`text-left rounded-xl border px-3 py-2.5 transition-colors disabled:opacity-50 ${cls}`}
    >
      <p className="text-sm font-semibold leading-tight">{busy || title}</p>
      <p className={`text-[11px] mt-1 leading-snug ${subCls}`}>{detail}</p>
      <p className={`text-[10px] mt-1 leading-snug ${subCls}`}>{output}</p>
    </button>
  );
}

function OperationNotice({ notice, onOpenReport }) {
  if (!notice) return null;
  const toneCls = notice.tone === "amber"
    ? "border-amber-200 bg-amber-50 text-amber-900"
    : notice.tone === "red"
      ? "border-red-200 bg-red-50 text-red-900"
      : "border-emerald-200 bg-emerald-50 text-emerald-900";
  return (
    <div className={`rounded-xl border px-4 py-3 ${toneCls}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide opacity-70">Last operation</p>
          <p className="text-sm font-semibold mt-0.5">{notice.title}</p>
          <p className="text-xs mt-1 leading-relaxed">{notice.message}</p>
          {notice.next && <p className="text-xs mt-1 leading-relaxed opacity-80">Next: {notice.next}</p>}
        </div>
        {notice.reportPath && (
          <button
            onClick={() => onOpenReport(notice.reportPath)}
            className="shrink-0 px-2.5 py-1.5 rounded-md border border-current/20 bg-white/60 text-xs font-medium hover:bg-white"
          >
            Open report
          </button>
        )}
      </div>
    </div>
  );
}

function OperationsTab() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [view, setView] = useState("queue");
  const [reportPreview, setReportPreview] = useState(null);
  const [operationNotice, setOperationNotice] = useState(null);

  async function load() {
    setLoading(true);
    try {
      const d = await api("/operations-overview");
      setData(d);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function runLoop() {
    setBusy("loop");
    setError("");
    try {
      const result = await api("/system-loop/run?auto_apply=true", { method: "POST" });
      await load();
      const actions = result.actions || [];
      const applied = actions.filter(a => a.applied).length;
      const queued = actions.length - applied;
      setView("queue");
      setOperationNotice({
        title: "System loop finished",
        message: `Ran evals, inference reporting, trace critic, and routing. ${applied} action(s) auto-applied; ${queued} action(s) queued for review.`,
        next: queued ? "Review the Action Queue before approving anything." : "No queued actions need approval right now.",
        reportPath: result.report_path,
        tone: queued ? "amber" : "emerald",
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function generateInference() {
    setBusy("inference");
    setError("");
    try {
      const result = await api("/inference-report", { method: "POST" });
      await load();
      setView("reports");
      setOperationNotice({
        title: "Inference report written",
        message: "Summarized LLM latency, contract failures, context events, token usage, and cost.",
        next: "Open the report below, or use Telemetry/Usage for the live tables.",
        reportPath: result.path,
        tone: "emerald",
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function runEvals() {
    setBusy("evals");
    setError("");
    try {
      const result = await api("/evals/run", { method: "POST" });
      await load();
      const evalResult = result.eval || {};
      const routed = result.actions?.length || 0;
      setView("evals");
      setOperationNotice({
        title: evalResult.system_level?.passed === false ? "System eval found hard failures" : "System eval finished",
        message: `Checked system gates plus retrieval, preference, and curation replay. ${routed} action candidate(s) were staged from findings.`,
        next: routed ? "Open Queue if you want to inspect staged actions." : "Read System-Level Eval and the eval report for exact gates.",
        tone: evalResult.system_level?.passed === false ? "red" : (evalResult.system_level?.warning_count ? "amber" : "emerald"),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function runTraceCritic() {
    setBusy("critic");
    setError("");
    try {
      const result = await api("/trace-critic/run", { method: "POST" });
      await load();
      const staged = result.staged?.length || 0;
      setView(staged ? "queue" : "reports");
      setOperationNotice({
        title: result.ran ? "Trace critic finished" : "Trace critic did not run",
        message: result.ran
          ? `Reviewed recent traces and staged ${staged} action candidate(s).`
          : `No trace actions were created: ${result.reason || "not enough trace evidence"}.`,
        next: staged ? "Review the Action Queue. The critic does not approve actions for you." : "Open the trace critic report when available.",
        reportPath: result.report_path,
        tone: staged ? "amber" : "emerald",
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function openReport(path) {
    setBusy(`report-${path}`);
    setError("");
    try {
      const report = await api("/reports/read", { method: "POST", body: JSON.stringify({ path }) });
      setReportPreview(report);
      setView("reports");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function evalCandidate(id) {
    setBusy(`eval-${id}`);
    setError("");
    try {
      await api(`/system-actions/${id}/eval`, { method: "POST" });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function approve(id) {
    setBusy(id);
    setError("");
    try {
      await api(`/system-actions/${id}/approve`, { method: "POST" });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function reject(id) {
    setBusy(id);
    setError("");
    try {
      await api(`/system-actions/${id}/reject`, { method: "POST", body: JSON.stringify({ reason: "Rejected from Operations tab" }) });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  const candidates = data?.candidates || [];
  const pending = candidates.filter(c => ["candidate", "needs_approval", "eval_ready", "eval_failed", "apply_failed"].includes(c.status || "candidate"));
  const applied = candidates.filter(c => c.status === "applied");
  const highRisk = pending.filter(c => c.risk === "high");
  const mediumRisk = pending.filter(c => c.risk === "medium");
  const lowActions = (data?.actions || []).filter(a => a.applied).slice(-10).reverse();
  const errors = data?.errors || [];
  const context = data?.context_summary || {};
  const systemEval = data?.eval_summary || {};
  const llm = data?.llm_summary || { total_calls: 0, by_task: {} };
  const taskRows = Object.entries(llm.by_task || {}).sort((a, b) => (b[1].calls || 0) - (a[1].calls || 0));
  const costTaskRows = Object.entries(llm.by_task || {}).sort((a, b) => (b[1].total_cost_usd || 0) - (a[1].total_cost_usd || 0));
  const costRouteRows = Object.values(llm.by_route || {}).sort((a, b) => (b.total_cost_usd || 0) - (a.total_cost_usd || 0));
  const expensiveCalls = llm.recent_expensive_calls || [];
  const recentIngestLatency = context.recent_ingest_latency || [];
  const recentStoreImageLatency = context.recent_store_image_latency || [];
  const ingestSlowStages = context.ingest_slow_stages || [];
  const chatNoteTypes = context.chat_note_type_counts || {};
  const recentChatNotes = context.recent_chat_notes || [];
  const chatNoteTopPages = context.chat_note_top_pages || [];
  const systemGates = systemEval.gates || [];
  const failedSystemGates = systemGates.filter(g => !g.passed);
  const taskRisks = systemEval.task_risks || [];
  const recentSystemActions = systemEval.recent_system_actions || [];
  const reports = data?.reports || [];
  const historyActions = data?.actions || [];
  const evalReports = reports.filter(r => r.name?.startsWith("eval-"));
  const systemReports = reports.filter(r => r.name?.startsWith("system-loop-"));
  const inferenceReports = reports.filter(r => r.name?.startsWith("inference-"));
  const criticReports = reports.filter(r => r.name?.startsWith("trace-critic-"));
  const VIEWS = [
    ["queue", "Queue"],
    ["evals", "Evals"],
    ["telemetry", "Telemetry"],
    ["usage", "Usage"],
    ["reports", "Reports"],
    ["history", "History"],
  ];
  const operationCommands = [
    {
      id: "evals",
      title: "Run safety evals",
      busy: "Running evals...",
      detail: "Replays retrieval, preference, and curation checks.",
      output: "Writes an eval report. Does not change settings.",
      onClick: runEvals,
    },
    {
      id: "inference",
      title: "Write inference report",
      busy: "Writing report...",
      detail: "Summarizes LLM latency, failures, context, tokens, and cost.",
      output: "Writes a report only. Does not change settings.",
      onClick: generateInference,
    },
    {
      id: "critic",
      title: "Find improvement candidates",
      busy: "Critiquing traces...",
      detail: "Reviews traces for repeated misses or noisy eval cases.",
      output: "Stages action cards for review. Does not apply them.",
      onClick: runTraceCritic,
    },
    {
      id: "loop",
      title: "Run system loop",
      busy: "Running loop...",
      detail: "Routes telemetry into bounded runtime actions.",
      output: "May auto-apply low-risk fixes and stage the rest.",
      onClick: runLoop,
      danger: true,
    },
  ];

  return (
    <div className="space-y-4 pb-10">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">Operations</h2>
          <p className="text-xs text-stone-500 mt-1">Observe failures, write reports, and review bounded runtime changes.</p>
        </div>
      </div>

      <div className="grid md:grid-cols-4 gap-2">
        {operationCommands.map(cmd => (
          <OperationCommand
            key={cmd.id}
            title={cmd.title}
            detail={cmd.detail}
            output={cmd.output}
            danger={cmd.danger}
            busy={busy === cmd.id ? cmd.busy : ""}
            disabled={Boolean(busy)}
            onClick={cmd.onClick}
          />
        ))}
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}
      <OperationNotice notice={operationNotice} onOpenReport={openReport} />
      {loading && <p className="text-sm text-stone-400 py-8 text-center">Loading operations…</p>}

      {!loading && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <StatTile label="LLM calls" value={llm.total_calls || 0} />
            <StatTile label="Pending actions" value={pending.length} tone={pending.length ? "amber" : "stone"} />
            <StatTile label="Applied actions" value={applied.length} tone="emerald" />
            <StatTile label="Chat notes" value={context.chat_note_events || 0} tone={context.chat_note_events ? "amber" : "stone"} />
            <StatTile label="Errors" value={errors.length} tone={errors.length ? "red" : "stone"} />
          </div>

          <div className="flex gap-1 rounded-lg bg-stone-100 p-1">
            {VIEWS.map(([id, label]) => (
              <button key={id} onClick={() => setView(id)}
                className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  view === id ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-700"
                }`}>
                {label}
              </button>
            ))}
          </div>

          {view === "queue" && <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">Action Queue</h3>
                <p className="text-xs text-stone-400 mt-0.5">Low risk auto-applies. Medium risk is staged for eval. High risk waits for your click.</p>
              </div>
              <span className="text-xs text-stone-400">{pending.length} pending</span>
            </div>
            <div className="divide-y divide-stone-100">
              {pending.length === 0 && <p className="text-sm text-stone-400 text-center py-8">No pending system actions.</p>}
              {pending.map(c => {
                const summary = summarizeActionCandidate(c);
                return (
                <div key={c.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-semibold text-stone-900 truncate">{c.title || c.action}</h4>
                        <RiskBadge risk={c.risk} />
                        <StatusBadge status={c.status} />
                      </div>
                      <div className="mt-3 grid md:grid-cols-2 gap-2">
                        <div className="rounded-lg border border-stone-100 bg-stone-50 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wide text-stone-400">Change</p>
                          <p className="text-xs font-medium text-stone-800 mt-0.5 leading-relaxed">{summary.change}</p>
                        </div>
                        <div className="rounded-lg border border-stone-100 bg-stone-50 px-3 py-2">
                          <p className="text-[10px] uppercase tracking-wide text-stone-400">Approve does</p>
                          <p className="text-xs font-medium text-stone-800 mt-0.5 leading-relaxed">{summary.approval}</p>
                        </div>
                      </div>
                      <div className="mt-2 rounded-lg border border-stone-100 bg-white px-3 py-2">
                        <p className="text-[10px] uppercase tracking-wide text-stone-400">Why this appeared</p>
                        <p className="text-xs text-stone-700 mt-0.5 leading-relaxed">{summary.why}</p>
                        {summary.evidence && <p className="text-[11px] text-stone-500 mt-1 leading-relaxed">{summary.evidence}</p>}
                      </div>
                      {c.requires_eval && (
                        <div className={`mt-2 rounded-lg border px-3 py-2 ${
                          c.eval_status === "passed" ? "border-emerald-100 bg-emerald-50" : c.eval_status === "failed" ? "border-red-100 bg-red-50" : "border-amber-100 bg-amber-50"
                        }`}>
                          <p className={`text-[10px] uppercase tracking-wide ${
                            c.eval_status === "passed" ? "text-emerald-600" : c.eval_status === "failed" ? "text-red-600" : "text-amber-600"
                          }`}>Eval gate: {c.eval_status || "not run"}</p>
                          <p className="text-xs text-stone-700 mt-0.5 leading-relaxed">{summary.eval}</p>
                        </div>
                      )}
                      {c.proposed_change && Object.keys(c.proposed_change).length > 0 && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] text-stone-400 hover:text-stone-600">Raw proposed change</summary>
                          <pre className="mt-1 text-[11px] bg-stone-50 border border-stone-100 rounded-lg p-2 overflow-x-auto text-stone-600">{JSON.stringify(c.proposed_change, null, 2)}</pre>
                        </details>
                      )}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {c.requires_eval && (
                        <button onClick={() => evalCandidate(c.id)} disabled={busy === `eval-${c.id}`}
                          className="px-2.5 py-1.5 rounded-md border border-amber-200 text-amber-700 text-xs hover:bg-amber-50 disabled:opacity-50">
                          Eval
                        </button>
                      )}
                      {c.action !== "inspect_ingest_content_budget" && (
                        <button onClick={() => approve(c.id)} disabled={busy === c.id}
                          className="px-2.5 py-1.5 rounded-md bg-emerald-600 text-white text-xs hover:bg-emerald-700 disabled:opacity-50">
                          Approve
                        </button>
                      )}
                      <button onClick={() => reject(c.id)} disabled={busy === c.id}
                        className="px-2.5 py-1.5 rounded-md border border-stone-200 text-stone-600 text-xs hover:bg-stone-50 disabled:opacity-50">
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              );})}
            </div>
          </div>}

          {view === "evals" && <div className="rounded-xl border border-stone-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">System-Level Eval</h3>
                <p className="text-xs text-stone-400 mt-0.5">Runtime gates for traces, telemetry, context, model calls, and action backlog.</p>
              </div>
              <span className={`text-xs font-medium px-2 py-1 rounded-md ${
                systemEval.passed === false ? "bg-red-50 text-red-700" : (systemEval.warning_count ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700")
              }`}>
                {systemEval.passed === false ? "Hard fail" : `${systemEval.warning_count || 0} warning${(systemEval.warning_count || 0) === 1 ? "" : "s"}`}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 md:grid-cols-5 gap-2">
              <StatTile label="Traces" value={systemEval.trace_counts?.total || 0} />
              <StatTile label="LLM calls" value={systemEval.telemetry_counts?.llm_calls || 0} />
              <StatTile label="Chat events" value={systemEval.telemetry_counts?.chat_events || 0} />
              <StatTile label="System actions" value={systemEval.telemetry_counts?.system_actions || 0} />
              <StatTile label="Pending actions" value={systemEval.telemetry_counts?.pending_actions || 0} tone={systemEval.telemetry_counts?.pending_actions ? "amber" : "stone"} />
            </div>
            <div className="mt-4 grid md:grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Gates</p>
                <div className="space-y-1.5">
                  {systemGates.length === 0 ? (
                    <p className="text-xs text-stone-400">No system eval has run yet.</p>
                  ) : systemGates.map(gate => (
                    <div key={gate.name} className="flex items-center justify-between gap-3 rounded-lg border border-stone-100 px-2 py-1.5 text-xs">
                      <span className="font-mono text-stone-700 truncate">{gate.name}</span>
                      <span className={`shrink-0 font-medium ${gate.passed ? "text-emerald-600" : gate.level === "fail" ? "text-red-600" : "text-amber-600"}`}>
                        {gate.passed ? "pass" : gate.level} · {String(gate.value)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">System trace stream</p>
                <div className="space-y-1.5">
                  {recentSystemActions.length === 0 ? (
                    <p className="text-xs text-stone-400">No system actions logged yet.</p>
                  ) : recentSystemActions.slice(-6).reverse().map((row, i) => (
                    <div key={i} className="text-xs border border-stone-100 rounded-lg px-2 py-1.5">
                      <div className="flex justify-between gap-3">
                        <span className="font-medium text-stone-800 truncate">{row.action || "system_action"}</span>
                        <span className={row.applied ? "text-emerald-600" : "text-stone-400"}>{row.applied ? "applied" : "queued"}</span>
                      </div>
                      <p className="text-[11px] text-stone-500 truncate mt-0.5">{row.reason || row.next || "No reason recorded"}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {(failedSystemGates.length > 0 || taskRisks.length > 0) && (
              <div className="mt-4 grid md:grid-cols-2 gap-4">
                <div>
                  <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Open gates</p>
                  <div className="space-y-1.5">
                    {failedSystemGates.map(gate => (
                      <p key={gate.name} className={`text-xs ${gate.level === "fail" ? "text-red-700" : "text-amber-700"}`}>
                        {gate.name}: {String(gate.value)}; target {gate.threshold}
                      </p>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Task risks</p>
                  <div className="space-y-1.5">
                    {taskRisks.length === 0 ? <p className="text-xs text-stone-400">No task-level route risks.</p> : taskRisks.slice(0, 6).map(row => (
                      <p key={row.task} className="text-xs text-stone-700 truncate">
                        {row.task}: errors {(row.error_rate * 100).toFixed(1)}%, contract {(row.contract_failure_rate * 100).toFixed(1)}%, fallback {(row.fallback_rate * 100).toFixed(1)}%
                      </p>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>}

          {view === "evals" && <div className="grid md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-stone-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-stone-900">Action Risk Buckets</h3>
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between"><span className="text-emerald-700">Low risk auto-applied</span><span className="font-medium text-stone-900">{lowActions.length}</span></div>
                <div className="flex justify-between"><span className="text-amber-700">Medium staged/eval</span><span className="font-medium text-stone-900">{mediumRisk.length}</span></div>
                <div className="flex justify-between"><span className="text-red-700">High needs approval</span><span className="font-medium text-stone-900">{highRisk.length}</span></div>
              </div>
              <div className="mt-3 space-y-1.5">
                {lowActions.length === 0 ? (
                  <p className="text-xs text-stone-400">No auto-applied actions yet.</p>
                ) : lowActions.map((a, i) => (
                  <p key={i} className="text-xs text-stone-600 truncate">Applied {a.action} · {a.reason}</p>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-stone-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-stone-900">Context Issues</h3>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <StatTile label="Low coverage" value={context.low_source_coverage_events || 0} tone={context.low_source_coverage_events ? "amber" : "stone"} />
                <StatTile label="Dropped chunks" value={context.chat_events_with_dropped_chunks || 0} tone={context.chat_events_with_dropped_chunks ? "amber" : "stone"} />
              </div>
            </div>
          </div>}

          {view === "evals" && <div className="rounded-xl border border-stone-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-stone-900">Eval Reports</h3>
            <div className="mt-3 space-y-1.5">
              {evalReports.length === 0 ? (
                <p className="text-xs text-stone-400">No eval reports yet.</p>
              ) : evalReports.map(r => (
                <div key={r.path} className="flex items-center justify-between gap-2 text-xs">
                  <button onClick={() => openReport(r.path)} className="text-stone-700 hover:text-stone-950 truncate text-left">{r.name}</button>
                  <span className="text-stone-400 shrink-0">{(r.updated_at || "").slice(0, 10)}</span>
                </div>
              ))}
            </div>
          </div>}

          {view === "telemetry" && <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-100">
              <h3 className="text-sm font-semibold text-stone-900">Inference Tasks</h3>
            </div>
            <div className="divide-y divide-stone-100">
              {taskRows.length === 0 && <p className="text-sm text-stone-400 text-center py-8">No LLM telemetry yet.</p>}
              {taskRows.map(([task, row]) => (
                <div key={task} className="px-4 py-3 grid grid-cols-[1fr_auto] gap-3 items-center">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-800 truncate">{task}</p>
                    <p className="text-xs text-stone-400">
                      {row.calls} calls · median {row.median_ms}ms · p95 {row.p95_ms}ms · fallback {(row.fallback_rate * 100).toFixed(1)}%
                    </p>
                  </div>
                  <span className={`text-xs font-medium ${row.contract_failure_rate || row.error_rate ? "text-red-600" : "text-emerald-600"}`}>
                    {row.contract_failures || 0}/{row.calls || 0} contract failed
                  </span>
                </div>
              ))}
            </div>
          </div>}

          {view === "telemetry" && <div className="rounded-xl border border-stone-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-stone-900">Context Telemetry</h3>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <StatTile label="Ingest events" value={context.ingest_events || 0} />
              <StatTile label="Chat events" value={context.chat_events || 0} />
              <StatTile label="Chat notes" value={context.chat_note_events || 0} tone={context.chat_note_events ? "amber" : "stone"} />
              <StatTile label="Low coverage" value={context.low_source_coverage_events || 0} tone={context.low_source_coverage_events ? "amber" : "stone"} />
              <StatTile label="Dropped chunks" value={context.chat_events_with_dropped_chunks || 0} tone={context.chat_events_with_dropped_chunks ? "amber" : "stone"} />
            </div>
          </div>}

          {view === "telemetry" && <div className="rounded-xl border border-stone-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-stone-900">Chat Note Shaping</h3>
            <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2">
              {CHAT_NOTE_TYPES.map(type => (
                <StatTile key={type.id} label={type.label} value={chatNoteTypes[type.id] || 0} tone={(chatNoteTypes[type.id] || 0) ? "amber" : "stone"} />
              ))}
            </div>
            <div className="mt-4 grid md:grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Recent notes</p>
                <div className="space-y-1.5">
                  {recentChatNotes.length === 0 ? (
                    <p className="text-xs text-stone-400">Add notes under chat answers to populate this.</p>
                  ) : recentChatNotes.slice(-6).reverse().map((row, i) => (
                    <div key={i} className="text-xs border border-stone-100 rounded-lg px-2 py-1.5">
                      <div className="flex justify-between gap-3">
                        <span className="font-medium text-stone-800 capitalize">{row.note_type || "note"}</span>
                        <span className="text-stone-400">{(row.pages_read || []).slice(0, 2).map(p => `[[${p}]]`).join(" ") || "unlinked"}</span>
                      </div>
                      <p className="text-[11px] text-stone-500 truncate mt-0.5">{row.question || "Chat note"}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Pages shaped</p>
                <div className="space-y-1.5">
                  {chatNoteTopPages.length === 0 ? (
                    <p className="text-xs text-stone-400">No page targets yet.</p>
                  ) : chatNoteTopPages.map(row => (
                    <div key={row.page} className="flex justify-between gap-3 text-xs">
                      <span className="font-mono text-stone-600 truncate">[[{row.page}]]</span>
                      <span className="font-medium text-stone-900">{row.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>}

          {view === "telemetry" && <div className="rounded-xl border border-stone-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-stone-900">Ingest Latency</h3>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <StatTile label="Runs" value={context.ingest_latency_events || 0} />
              <StatTile label="Median" value={`${context.ingest_latency_median_ms || 0}ms`} tone={(context.ingest_latency_median_ms || 0) > 20000 ? "amber" : "stone"} />
              <StatTile label="P95" value={`${context.ingest_latency_p95_ms || 0}ms`} tone={(context.ingest_latency_p95_ms || 0) > 45000 ? "red" : "stone"} />
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <StatTile label="Image saves" value={context.store_image_latency_events || 0} />
              <StatTile label="Save median" value={`${context.store_image_latency_median_ms || 0}ms`} tone={(context.store_image_latency_median_ms || 0) > 10000 ? "amber" : "stone"} />
              <StatTile label="Save P95" value={`${context.store_image_latency_p95_ms || 0}ms`} tone={(context.store_image_latency_p95_ms || 0) > 25000 ? "red" : "stone"} />
            </div>
            <div className="mt-4 grid md:grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Slow stages</p>
                <div className="space-y-1.5">
                  {ingestSlowStages.length === 0 ? (
                    <p className="text-xs text-stone-400">No ingest latency samples yet.</p>
                  ) : ingestSlowStages.slice(0, 6).map(row => (
                    <div key={row.stage} className="flex justify-between gap-3 text-xs">
                      <span className="text-stone-600 truncate">{row.stage}</span>
                      <span className="font-medium text-stone-900">{row.avg_ms}ms avg</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Recent runs</p>
                <div className="space-y-1.5">
                  {recentIngestLatency.length === 0 ? (
                    <p className="text-xs text-stone-400">Run an ingest to populate this.</p>
                  ) : recentIngestLatency.slice(-6).reverse().map((row, i) => (
                    <div key={i} className="text-xs border border-stone-100 rounded-lg px-2 py-1.5">
                      <div className="flex justify-between gap-3">
                        <span className="text-stone-700">{row.source_type || "unknown"} · {row.image_count || 0} img</span>
                        <span className="font-medium text-stone-900">{row.total_ms}ms</span>
                      </div>
                      {row.stage_ms && (
                        <p className="text-[11px] text-stone-400 truncate mt-0.5">
                          {Object.entries(row.stage_ms).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([stage, ms]) => `${stage} ${ms}ms`).join(" · ")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {recentStoreImageLatency.length > 0 && (
              <div className="mt-4">
                <p className="text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-2">Recent image saves</p>
                <div className="grid md:grid-cols-2 gap-2">
                  {recentStoreImageLatency.slice(-4).reverse().map((row, i) => (
                    <div key={i} className="text-xs border border-stone-100 rounded-lg px-2 py-1.5">
                      <div className="flex justify-between gap-3">
                        <span className="text-stone-700">{row.image_count || 0} img saved</span>
                        <span className="font-medium text-stone-900">{row.total_ms}ms</span>
                      </div>
                      {row.stage_ms && (
                        <p className="text-[11px] text-stone-400 truncate mt-0.5">
                          {Object.entries(row.stage_ms).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([stage, ms]) => `${stage} ${ms}ms`).join(" · ")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>}

          {view === "telemetry" && <div className="rounded-xl border border-stone-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-stone-900">Recent Errors</h3>
            <div className="mt-3 space-y-2">
              {errors.length === 0 ? (
                <p className="text-xs text-stone-400">No recent LLM errors or contract failures.</p>
              ) : errors.slice(-8).reverse().map((e, i) => (
                <div key={i} className="text-xs border border-red-100 bg-red-50 rounded-lg p-2">
                  <p className="font-medium text-red-800">{e.task} · {e.model}</p>
                  <p className="text-red-700 mt-0.5">{e.error || "contract failed"}</p>
                </div>
              ))}
            </div>
          </div>}

          {view === "usage" && <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <StatTile label="LLM calls" value={llm.total_calls || 0} />
            <StatTile label="Tokens" value={(llm.total_tokens || 0).toLocaleString()} />
            <StatTile label={`Cost${estimatedCostSuffix(llm.estimated_cost_rate)}`} value={formatUsd(llm.total_cost_usd)} tone={(llm.total_cost_usd || 0) > 1 ? "amber" : "stone"} />
            <StatTile label="Cost / 1M tokens" value={formatCostPerMillionTokens(llm.cost_per_token_usd)} />
          </div>}

          {view === "usage" && <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-100">
              <h3 className="text-sm font-semibold text-stone-900">Cost by Task</h3>
            </div>
            <div className="divide-y divide-stone-100">
              {costTaskRows.length === 0 && <p className="text-sm text-stone-400 text-center py-8">No usage data yet.</p>}
              {costTaskRows.map(([task, row]) => (
                <div key={task} className="px-4 py-3 grid grid-cols-[1fr_auto] gap-3 items-center">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-800 truncate">{task}</p>
                    <p className="text-xs text-stone-400">
                      {row.calls} calls · {(row.total_tokens || 0).toLocaleString()} tokens · avg ${Number(row.avg_cost_usd || 0).toFixed(5)}
                      {row.estimated_cost_rate ? ` · ${(row.estimated_cost_rate * 100).toFixed(0)}% estimated` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-stone-900">{formatUsd(row.total_cost_usd, 5)}</p>
                    <p className="text-[11px] text-stone-400">{formatCostPerMillionTokens(row.cost_per_token_usd)} / 1M tokens</p>
                  </div>
                </div>
              ))}
            </div>
          </div>}

          {view === "usage" && <div className="grid md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-stone-100">
                <h3 className="text-sm font-semibold text-stone-900">Cost by Route</h3>
              </div>
              <div className="divide-y divide-stone-100">
                {costRouteRows.length === 0 ? (
                  <p className="text-sm text-stone-400 text-center py-8">No route usage yet.</p>
                ) : costRouteRows.slice(0, 10).map(row => (
                  <div key={`${row.task}-${row.provider}-${row.model}`} className="px-4 py-3">
                    <div className="flex justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-stone-800 truncate">{row.task}</p>
                        <p className="text-[11px] text-stone-400 truncate">{row.provider} · {row.model}</p>
                      </div>
                      <p className="text-xs font-semibold text-stone-900">{formatUsd(row.total_cost_usd, 5)}</p>
                    </div>
                    <p className="text-[11px] text-stone-400 mt-1">
                      {(row.total_tokens || 0).toLocaleString()} tokens · {row.calls} calls · p95 {row.p95_ms}ms · {formatCostPerMillionTokens(row.cost_per_token_usd)} / 1M
                      {estimatedCostSuffix(row.estimated_cost_rate)}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-stone-100">
                <h3 className="text-sm font-semibold text-stone-900">Recent Expensive Calls</h3>
              </div>
              <div className="divide-y divide-stone-100">
                {expensiveCalls.length === 0 ? (
                  <p className="text-sm text-stone-400 text-center py-8">No expensive calls yet.</p>
                ) : expensiveCalls.slice(0, 10).map((row, i) => (
                  <div key={i} className="px-4 py-3">
                    <div className="flex justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-stone-800 truncate">{row.task}</p>
                        <p className="text-[11px] text-stone-400 truncate">{row.effective_provider || row.provider} · {row.effective_model || row.model}</p>
                      </div>
                      <p className="text-xs font-semibold text-stone-900">{formatUsd(row.cost_usd, 5)}</p>
                    </div>
                    <p className="text-[11px] text-stone-400 mt-1">
                      {(row.total_tokens || 0).toLocaleString()} tokens · in {row.input_tokens || 0} / out {row.output_tokens || 0}
                      {row.cost_estimated ? " · estimated" : ""}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>}

          {view === "reports" && <div className="grid md:grid-cols-4 gap-3">
            <div className="rounded-xl border border-stone-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-stone-900">Inference Reports</h3>
              <div className="mt-3 space-y-1.5">
                {inferenceReports.length === 0 ? <p className="text-xs text-stone-400">None yet.</p> : inferenceReports.map(r => (
                  <button key={r.path} onClick={() => openReport(r.path)} className="block w-full text-left text-xs text-stone-700 hover:text-stone-950 truncate">{r.name}</button>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-stone-900">System Reports</h3>
              <div className="mt-3 space-y-1.5">
                {systemReports.length === 0 ? <p className="text-xs text-stone-400">None yet.</p> : systemReports.map(r => (
                  <button key={r.path} onClick={() => openReport(r.path)} className="block w-full text-left text-xs text-stone-700 hover:text-stone-950 truncate">{r.name}</button>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-stone-900">Eval Reports</h3>
              <div className="mt-3 space-y-1.5">
                {evalReports.length === 0 ? <p className="text-xs text-stone-400">None yet.</p> : evalReports.map(r => (
                  <button key={r.path} onClick={() => openReport(r.path)} className="block w-full text-left text-xs text-stone-700 hover:text-stone-950 truncate">{r.name}</button>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-stone-900">Trace Critic</h3>
              <div className="mt-3 space-y-1.5">
                {criticReports.length === 0 ? <p className="text-xs text-stone-400">None yet.</p> : criticReports.map(r => (
                  <button key={r.path} onClick={() => openReport(r.path)} className="block w-full text-left text-xs text-stone-700 hover:text-stone-950 truncate">{r.name}</button>
                ))}
              </div>
            </div>
          </div>}

          {view === "reports" && reportPreview && <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-stone-900 truncate">{reportPreview.name}</h3>
                <p className="text-xs text-stone-400 truncate">{reportPreview.path}</p>
              </div>
              <button onClick={() => setReportPreview(null)} className="px-2.5 py-1.5 rounded-md border border-stone-200 text-xs text-stone-600 hover:bg-stone-50">Close</button>
            </div>
            <div className="p-4 max-h-[520px] overflow-auto">
              <div className="prose prose-stone prose-sm max-w-none"
                dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(reportPreview.content || "")) }} />
            </div>
          </div>}

          {view === "history" && <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-100">
              <h3 className="text-sm font-semibold text-stone-900">Action History</h3>
            </div>
            <div className="divide-y divide-stone-100">
              {historyActions.length === 0 && <p className="text-sm text-stone-400 text-center py-8">No system actions yet.</p>}
              {historyActions.slice().reverse().map((a, i) => (
                <div key={i} className="px-4 py-3 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-stone-800">{a.action}</span>
                    <span className={a.applied ? "text-emerald-600" : "text-stone-400"}>{a.applied ? "applied" : "not applied"}</span>
                  </div>
                  <p className="text-stone-500 mt-1">{a.reason}</p>
                </div>
              ))}
            </div>
          </div>}
        </>
      )}
    </div>
  );
}

// ── APP SHELL ─────────────────────────────────────────────────────────────────

// ── REVISE TAB ────────────────────────────────────────────────────────────────
// Daily recall practice (replaced Interview). The backend picks ~5 pages per
// day, seeded by the date; you recall, reveal, and rate. See docs/daily-revision/.

const BUCKET_LABEL = { due: "due for another look", recent: "this week", weeks: "weeks ago", months: "months ago", any: "" };

function TopicOfTheDayCard({ topic, onRead, onAsk }) {
  if (!topic) return null;
  return (
    <div className="bg-white border border-orange-200 rounded-xl p-4">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-orange-500">Topic of the day</div>
      <div className="text-sm font-semibold text-stone-900 mt-1">{topic.title}</div>
      <div className="text-xs text-stone-400">{topic.why}</div>
      <div className="flex gap-2 mt-3">
        <button onClick={() => onRead(topic.name)} className="text-xs font-medium px-3 py-1.5 rounded-lg bg-orange-500 text-white hover:bg-orange-600">Deep dive</button>
        <button onClick={() => onAsk(`Teach me ${topic.title}: the core idea, why it matters, and how it connects to what else I know.`)}
          className="text-xs font-medium px-3 py-1.5 rounded-lg border border-stone-200 text-stone-700 hover:bg-stone-100">Ask about it in Chat</button>
      </div>
    </div>
  );
}

function ReviseTab({ active = true, onOpenPage, onAsk }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [readingPage, setReadingPage] = useState(null);

  async function load() {
    try { setData(await api("/revision/today")); setError(""); }
    catch (e) { setError(e.message || "Couldn't load today's revision"); }
  }

  // Load only when shown (questions are generated on first load of the day),
  // and poll while questions are still being written.
  useEffect(() => { if (active) load(); }, [active]);
  useEffect(() => {
    if (!active || !data || data.ready) return;
    const t = setTimeout(load, 3000);
    return () => clearTimeout(t);
  }, [active, data]);

  async function rate(item, rating) {
    setData(prev => ({ ...prev, items: prev.items.map(i => i.slug === item.slug ? { ...i, rating_today: rating } : i) }));
    setRevealed(false);
    api("/revision/rate", { method: "POST", body: JSON.stringify({ slug: item.slug, rating }) }).catch(() => {});
  }

  if (error) return <div className="text-sm text-red-600 py-8">{error}</div>;
  if (!data) return <div className="text-sm text-stone-500 py-8">Picking today's questions…</div>;

  const usable = data.items.filter(i => i.status !== "unavailable");
  const done = usable.filter(i => i.rating_today).length;
  const current = usable.find(i => !i.rating_today && i.status === "ready");
  const preparing = usable.some(i => !i.rating_today && i.status === "preparing");
  const dayLabel = new Date(data.date + "T00:00").toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });

  return (
    <div className="space-y-4 pb-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-stone-900">Revise · {dayLabel}</h2>
          <p className="text-xs text-stone-400">Recall first, then check. A new set every day.</p>
        </div>
        <span className="text-xs text-stone-500">{done} of {usable.length} done</span>
      </div>

      <TopicOfTheDayCard topic={data.topic} onRead={setReadingPage} onAsk={onAsk} />

      {current ? (
        <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
          <div className="text-[11px] text-stone-400">{[BUCKET_LABEL[current.bucket], current.title].filter(Boolean).join(" · ")}</div>
          <p className="text-base text-stone-900 leading-relaxed">{current.question}</p>
          {!revealed ? (
            <button onClick={() => setRevealed(true)} className="w-full py-2.5 rounded-xl border border-stone-300 text-sm text-stone-700 hover:bg-stone-50">
              Show answer
            </button>
          ) : (
            <>
              <div className="text-sm text-stone-700 bg-stone-50 border border-stone-200 rounded-xl p-3">{current.answer}</div>
              <button onClick={() => setReadingPage(current.slug)} className="text-xs text-orange-600 hover:underline">Read the page</button>
              <div className="grid grid-cols-3 gap-2">
                <button onClick={() => rate(current, "forgot")} className="py-2.5 rounded-xl border border-red-200 text-sm text-red-700 hover:bg-red-50">Forgot</button>
                <button onClick={() => rate(current, "shaky")} className="py-2.5 rounded-xl border border-amber-200 text-sm text-amber-700 hover:bg-amber-50">Shaky</button>
                <button onClick={() => rate(current, "knew")} className="py-2.5 rounded-xl border border-emerald-200 text-sm text-emerald-700 hover:bg-emerald-50">Knew it</button>
              </div>
              <p className="text-[11px] text-stone-400">Forgot → back tomorrow · Shaky → in 3 days · Knew it → a week, then longer each time</p>
            </>
          )}
        </div>
      ) : preparing ? (
        <div className="bg-white border border-stone-200 rounded-xl p-5 text-sm text-stone-500">Writing today's questions from your pages…</div>
      ) : (
        <div className="bg-white border border-emerald-200 rounded-xl p-5">
          <p className="text-sm font-semibold text-stone-900">Done for today</p>
          <div className="mt-2 space-y-1">
            {usable.map(i => (
              <button key={i.slug} onClick={() => setReadingPage(i.slug)} className="w-full flex justify-between text-xs text-stone-600 hover:text-orange-600 text-left">
                <span className="truncate">{i.title}</span><span className="shrink-0 ml-3 text-stone-400">{i.rating_today}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {readingPage && (
        <PageReaderModal name={readingPage} onClose={() => setReadingPage(null)}
          onOpenPage={name => { setReadingPage(null); onOpenPage(name); }} />
      )}
    </div>
  );
}


const TABS = [
  { id: "ingest", label: "Capture", icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 4v16m8-8H4"/></svg>
  )},
  { id: "chat", label: "Chat", icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"/></svg>
  )},
  { id: "revise", label: "Revise", icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
  )},
  { id: "browse", label: "Browse", icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"/></svg>
  )},
  { id: "dashboard", label: "Dashboard", icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>
  )},
  { id: "operations", label: "Operations", icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M10.5 6h9m-9 6h9m-9 6h9M4.5 6h.01M4.5 12h.01M4.5 18h.01"/></svg>
  )},
];

function BackendStatus() {
  const [online, setOnline] = useState(null); // null=checking, true, false

  useEffect(() => {
    function check() {
      // Use /health — lightweight ping, no queue I/O
      fetch(`${API}/health`).then(() => setOnline(true)).catch(() => setOnline(false));
    }
    check();
    const interval = setInterval(check, 5000);
    return () => clearInterval(interval);
  }, []);

  if (online === null) return null;
  return (
    <div className={`flex items-center gap-1.5 text-xs ${online ? "text-emerald-600" : "text-red-500"}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${online ? "bg-emerald-400" : "bg-red-400 animate-pulse"}`} />
      {online ? "Connected" : "Backend offline"}
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState("ingest");
  const [browseTarget, setBrowseTarget] = useState(null);
  const [tagGroups, setTagGroups] = useState({});
  const [opsEnabled, setOpsEnabled] = useState(false);
  const [chatPrefill, setChatPrefill] = useState(null);

  // The Mac app's morning notification opens http://127.0.0.1:5173/#revise.
  useEffect(() => {
    const fromHash = () => {
      if (window.location.hash !== "#revise") return;
      setTab("revise");
      // Clear it so tomorrow's notification (same hash) counts as a change.
      history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  function askInChat(text) {
    setChatPrefill({ text });   // a new object each time, so the same text re-fills
    setTab("chat");
  }

  useEffect(() => { fetchTagGroups().then(setTagGroups); }, []);

  useEffect(() => {
    fetch(`${API}/health`)
      .then(r => r.json())
      .then(d => setOpsEnabled(!!d.ops_enabled))
      .catch(() => setOpsEnabled(false));
  }, []);

  const visibleTabs = opsEnabled ? TABS : TABS.filter(t => t.id !== "operations");
  useEffect(() => {
    if (tab === "operations" && !opsEnabled) setTab("ingest");
  }, [tab, opsEnabled]);

  function refreshTagGroups() {
    fetchTagGroups().then(setTagGroups);
  }

  function openSavedPage(name, folder) {
    setBrowseTarget({ name, folder });
    setTab("browse");
  }

  return (
    <TagGroupsContext.Provider value={tagGroups}>
    <div className="min-h-screen bg-stone-50 flex flex-col font-sans">
      {/* Header */}
      <header className="bg-white border-b border-stone-200 px-4 py-3 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 bg-orange-500 rounded-lg flex items-center justify-center shrink-0">
            <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"/></svg>
          </div>
          <div>
            <span className="text-sm font-semibold text-stone-900">SakethWiki</span>
            <span className="text-stone-400 text-xs ml-1.5">knowledge base</span>
          </div>
        </div>
        <BackendStatus />
      </header>

      {/* Tab bar */}
      <div className="bg-white border-b border-stone-200 px-4">
        {/* Scrolls sideways on narrow screens instead of widening the whole page. */}
        <div className="flex max-w-2xl mx-auto w-full overflow-x-auto">
          {visibleTabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex shrink-0 whitespace-nowrap items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
                tab === t.id
                  ? "border-orange-500 text-orange-600"
                  : "border-transparent text-stone-500 hover:text-stone-700"
              }`}>
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        <div className={`${tab === "browse" ? "max-w-6xl" : "max-w-2xl"} flex-1 overflow-y-auto p-4 mx-auto w-full`}>
          {/* Every tab stays mounted and inactive ones are hidden, so switching
              tabs keeps chat history, open comparisons and Browse position. */}
          <div className={tab === "ingest" ? "" : "hidden"}>
            <IngestTab onApproved={refreshTagGroups} onSwitchToChat={() => setTab("chat")} onOpenPage={openSavedPage} />
          </div>
          <div className={tab === "chat" ? "flex flex-col" : "hidden"} style={{ height: "calc(100vh - 120px)" }}>
            <ChatTab prefill={chatPrefill} onOpenPage={openSavedPage} />
          </div>
          <div className={tab === "revise" ? "" : "hidden"}>
            <ReviseTab active={tab === "revise"} onOpenPage={openSavedPage} onAsk={askInChat} />
          </div>
          <div className={tab === "browse" ? "flex flex-col" : "hidden"} style={{ height: "calc(100vh - 120px)" }}>
            <BrowseTab openTarget={browseTarget} active={tab === "browse"} />
          </div>
          <div className={tab === "dashboard" ? "" : "hidden"}>
            <DashboardTab onOpenPage={openSavedPage} onGoCapture={() => setTab("ingest")} onAsk={askInChat} active={tab === "dashboard"} />
          </div>
          {opsEnabled && (
            <div className={tab === "operations" ? "" : "hidden"}>
              <OperationsTab />
            </div>
          )}
        </div>
      </main>
    </div>
    </TagGroupsContext.Provider>
  );
}
