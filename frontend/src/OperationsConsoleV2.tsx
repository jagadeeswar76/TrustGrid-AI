import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Activity, AlertTriangle, ArrowUpRight, BatteryCharging, Bell, BrainCircuit, Check, ChevronDown, CloudLightning, CloudSun, Cpu, Database, FileText, Gauge, Grid2X2, Leaf, LoaderCircle, LockKeyhole, LogOut, Menu, Orbit, Radar, RefreshCw, Server, ShieldCheck, SlidersHorizontal, Sparkles, Sun, Thermometer, TrendingUp, UserRound, Wind, X, Zap } from "lucide-react";

const API = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000/api/v1";
type User = { id: string; name: string; email: string };
type Session = { token: string; user: User };
type View = "overview" | "live" | "scenarios" | "events" | "models" | "reports";
type Inputs = { asset_type: "solar" | "wind" | "hybrid"; capacity_mw: number; irradiance_wm2: number; wind_speed_ms: number; temperature_c: number; cloud_cover_pct: number; battery_soc_pct: number; grid_demand_mw: number; horizon_hours: number };
type Prediction = { id?: string; model_version: string; generated_at: string; asset_type: string; forecast: { timestamp: string; label: string; value_mw: number; lower_mw: number; upper_mw: number }[]; generation_now_mw: number; forecast_peak_mw: number; ramp_rate_mw: number; operator_trust_score: number; trust_level: string; confidence_drift_index: number; interval_coverage: number; attribution_stability: number; curtailment_risk: number; demand_coverage: number; feature_attributions: { feature: string; influence: number }[]; alerts: { severity: string; title: string; detail: string }[]; recommendation: string; model_note: string };
type HistoryItem = { id: string; created_at: string; inputs: Inputs; result: Prediction };
type ModelStatus = { status: string; model_version: string; mode: string; uploads_required: boolean };

const DEFAULTS: Inputs = { asset_type: "hybrid", capacity_mw: 120, irradiance_wm2: 720, wind_speed_ms: 9.4, temperature_c: 27, cloud_cover_pct: 24, battery_soc_pct: 68, grid_demand_mw: 72, horizon_hours: 24 };
const viewMeta: Record<View, { eyebrow: string; title: string; copy: string }> = {
  overview: { eyebrow: "COMMAND CENTER", title: "Grid intelligence", copy: "Live operational truth across forecast, trust and grid pressure." },
  live: { eyebrow: "INFERENCE STUDIO", title: "Live model control", copy: "Change plant conditions and verify the authenticated API response in real time." },
  scenarios: { eyebrow: "SCENARIO LAB", title: "Compare operating futures", copy: "Run baseline, weather shock and demand stress through the same model." },
  events: { eyebrow: "EVENT CENTER", title: "Your prediction activity", copy: "User-owned model runs and alerts stored against this operator account." },
  models: { eyebrow: "MODEL REGISTRY", title: "Inference provenance", copy: "Inspect the active artifact, gateway health and access boundary." },
  reports: { eyebrow: "TRUST REPORTS", title: "Confidence over time", copy: "Read trust, drift and coverage patterns from your saved prediction history." },
};

export default function OperationsConsoleV2({ session, signOut, goHome }: { session: Session; signOut: () => void; goHome: () => void }) {
  const [activeView, setActiveView] = useState<View>("overview");
  const [inputs, setInputs] = useState<Inputs>(DEFAULTS);
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [modelStatus, setModelStatus] = useState<ModelStatus | null>(null);
  const [scenarios, setScenarios] = useState<{ label: string; result: Prediction }[]>([]);
  const [loading, setLoading] = useState(true);
  const [scenarioLoading, setScenarioLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const headers = useMemo(() => ({ "Content-Type": "application/json", Authorization: `Bearer ${session.token}` }), [session.token]);

  async function api<T>(path: string, options?: RequestInit): Promise<T> {
    const response = await fetch(`${API}${path}`, { ...options, headers: { ...headers, ...(options?.headers || {}) } });
    if (response.status === 401) { signOut(); throw new Error("Your secure session expired."); }
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "The intelligence gateway could not complete the request.");
    return data;
  }

  async function loadHistory() {
    try { setHistory(await api<HistoryItem[]>("/predictions?limit=40")); } catch (caught) { if ((caught as Error).message !== "Your secure session expired.") setError((caught as Error).message); }
  }

  useEffect(() => {
    Promise.all([api<{ user: User }>("/auth/me"), fetch(`${API}/model/status`).then((r) => r.json())])
      .then(([, status]) => setModelStatus(status))
      .catch(() => signOut());
    loadHistory();
  }, []);

  useEffect(() => {
    if (activeView !== "overview" && activeView !== "live") return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true); setError("");
      try {
        const result = await api<Prediction>("/predict", { method: "POST", body: JSON.stringify(inputs), signal: controller.signal });
        setPrediction(result);
        await loadHistory();
      } catch (caught) { if ((caught as Error).name !== "AbortError") setError((caught as Error).message); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, refreshKey ? 80 : 420);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [inputs, refreshKey, activeView]);

  function openView(view: View) { setActiveView(view); setSidebarOpen(false); if (view === "events" || view === "reports") loadHistory(); }
  function setInput<K extends keyof Inputs>(key: K, value: Inputs[K]) { setInputs((current) => ({ ...current, [key]: value })); }
  async function runScenarios() {
    setScenarioLoading(true); setError("");
    const definitions: { label: string; input: Inputs }[] = [
      { label: "Current baseline", input: inputs },
      { label: "Cloud-front shock", input: { ...inputs, irradiance_wm2: Math.max(120, inputs.irradiance_wm2 * .42), cloud_cover_pct: Math.min(96, inputs.cloud_cover_pct + 54), wind_speed_ms: Math.max(2, inputs.wind_speed_ms - 2.3) } },
      { label: "Peak-demand stress", input: { ...inputs, grid_demand_mw: Math.min(5000, inputs.grid_demand_mw * 1.45), battery_soc_pct: Math.max(12, inputs.battery_soc_pct - 34) } },
    ];
    try {
      const results = await Promise.all(definitions.map(({ input }) => api<Prediction>("/predict", { method: "POST", body: JSON.stringify(input) })));
      setScenarios(definitions.map((item, index) => ({ label: item.label, result: results[index] })));
      await loadHistory();
    } catch (caught) { setError((caught as Error).message); }
    finally { setScenarioLoading(false); }
  }

  const meta = viewMeta[activeView];
  return <motion.main className="v2-shell" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
    <div className="v2-ambient ambient-one" /><div className="v2-ambient ambient-two" />
    <aside className={`v2-sidebar ${sidebarOpen ? "open" : ""}`}>
      <button className="v2-logo" onClick={goHome}><span><Zap /></span><b>TRUSTGRID<em>AI</em></b></button>
      <button className="v2-close" onClick={() => setSidebarOpen(false)}><X /></button>
      <nav>
        <small>OPERATIONS</small>
        <NavButton active={activeView === "overview"} icon={Grid2X2} label="Overview" onClick={() => openView("overview")} />
        <NavButton active={activeView === "live"} icon={Activity} label="Live inference" onClick={() => openView("live")} pulse />
        <NavButton active={activeView === "scenarios"} icon={TrendingUp} label="Scenario lab" onClick={() => openView("scenarios")} />
        <NavButton active={activeView === "events"} icon={Bell} label="Event center" onClick={() => openView("events")} count={history.length} />
        <small>INTELLIGENCE</small>
        <NavButton active={activeView === "models"} icon={BrainCircuit} label="Model registry" onClick={() => openView("models")} />
        <NavButton active={activeView === "reports"} icon={FileText} label="Trust reports" onClick={() => openView("reports")} />
      </nav>
      <div className="v2-model-chip"><div><Cpu /><span><small>ACTIVE ARTIFACT</small><b>{modelStatus?.model_version || "TG-RFM-2.1"}</b></span><i /></div><p>Authenticated inference boundary</p></div>
      <div className="v2-user"><span>{session.user.name.slice(0, 2).toUpperCase()}</span><div><b>{session.user.name}</b><small>{session.user.email}</small></div><button title="Sign out" onClick={signOut}><LogOut /></button></div>
    </aside>
    {sidebarOpen && <button className="v2-scrim" onClick={() => setSidebarOpen(false)} />}

    <section className="v2-main">
      <header className="v2-header"><button className="v2-menu" onClick={() => setSidebarOpen(true)}><Menu /></button><div className="v2-breadcrumb"><span>TRUSTGRID / {meta.eyebrow}</span><b>{meta.title}</b></div><div className="v2-header-right"><span className="secure-chip"><LockKeyhole /> USER SECURED</span><span className="gateway-chip"><i /> API LIVE</span><button onClick={() => setRefreshKey((value) => value + 1)}><RefreshCw className={loading ? "spin" : ""} /></button></div></header>
      <div className="v2-content">
        <section className="v2-view-head"><div><p><Sparkles /> {meta.eyebrow}</p><h1>{meta.title}<span>.</span></h1><small>{meta.copy}</small></div><AssetSelect value={inputs.asset_type} onChange={(value) => setInput("asset_type", value)} /></section>
        {error && <div className="v2-error"><CloudLightning /><div><b>Gateway response failed</b><p>{error}</p></div><button onClick={() => setRefreshKey((value) => value + 1)}>Retry</button></div>}
        {activeView === "overview" && <Overview prediction={prediction} history={history} inputs={inputs} loading={loading} goLive={() => openView("live")} goScenarios={() => openView("scenarios")} />}
        {activeView === "live" && <LiveStudio prediction={prediction} inputs={inputs} loading={loading} setInput={setInput} setInputs={setInputs} />}
        {activeView === "scenarios" && <ScenarioLab scenarios={scenarios} loading={scenarioLoading} run={runScenarios} />}
        {activeView === "events" && <EventCenter history={history} />}
        {activeView === "models" && <ModelRegistry status={modelStatus} user={session.user} prediction={prediction} />}
        {activeView === "reports" && <TrustReports history={history} />}
      </div>
    </section>
  </motion.main>;
}

function NavButton({ active, icon: Icon, label, onClick, pulse, count }: { active: boolean; icon: typeof Grid2X2; label: string; onClick: () => void; pulse?: boolean; count?: number }) { return <button className={active ? "active" : ""} onClick={onClick}><Icon /><span>{label}</span>{pulse && <i />}{count !== undefined && <em>{Math.min(99, count)}</em>}<ArrowUpRight /></button>; }
function AssetSelect({ value, onChange }: { value: Inputs["asset_type"]; onChange: (value: Inputs["asset_type"]) => void }) { return <label className="v2-asset"><small>ACTIVE ASSET PROFILE</small><div><Leaf /><select value={value} onChange={(event) => onChange(event.target.value as Inputs["asset_type"])}><option value="hybrid">North Ridge · Hybrid</option><option value="solar">Helios One · Solar</option><option value="wind">Aero Field · Wind</option></select><ChevronDown /></div></label>; }

function Overview({ prediction, history, inputs, loading, goLive, goScenarios }: { prediction: Prediction | null; history: HistoryItem[]; inputs: Inputs; loading: boolean; goLive: () => void; goScenarios: () => void }) {
  const historyData = history.slice(0, 12).reverse().map((item, index) => ({ run: index + 1, trust: item.result.operator_trust_score, drift: item.result.confidence_drift_index }));
  return <><section className="v2-test-guide"><div className="guide-title"><Sparkles /><span><b>How to test this workspace</b><small>The first chart is an automatic baseline—not a static demo.</small></span></div><div className="guide-steps"><button onClick={goLive}><em>01</em><span><b>Change live inputs</b><small>Move irradiance, wind, battery or demand sliders.</small></span><ArrowUpRight /></button><button onClick={goScenarios}><em>02</em><span><b>Run scenario comparison</b><small>Compare baseline, cloud shock and demand stress.</small></span><ArrowUpRight /></button><div><em>03</em><span><b>Review your records</b><small>Every completed run appears in Events and Reports.</small></span><Check /></div></div></section><section className="v2-grid">
    <GlowCard className="v2-hero-metric"><CardTop icon={Zap} label="LIVE GENERATION" badge={prediction?.id ? `RUN ${prediction.id.slice(0, 7)}` : "SYNCING"} /><div className="power-reading"><strong>{num(prediction?.generation_now_mw)}</strong><span>MW</span><em className={(prediction?.ramp_rate_mw || 0) >= 0 ? "up" : "down"}>{signed(prediction?.ramp_rate_mw)} MW / next hour</em></div><div className="energy-rails">{Array.from({ length: 18 }, (_, index) => <i key={index} style={{ height: `${28 + ((index * 19) % 65)}%`, animationDelay: `${index * .06}s` }} />)}</div><footer><span>CAPACITY {inputs.capacity_mw} MW</span><span>DEMAND {inputs.grid_demand_mw} MW</span><button onClick={goLive}>Tune inputs <ArrowUpRight /></button></footer></GlowCard>
    <GlowCard className="v2-trust"><CardTop icon={ShieldCheck} label="OPERATOR TRUST" badge={prediction?.trust_level?.toUpperCase() || "WAITING"} /><div className="neon-ring" style={{ "--score": `${prediction?.operator_trust_score || 0}%` } as React.CSSProperties}><div><strong>{num(prediction?.operator_trust_score)}</strong><small>OTS / 100</small></div></div><MetricLine label="Calibration" value={prediction?.interval_coverage} /><MetricLine label="Stability" value={prediction?.attribution_stability} /><MetricLine label="Coverage" value={prediction?.demand_coverage} /></GlowCard>
    <GlowCard className="v2-forecast"><CardTop icon={Activity} label="AUTHENTICATED FORECAST ENVELOPE" badge={prediction ? new Date(prediction.generated_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"} /><div className="graph-proof"><span><i /> API expected output</span><span><i /> model uncertainty</span><span><i /> grid demand</span></div><div className="v2-chart">{prediction ? <ForecastChart prediction={prediction} demand={inputs.grid_demand_mw} /> : <LoadingGraph loading={loading} />}</div></GlowCard>
    <GlowCard className="v2-drift"><CardTop icon={Radar} label="EXPLANATION DRIFT" badge="CDI" /><strong>{num(prediction?.confidence_drift_index)}</strong><div className="spectrum"><i style={{ left: `${Math.min(100, prediction?.confidence_drift_index || 0)}%` }} /></div><div className="spectrum-labels"><span>STABLE</span><span>WATCH</span><span>SHIFTED</span></div><p>{(prediction?.confidence_drift_index || 0) < 32 ? "Current drivers remain inside the stable reference envelope." : "Driver distribution shifted. Review attribution before dispatch."}</p></GlowCard>
    <GlowCard className="v2-history"><CardTop icon={TrendingUp} label="YOUR RECENT TRUST RUNS" badge={`${history.length} SAVED`} /><div className="history-chart">{historyData.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={historyData}><defs><linearGradient id="trustGlow" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#6effc7" stopOpacity=".34" /><stop offset="1" stopColor="#6effc7" stopOpacity="0" /></linearGradient></defs><CartesianGrid stroke="#ffffff0b" vertical={false} /><XAxis dataKey="run" hide /><YAxis domain={[0, 100]} hide /><Tooltip contentStyle={{ background: "#090e1a", border: "1px solid #2ce6ad55", borderRadius: 10 }} /><Area type="monotone" dataKey="trust" stroke="#6effc7" strokeWidth={2.5} fill="url(#trustGlow)" /><Line type="monotone" dataKey="drift" stroke="#ff4fd8" strokeDasharray="4 4" dot={false} /></AreaChart></ResponsiveContainer> : <EmptyState title="No saved runs yet" copy="Your first authenticated inference will appear here." />}</div></GlowCard>
    <GlowCard className="v2-brief"><CardTop icon={BrainCircuit} label="OPERATOR ACTION" badge="GENERATED FROM METRICS" /><blockquote>{prediction?.recommendation || "Waiting for an authenticated model response."}</blockquote><div className="brief-alerts">{prediction?.alerts.map((alert) => <div key={alert.title} className={alert.severity}><span>{alert.severity === "success" ? <Check /> : <AlertTriangle />}</span><div><b>{alert.title}</b><p>{alert.detail}</p></div></div>)}</div></GlowCard>
  </section></>;
}

function LiveStudio({ prediction, inputs, loading, setInput, setInputs }: { prediction: Prediction | null; inputs: Inputs; loading: boolean; setInput: <K extends keyof Inputs>(key: K, value: Inputs[K]) => void; setInputs: (value: Inputs) => void }) {
  return <section className="studio-grid"><GlowCard className="studio-controls"><CardTop icon={SlidersHorizontal} label="LIVE MODEL INPUTS" badge={loading ? "RECOMPUTING" : "SYNCHRONIZED"} /><div className="scenario-presets"><button onClick={() => setInputs({ ...DEFAULTS, asset_type: inputs.asset_type })}>Nominal grid</button><button onClick={() => setInputs({ ...DEFAULTS, asset_type: inputs.asset_type, irradiance_wm2: 290, cloud_cover_pct: 82, wind_speed_ms: 5.8 })}>Cloud shock</button><button onClick={() => setInputs({ ...DEFAULTS, asset_type: inputs.asset_type, battery_soc_pct: 26, grid_demand_mw: 118 })}>Demand stress</button></div><div className="neon-controls"><Control icon={Zap} label="Plant capacity" value={inputs.capacity_mw} unit="MW" min={10} max={500} step={5} onChange={(value) => setInput("capacity_mw", value)} /><Control icon={Sun} label="Irradiance" value={inputs.irradiance_wm2} unit="W/m²" min={0} max={1200} step={10} onChange={(value) => setInput("irradiance_wm2", value)} /><Control icon={Wind} label="Wind speed" value={inputs.wind_speed_ms} unit="m/s" min={0} max={30} step={.1} onChange={(value) => setInput("wind_speed_ms", value)} /><Control icon={Thermometer} label="Temperature" value={inputs.temperature_c} unit="°C" min={-10} max={55} step={1} onChange={(value) => setInput("temperature_c", value)} /><Control icon={CloudSun} label="Cloud cover" value={inputs.cloud_cover_pct} unit="%" min={0} max={100} step={1} onChange={(value) => setInput("cloud_cover_pct", value)} /><Control icon={BatteryCharging} label="Battery state" value={inputs.battery_soc_pct} unit="%" min={0} max={100} step={1} onChange={(value) => setInput("battery_soc_pct", value)} /><Control icon={Gauge} label="Grid demand" value={inputs.grid_demand_mw} unit="MW" min={0} max={250} step={1} onChange={(value) => setInput("grid_demand_mw", value)} /><Control icon={Orbit} label="Forecast horizon" value={inputs.horizon_hours} unit="hours" min={6} max={48} step={6} onChange={(value) => setInput("horizon_hours", value)} /></div><div className="input-proof"><LockKeyhole /> Authenticated payload · no dataset exposed in browser</div></GlowCard><GlowCard className="studio-output"><CardTop icon={Activity} label="API RESPONSE VISUALIZER" badge={prediction?.id ? prediction.id.slice(0, 8) : "WAITING"} /><div className="output-kpis"><div><span>Expected</span><b>{num(prediction?.generation_now_mw)} MW</b></div><div><span>Peak</span><b>{num(prediction?.forecast_peak_mw)} MW</b></div><div><span>Trust</span><b>{num(prediction?.operator_trust_score)}</b></div><div><span>Drift</span><b>{num(prediction?.confidence_drift_index)}</b></div></div><div className="studio-chart">{prediction ? <ForecastChart prediction={prediction} demand={inputs.grid_demand_mw} /> : <LoadingGraph loading={loading} />}</div><div className="attribution-live"><h4>Response attribution</h4>{prediction?.feature_attributions.slice(0, 6).map((item) => <div key={item.feature}><span>{pretty(item.feature)}<b>{item.influence}%</b></span><i><em style={{ width: `${item.influence}%` }} /></i></div>)}</div></GlowCard></section>;
}

function ScenarioLab({ scenarios, loading, run }: { scenarios: { label: string; result: Prediction }[]; loading: boolean; run: () => void }) {
  return <section className="scenario-view"><div className="scenario-run"><div><Sparkles /><span><b>Three authenticated model calls</b><small>Same artifact. Different operating futures.</small></span></div><button onClick={run} disabled={loading}>{loading ? <><LoaderCircle className="spin" /> Running scenarios</> : <>Run comparison <ArrowUpRight /></>}</button></div>{scenarios.length ? <div className="scenario-grid">{scenarios.map((scenario, index) => <GlowCard key={scenario.label} className={index === 0 ? "baseline" : ""}><span className="scenario-number">0{index + 1}</span><h3>{scenario.label}</h3><small>RUN ID · {scenario.result.id?.slice(0, 8)}</small><div className="scenario-score"><strong>{scenario.result.generation_now_mw.toFixed(1)}</strong><span>MW expected</span></div><MetricLine label="Operator trust" value={scenario.result.operator_trust_score} /><MetricLine label="Confidence drift" value={scenario.result.confidence_drift_index} /><MetricLine label="Demand coverage" value={scenario.result.demand_coverage} /><p>{scenario.result.recommendation}</p></GlowCard>)}</div> : <EmptyState title="Scenario engine ready" copy="Run the comparison to generate three fresh, traceable API responses." action={<button onClick={run}>Run first comparison</button>} />}</section>;
}

function EventCenter({ history }: { history: HistoryItem[] }) { return <section className="events-view"><GlowCard><CardTop icon={Bell} label="ACCOUNT ACTIVITY STREAM" badge={`${history.length} USER-OWNED RUNS`} /><div className="event-table"><div className="event-head"><span>TIME</span><span>ASSET</span><span>OUTPUT</span><span>TRUST</span><span>DRIFT</span><span>EVENT</span></div>{history.map((item) => { const alert = item.result.alerts[0]; return <div className="event-row" key={item.id}><time>{new Date(item.created_at).toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</time><span>{item.inputs.asset_type}</span><b>{item.result.generation_now_mw.toFixed(1)} MW</b><span className={`trust-tag ${item.result.trust_level}`}>{item.result.operator_trust_score.toFixed(1)}</span><span>{item.result.confidence_drift_index.toFixed(1)} CDI</span><span className={`event-name ${alert?.severity}`}><i />{alert?.title || "Stable run"}</span></div>; })}</div>{!history.length && <EmptyState title="No account activity" copy="Authenticated model runs will be stored here for this user only." />}</GlowCard></section>; }

function ModelRegistry({ status, user, prediction }: { status: ModelStatus | null; user: User; prediction: Prediction | null }) { return <section className="registry-grid"><GlowCard className="registry-main"><CardTop icon={Cpu} label="ACTIVE MODEL ARTIFACT" badge={status?.status?.toUpperCase() || "CHECKING"} /><div className="artifact-orbit"><div><BrainCircuit /><span /></div></div><h2>{status?.model_version || "TG-RFM-2.1"}</h2><p>Pre-trained renewable reference inference for solar, wind and hybrid operating profiles.</p><div className="artifact-specs"><div><span>MODE</span><b>{status?.mode?.replaceAll("_", " ") || "pretrained reference inference"}</b></div><div><span>UPLOAD SURFACE</span><b>{status?.uploads_required ? "Required" : "Disabled"}</b></div><div><span>LAST RESPONSE</span><b>{prediction ? new Date(prediction.generated_at).toLocaleString() : "Not in this session"}</b></div></div></GlowCard><GlowCard><CardTop icon={Server} label="GATEWAY STATUS" badge="HEALTHY" /><StatusRow icon={Activity} label="Inference service" value="Online" /><StatusRow icon={Database} label="User history store" value="Connected" /><StatusRow icon={ShieldCheck} label="Authorization" value="Bearer protected" /><StatusRow icon={UserRound} label="Current operator" value={user.email} /></GlowCard><GlowCard><CardTop icon={LockKeyhole} label="ACCESS BOUNDARY" badge="ENFORCED" /><div className="access-lock"><LockKeyhole /><i /><i /><i /></div><p className="registry-copy">Predictions and reports are resolved server-side against the authenticated user ID. Client navigation cannot access another operator’s records.</p></GlowCard></section>; }

function TrustReports({ history }: { history: HistoryItem[] }) {
  const data = history.slice(0, 30).reverse().map((item) => ({ time: new Date(item.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), trust: item.result.operator_trust_score, drift: item.result.confidence_drift_index, coverage: item.result.interval_coverage }));
  const average = (key: "trust" | "drift" | "coverage") => data.length ? data.reduce((sum, item) => sum + item[key], 0) / data.length : 0;
  return <section className="reports-view"><div className="report-kpis"><ReportKpi label="AVERAGE TRUST" value={average("trust")} color="mint" /><ReportKpi label="AVERAGE DRIFT" value={average("drift")} color="pink" /><ReportKpi label="INTERVAL COVERAGE" value={average("coverage")} color="violet" /><ReportKpi label="SAVED RUNS" value={history.length} color="cyan" decimals={0} /></div><GlowCard className="report-chart"><CardTop icon={FileText} label="USER TRUST TIMELINE" badge="PERSISTED RECORDS" />{data.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{ top: 20, right: 12, left: -18 }}><defs><linearGradient id="reportMint" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#6effc7" stopOpacity=".28" /><stop offset="1" stopColor="#6effc7" stopOpacity="0" /></linearGradient></defs><CartesianGrid stroke="#ffffff0c" vertical={false} /><XAxis dataKey="time" tick={{ fill: "#68718b", fontSize: 9 }} axisLine={false} tickLine={false} /><YAxis domain={[0, 100]} tick={{ fill: "#68718b", fontSize: 9 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: "#080c17", border: "1px solid #28324c", borderRadius: 10 }} /><Area type="monotone" dataKey="trust" stroke="#6effc7" strokeWidth={3} fill="url(#reportMint)" /><Line type="monotone" dataKey="coverage" stroke="#7b6cff" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="drift" stroke="#ff4fd8" strokeWidth={2} dot={false} /></AreaChart></ResponsiveContainer> : <EmptyState title="No report data" copy="Run live inference to create user-owned trust records." />}</GlowCard></section>;
}

function GlowCard({ children, className = "" }: { children: React.ReactNode; className?: string }) { return <motion.article className={`glow-card ${className}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .4 }}>{children}<span className="corner-a" /><span className="corner-b" /></motion.article>; }
function CardTop({ icon: Icon, label, badge }: { icon: typeof Zap; label: string; badge?: string }) { return <div className="v2-card-top"><span><Icon /></span><b>{label}</b>{badge && <em>{badge}</em>}</div>; }
function MetricLine({ label, value }: { label: string; value?: number }) { return <div className="metric-line"><span>{label}<b>{value === undefined ? "—" : `${value.toFixed(1)}%`}</b></span><i><em style={{ width: `${Math.min(100, value || 0)}%` }} /></i></div>; }
function Control({ icon: Icon, label, value, unit, min, max, step, onChange }: { icon: typeof Zap; label: string; value: number; unit: string; min: number; max: number; step: number; onChange: (value: number) => void }) { const progress = ((value - min) / (max - min)) * 100; return <label className="neon-control"><span><Icon /><b>{label}</b><output>{value.toFixed(step < 1 ? 1 : 0)} <small>{unit}</small></output></span><input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} style={{ "--value": `${progress}%` } as React.CSSProperties} /></label>; }
function ForecastChart({ prediction, demand }: { prediction: Prediction; demand: number }) { return <ResponsiveContainer width="100%" height="100%"><AreaChart data={prediction.forecast} margin={{ top: 15, right: 10, left: -22, bottom: 4 }}><defs><linearGradient id="forecastNeon" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#2ce6ad" stopOpacity=".32" /><stop offset="1" stopColor="#2ce6ad" stopOpacity="0" /></linearGradient><linearGradient id="rangeNeon" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#7b6cff" stopOpacity=".22" /><stop offset="1" stopColor="#7b6cff" stopOpacity="0" /></linearGradient></defs><CartesianGrid stroke="#ffffff0c" strokeDasharray="3 6" vertical={false} /><XAxis dataKey="label" tick={{ fill: "#66708a", fontSize: 9 }} axisLine={false} tickLine={false} interval="preserveStartEnd" /><YAxis tick={{ fill: "#66708a", fontSize: 9 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: "#070b14ee", border: "1px solid #2ce6ad55", borderRadius: 10, boxShadow: "0 0 30px #2ce6ad22" }} labelStyle={{ color: "#8992aa" }} /><Area type="monotone" dataKey="upper_mw" name="Upper range" stroke="#7b6cff55" fill="url(#rangeNeon)" /><Area type="monotone" dataKey="value_mw" name="Expected MW" stroke="#2ce6ad" strokeWidth={3} fill="url(#forecastNeon)" dot={false} activeDot={{ r: 5, fill: "#2ce6ad", stroke: "#071019", strokeWidth: 3 }} /><Line type="monotone" dataKey={() => demand} name="Demand MW" stroke="#ff4fd8" strokeDasharray="6 6" strokeWidth={2} dot={false} /></AreaChart></ResponsiveContainer>; }
function LoadingGraph({ loading }: { loading: boolean }) { return <div className="loading-graph"><LoaderCircle className={loading ? "spin" : ""} /><span>{loading ? "Waiting for authenticated API response" : "No model response"}</span></div>; }
function StatusRow({ icon: Icon, label, value }: { icon: typeof Activity; label: string; value: string }) { return <div className="status-row"><span><Icon />{label}</span><b><i />{value}</b></div>; }
function ReportKpi({ label, value, color, decimals = 1 }: { label: string; value: number; color: string; decimals?: number }) { return <GlowCard className={`report-kpi ${color}`}><span>{label}</span><strong>{value.toFixed(decimals)}</strong><i /></GlowCard>; }
function EmptyState({ title, copy, action }: { title: string; copy: string; action?: React.ReactNode }) { return <div className="v2-empty"><Orbit /><h3>{title}</h3><p>{copy}</p>{action}</div>; }
function pretty(value: string) { return value.replace("_wm2", "").replace("_ms", "").replace("_pct", "").replaceAll("_", " "); }
function num(value?: number) { return value === undefined ? "—" : value.toFixed(1); }
function signed(value?: number) { if (value === undefined) return "—"; return `${value >= 0 ? "+" : ""}${value.toFixed(1)}`; }
