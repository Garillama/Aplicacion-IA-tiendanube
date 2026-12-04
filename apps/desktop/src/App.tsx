import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { loadDashboard, type ApiClient } from "./lib/api";
import { nativeLocalAgents, type LocalAgentClient, type LocalAgentKind, type LocalAgentSession, type LocalAgentStatus } from "./lib/local-agents";
import type { DashboardData, WorkspaceReview } from "./lib/types";
import { TiendanubeLogo } from "./TiendanubeLogo";
import {
  nativeTiendanubeCli,
  type TiendanubeCliAction,
  type TiendanubeCliClient,
  type TiendanubeCliSession,
  type TiendanubeCliStatus,
  type TiendanubeStore,
  type TiendanubeTheme,
  type WorkspaceFileEntry
} from "./lib/tiendanube-cli";

type ViewId = "overview" | "work" | "projects" | "connections" | "agents" | "reports" | "recovery";
type LoadState = "loading" | "ready" | "offline";

const cliErrorMessages: Record<string, string> = {
  workspace_unavailable: "La carpeta base no existe. Usa una ruta completa, por ejemplo /home/codefy/orca; no uses ~.",
  workspace_outside_projects_root: "La carpeta debe estar dentro de la raiz local de proyectos configurada.",
  projects_root_unavailable: "La raiz local de proyectos no existe o no se puede abrir.",
  tiendanube_cli_unavailable: "No se pudo ejecutar Tiendanube CLI desde la ruta configurada."
};
const workspaceStorageKey = "tiendanube.workspaceRoot";
const localAgentLabels: Record<LocalAgentKind, string> = { codex: "Codex", claude: "Claude Code", antigravity: "Antigravity" };
const localAgentPermissionKey = (kind: LocalAgentKind) => `localAgent.permission.${kind}`;

function readableCliError(error: unknown, fallback: string) {
  const code = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return cliErrorMessages[code] ?? (code.trim() || fallback);
}

const navItems: { id: ViewId; label: string; icon: IconName }[] = [
  { id: "overview", label: "Resumen", icon: "grid" },
  { id: "work", label: "Trabajo", icon: "spark" },
  { id: "projects", label: "Proyectos", icon: "folder" },
  { id: "connections", label: "Conexiones", icon: "link" },
  { id: "agents", label: "Agentes", icon: "agents" },
  { id: "reports", label: "Reportes", icon: "report" },
  { id: "recovery", label: "Recuperacion", icon: "restore" }
];

const initialData: DashboardData = {
  privacy: null, projects: [], connections: [], catalog: { agents: [], tools: [], connectors: [] },
  profiles: [], runs: [], workspaces: [], reports: [], imports: [], projectSelections: []
};

type IconName = "grid" | "spark" | "folder" | "link" | "agents" | "report" | "restore" | "menu" | "refresh" | "shield";

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    spark: <path d="m12 3 1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6L12 3Zm6 12 .7 2.3L21 18l-2.3.7L18 21l-.7-2.3L15 18l2.3-.7L18 15Z"/>,
    folder: <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Z"/>,
    link: <><path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1"/></>,
    agents: <><circle cx="9" cy="8" r="3"/><circle cx="17" cy="10" r="2.5"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M14 19a4 4 0 0 1 7 0"/></>,
    report: <><path d="M5 3h10l4 4v14H5V3Z"/><path d="M15 3v5h4M8 12h8M8 16h8"/></>,
    restore: <><path d="M4 8v-4m0 0h4M4 4l3 3a8 8 0 1 1-2 8"/><path d="M12 8v5l3 2"/></>,
    menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 8A7 7 0 0 1 18 6l2 6M18 16a7 7 0 0 1-12 2l-2-6"/></>,
    shield: <path d="M12 3 20 6v5c0 5-3.4 8.2-8 10-4.6-1.8-8-5-8-10V6l8-3Zm-3 9 2 2 4-5"/>
  };
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function StatusPill({ status }: { status: string }) {
  const normalized = status.toLowerCase().replaceAll("_", " ");
  const tone = /completed|connected|active|approved|pushed|ok/.test(normalized)
    ? "success" : /failed|rejected|error|disconnected/.test(normalized) ? "danger" : "pending";
  return <span className={`status status--${tone}`}>{normalized}</span>;
}

function ThemePublicationStatus({ productive }: { productive: boolean }) {
  return <span
    className={productive ? "theme-publication theme-publication--live" : "theme-publication theme-publication--draft"}
    aria-label={productive ? "Plantilla publicada" : "Plantilla no publicada"}
    title={productive ? "Plantilla publicada en la tienda" : "Plantilla no publicada"}
  >{productive ? "LIVE" : "NO LIVE"}</span>;
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><span className="empty__mark">◇</span><p>{children}</p></div>;
}

function formatDate(value?: string | null) {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Sin fecha" : new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function App({ api, cli = nativeTiendanubeCli, localAgents = nativeLocalAgents, standalone }: { api: ApiClient; cli?: TiendanubeCliClient; localAgents?: LocalAgentClient; standalone?: boolean }) {
  const standaloneView = standalone ?? (new URLSearchParams(window.location.search).get("view") === "tiendanube");
  const [view, setView] = useState<ViewId>("overview");
  const [data, setData] = useState<DashboardData>(initialData);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [errors, setErrors] = useState<string[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [notice, setNotice] = useState("");
  const mainRef = useRef<HTMLElement>(null);

  const refresh = useCallback(async () => {
    setLoadState("loading");
    setNotice("");
    try {
      const result = await loadDashboard(api);
      setData(result.data);
      setErrors(result.errors);
      setLoadState(result.offline ? "offline" : "ready");
      setProjectId((current) => current || result.data.projects[0]?.id || "");
    } catch (error) {
      setErrors([error instanceof Error ? error.message : "backend_unavailable"]);
      setLoadState("offline");
    }
  }, [api]);

  useEffect(() => { void refresh(); }, [refresh]);

  const navigate = (next: ViewId) => {
    setView(next);
    setMenuOpen(false);
    requestAnimationFrame(() => mainRef.current?.focus());
  };

  const selectedProject = data.projects.find((project) => project.id === projectId);
  const activeRuns = data.runs.filter((run) => ["queued", "running", "waiting_approval"].includes(run.status));
  const pendingApprovals = data.workspaces.filter((workspace) => workspace.status === "review").length
    + data.runs.filter((run) => run.status === "waiting_approval").length;

  if (standaloneView) return <div className="terminal-window-shell">
    <main id="main" ref={mainRef} tabIndex={-1}>
      {loadState === "offline" ? <Offline onRetry={() => void refresh()} /> : <ProjectsView api={api} data={data} projectId={projectId} onSelect={setProjectId} cli={cli} standalone />}
    </main>
  </div>;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">Saltar al contenido</a>
      <aside className={`sidebar ${menuOpen ? "sidebar--open" : ""}`} aria-label="Navegacion principal">
        <div className="brand"><span className="brand__glyph" aria-hidden="true">I</span><div><strong>Ipanema IA</strong><span>Estudio local</span></div></div>
        <nav className="nav-list">
          {navItems.map((item) => (
            <button key={item.id} className={view === item.id ? "nav-item nav-item--active" : "nav-item"} aria-current={view === item.id ? "page" : undefined} onClick={() => navigate(item.id)}>
              <Icon name={item.icon} /><span>{item.label}</span>
              {item.id === "work" && activeRuns.length > 0 && <span className="nav-count" aria-label={`${activeRuns.length} ejecuciones activas`}>{activeRuns.length}</span>}
            </button>
          ))}
        </nav>
        <div className="privacy-card"><Icon name="shield" /><div><strong>Solo en este equipo</strong><span>Sin API publica ni secretos sincronizados</span></div></div>
      </aside>

      {menuOpen && <button className="backdrop" aria-label="Cerrar menu" onClick={() => setMenuOpen(false)} />}

      <div className="app-main">
        <header className="topbar">
          <button className="icon-button menu-button" aria-label="Abrir menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Icon name="menu" /></button>
          <div className="context-select">
            <label htmlFor="project-context">Contexto del proyecto</label>
            <select id="project-context" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              <option value="">Sin proyecto seleccionado</option>
              {data.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </div>
          <div className="topbar__actions">
            <span className={`connection-dot connection-dot--${loadState}`} aria-hidden="true" />
            <span className="connection-label">{loadState === "ready" ? "Backend local" : loadState === "loading" ? "Actualizando" : "Sin conexion"}</span>
            <button className="icon-button" aria-label="Actualizar datos" onClick={() => void refresh()} disabled={loadState === "loading"}><Icon name="refresh" /></button>
          </div>
        </header>

        <main id="main" ref={mainRef} tabIndex={-1}>
          <div className="live-region" aria-live="polite" aria-atomic="true">{notice || (loadState === "loading" ? "Actualizando datos" : "")}</div>
          {loadState === "offline" ? <Offline onRetry={() => void refresh()} /> : (
            <>
              {errors.length > 0 && <div className="notice notice--warning" role="status">Algunos modulos no respondieron. Los datos disponibles siguen visibles.</div>}
              {view === "overview" && <Overview data={data} activeRuns={activeRuns.length} pendingApprovals={pendingApprovals} selectedProject={selectedProject?.name} onNavigate={navigate} />}
              {view === "work" && <WorkView api={api} data={data} projectId={projectId} onCreated={(message) => { setNotice(message); void refresh(); }} />}
              {view === "projects" && <ProjectsView api={api} data={data} projectId={projectId} onSelect={setProjectId} cli={cli} />}
              {view === "connections" && <ConnectionsView api={api} data={data} localAgents={localAgents} onChanged={() => void refresh()} />}
              {view === "agents" && <AgentsView data={data} onConfigure={() => navigate("connections")} />}
              {view === "reports" && <ReportsView data={data} />}
              {view === "recovery" && <RecoveryView data={data} />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function PageHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <header className="page-heading"><span>{eyebrow}</span><h1>{title}</h1><p>{description}</p></header>;
}

function Offline({ onRetry }: { onRetry: () => void }) {
  return <section className="offline" aria-labelledby="offline-title"><span className="offline__glyph">⌁</span><h1 id="offline-title">El backend local no esta disponible</h1><p>Inicia los servicios con <code>pnpm dev:up</code> desde la carpeta de la aplicacion. La interfaz no intentara conectarse a otro equipo.</p><button className="button button--primary" onClick={onRetry}>Volver a intentar</button></section>;
}

function Overview({ data, activeRuns, pendingApprovals, selectedProject, onNavigate }: { data: DashboardData; activeRuns: number; pendingApprovals: number; selectedProject?: string; onNavigate: (view: ViewId) => void }) {
  const connected = data.connections.filter((item) => item.status === "connected").length;
  return <>
    <PageHeading eyebrow="Centro de control" title="Todo listo para trabajar" description={selectedProject ? `Contexto activo: ${selectedProject}` : "Selecciona un proyecto para dar contexto a tus agentes."} />
    <section className="metric-grid" aria-label="Estado general">
      <Metric label="Proyectos" value={data.projects.length} detail="registrados en este equipo" />
      <Metric label="Conexiones" value={`${connected}/${data.connections.length}`} detail="listas para consultar" />
      <Metric label="Ejecuciones" value={activeRuns} detail="activas ahora" />
      <Metric label="Aprobaciones" value={pendingApprovals} detail="requieren revision humana" accent={pendingApprovals > 0} />
    </section>
    <div className="dashboard-grid">
      <section className="panel panel--hero"><div><span className="panel__eyebrow">Nuevo trabajo</span><h2>¿Que quieres mejorar hoy?</h2><p>Describe el objetivo y el agente conservara el contexto del proyecto, la tienda y sus permisos.</p><button className="button button--primary" onClick={() => onNavigate("work")}><Icon name="spark" />Crear una tarea</button></div><div className="orb" aria-hidden="true"><span /></div></section>
      <section className="panel"><div className="panel__header"><div><span className="panel__eyebrow">Actividad</span><h2>Ejecuciones recientes</h2></div><button className="text-button" onClick={() => onNavigate("work")}>Ver todas</button></div>
        {data.runs.length ? <ul className="activity-list">{data.runs.slice(0, 4).map((run) => <li key={run.id}><span className="activity-icon"><Icon name="spark" /></span><div><strong>{run.objective}</strong><span>{formatDate(run.created_at)}</span></div><StatusPill status={run.status} /></li>)}</ul> : <Empty>Aun no hay ejecuciones de agentes.</Empty>}
      </section>
      <section className="panel"><div className="panel__header"><div><span className="panel__eyebrow">Ecosistema</span><h2>Servicios conectados</h2></div><button className="text-button" onClick={() => onNavigate("connections")}>Administrar</button></div>
        {data.connections.length ? <div className="service-grid">{data.connections.slice(0, 4).map((item) => <div className="service" key={item.id}><span className="service__logo">{item.label.slice(0, 1).toUpperCase()}</span><div><strong>{item.label}</strong><span>{item.provider}</span></div><StatusPill status={item.status} /></div>)}</div> : <Empty>Conecta Tiendanube, Search Console, Figma o tu proveedor de IA.</Empty>}
      </section>
      <section className="panel local-model-summary"><div className="panel__header"><div><span className="panel__eyebrow">Agentes</span><h2>Modelos locales</h2></div><StatusPill status={data.profiles.some((profile) => profile.enabled) ? "activo" : "sin configurar"} /></div><p>{data.profiles.filter((profile) => profile.enabled).length} perfil(es) activo(s) en este dispositivo.</p><button className="button button--small" onClick={() => onNavigate("connections")}>Conectar modelo de IA</button></section>
    </div>
  </>;
}

function Metric({ label, value, detail, accent = false }: { label: string; value: string | number; detail: string; accent?: boolean }) {
  return <article className={accent ? "metric metric--accent" : "metric"}><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function WorkView({ api, data, projectId, onCreated }: { api: ApiClient; data: DashboardData; projectId: string; onCreated: (message: string) => void }) {
  const [objective, setObjective] = useState("");
  const [agentId, setAgentId] = useState("orchestrator");
  const [mode, setMode] = useState("proposal");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [decision, setDecision] = useState<{ id: string; action: "approve" | "reject" } | null>(null);
  const [review, setReview] = useState<WorkspaceReview | null>(null);
  const [reviewState, setReviewState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const dialogRef = useRef<HTMLDivElement>(null);
  const projectName = data.projects.find((project) => project.id === projectId)?.name;
  const profile = data.profiles.find((item) => item.enabled);

  useEffect(() => { if (decision) dialogRef.current?.focus(); }, [decision]);

  const openDecision = async (id: string, action: "approve" | "reject") => {
    setError(""); setReview(null);
    setDecision({ id, action });
    if (action === "reject") { setReviewState("idle"); return; }
    setReviewState("loading");
    try {
      setReview(await api.request<WorkspaceReview>("GET", `/v1/workspaces/${id}/review`));
      setReviewState("ready");
    } catch (caught) {
      setReviewState("error");
      setError(caught instanceof Error ? caught.message : "No se pudo cargar el diff");
    }
  };

  const closeDecision = () => { setDecision(null); setReview(null); setReviewState("idle"); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!objective.trim() || !projectId || !profile) return;
    setSubmitting(true); setError("");
    try {
      const text = objective.trim();
      await api.request("POST", "/v1/orchestration-runs", {
        idempotencyKey: crypto.randomUUID(),
        objective: text,
        requireIndependentReview: false,
        maxInputTokens: 200_000,
        maxOutputTokens: 50_000,
        steps: [{
          key: "main",
          agentId,
          providerProfileId: profile.id,
          dependsOn: [],
          prompt: `Proyecto: ${projectId}\nModo: ${mode}\n\n${text}`,
          tools: [],
          requiresApproval: false,
          maxAttempts: 2,
          timeoutMs: 600_000
        }]
      });
      setObjective("");
      onCreated("Ejecucion enviada con limite de 10 minutos por paso.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo crear la ejecucion");
    } finally { setSubmitting(false); }
  };

  const applyDecision = async () => {
    if (!decision) return;
    if (decision.action === "approve" && (!review || review.stale)) return;
    setSubmitting(true); setError("");
    try {
      const body = decision.action === "approve" ? { reviewHash: review!.reviewHash } : {};
      await api.request("POST", `/v1/workspaces/${decision.id}/${decision.action}`, body);
      const action = decision.action;
      closeDecision();
      onCreated(action === "approve" ? "Diff aprobado con su hash actual." : "Workspace rechazado; no se autorizo el cambio.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo registrar la decision");
    } finally { setSubmitting(false); }
  };

  const canConfirm = !submitting && (decision?.action === "reject" || (reviewState === "ready" && !!review && !review.stale));

  return <>
    <PageHeading eyebrow="Workspace" title="Trabajo con agentes" description="Cada tarea conserva su alcance, permisos y evidencia revisable." />
    <div className="work-grid">
      <form className="composer panel" onSubmit={(event) => void submit(event)}>
        <div className="composer__context"><span className="service__logo"><Icon name="spark" /></span><div><strong>{projectName || "Falta seleccionar proyecto"}</strong><span>{projectName ? "Contexto local activo" : "Usa el selector superior antes de continuar"}</span></div></div>
        <label htmlFor="objective">Objetivo</label>
        <textarea id="objective" value={objective} onChange={(event) => setObjective(event.target.value)} placeholder="Ej. revisa las paginas sin indexar y prepara un reporte con las que vale la pena corregir…" rows={6} maxLength={10_000} />
        <div className="form-row"><label>Agente<select value={agentId} onChange={(event) => setAgentId(event.target.value)}>{data.catalog.agents.map((agent) => <option value={agent.id} key={agent.id}>{agent.name}</option>)}</select></label><label>Modo<select value={mode} onChange={(event) => setMode(event.target.value)}><option value="proposal">Solo propuesta</option><option value="local-execution">Ejecucion local</option></select></label></div>
        {!profile && <p className="form-error" role="status">Activa un perfil de proveedor de IA para poder enviar ejecuciones.</p>}
        <div className="composer__footer"><span>Timeout: 10 minutos · Escrituras requieren aprobacion</span><button className="button button--primary" disabled={submitting || !objective.trim() || !projectId || !profile}>{submitting ? "Enviando…" : "Enviar tarea"}</button></div>
        {error && !decision && <p className="form-error" role="alert">{error}</p>}
      </form>
      <section className="panel"><div className="panel__header"><div><span className="panel__eyebrow">Cola y eventos</span><h2>Ejecuciones</h2></div></div>{data.runs.length ? <ul className="run-list">{data.runs.map((run) => <li key={run.id}><div><strong>{run.objective}</strong><span>{formatDate(run.created_at)} · {run.used_input_tokens + run.used_output_tokens} tokens</span></div><StatusPill status={run.status} /></li>)}</ul> : <Empty>No hay ejecuciones orquestadas.</Empty>}</section>
      <section className="panel approvals"><div className="panel__header"><div><span className="panel__eyebrow">Revision humana</span><h2>Diff y aprobaciones</h2></div></div>{data.workspaces.length ? <ul className="run-list">{data.workspaces.map((workspace) => <li key={workspace.id}><div><strong>{workspace.branchName}</strong><span>{workspace.reviewHash ? `Diff ${workspace.reviewHash.slice(0, 10)}` : "Diff aun no preparado"}</span></div>{workspace.status === "review" && workspace.reviewHash ? <span className="decision-actions"><button className="text-button" onClick={() => void openDecision(workspace.id, "reject")}>Rechazar</button><button className="button button--small" onClick={() => void openDecision(workspace.id, "approve")}>Revisar aprobacion</button></span> : <StatusPill status={workspace.status} />}</li>)}</ul> : <Empty>No hay workspaces con cambios para revisar.</Empty>}
        {decision && <div ref={dialogRef} tabIndex={-1} className="decision-confirm" role="alertdialog" aria-modal="true" aria-labelledby="decision-title" aria-describedby="decision-description" onKeyDown={(event) => { if (event.key === "Escape") closeDecision(); }}>
          <strong id="decision-title">Confirmar {decision.action === "approve" ? "aprobacion" : "rechazo"}</strong>
          <p id="decision-description">{decision.action === "approve" ? "Revisa los archivos y el diff. Se verificara otra vez el hash antes de aprobarlo. Esto no hace commit ni push." : "El workspace quedara rechazado y no podra avanzar a commit."}</p>
          {decision.action === "approve" && reviewState === "loading" && <p role="status">Cargando diff real del workspace…</p>}
          {decision.action === "approve" && review && <section className="review-evidence" aria-label="Evidencia del diff">
            <p><strong>{review.files.length} archivo(s)</strong> · hash <code>{review.reviewHash.slice(0, 12)}</code></p>
            <ul aria-label="Archivos modificados">{review.files.map((file) => <li key={file}><code>{file}</code></li>)}</ul>
            {review.filesTruncated && <p role="status">Lista de archivos recortada.</p>}
            {review.redacted && <p role="status">Se ocultaron valores con aspecto de secreto en esta vista; el hash cubre el diff completo.</p>}
            {review.diffTruncated && <p role="status">Diff recortado para mostrarlo; el hash cubre el diff completo.</p>}
            {review.stale && <p className="form-error" role="alert">El diff cambio despues de enviarse a revision. Vuelve a enviarlo a revision antes de aprobar.</p>}
            <pre className="diff-view" tabIndex={0} aria-label="Diff del workspace">{review.visualDiff}</pre>
          </section>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div><button className="text-button" onClick={closeDecision}>Cancelar</button><button className="button button--small" onClick={() => void applyDecision()} disabled={!canConfirm}>Confirmar</button></div>
        </div>}
      </section>
    </div>
  </>;
}

function ProjectsView({ api, data, projectId, onSelect, cli, standalone = false }: { api: ApiClient; data: DashboardData; projectId: string; onSelect: (id: string) => void; cli: TiendanubeCliClient; standalone?: boolean }) {
  const selectedProject = data.projects.find((project) => project.id === projectId);
  const [platform] = useState<"tiendanube" | null>(standalone ? "tiendanube" : null);
  const [workspaceMode, setWorkspaceMode] = useState<"agents" | "cli">("agents");
  const [basePath, setBasePath] = useState(selectedProject?.localPath ?? "");
  const [workspaceEditing, setWorkspaceEditing] = useState(false);
  const [workspacePath, setWorkspacePath] = useState("");
  const [cliStatus, setCliStatus] = useState<TiendanubeCliStatus | null>(null);
  const [stores, setStores] = useState<TiendanubeStore[]>([]);
  const [storesLoading, setStoresLoading] = useState(false);
  const [selectedAlias, setSelectedAlias] = useState("");
  const [themes, setThemes] = useState<TiendanubeTheme[]>([]);
  const [themesLoading, setThemesLoading] = useState(false);
  const [selectedThemeId, setSelectedThemeId] = useState("");
  const [session, setSession] = useState<TiendanubeCliSession | null>(null);
  const [completed, setCompleted] = useState<Partial<Record<TiendanubeCliAction, boolean>>>({});
  const [pendingAction, setPendingAction] = useState<TiendanubeCliAction | null>(null);
  const [cliError, setCliError] = useState("");

  useEffect(() => {
    let active = true;
    const saved = window.localStorage.getItem(workspaceStorageKey)?.trim();
    if (saved) {
      setBasePath(saved);
      return () => { active = false; };
    }
    if (selectedProject?.localPath) {
      setBasePath(selectedProject.localPath);
      window.localStorage.setItem(workspaceStorageKey, selectedProject.localPath);
      return () => { active = false; };
    }
    void cli.workspaceRoot().then((path) => {
      if (!active) return;
      setBasePath(path);
      window.localStorage.setItem(workspaceStorageKey, path);
    }).catch((error) => {
      if (active) setCliError(readableCliError(error, "No se pudo preparar la carpeta de trabajo"));
    });
    return () => { active = false; };
  }, [cli, selectedProject?.localPath]);

  const saveWorkspace = () => {
    const path = basePath.trim();
    if (!path) {
      setCliError("Escribe una ruta completa para el workspace.");
      return;
    }
    setBasePath(path);
    window.localStorage.setItem(workspaceStorageKey, path);
    setWorkspaceEditing(false);
    setCliError("");
  };

  const loadStores = useCallback(async (refresh = false) => {
    setStoresLoading(true);
    setCliError("");
    try {
      const next = await cli.stores(refresh);
      setStores(next);
      setSelectedAlias((current) => current || next.find((store) => store.isDefault)?.alias || next[0]?.alias || "");
    } catch (error) {
      setCliError(error instanceof Error ? error.message : "No se pudieron leer las tiendas autorizadas");
    } finally {
      setStoresLoading(false);
    }
  }, [cli]);

  useEffect(() => {
    if (platform !== "tiendanube") return;
    let active = true;
    setCliStatus(null);
    void cli.status().then((status) => {
      if (!active) return;
      setCliStatus(status);
      if (status.multiStore) void loadStores();
    }).catch(() => {
      if (active) setCliStatus({ installed: false, version: null, multiStore: false });
    });
    return () => { active = false; };
  }, [cli, loadStores, platform]);

  useEffect(() => {
    if (!selectedAlias || !cliStatus?.multiStore) {
      setThemes([]);
      return;
    }
    let active = true;
    setThemesLoading(true);
    setCliError("");
    void cli.themes(selectedAlias).then((next) => {
      if (!active) return;
      setThemes(next);
      setSelectedThemeId((current) => next.some((theme) => theme.id === current)
        ? current
        : next.find((theme) => theme.productive)?.id || next[0]?.id || "");
    }).catch((error) => {
      if (active) setCliError(error instanceof Error ? error.message : "No se pudieron leer las plantillas");
    }).finally(() => {
      if (active) setThemesLoading(false);
    });
    return () => { active = false; };
  }, [cli, cliStatus?.multiStore, selectedAlias]);

  useEffect(() => {
    if (!basePath.trim() || !selectedAlias || !selectedThemeId) return;
    let active = true;
    void cli.prepareWorkspace({ basePath: basePath.trim(), alias: selectedAlias, themeId: selectedThemeId }).then((prepared) => {
      if (active) setWorkspacePath(prepared.path);
    }).catch((error) => {
      if (active) setCliError(readableCliError(error, "No se pudo preparar el workspace de la plantilla"));
    });
    return () => { active = false; };
  }, [basePath, cli, selectedAlias, selectedThemeId]);

  useEffect(() => {
    if (!session?.running) return;
    const timer = window.setInterval(() => {
      void cli.poll(session.sessionId).then((next) => {
        setSession(next);
        if (!next.running && next.exitCode === 0 && next.action !== "watch") {
          setCompleted((current) => ({ ...current, [next.action]: true }));
          if (next.action === "login") void loadStores(true);
        }
      }).catch((error) => {
        setCliError(error instanceof Error ? error.message : "No se pudo leer la terminal");
      });
    }, 700);
    return () => window.clearInterval(timer);
  }, [cli, loadStores, session?.running, session?.sessionId]);

  const execute = async (action: TiendanubeCliAction) => {
    setPendingAction(null);
    setCliError("");
    const commandPath = action === "login" ? basePath.trim() : workspacePath.trim();
    if (!commandPath) {
      setCliError(action === "login" ? "Selecciona un proyecto local antes de conectar la tienda." : "Descarga primero una plantilla para preparar su carpeta local.");
      return;
    }
    try {
      const next = await cli.start({
        action,
        workspacePath: commandPath,
        themeId: action === "login" ? undefined : selectedThemeId,
        alias: action === "login" ? undefined : selectedAlias || undefined
      });
      setSession(next);
    } catch (error) {
      setCliError(readableCliError(error, "No se pudo iniciar Tiendanube CLI"));
    }
  };

  const prepareAndPull = async () => {
    const selectedTheme = themes.find((theme) => theme.id === selectedThemeId);
    if (!selectedAlias || !selectedTheme || !basePath.trim()) {
      setCliError("Selecciona una tienda, una plantilla y un proyecto local.");
      return;
    }
    if (!selectedTheme.sectionable) {
      setCliError("Esta plantilla es clasica y necesita el flujo FTP, que permanece pendiente.");
      return;
    }
    setCliError("");
    try {
      const prepared = await cli.prepareWorkspace({ basePath: basePath.trim(), alias: selectedAlias, themeId: selectedTheme.id });
      setWorkspacePath(prepared.path);
      setSession(await cli.start({ action: "pull", workspacePath: prepared.path, themeId: selectedTheme.id, alias: selectedAlias }));
    } catch (error) {
      setCliError(error instanceof Error ? error.message : "No se pudo preparar y descargar la plantilla");
    }
  };

  const requestAction = (action: TiendanubeCliAction) => {
    if (action !== "login") {
      setPendingAction(action);
      return;
    }
    void execute(action);
  };

  const confirmPendingAction = () => {
    const action = pendingAction;
    if (!action) return;
    setPendingAction(null);
    if (action === "pull") {
      void prepareAndPull();
      return;
    }
    void execute(action);
  };

  const submitTerminalInput = async (event: FormEvent) => {
    event.preventDefault();
    if (!session) return;
    const form = event.currentTarget as HTMLFormElement;
    const value = String(new FormData(form).get("cliInput") ?? "").trim();
    if (!value) return;
    form.reset();
    try {
      await cli.input(session.sessionId, value);
    } catch (error) {
      setCliError(error instanceof Error ? error.message : "No se pudo enviar la respuesta al CLI");
    }
  };

  const stopWatch = async () => {
    if (!session) return;
    try {
      setSession(await cli.stop(session.sessionId));
    } catch (error) {
      setCliError(error instanceof Error ? error.message : "No se pudo detener watch");
    }
  };

  const selectedTheme = themes.find((theme) => theme.id === selectedThemeId);
  const cliAvailable = cliStatus?.installed ?? false;
  const terminalLines = (session?.lines.length
    ? session.lines.filter((line) => {
      const stars = line.match(/\*/g)?.length ?? 0;
      const nonMaskCharacters = line.replace(/[\s*_|\\/\-]/g, "");
      return !(stars >= 8 && nonMaskCharacters.length === 0);
    })
    : ["$ tiendanube auth list", `${stores.length} tienda(s) autorizada(s). Selecciona una para continuar.`]
  ).slice(-80);
  const sessionBusy = !!session?.running;
  const themeActionsDisabled = !cliStatus?.multiStore || sessionBusy || !selectedTheme || !selectedAlias || !!selectedTheme?.archived;

  if (platform === null) return <>
    <PageHeading eyebrow="Workspace CLI" title="Elige una plataforma" description="Abre el entorno de desarrollo de la plataforma donde vas a trabajar." />
    <section className="platform-launcher" aria-label="Plataforma del proyecto">
      <button className="platform-launcher__item platform-launcher__item--tiendanube" onClick={() => void cli.openWorkspace().catch((error) => setCliError(readableCliError(error, "No se pudo abrir la ventana de Tiendanube CLI")))}>
        <span><TiendanubeLogo variant="mark" /></span><div><strong>Tiendanube</strong><small>Comprobar CLI, tiendas y plantillas</small></div><b aria-hidden="true">Abrir →</b>
      </button>
      <button className="platform-launcher__item" disabled aria-disabled="true">
        <span>S</span><div><strong>Shopify</strong><small>Integracion deshabilitada por ahora</small></div><b aria-hidden="true">Proximamente</b>
      </button>
    </section>
    {cliError && <p className="form-error" role="alert">{cliError}</p>}
  </>;

  if (standalone && workspaceMode === "agents") return <TiendanubeAgentStudio
    api={api}
    data={data}
    cli={cli}
    stores={stores}
    themes={themes}
    selectedAlias={selectedAlias}
    selectedThemeId={selectedThemeId}
    workspacePath={workspacePath}
    basePath={basePath}
    cliVersion={cliStatus?.version}
    storesLoading={storesLoading}
    themesLoading={themesLoading}
    onSelectStore={(alias) => { setSelectedAlias(alias); setSelectedThemeId(""); setWorkspacePath(""); }}
    onSelectTheme={(themeId) => { setSelectedThemeId(themeId); setWorkspacePath(""); }}
    onOpenCli={() => setWorkspaceMode("cli")}
    onClose={() => void cli.closeWorkspace().catch((error) => setCliError(readableCliError(error, "No se pudo cerrar la ventana de Tiendanube CLI")))}
  />;

  return <>
    {!standalone && <PageHeading eyebrow="Workspace CLI" title="Tiendas y plantillas" description="Explora tus tiendas autorizadas, abre una plantilla y trabaja con el CLI oficial desde una sola terminal." />}

    {cliStatus?.installed && !cliStatus.multiStore && <div className="notice notice--warning" role="status">
      Detectamos Tiendanube CLI {cliStatus.version}. Para mostrar varias tiendas necesitas CLI 3 o posterior y Node 24.22.1 o posterior.
    </div>}

    <section className="cli-workbench" aria-labelledby="terminal-title">
      <header className="cli-workbench__header">
        <div className="terminal-lights" aria-hidden="true"><span /><span /><span /></div>
        <div><h2 id="terminal-title">TIENDANUBE CLI</h2><span>{sessionBusy ? `${session?.action} en ejecucion` : cliStatus?.multiStore ? `Detectado: ${cliStatus.version}` : "verificando CLI"}</span></div>
        <div className="cli-workbench__platforms" aria-label="Plataforma del proyecto">
          <button className="terminal-platform" onClick={() => setWorkspaceMode("agents")}>Agentes</button>
          <button className="terminal-platform terminal-platform--active" aria-pressed="true">CLI clasica</button>
          <button className="terminal-platform" onClick={() => void cli.closeWorkspace().catch((error) => setCliError(readableCliError(error, "No se pudo cerrar la ventana de Tiendanube CLI")))}>Volver</button>
        </div>
      </header>

      <div className="cli-workbench__brand">
        <strong aria-hidden="true">TIENDANUBE</strong>
        <div className="terminal-path" aria-label="Ruta actual"><span>~/stores</span><b>/</b><span>{selectedAlias || "selecciona-tienda"}</span><b>/</b><span>{selectedTheme?.title || "plantillas"}</span></div>
      </div>

      {cliStatus === null && <div className="terminal-update" role="status"><span aria-hidden="true" />Comprobando version del CLI y actualizando tiendas autorizadas…</div>}

      <div className="cli-workbench__toolbar">
        <label htmlFor="cli-base-path"><span>workspace</span><input id="cli-base-path" name="basePath" value={basePath} onChange={(event) => setBasePath(event.target.value)} readOnly={!workspaceEditing} aria-readonly={!workspaceEditing} placeholder="Preparando workspace…" autoComplete="off" /></label>
        <button className="terminal-command" onClick={() => workspaceEditing ? saveWorkspace() : setWorkspaceEditing(true)}><span>$</span> {workspaceEditing ? "guardar workspace" : "cambiar workspace"}</button>
        <button className="terminal-command" onClick={() => void cli.openPartnerPortal().catch(() => setCliError("No se pudo abrir el Portal Partner"))}><span>$</span> abrir portal partner</button>
        <button className="terminal-command terminal-command--primary" onClick={() => void execute("login")} disabled={!cliAvailable || sessionBusy || !basePath}><span>$</span> conectar tienda actual</button>
        <button className="terminal-command" onClick={() => void loadStores(true)} disabled={!cliStatus?.multiStore || storesLoading}><span>$</span> {storesLoading ? "actualizando…" : "actualizar tiendas"}</button>
      </div>

      <div className="terminal-explorer">
        <section className="terminal-pane terminal-pane--stores" aria-labelledby="stores-title">
          <header><div><span>01</span><h3 id="stores-title">Tiendas autorizadas</h3></div><b>{stores.length}</b></header>
          {storesLoading ? <p className="terminal-state" role="status">Leyendo credenciales locales…</p> : stores.length ? <ul className="terminal-list">
            {stores.map((store) => <li key={store.alias}><button className={selectedAlias === store.alias ? "terminal-row terminal-row--selected" : "terminal-row"} aria-pressed={selectedAlias === store.alias} onClick={() => { setSelectedAlias(store.alias); setSelectedThemeId(""); setWorkspacePath(""); }}><span className="terminal-row__prompt">{selectedAlias === store.alias ? "❯" : "·"}</span><span><strong>{store.alias}</strong><small>{store.host || store.storeUrl || `Tienda #${store.storeId ?? "sin ID"}`}</small></span><span className="terminal-tags">{store.isDefault && <em>default</em>}{store.hasApi && <em>api</em>}{store.hasFtp && <em>ftp</em>}</span></button></li>)}
          </ul> : <div className="terminal-empty"><code>$ tiendanube auth list</code><p>No hay tiendas autorizadas. Abre el Portal Partner y conecta la primera.</p></div>}
        </section>

        <section className="terminal-pane terminal-pane--themes" aria-labelledby="themes-title">
          <header><div><span>02</span><h3 id="themes-title">Plantillas</h3></div><b>{themes.length}</b></header>
          {themesLoading ? <p className="terminal-state" role="status">Consultando plantillas de {selectedAlias}…</p> : themes.length ? <ul className="terminal-list">
            {themes.map((theme) => <li key={theme.id}><button className={selectedThemeId === theme.id ? "terminal-row terminal-row--selected" : "terminal-row"} aria-pressed={selectedThemeId === theme.id} onClick={() => { setSelectedThemeId(theme.id); setWorkspacePath(""); }}><span className="terminal-row__prompt">{selectedThemeId === theme.id ? "❯" : "·"}</span><span><strong>{theme.title}</strong><small>#{theme.id} · {theme.baseTheme || theme.themeType || "tema"}{theme.version ? ` · v${theme.version}` : ""}</small></span><span className="terminal-tags"><ThemePublicationStatus productive={theme.productive} />{theme.sectionable ? <em>ipanema</em> : <em>clasica</em>}{theme.forked && <em>fork</em>}{theme.archived && <em>archivada</em>}</span></button></li>)}
          </ul> : <div className="terminal-empty"><code>$ tiendanube theme list {selectedAlias ? `--alias ${selectedAlias}` : ""}</code><p>{selectedAlias ? "Esta tienda no devolvio plantillas o necesita renovar su autorizacion." : "Selecciona una tienda para ver todas sus plantillas."}</p></div>}
        </section>

        <section className="terminal-pane terminal-pane--actions" aria-labelledby="theme-actions-title">
          <header><div><span>03</span><h3 id="theme-actions-title">Workspace</h3></div>{selectedTheme && <b>#{selectedTheme.id}</b>}</header>
          {selectedTheme ? <div className="theme-terminal-detail">
            <div><ThemePublicationStatus productive={selectedTheme.productive} /><div><strong>{selectedTheme.title}</strong><small>{selectedTheme.sectionable ? "Tema seccionable Ipanema" : "Tema clasico · FTP pendiente"}</small></div></div>
            <dl><div><dt>tienda</dt><dd>{selectedAlias}</dd></div><div><dt>ruta</dt><dd>{workspacePath || "se creara al descargar"}</dd></div></dl>
            <div className="terminal-actions">
              <button onClick={() => requestAction("pull")} disabled={themeActionsDisabled || !selectedTheme.sectionable}>{session?.running && session.action === "pull" ? "descargando…" : completed.pull ? "descargar de nuevo" : "Descargar plantilla"}<code>theme pull</code></button>
              <button onClick={() => requestAction("fork")} disabled={themeActionsDisabled || !workspacePath}>{completed.fork ? "preparar otro fork" : "Preparar fork"}<code>theme fork</code></button>
              <button onClick={() => requestAction("watch")} disabled={themeActionsDisabled || !workspacePath}>{session?.running && session.action === "watch" ? "watch activo" : "Iniciar watch"}<code>theme watch</code></button>
            </div>
            {session?.running && session.action === "watch" && <button className="terminal-stop" onClick={() => void stopWatch()}>Detener watch</button>}
          </div> : <div className="terminal-empty"><code>$ cd tienda/plantilla</code><p>Selecciona una plantilla para preparar su carpeta y ver sus comandos.</p></div>}

          {pendingAction && <div className="cli-confirm" role="alertdialog" aria-labelledby="cli-confirm-title">
            <strong id="cli-confirm-title">{pendingAction === "pull" ? "¿Descargar esta plantilla?" : pendingAction === "watch" ? "¿Iniciar sincronizacion automatica?" : "¿Hacer fork del tema?"}</strong>
            <p>{pendingAction === "pull" ? "Si la carpeta ya contiene archivos sincronizados, Tiendanube los reemplazara con la version remota; otros archivos se conservan." : pendingAction === "watch" ? "Cada archivo guardado puede enviarse a la tienda seleccionada." : "El fork modifica el estado remoto del tema y habilita su codigo completo."}</p>
            <div><button className="text-button" onClick={() => setPendingAction(null)}>Cancelar</button><button className="button button--small" onClick={confirmPendingAction}>Confirmar accion</button></div>
          </div>}
        </section>
      </div>

      <section className="terminal-session" aria-labelledby="terminal-session-title">
        <header><h3 id="terminal-session-title">Salida de sesion</h3><span>{sessionBusy ? "● proceso activo" : "○ listo"}</span></header>
        <div className="cli-terminal__output" role="log" aria-live="polite" aria-relevant="additions text">
          {terminalLines.map((line, index) => <div key={`${index}-${line}`}><span aria-hidden="true">›</span><pre>{line}</pre></div>)}
        </div>
        {session?.running && <form className="terminal-input" onSubmit={(event) => void submitTerminalInput(event)}>
          <label htmlFor="cli-input">{session.action === "login" ? "Token de autorizacion" : "Respuesta solicitada por el CLI"}</label>
          <div><input id="cli-input" name="cliInput" type={session.action === "login" ? "password" : "text"} autoComplete="off" maxLength={8_192} required placeholder={session.action === "login" ? "Pega el token mostrado por Tiendanube" : "Escribe la respuesta y presiona Enviar"} /><button className="button button--small">Enviar al CLI</button></div>
        </form>}
      </section>

      {cliError && <p className="terminal-error" role="alert">error: {cliError}</p>}
    </section>

    {!standalone && <section className="project-list-section">
      <div className="panel__header"><div><span className="panel__eyebrow">Contexto local</span><h2>Repositorios registrados</h2></div></div>
      <div className="project-context-list">{data.projects.map((project) => <button className={project.id === projectId ? "project-context-row project-context-row--selected" : "project-context-row"} key={project.id} onClick={() => onSelect(project.id)}><span><strong>{project.name}</strong><small>{project.localPath}</small></span><StatusPill status={project.id === projectId ? "contexto activo" : project.pushPolicy === "always" ? "push automatico" : "push manual"} /></button>)}{!data.projects.length && <p className="terminal-state">No hay repositorios registrados; puedes autorizar y descargar plantillas en la carpeta base indicada arriba.</p>}</div>
    </section>}
  </>;
}

function TiendanubeAgentStudio({ api, data, cli, stores, themes, selectedAlias, selectedThemeId, workspacePath, basePath, cliVersion, storesLoading, themesLoading, onSelectStore, onSelectTheme, onOpenCli, onClose }: {
  api: ApiClient;
  data: DashboardData;
  cli: TiendanubeCliClient;
  stores: TiendanubeStore[];
  themes: TiendanubeTheme[];
  selectedAlias: string;
  selectedThemeId: string;
  workspacePath: string;
  basePath: string;
  cliVersion: string | null | undefined;
  storesLoading: boolean;
  themesLoading: boolean;
  onSelectStore: (alias: string) => void;
  onSelectTheme: (themeId: string) => void;
  onOpenCli: () => void;
  onClose: () => void;
}) {
  const selectedTheme = themes.find((theme) => theme.id === selectedThemeId);
  const availableAgents = data.catalog.agents.length ? data.catalog.agents : [{ id: "orchestrator", name: "Orquestador", capabilities: [], tools: [] }];
  const [agentId, setAgentId] = useState(availableAgents[0]?.id ?? "orchestrator");
  const [objective, setObjective] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [lastInstruction, setLastInstruction] = useState("");
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [fileFilter, setFileFilter] = useState("");
  const agent = availableAgents.find((item) => item.id === agentId) ?? availableAgents[0];
  const profile = data.profiles.find((item) => item.enabled);

  useEffect(() => {
    if (!workspacePath) {
      setFiles([]);
      return;
    }
    let active = true;
    setFilesLoading(true);
    void cli.files(workspacePath).then((entries) => {
      if (active) setFiles(entries);
    }).catch(() => {
      if (active) setFiles([]);
    }).finally(() => {
      if (active) setFilesLoading(false);
    });
    return () => { active = false; };
  }, [cli, workspacePath]);

  const submitAgentTask = async (event: FormEvent) => {
    event.preventDefault();
    const instruction = objective.trim();
    if (!instruction || !selectedAlias || !selectedTheme || !profile || !agent) return;
    setSubmitting(true);
    setSubmitError("");
    try {
      const context = [
        "Plataforma: Tiendanube",
        `Tienda: ${selectedAlias}`,
        `Plantilla: ${selectedTheme.title} (#${selectedTheme.id})`,
        `Workspace local: ${workspacePath || basePath}`,
        "No publicar ni iniciar watch sin una aprobacion independiente del usuario."
      ].join("\n");
      await api.request("POST", "/v1/orchestration-runs", {
        idempotencyKey: crypto.randomUUID(),
        objective: instruction,
        requireIndependentReview: true,
        maxInputTokens: 200_000,
        maxOutputTokens: 50_000,
        steps: [{
          key: "theme-agent",
          agentId: agent.id,
          providerProfileId: profile.id,
          dependsOn: [],
          prompt: `${context}\n\nInstruccion:\n${instruction}`,
          tools: agent.tools,
          requiresApproval: false,
          maxAttempts: 2,
          timeoutMs: 600_000
        }]
      });
      setLastInstruction(instruction);
      setObjective("");
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "No se pudo iniciar la sesion del agente");
    } finally {
      setSubmitting(false);
    }
  };

  const visibleFiles = files.filter((entry) => entry.path.toLowerCase().includes(fileFilter.trim().toLowerCase()));
  const recentRuns = data.runs.slice(0, 5);

  return <div className="tn-studio">
    <header className="tn-studio__topbar">
      <div className="tn-studio__brand"><TiendanubeLogo /><em>CLI</em></div>
      <nav aria-label="Modo de trabajo"><button className="is-active" aria-current="page">Agentes</button><button onClick={onOpenCli}>CLI clasica</button></nav>
      <div className="tn-studio__top-actions"><button onClick={onClose}>Volver a la aplicacion</button></div>
    </header>

    <aside className="tn-studio__explorer" aria-label="Explorador Tiendanube">
      <header><span>Explorador</span><small>{stores.length.toString().padStart(2, "0")}</small></header>
      <section><h2>Tiendas</h2>{storesLoading ? <p>Cargando tiendas…</p> : <ul>{stores.map((store) => <li key={store.alias}><button className={selectedAlias === store.alias ? "is-selected" : ""} onClick={() => onSelectStore(store.alias)}><span className="studio-store-mark">{store.alias.slice(0, 1).toUpperCase()}</span><span><strong>{store.alias}</strong><small>{store.host || store.storeUrl || `#${store.storeId}`}</small></span></button></li>)}</ul>}</section>
      <section><h2>Plantillas</h2>{themesLoading ? <p>Cargando plantillas…</p> : <ul>{themes.map((theme) => <li key={theme.id}><button className={selectedThemeId === theme.id ? "is-selected" : ""} onClick={() => onSelectTheme(theme.id)}><span aria-hidden="true">⌁</span><strong>{theme.title}</strong><ThemePublicationStatus productive={theme.productive} /></button></li>)}</ul>}</section>
      <section className="tn-studio__sessions"><h2>Sesiones del tema</h2>{recentRuns.length ? <ul>{recentRuns.map((run) => <li key={run.id}><span>▢</span><span><strong>{run.objective}</strong><small>{run.status}</small></span></li>)}</ul> : <p>Aun no hay sesiones.</p>}</section>
      <footer><span>▣</span><div><small>Workspace</small><strong>{basePath || "Preparando…"}</strong></div></footer>
    </aside>

    <section className="tn-studio__main" aria-label="Sesion del agente">
      <div className="tn-studio__agent-tabs" role="tablist" aria-label="Agente activo">{availableAgents.slice(0, 4).map((item) => <button role="tab" aria-selected={agent?.id === item.id} className={agent?.id === item.id ? "is-active" : ""} onClick={() => setAgentId(item.id)} key={item.id}><span aria-hidden="true">◇</span>{item.name}</button>)}</div>
      <div className="tn-studio__context"><span>{selectedAlias || "sin tienda"}</span><b>/</b><span>{selectedTheme?.title || "sin plantilla"}</span>{selectedTheme && <ThemePublicationStatus productive={selectedTheme.productive} />}</div>
      <section className="tn-studio__conversation" aria-labelledby="agent-session-title">
        <header><span>Sesion de {agent?.name || "agente"}</span><h1 id="agent-session-title">{lastInstruction || "¿Que quieres mejorar en esta plantilla?"}</h1><p>{selectedTheme ? `${selectedTheme.title} · #${selectedTheme.id}` : "Selecciona una tienda y una plantilla para comenzar."}</p></header>
        {lastInstruction ? <div className="studio-thread"><article className="studio-message studio-message--user"><strong>Tu</strong><p>{lastInstruction}</p></article><article className="studio-message studio-message--agent"><strong>{agent?.name}</strong><p>La tarea fue enviada al orquestador con el contexto de esta tienda y plantilla. Los cambios quedaran sujetos a revision.</p></article></div> : <div className="studio-welcome"><span aria-hidden="true">◇</span><h2>Contexto listo para el agente</h2><p>La instruccion incluira tienda, Theme ID y workspace. Ningun cambio se publica automaticamente.</p></div>}
        <form className="studio-composer" onSubmit={(event) => void submitAgentTask(event)}>
          <label htmlFor="theme-agent-objective">Instruccion para {agent?.name || "el agente"}</label>
          <textarea id="theme-agent-objective" value={objective} onChange={(event) => setObjective(event.target.value)} rows={4} maxLength={10_000} placeholder="Ej. revisa el buscador del header en movil y prepara un cambio accesible…" />
          <footer><span>◇ {agent?.name || "Agente"} · sesion local · 10 min</span><button disabled={submitting || !objective.trim() || !selectedAlias || !selectedTheme || !profile}>{submitting ? "Enviando…" : "Enviar"}</button></footer>
          {!profile && <p className="studio-inline-error">Activa un perfil de proveedor de IA para enviar tareas.</p>}
          {submitError && <p className="studio-inline-error" role="alert">{submitError}</p>}
        </form>
      </section>
    </section>

    <aside className="tn-studio__inspector" aria-label="Inspector de archivos">
      <header><strong>Archivos</strong><span>{files.length}</span></header>
      <label><span className="live-region">Buscar archivos</span><input value={fileFilter} onChange={(event) => setFileFilter(event.target.value)} placeholder="Buscar archivos…" /></label>
      <div className="studio-files">{filesLoading ? <p>Cargando archivos…</p> : visibleFiles.length ? <ul>{visibleFiles.map((entry) => <li key={entry.path} className={entry.isDirectory ? "is-directory" : ""}><span aria-hidden="true">{entry.isDirectory ? "▹" : "⌘"}</span><span>{entry.path}</span></li>)}</ul> : <p>{workspacePath ? "La plantilla aun no tiene archivos descargados." : "Descarga una plantilla desde CLI clasica para inspeccionarla."}</p>}</div>
      <footer><small>Raiz del workspace</small><strong>{workspacePath || basePath || "Preparando…"}</strong></footer>
    </aside>

    <footer className="tn-studio__status"><span>● Listo</span><span>⌁ {selectedTheme?.title || "sin plantilla"}</span><span>#{selectedTheme?.id || "—"}</span><span>CLI {cliVersion || "—"}</span><span>Demo local · sin publicacion automatica</span></footer>
  </div>;
}

function ConnectionsView({ api, data, localAgents, onChanged }: { api: ApiClient; data: DashboardData; localAgents: LocalAgentClient; onChanged: () => void }) {
  const definitions = useMemo(() => new Map(data.catalog.connectors.map((item) => [item.id, item])), [data.catalog.connectors]);
  return <><PageHeading eyebrow="Credenciales por dispositivo" title="Conexiones" description="Cada cuenta se vuelve a conectar en un equipo nuevo; los secretos no se exportan." /><LocalModelsPanel api={api} data={data} localAgents={localAgents} onChanged={onChanged} /><section className="card-grid">{data.connections.map((connection) => { const definition = definitions.get(connection.provider); return <article className="entity-card" key={connection.id}><div className="entity-card__icon entity-card__icon--round">{connection.label.slice(0, 1).toUpperCase()}</div><div><h2>{connection.label}</h2><p>{definition?.name || connection.provider}</p><p>{connection.has_secrets ? "Credencial cifrada localmente" : "OAuth o reconexion pendiente"}</p></div><div className="entity-card__footer"><StatusPill status={connection.status} /><span>{definition?.auth || "local"}</span></div></article>; })}{!data.connections.length && <Empty>No hay servicios conectados. Los conectores disponibles apareceran aqui sin mostrar secretos.</Empty>}</section></>;
}

function LocalModelsPanel({ api, data, localAgents, onChanged }: { api: ApiClient; data: DashboardData; localAgents: LocalAgentClient; onChanged: () => void }) {
  const [provider, setProvider] = useState<"mock" | "openai">("mock");
  const [label, setLabel] = useState("");
  const [model, setModel] = useState("mock-local");
  const [apiKey, setApiKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [agentStatuses, setAgentStatuses] = useState<LocalAgentStatus[]>([]);
  const [agentsLoading, setAgentsLoading] = useState(true);
  const [agentPermissions, setAgentPermissions] = useState<Record<LocalAgentKind, boolean>>({
    codex: window.localStorage.getItem(localAgentPermissionKey("codex")) === "granted",
    claude: window.localStorage.getItem(localAgentPermissionKey("claude")) === "granted",
    antigravity: window.localStorage.getItem(localAgentPermissionKey("antigravity")) === "granted"
  });
  const [pendingAgent, setPendingAgent] = useState<LocalAgentKind | null>(null);
  const [agentSession, setAgentSession] = useState<LocalAgentSession | null>(null);

  const refreshAgentStatuses = useCallback(async () => {
    setAgentsLoading(true);
    try { setAgentStatuses(await localAgents.statuses()); }
    catch { setAgentStatuses([]); }
    finally { setAgentsLoading(false); }
  }, [localAgents]);

  useEffect(() => { void refreshAgentStatuses(); }, [refreshAgentStatuses]);

  useEffect(() => {
    if (!agentSession?.running) return;
    const timer = window.setInterval(() => {
      void localAgents.poll(agentSession.sessionId).then((next) => {
        setAgentSession(next);
        if (!next.running) void refreshAgentStatuses();
      }).catch(() => setError("No se pudo leer la terminal de autenticacion"));
    }, 600);
    return () => window.clearInterval(timer);
  }, [agentSession?.running, agentSession?.sessionId, localAgents, refreshAgentStatuses]);

  const confirmAgentPermission = async () => {
    if (!pendingAgent) return;
    const kind = pendingAgent;
    const status = agentStatuses.find((item) => item.kind === kind);
    window.localStorage.setItem(localAgentPermissionKey(kind), "granted");
    setAgentPermissions((current) => ({ ...current, [kind]: true }));
    setPendingAgent(null); setError("");
    if (status?.authenticated) {
      setMessage(`${localAgentLabels[kind]} autorizado para nuevas sesiones locales.`);
      return;
    }
    try {
      setAgentSession(await localAgents.start(kind));
      setMessage(`Autenticacion oficial de ${localAgentLabels[kind]} iniciada.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `No se pudo iniciar ${localAgentLabels[kind]}`);
    }
  };

  const revokeAgentPermission = (kind: LocalAgentKind) => {
    window.localStorage.removeItem(localAgentPermissionKey(kind));
    setAgentPermissions((current) => ({ ...current, [kind]: false }));
    setMessage(`Permiso local de ${localAgentLabels[kind]} revocado. Su sesion oficial no se cerro.`);
  };

  const submitAgentInput = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!agentSession) return;
    const form = event.currentTarget;
    const value = String(new FormData(form).get("agentAuthInput") ?? "").trim();
    if (!value) return;
    try { await localAgents.input(agentSession.sessionId, value); form.reset(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo responder al login"); }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true); setError(""); setMessage("");
    let createdConnectionId = "";
    try {
      if (provider === "openai") {
        const connection = await api.request<{ id: string }>("POST", "/v1/connections", {
          provider: "openai", label: label.trim(), config: {}, secrets: { apiKey }
        });
        createdConnectionId = connection.id;
      }
      await api.request("POST", "/v1/provider-profiles", {
        provider, label: label.trim(), model: model.trim(), connectionId: createdConnectionId || null,
        enabled: provider === "mock", config: provider === "mock" ? { prefix: label.trim() } : {}
      });
      setLabel(""); setApiKey("");
      setMessage(provider === "mock" ? "Simulador local conectado y activo." : "Perfil OpenAI guardado; permanece desactivado hasta habilitar su ejecutor.");
      onChanged();
    } catch (caught) {
      if (createdConnectionId) await api.request("DELETE", `/v1/connections/${createdConnectionId}`).catch(() => undefined);
      setError(caught instanceof Error ? caught.message : "No se pudo guardar el modelo local");
    } finally { setSubmitting(false); }
  };

  const toggle = async (id: string, enabled: boolean) => {
    setError(""); setMessage("");
    try {
      await api.request("PATCH", `/v1/provider-profiles/${id}`, { enabled });
      setMessage(enabled ? "Perfil activado." : "Perfil desactivado.");
      onChanged();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo actualizar el perfil");
    }
  };

  return <section className="panel local-models" aria-labelledby="local-models-title">
    <div className="panel__header"><div><span className="panel__eyebrow">Agentes de IA</span><h2 id="local-models-title">Modelos locales</h2></div><span>{data.profiles.length} configurado(s)</span></div>
    <p className="local-models__intro">Autoriza tus suscripciones locales mediante sus CLIs oficiales. La aplicacion no copia tokens: conserva solo tu permiso para iniciar nuevas sesiones en este dispositivo.</p>
    <section className="agent-access" aria-labelledby="agent-access-title">
      <div className="agent-access__heading"><div><span className="panel__eyebrow">Terminal local</span><h3 id="agent-access-title">Acceso de agentes</h3></div><button className="text-button" onClick={() => void refreshAgentStatuses()} disabled={agentsLoading}>{agentsLoading ? "Comprobando…" : "Comprobar CLIs"}</button></div>
      <div className="agent-access__grid">{(["codex", "claude", "antigravity"] as LocalAgentKind[]).map((kind) => {
        const status = agentStatuses.find((item) => item.kind === kind);
        const permitted = agentPermissions[kind];
        return <article className="agent-access-card" key={kind}>
          <header><span aria-hidden="true">{kind === "codex" ? "⌘" : kind === "claude" ? "✦" : "△"}</span><div><strong>{localAgentLabels[kind]}</strong><small>{status?.version || (agentsLoading ? "Comprobando…" : "CLI no detectado")}</small></div></header>
          <div className="agent-access-card__states"><StatusPill status={status?.authenticated ? "sesion iniciada" : status?.installed ? "requiere login" : "no instalado"} /><StatusPill status={permitted ? "permitido" : "sin permiso"} /></div>
          {status?.installed ? permitted ? <div className="agent-access-card__actions">{!status.authenticated && <button className="text-button" aria-label={`Iniciar sesion en ${localAgentLabels[kind]}`} onClick={() => setPendingAgent(kind)}>Iniciar sesion</button>}<button className="text-button" aria-label={`Revocar permiso de ${localAgentLabels[kind]}`} onClick={() => revokeAgentPermission(kind)}>Revocar permiso</button></div> : <button className="button button--small" aria-label={`Permitir y conectar ${localAgentLabels[kind]}`} onClick={() => setPendingAgent(kind)}>Permitir y conectar</button> : <button className="button button--small" aria-label={`${localAgentLabels[kind]} no instalado`} disabled>CLI no instalado</button>}
        </article>;
      })}</div>
    </section>
    {agentSession && <section className="agent-auth-terminal" aria-label={`Terminal de autenticacion de ${localAgentLabels[agentSession.kind]}`}>
      <header><strong>{localAgentLabels[agentSession.kind]} · login oficial</strong><span>{agentSession.running ? "en ejecucion" : agentSession.exitCode === 0 ? "completado" : "finalizado con error"}</span></header>
      <pre role="log" aria-live="polite">{agentSession.lines.length ? agentSession.lines.join("\n") : "Iniciando autenticacion…"}</pre>
      {agentSession.running ? <form onSubmit={(event) => void submitAgentInput(event)}><label htmlFor="agent-auth-input">Respuesta solicitada por el CLI</label><div><input id="agent-auth-input" name="agentAuthInput" autoComplete="off" maxLength={8_192} /><button className="button button--small">Enviar</button><button type="button" className="text-button" onClick={() => void localAgents.stop(agentSession.sessionId).then(setAgentSession)}>Cancelar login</button></div></form> : <button className="text-button" onClick={() => setAgentSession(null)}>Cerrar terminal</button>}
    </section>}
    <div className="local-models__layout">
      <form className="local-model-form" onSubmit={(event) => void save(event)}>
        <label htmlFor="local-provider">Proveedor<select id="local-provider" value={provider} onChange={(event) => { const value = event.target.value as "mock" | "openai"; setProvider(value); setModel(value === "mock" ? "mock-local" : ""); }}><option value="mock">Simulador local</option><option value="openai">OpenAI</option></select></label>
        <label htmlFor="local-model-label">Nombre del perfil<input id="local-model-label" value={label} onChange={(event) => setLabel(event.target.value)} maxLength={120} required placeholder="Ej. Revisor principal" /></label>
        <label htmlFor="local-model-id">Modelo<input id="local-model-id" value={model} onChange={(event) => setModel(event.target.value)} maxLength={120} required placeholder="Identificador exacto del modelo" /></label>
        {provider === "openai" && <label htmlFor="local-model-key">API key<input id="local-model-key" type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} required autoComplete="off" placeholder="Se cifra en este dispositivo" /></label>}
        <button className="button button--primary" disabled={submitting || !label.trim() || !model.trim() || (provider === "openai" && !apiKey)}>{submitting ? "Guardando…" : "Guardar modelo"}</button>
      </form>
      <div className="local-model-list">{data.profiles.length ? <ul className="run-list">{data.profiles.map((profile) => <li key={profile.id}><div><strong>{profile.label}</strong><span>{profile.provider} · {profile.model}</span></div>{profile.provider === "mock" ? <button className="text-button" onClick={() => void toggle(profile.id, !profile.enabled)}>{profile.enabled ? "Desactivar" : "Activar"}</button> : <StatusPill status="ejecutor pendiente" />}</li>)}</ul> : <Empty>No hay modelos configurados en este dispositivo.</Empty>}</div>
    </div>
    {message && <p className="form-success" role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {pendingAgent && <div className="agent-permission-dialog" role="alertdialog" aria-modal="true" aria-labelledby="agent-permission-title" aria-describedby="agent-permission-description">
      <strong id="agent-permission-title">¿Permitir que la aplicacion use {localAgentLabels[pendingAgent]}?</strong>
      <p id="agent-permission-description">Se ejecutara exclusivamente el CLI oficial instalado en este equipo. La cuenta y sus credenciales permanecen en el almacen nativo del proveedor. Este permiso no autoriza publicar tiendas ni aprobar comandos futuros del agente.</p>
      <div><button className="text-button" onClick={() => setPendingAgent(null)}>Cancelar</button><button className="button button--small" onClick={() => void confirmAgentPermission()}>Permitir uso local</button></div>
    </div>}
  </section>;
}

function AgentsView({ data, onConfigure }: { data: DashboardData; onConfigure: () => void }) {
  return <><PageHeading eyebrow="Orquestacion" title="Agentes, herramientas y permisos" description="Las capacidades dan contexto; los permisos del backend siguen controlando cada accion." /><section className="agent-grid">{data.catalog.agents.map((agent) => <article className="agent-card" key={agent.id}><div className="agent-card__head"><span><Icon name="agents" /></span><div><h2>{agent.name}</h2><p>{agent.id}</p></div></div><h3>Capacidades</h3><div className="tag-list">{agent.capabilities.map((capability) => <span key={capability}>{capability}</span>)}</div><h3>Herramientas</h3><ul>{agent.tools.map((tool) => { const permission = data.catalog.tools.find((item) => item.id === tool); return <li key={tool}><code>{tool}</code><small>{permission ? `${permission.risk} · ${permission.approval}` : "contexto"}</small></li>; })}</ul></article>)}</section><section className="panel profiles"><div className="panel__header"><div><span className="panel__eyebrow">Modelos locales</span><h2>Perfiles de proveedor</h2></div><button className="button button--small" onClick={onConfigure}>Conectar modelo</button></div>{data.profiles.length ? <ul className="run-list">{data.profiles.map((profile) => <li key={profile.id}><div><strong>{profile.label}</strong><span>{profile.provider} · {profile.model}</span></div><StatusPill status={profile.enabled ? "activo" : "deshabilitado"} /></li>)}</ul> : <Empty>No hay perfiles de IA configurados.</Empty>}</section></>;
}

function ReportsView({ data }: { data: DashboardData }) {
  return <><PageHeading eyebrow="Evidencia" title="Reportes y artefactos" description="Resultados trazables en JSON, Markdown y HTML, ligados a la fuente que los genero." /><section className="report-list">{data.reports.map((report) => <article className="report-row" key={report.id}><span className="report-row__icon"><Icon name="report" /></span><div><h2>{report.title}</h2><p>{report.summary}</p><span>{report.source_kind} · {formatDate(report.created_at)}</span></div><div><StatusPill status={report.status} /><span className="format-list">JSON · MD · HTML</span></div></article>)}{!data.reports.length && <Empty>Aun no hay reportes. Se crean desde una tarea, auditoria o comparacion real.</Empty>}</section></>;
}

function RecoveryView({ data }: { data: DashboardData }) {
  const pending = data.projectSelections.filter((item) => item.status === "pending");
  return <><PageHeading eyebrow="Portabilidad segura" title="Recuperacion" description="La configuracion portable excluye secretos y exige reconectar cuentas y rutas en este equipo." /><section className="metric-grid metric-grid--three"><Metric label="Importaciones" value={data.imports.length} detail="paquetes registrados" /><Metric label="Proyectos pendientes" value={pending.length} detail="rutas por seleccionar" accent={pending.length > 0} /><Metric label="Credenciales importadas" value="0" detail="por politica de privacidad" /></section><div className="two-column"><section className="panel"><div className="panel__header"><div><span className="panel__eyebrow">Historial</span><h2>Paquetes importados</h2></div></div>{data.imports.length ? <ul className="run-list">{data.imports.map((item) => <li key={item.id}><div><strong>Esquema v{item.schema_version}</strong><span>{formatDate(item.created_at)}</span></div><StatusPill status={item.status} /></li>)}</ul> : <Empty>No hay importaciones en este dispositivo.</Empty>}</section><section className="panel"><div className="panel__header"><div><span className="panel__eyebrow">Accion requerida</span><h2>Proyectos por reseleccionar</h2></div></div>{pending.length ? <ul className="run-list">{pending.map((item) => <li key={item.id}><div><strong>{item.name}</strong><span>{item.remote_origin || "Sin remoto de referencia"}</span></div><StatusPill status={item.status} /></li>)}</ul> : <Empty>No hay rutas pendientes por seleccionar.</Empty>}</section></div></>;
}
