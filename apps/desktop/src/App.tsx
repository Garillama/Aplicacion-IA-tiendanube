import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { loadDashboard, type ApiClient } from "./lib/api";
import type { DashboardData, WorkspaceReview } from "./lib/types";
import {
  nativeTiendanubeCli,
  type TiendanubeCliAction,
  type TiendanubeCliClient,
  type TiendanubeCliSession,
  type TiendanubeCliStatus,
  type TiendanubeStore,
  type TiendanubeTheme
} from "./lib/tiendanube-cli";

type ViewId = "overview" | "work" | "projects" | "connections" | "agents" | "reports" | "recovery";
type LoadState = "loading" | "ready" | "offline";

const cliErrorMessages: Record<string, string> = {
  workspace_unavailable: "La carpeta base no existe. Usa una ruta completa, por ejemplo /home/codefy/orca; no uses ~.",
  workspace_outside_projects_root: "La carpeta debe estar dentro de la raiz local de proyectos configurada.",
  projects_root_unavailable: "La raiz local de proyectos no existe o no se puede abrir.",
  tiendanube_cli_unavailable: "No se pudo ejecutar Tiendanube CLI desde la ruta configurada."
};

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

function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><span className="empty__mark">◇</span><p>{children}</p></div>;
}

function formatDate(value?: string | null) {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Sin fecha" : new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function App({ api, cli = nativeTiendanubeCli }: { api: ApiClient; cli?: TiendanubeCliClient }) {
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

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const status = await cli.status();
        if (!active || !status.multiStore) return;
        const stores = await cli.stores();
        const alias = stores.find((store) => store.isDefault)?.alias || stores[0]?.alias;
        if (active && alias) await cli.themes(alias);
      } catch {
        // ProjectsView presents actionable errors if the user opens it.
      }
    })();
    return () => { active = false; };
  }, [cli]);

  const navigate = (next: ViewId) => {
    setView(next);
    setMenuOpen(false);
    requestAnimationFrame(() => mainRef.current?.focus());
  };

  const selectedProject = data.projects.find((project) => project.id === projectId);
  const activeRuns = data.runs.filter((run) => ["queued", "running", "waiting_approval"].includes(run.status));
  const pendingApprovals = data.workspaces.filter((workspace) => workspace.status === "review").length
    + data.runs.filter((run) => run.status === "waiting_approval").length;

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
              {view === "projects" && <ProjectsView data={data} projectId={projectId} onSelect={setProjectId} cli={cli} />}
              {view === "connections" && <ConnectionsView data={data} />}
              {view === "agents" && <AgentsView data={data} />}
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

function ProjectsView({ data, projectId, onSelect, cli }: { data: DashboardData; projectId: string; onSelect: (id: string) => void; cli: TiendanubeCliClient }) {
  const selectedProject = data.projects.find((project) => project.id === projectId);
  const [basePath, setBasePath] = useState(selectedProject?.localPath ?? "");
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
    if (selectedProject?.localPath) setBasePath(selectedProject.localPath);
  }, [selectedProject?.localPath]);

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
    let active = true;
    void cli.status().then((status) => {
      if (!active) return;
      setCliStatus(status);
      if (status.multiStore) void loadStores();
    }).catch(() => {
      if (active) setCliStatus({ installed: false, version: null, multiStore: false });
    });
    return () => { active = false; };
  }, [cli, loadStores]);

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
        themeId: action === "pull" ? selectedThemeId : undefined,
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
    if (action === "fork" || action === "watch") {
      setPendingAction(action);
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

  const steps: Array<{ action: TiendanubeCliAction; label: string; command: string; detail: string }> = [
    { action: "pull", label: "Descarga la plantilla", command: `tiendanube theme pull --theme-id ${selectedThemeId || "ID"} --alias ${selectedAlias || "TIENDA"}`, detail: "Crea una carpeta separada y trae todos sus archivos." },
    { action: "fork", label: "Haz fork del tema", command: "tiendanube theme fork", detail: "Libera el codigo completo del tema para poder modificarlo." },
    { action: "watch", label: "Inicia desarrollo", command: "tiendanube theme watch", detail: "Observa archivos y sincroniza cambios con la tienda." }
  ];

  const actionLabels: Record<TiendanubeCliAction, string> = {
    login: "Conectar tienda actual",
    pull: "Descargar plantilla",
    fork: "Preparar fork",
    watch: "Iniciar watch"
  };

  const terminalLines = session?.lines.length
    ? session.lines
    : ["$ Tiendanube CLI listo.", "$ Conecta una tienda y selecciona una plantilla."];
  const selectedTheme = themes.find((theme) => theme.id === selectedThemeId);
  const cliAvailable = cliStatus?.installed ?? false;

  return <>
    <PageHeading eyebrow="Workspace CLI" title="Proyectos y tiendas" description="Abre una tienda, descarga su tema y trabaja con el CLI oficial desde un entorno local controlado." />

    <section className="platform-picker" aria-label="Plataforma del proyecto">
      <button className="platform-card platform-card--active" aria-pressed="true">
        <span className="platform-card__mark">TN</span><span><strong>Tiendanube</strong><small>Disponible · CLI oficial</small></span>
      </button>
      <button className="platform-card" disabled aria-disabled="true">
        <span className="platform-card__mark platform-card__mark--disabled">S</span><span><strong>Shopify</strong><small>Proximamente</small></span>
      </button>
    </section>

    {cliStatus?.installed && !cliStatus.multiStore && <div className="notice notice--warning" role="status">
      Detectamos Tiendanube CLI {cliStatus.version}. Para mostrar varias tiendas necesitas CLI 3 o posterior y Node 24.22.1 o posterior.
    </div>}

    <section className="panel partner-connect" aria-labelledby="partner-title">
      <div><span className="panel__eyebrow">Cuenta Partner</span><h2 id="partner-title">Conecta tus tiendas sin compartir la contraseña</h2><p>Entra al Portal Partner, elige una tienda y usa Acceder al administrador. Después autoriza esa tienda con el CLI; solo tendrás que hacerlo una vez en este equipo.</p></div>
      <div className="partner-connect__actions">
        <button className="button" onClick={() => void cli.openPartnerPortal().catch(() => setCliError("No se pudo abrir el Portal Partner"))}>Abrir Portal Partner</button>
        <button className="button button--primary" onClick={() => void execute("login")} disabled={!cliAvailable || !!session?.running || !basePath}>Conectar tienda actual</button>
        <button className="text-button" onClick={() => void loadStores(true)} disabled={!cliStatus?.multiStore || storesLoading}>{storesLoading ? "Actualizando…" : "Actualizar tiendas"}</button>
      </div>
    </section>

    <div className="store-theme-grid">
      <section className="panel store-browser" aria-labelledby="stores-title">
        <div className="panel__header"><div><span className="panel__eyebrow">Autorizadas en este equipo</span><h2 id="stores-title">Tiendas</h2></div><span className="inventory-count">{stores.length}</span></div>
        {storesLoading ? <p className="inventory-state" role="status">Leyendo tiendas…</p> : stores.length ? <ul className="choice-list">
          {stores.map((store) => <li key={store.alias}><button className={selectedAlias === store.alias ? "choice-card choice-card--selected" : "choice-card"} aria-pressed={selectedAlias === store.alias} onClick={() => { setSelectedAlias(store.alias); setSelectedThemeId(""); setWorkspacePath(""); }}><span className="choice-card__mark">TN</span><span><strong>{store.alias}</strong><small>{store.host || store.storeUrl || `Tienda #${store.storeId ?? "sin ID"}`}</small><span className="choice-card__tags">{store.isDefault && <em>Predeterminada</em>}{store.hasApi && <em>API</em>}{store.hasFtp && <em>FTP</em>}</span></span></button></li>)}
        </ul> : <Empty>{cliStatus?.multiStore ? "No hay tiendas autorizadas. Entra por el Portal Partner y conecta la primera." : "Actualiza el CLI para activar el selector multi-tienda."}</Empty>}
      </section>

      <section className="panel store-browser" aria-labelledby="themes-title">
        <div className="panel__header"><div><span className="panel__eyebrow">{selectedAlias || "Selecciona una tienda"}</span><h2 id="themes-title">Plantillas</h2></div><span className="inventory-count">{themes.length}</span></div>
        {themesLoading ? <p className="inventory-state" role="status">Leyendo plantillas…</p> : themes.length ? <ul className="choice-list choice-list--themes">
          {themes.map((theme) => <li key={theme.id}><button className={selectedThemeId === theme.id ? "choice-card choice-card--selected" : "choice-card"} aria-pressed={selectedThemeId === theme.id} onClick={() => { setSelectedThemeId(theme.id); setWorkspacePath(""); }}><span className="choice-card__mark choice-card__mark--theme">{theme.productive ? "LIVE" : "DEV"}</span><span><strong>{theme.title}</strong><small>#{theme.id} · {theme.baseTheme || theme.themeType || "tema"}{theme.version ? ` · v${theme.version}` : ""}</small><span className="choice-card__tags">{theme.productive && <em>Publicada</em>}{theme.sectionable ? <em>Ipanema</em> : <em>Clasica</em>}{theme.forked && <em>Fork</em>}{theme.archived && <em>Archivada</em>}</span></span></button></li>)}
        </ul> : <Empty>{selectedAlias ? "La tienda no devolvio plantillas o necesita renovar su autorizacion." : "Selecciona una tienda para cargar todas sus plantillas."}</Empty>}
      </section>
    </div>

    <div className="cli-layout">
      <section className="panel cli-setup" aria-labelledby="cli-setup-title">
        <div className="panel__header"><div><span className="panel__eyebrow">Workspace de plantilla</span><h2 id="cli-setup-title">Desarrolla con Tiendanube CLI</h2></div><StatusPill status={cliStatus === null ? "verificando" : cliAvailable ? `CLI ${cliStatus.version ?? "instalado"}` : "CLI no instalado"} /></div>
        <p className="cli-intro">La aplicacion separa cada plantilla en su propia carpeta. Tu token permanece en el almacenamiento local del CLI.</p>

        <div className="cli-fields">
          <label htmlFor="cli-base-path">Carpeta base<input id="cli-base-path" name="basePath" value={basePath} onChange={(event) => setBasePath(event.target.value)} placeholder="/ruta/dentro/de/tus/proyectos" autoComplete="off" /></label>
          <label htmlFor="cli-theme-id">Theme ID<input id="cli-theme-id" name="themeId" value={selectedThemeId} readOnly placeholder="Selecciona una plantilla" /></label>
        </div>

        <ol className="cli-steps">
          <li className={cliStatus?.multiStore ? "cli-step cli-step--done" : "cli-step"}>
            <span className="cli-step__number">1</span><div><strong>CLI multi-tienda</strong><code>npm install -g @tiendanube/cli@latest</code><small>{cliStatus?.multiStore ? `Detectado: ${cliStatus.version}` : "Requiere CLI 3 o posterior"}</small></div>
          </li>
          {steps.map((step, index) => {
            const running = session?.running && session.action === step.action;
            const done = completed[step.action];
            return <li className={done ? "cli-step cli-step--done" : running ? "cli-step cli-step--running" : "cli-step"} key={step.action}>
              <span className="cli-step__number">{index + 2}</span>
              <div><strong>{step.label}</strong><code>{step.command}</code><small>{step.detail}</small></div>
              <button className="button button--small" onClick={() => step.action === "pull" ? void prepareAndPull() : requestAction(step.action)} disabled={!cliStatus?.multiStore || !!session?.running || !selectedTheme || !selectedAlias || (step.action !== "pull" && !workspacePath) || !!selectedTheme?.archived}>
                {running ? "Ejecutando…" : done ? `Repetir: ${actionLabels[step.action]}` : actionLabels[step.action]}
              </button>
            </li>;
          })}
        </ol>

        {pendingAction && <div className="cli-confirm" role="alertdialog" aria-labelledby="cli-confirm-title">
          <strong id="cli-confirm-title">{pendingAction === "watch" ? "¿Iniciar sincronizacion automatica?" : "¿Hacer fork del tema?"}</strong>
          <p>{pendingAction === "watch" ? "Cada archivo que guardes puede enviarse a la tienda. Revisa la tienda y el Theme ID antes de continuar." : "El fork modifica el estado remoto del tema y habilita la edicion de su codigo completo."}</p>
          <div><button className="text-button" onClick={() => setPendingAction(null)}>Cancelar</button><button className="button button--small" onClick={() => void execute(pendingAction)}>Confirmar accion</button></div>
        </div>}

        {cliError && <p className="form-error" role="alert">{cliError}</p>}
      </section>

      <section className="cli-terminal" aria-labelledby="terminal-title">
        <header className="cli-terminal__header">
          <div className="terminal-lights" aria-hidden="true"><span /><span /><span /></div>
          <div><h2 id="terminal-title">TIENDANUBE CLI</h2><span>{session?.running ? `${session.action} en ejecucion` : "terminal local segura"}</span></div>
          {session?.running && session.action === "watch" && <button className="terminal-stop" onClick={() => void stopWatch()}>Detener watch</button>}
        </header>
        <div className="cli-terminal__brand" aria-hidden="true">TIENDANUBE</div>
        <div className="cli-terminal__meta"><span>Tienda: {selectedAlias || "sin seleccionar"}</span><span>Tema: {selectedTheme?.title || selectedThemeId || "sin seleccionar"}</span><span>Ruta: {workspacePath || "se creara al descargar"}</span></div>
        <div className="cli-terminal__output" role="log" aria-live="polite" aria-relevant="additions text">
          {terminalLines.map((line, index) => <div key={`${index}-${line}`}><span aria-hidden="true">›</span><pre>{line}</pre></div>)}
        </div>
        {session?.running && <form className="terminal-input" onSubmit={(event) => void submitTerminalInput(event)}>
          <label htmlFor="cli-input">{session.action === "login" ? "Token de autorizacion" : "Respuesta solicitada por el CLI"}</label>
          <div><input id="cli-input" name="cliInput" type={session.action === "login" ? "password" : "text"} autoComplete="off" maxLength={8_192} required placeholder={session.action === "login" ? "Pega el token mostrado por Tiendanube" : "Escribe la respuesta y presiona Enviar"} /><button className="button button--small">Enviar al CLI</button></div>
        </form>}
      </section>
    </div>

    <section className="project-list-section">
      <div className="panel__header"><div><span className="panel__eyebrow">Contexto local</span><h2>Proyectos registrados</h2></div></div>
      <div className="card-grid">{data.projects.map((project) => <article className={project.id === projectId ? "entity-card entity-card--selected" : "entity-card"} key={project.id}><div className="entity-card__icon"><Icon name="folder" /></div><div><h2>{project.name}</h2><p className="mono">{project.localPath}</p><p>{project.remoteOrigin || "Sin remoto configurado"}</p></div><div className="entity-card__footer"><StatusPill status={project.pushPolicy === "always" ? "push automatico" : "push manual"} /><button className="text-button" onClick={() => onSelect(project.id)}>{project.id === projectId ? "Contexto activo" : "Usar contexto"}</button></div></article>)}{!data.projects.length && <Empty>No hay proyectos registrados. Crea primero una carpeta local para descargar el tema.</Empty>}</div>
    </section>
  </>;
}

function ConnectionsView({ data }: { data: DashboardData }) {
  const definitions = useMemo(() => new Map(data.catalog.connectors.map((item) => [item.id, item])), [data.catalog.connectors]);
  return <><PageHeading eyebrow="Credenciales por dispositivo" title="Conexiones" description="Cada cuenta se vuelve a conectar en un equipo nuevo; los secretos no se exportan." /><section className="card-grid">{data.connections.map((connection) => { const definition = definitions.get(connection.provider); return <article className="entity-card" key={connection.id}><div className="entity-card__icon entity-card__icon--round">{connection.label.slice(0, 1).toUpperCase()}</div><div><h2>{connection.label}</h2><p>{definition?.name || connection.provider}</p><p>{connection.has_secrets ? "Credencial cifrada localmente" : "OAuth o reconexion pendiente"}</p></div><div className="entity-card__footer"><StatusPill status={connection.status} /><span>{definition?.auth || "local"}</span></div></article>; })}{!data.connections.length && <Empty>No hay servicios conectados. Los conectores disponibles apareceran aqui sin mostrar secretos.</Empty>}</section></>;
}

function AgentsView({ data }: { data: DashboardData }) {
  return <><PageHeading eyebrow="Orquestacion" title="Agentes, herramientas y permisos" description="Las capacidades dan contexto; los permisos del backend siguen controlando cada accion." /><section className="agent-grid">{data.catalog.agents.map((agent) => <article className="agent-card" key={agent.id}><div className="agent-card__head"><span><Icon name="agents" /></span><div><h2>{agent.name}</h2><p>{agent.id}</p></div></div><h3>Capacidades</h3><div className="tag-list">{agent.capabilities.map((capability) => <span key={capability}>{capability}</span>)}</div><h3>Herramientas</h3><ul>{agent.tools.map((tool) => { const permission = data.catalog.tools.find((item) => item.id === tool); return <li key={tool}><code>{tool}</code><small>{permission ? `${permission.risk} · ${permission.approval}` : "contexto"}</small></li>; })}</ul></article>)}</section><section className="panel profiles"><div className="panel__header"><div><span className="panel__eyebrow">Modelos locales</span><h2>Perfiles de proveedor</h2></div></div>{data.profiles.length ? <ul className="run-list">{data.profiles.map((profile) => <li key={profile.id}><div><strong>{profile.label}</strong><span>{profile.provider} · {profile.model}</span></div><StatusPill status={profile.enabled ? "activo" : "deshabilitado"} /></li>)}</ul> : <Empty>No hay perfiles de IA configurados.</Empty>}</section></>;
}

function ReportsView({ data }: { data: DashboardData }) {
  return <><PageHeading eyebrow="Evidencia" title="Reportes y artefactos" description="Resultados trazables en JSON, Markdown y HTML, ligados a la fuente que los genero." /><section className="report-list">{data.reports.map((report) => <article className="report-row" key={report.id}><span className="report-row__icon"><Icon name="report" /></span><div><h2>{report.title}</h2><p>{report.summary}</p><span>{report.source_kind} · {formatDate(report.created_at)}</span></div><div><StatusPill status={report.status} /><span className="format-list">JSON · MD · HTML</span></div></article>)}{!data.reports.length && <Empty>Aun no hay reportes. Se crean desde una tarea, auditoria o comparacion real.</Empty>}</section></>;
}

function RecoveryView({ data }: { data: DashboardData }) {
  const pending = data.projectSelections.filter((item) => item.status === "pending");
  return <><PageHeading eyebrow="Portabilidad segura" title="Recuperacion" description="La configuracion portable excluye secretos y exige reconectar cuentas y rutas en este equipo." /><section className="metric-grid metric-grid--three"><Metric label="Importaciones" value={data.imports.length} detail="paquetes registrados" /><Metric label="Proyectos pendientes" value={pending.length} detail="rutas por seleccionar" accent={pending.length > 0} /><Metric label="Credenciales importadas" value="0" detail="por politica de privacidad" /></section><div className="two-column"><section className="panel"><div className="panel__header"><div><span className="panel__eyebrow">Historial</span><h2>Paquetes importados</h2></div></div>{data.imports.length ? <ul className="run-list">{data.imports.map((item) => <li key={item.id}><div><strong>Esquema v{item.schema_version}</strong><span>{formatDate(item.created_at)}</span></div><StatusPill status={item.status} /></li>)}</ul> : <Empty>No hay importaciones en este dispositivo.</Empty>}</section><section className="panel"><div className="panel__header"><div><span className="panel__eyebrow">Accion requerida</span><h2>Proyectos por reseleccionar</h2></div></div>{pending.length ? <ul className="run-list">{pending.map((item) => <li key={item.id}><div><strong>{item.name}</strong><span>{item.remote_origin || "Sin remoto de referencia"}</span></div><StatusPill status={item.status} /></li>)}</ul> : <Empty>No hay rutas pendientes por seleccionar.</Empty>}</section></div></>;
}
