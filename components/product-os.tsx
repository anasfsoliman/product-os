"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import {
  LayoutDashboard,
  Layers3,
  CheckSquare2,
  Files,
  Sparkles,
  Plug,
  Settings,
  Search,
  ChevronDown,
  ArrowUpRight,
  PanelRightClose,
  PanelRightOpen,
  Command,
  Plus,
  CheckCircle2,
  X,
  ArrowRight,
  Send,
  ShieldCheck,
  Box,
  PanelLeftClose,
  Menu,
  Inbox,
  Map,
  FolderKanban,
  ClipboardCheck,
  Users,
} from "lucide-react";
import { ThemeControl } from "./theme";
import { api } from "./server-client";
import { ConnectedTodos, ConnectedIntegrations } from "./connected";
import { normalizeState } from "@/lib/delivery";
import { DEMO_STORAGE, demoSeed } from "@/lib/demo";
import { createSeed } from "@/lib/seed";
import {
  newFeature,
  now,
  id,
  assistantAnswer,
  type State,
  type Source,
} from "@/lib/domain";
import {
  AppContext,
  PAGES,
  type Page,
  type Route,
  Modal,
  Field,
  MockLabel,
} from "./shared";
import {
  Home,
  FeatureDirectory,
  Todos,
  Documents,
  Integrations,
  SettingsPage,
} from "./pages";
import { FeatureWorkspace } from "./workspace";
const icons = [
  LayoutDashboard,
  Layers3,
  CheckSquare2,
  Files,
  Sparkles,
  Plug,
  Settings,
];
const LEGACY_STORAGE = "product-os:prototype:v1";
function readRoute(): Route {
  const parts = window.location.hash
    .slice(1)
    .split("/")
    .map(decodeURIComponent);
  const page = PAGES.find((p) => p === parts[0]) || "Home";
  return { page, featureId: parts[1] || undefined, tab: parts[2] || undefined };
}
export default function ProductOS({
  serverMode = false,
  demoMode = false,
}: {
  serverMode?: boolean;
  demoMode?: boolean;
}) {
  const version = useRef(0);
  const lastSaved = useRef("");
  const queue = useRef(Promise.resolve());
  const saveFailed = useRef(false);
  const [state, setState] = useState<State | null>(null);
  const initialSeed = demoMode ? demoSeed : createSeed;
  const STORAGE = demoMode ? DEMO_STORAGE : LEGACY_STORAGE;
  const [route, setRoute] = useState<Route>({ page: "Home" });
  const [panel, setPanel] = useState(false);
  const [create, setCreate] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [sidebar, setSidebar] = useState(true);
  const [storageError, setStorageError] = useState("");
  const notify = useCallback((m: string) => setNotice(m), []);
  useEffect(() => {
    if (serverMode) {
      api("state")
        .then((result) => {
          version.current = result.version;
          const data = result.data || {
            schema: 1,
            features: [],
            requests: [],
            todos: [],
            documents: [],
            activity: [],
            settings: { name: "You", workspace: "Private workspace" },
            lastRun: null,
          };
          lastSaved.current = JSON.stringify(data);
          setState(normalizeState(data));
        })
        .catch(() =>
          setStorageError(
            "Server workspace could not be loaded. Sign in again or check the database; no demo data has been substituted.",
          ),
        );
    } else
      try {
        const raw = localStorage.getItem(STORAGE);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && parsed.schema !== 1)
          throw Error("Unsupported saved data version");
        if (raw && !localStorage.getItem(STORAGE + ":before-delivery"))
          localStorage.setItem(STORAGE + ":before-delivery", raw);
        if (raw && !localStorage.getItem(STORAGE + ":before-lifecycle"))
          localStorage.setItem(STORAGE + ":before-lifecycle", raw);
        setState(normalizeState(parsed || initialSeed()));
      } catch {
        setState(normalizeState(initialSeed()));
        setStorageError(
          "Saved data could not be loaded. A fresh demo is shown; storage is paused to protect the previous data.",
        );
      }
    setRoute(readRoute());
    const handle = () => setRoute(readRoute());
    window.addEventListener("hashchange", handle);
    return () => window.removeEventListener("hashchange", handle);
  }, [serverMode]);
  useEffect(() => {
    if (serverMode) {
      if (!state || storageError) return;
      const data = { ...state, todos: [], taskOrder: undefined };
      const serialized = JSON.stringify(data);
      if (serialized === lastSaved.current) return;
      lastSaved.current = serialized;
      queue.current = queue.current.then(async () => {
        if (saveFailed.current) return;
        try {
          const result = await api(
            "state",
            { data, version: version.current },
            "PUT",
          );
          version.current = result.version;
        } catch {
          saveFailed.current = true;
          setStorageError(
            "Server save stopped: connection failure or a newer server version exists. Reload to retrieve current data; unsaved edits remain visible in this tab.",
          );
        }
      });
      return;
    }
    if (state && !storageError)
      try {
        localStorage.setItem(STORAGE, JSON.stringify(state));
      } catch {
        setStorageError(
          "Browser storage is unavailable. Changes will not survive a reload.",
        );
      }
  }, [state, storageError, serverMode]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(""), 5000);
      return () => clearTimeout(t);
    }
  }, [notice]);
  useEffect(() => {
    const timer = setInterval(
      () => setState((s) => (s ? normalizeState(s) : s)),
      60000,
    );
    return () => clearInterval(timer);
  }, []);
  const nav = (page: Page, featureId?: string, tab?: string) => {
    setRoute({ page, featureId, tab });
    window.location.hash = [page, featureId, tab]
      .filter(Boolean)
      .map((x) => encodeURIComponent(x!))
      .join("/");
    setSearch("");
  };
  const update = (fn: (s: State) => State) =>
    setState((prev) => (prev ? normalizeState(fn(prev)) : prev));
  if (!state)
    return (
      <div className="loading">
        <div className="brand-mark">
          <Layers3 />
        </div>
        <h2>Product OS</h2>
        <p>{storageError || "Opening your workspace…"}</p>
      </div>
    );
  const feature = state.features.find((f) => f.id === route.featureId);
  const pageContent = route.featureId ? (
    feature ? (
      <FeatureWorkspace feature={feature} />
    ) : (
      <div className="empty">
        <h2>Feature not found</h2>
        <button className="btn" onClick={() => nav("Features")}>
          Back to features
        </button>
      </div>
    )
  ) : route.page === "Home" ? (
    <Home onCreate={() => setCreate(true)} query={search} />
  ) : route.page === "Features" ? (
    <FeatureDirectory onCreate={() => setCreate(true)} query={search} />
  ) : route.page === "My To-Dos" ? (
    serverMode ? (
      <ConnectedTodos query={search} />
    ) : (
      <Todos query={search} />
    )
  ) : route.page === "Documents" ? (
    <Documents query={search} />
  ) : route.page === "Integrations" ? (
    serverMode ? <ConnectedIntegrations serverMode /> : <Integrations />
  ) : route.page === "Settings" ? (
    <SettingsPage />
  ) : (
    <Assistant standalone />
  );
  return (
    <AppContext.Provider
      value={{
        state,
        update,
        nav,
        notify,
        showSource: setSource,
        route,
        serverMode,
      }}
    >
      {demoMode && <div className="demo-banner" role="region" aria-label="Demo Mode">
        <strong>Demo Mode</strong><span>Fictional data · Simulated AI and integrations · Changes stay in this browser</span>
        <a href="/sign-in?intent=signup">Sign Up</a><a href="/sign-in">Log In</a><a href="/sign-in">Exit Demo</a>
        <button className="btn" onClick={()=>{if(window.confirm("Reset all demo changes?")){localStorage.removeItem(STORAGE);setState(normalizeState(initialSeed()));notify("Demo reset.");}}}>Reset Demo</button>
      </div>}
      <div className={`app ${!sidebar ? "collapsed" : ""}`}>
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark">
              <Layers3 size={20} />
            </div>
            <span>
              Product OS<span className="brand-dot">.</span>
            </span>
          </div>
          <button className="workspace-switch" onClick={() => nav("Settings")}>
            <span className="workspace-icon">P</span>
            <span>
              {state.settings.workspace}
              <small>Personal workspace</small>
            </span>
            <ChevronDown size={14} />
          </button>
          <ThemeControl />
          <div className="nav-caption">WORKSPACE</div>
          <nav aria-label="Main navigation">
            {PAGES.map((page, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={page}
                  className={
                    (route.page === page ? "active " : "") +
                    (i === 5 ? "nav-divider" : "")
                  }
                  onClick={() => nav(page)}
                >
                  <Icon size={17} />
                  <span>{page}</span>
                  {page === "Features" && (
                    <span className="nav-count">{state.features.length}</span>
                  )}
                  {page === "My To-Dos" &&
                    state.todos.filter((t) => t.status === "Suggested").length >
                      0 && (
                      <span className="nav-count">
                        {
                          state.todos.filter((t) => t.status === "Suggested")
                            .length
                        }
                      </span>
                    )}
                  {page === "AI Assistant" && (
                    <span className="tiny-new">DEMO</span>
                  )}
                </button>
              );
            })}
          </nav>
          {serverMode && (
            <>
              <div className="nav-caption">TEAM WORKSPACE</div>
              <nav aria-label="Team workspace navigation">
                <a href="/backlog">
                  <Inbox size={17} />
                  <span>Backlog</span>
                </a>
                <a href="/roadmap">
                  <Map size={17} />
                  <span>Roadmap</span>
                </a>
                <a href="/projects">
                  <FolderKanban size={17} />
                  <span>Projects</span>
                </a>
                <a href="/approvals">
                  <ClipboardCheck size={17} />
                  <span>Approvals</span>
                </a>
                <a href="/members">
                  <Users size={17} />
                  <span>Members</span>
                </a>
              </nav>
            </>
          )}
          <div className="sidebar-bottom">
            <div className="local-note">
              <ShieldCheck size={17} />
              <div>
                {serverMode ? "Private workspace" : "Local prototype"}
                <small>
                  {serverMode
                    ? "Authenticated · approval-gated"
                    : "Synthetic data · no connections"}
                </small>
              </div>
            </div>
            <button className="profile" onClick={() => nav("Settings")}>
              <span className="avatar">
                {state.settings.name.slice(0, 2).toUpperCase()}
              </span>
              <span>
                {state.settings.name}
                <small>Product Manager</small>
              </span>
              <Settings size={16} />
            </button>
          </div>
        </aside>
        <div className="main-shell">
          <header className="topbar">
            <div className="breadcrumb">
              <button
                className="icon-btn"
                aria-label="Toggle sidebar"
                onClick={() => setSidebar(!sidebar)}
              >
                <Menu size={17} />
              </button>
              <span>Workspace</span>
              <span className="slash">/</span>
              <strong>{route.page}</strong>
              {feature && (
                <>
                  <span className="slash">/</span>
                  <strong>{feature.name}</strong>
                </>
              )}
            </div>
            <div className="topbar-right">
              <div className="global-search">
                <Search size={15} />
                <input
                  aria-label="Search current page"
                  value={search}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (
                      !["Home", "Features", "Documents", "My To-Dos"].includes(
                        route.page,
                      ) ||
                      route.featureId
                    )
                      nav("Features");
                    setSearch(value);
                  }}
                  placeholder="Search workspace…"
                />
              </div>
              <span className="demo-pill">
                <i />
                {serverMode ? "Private" : "Prototype"}
              </span>
              <button
                className={`icon-btn ${panel ? "selected" : ""}`}
                onClick={() => setPanel(!panel)}
                aria-label="Toggle assistant"
              >
                {panel ? (
                  <PanelRightClose size={18} />
                ) : (
                  <PanelRightOpen size={18} />
                )}
              </button>
            </div>
          </header>
          {storageError && (
            <div className="error-banner" role="alert">
              {storageError}
            </div>
          )}
          <div className="content-shell">
            <main className="main-content">{pageContent}</main>
            {panel && route.page !== "AI Assistant" && (
              <aside className="assistant-panel">
                <Assistant featureId={feature?.id} />
              </aside>
            )}
          </div>
          <footer className="app-footer">
            <span>
              <i />{" "}
              {storageError
                ? "Storage paused"
                : serverMode
                  ? "Saved to private database"
                  : "Saved in this browser"}
            </span>
            <span>
              {serverMode
                ? "Notion owns accepted tasks. External writes require approval."
                : "All portfolio records and source evidence are fictional."}
            </span>
          </footer>
        </div>
        <Modal
          open={create}
          onClose={() => setCreate(false)}
          title="Create a feature"
          description="Start with the problem. You can build the PRD through a guided interview next."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              try {
                const f = newFeature(
                  String(d.get("name")),
                  String(d.get("description")),
                );
                f.squad = String(d.get("squad"));
                update((s) => ({
                  ...s,
                  features: [f, ...s.features],
                  activity: [
                    {
                      id: id("ACT"),
                      featureId: f.id,
                      title: "Feature created",
                      detail: f.name,
                      date: now(),
                      source: "Product OS",
                    },
                    ...s.activity,
                  ],
                }));
                setCreate(false);
                nav("Features", f.id, "Discovery");
                notify(
                  "Feature created. Continue discovery when you’re ready.",
                );
              } catch (err) {
                notify((err as Error).message);
              }
            }}
          >
            <Field label="Feature name">
              <input
                name="name"
                placeholder="e.g. Pause a scheduled campaign"
                required
                maxLength={100}
                autoFocus
              />
            </Field>
            <Field label="Problem or initial idea">
              <textarea
                name="description"
                placeholder="Who is struggling, and what are they trying to do?"
                rows={4}
              />
            </Field>
            <Field label="Squad">
              <select name="squad">
                <option>Unassigned</option>
                <option>Loyalty</option>
                <option>Growth</option>
                <option>Ordering</option>
                <option>Core Platform</option>
              </select>
            </Field>
            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setCreate(false)}
              >
                Cancel
              </button>
              <button className="btn primary" type="submit">
                Create feature <ArrowRight size={15} />
              </button>
            </div>
          </form>
        </Modal>
        <Modal
          open={!!source}
          onClose={() => setSource(null)}
          title={source?.title || "Source evidence"}
          description="Synthetic source record. This is not retrieved company data."
        >
          {source && (
            <>
              <div className="source-meta">
                <span>{source.system}</span>
                <code>{source.id}</code>
                <span>{source.date}</span>
              </div>
              <blockquote className="evidence-quote">
                {source.excerpt}
              </blockquote>
              <p className="muted">Source owner: {source.owner}</p>
              <div className="info-box">
                No external URL is provided because this is a fictional record.
                Future connected sources will retain their original links and
                timestamps.
              </div>
            </>
          )}
        </Modal>
        {notice && (
          <div className="toast" role="status">
            <CheckCircle2 size={18} />
            <span>{notice}</span>
            <button
              aria-label="Dismiss notification"
              onClick={() => setNotice("")}
            >
              <X size={15} />
            </button>
          </div>
        )}
      </div>
    </AppContext.Provider>
  );
}
import { useApp } from "./shared";
export function Assistant({
  standalone = false,
  featureId,
}: {
  standalone?: boolean;
  featureId?: string;
}) {
  const { state, route, nav } = useApp();
  const fid = featureId || route.featureId;
  const f = state.features.find((x) => x.id === fid);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<{ role: string; text: string }[]>(
    [],
  );
  const ask = (text: string) => {
    if (!text.trim()) return;
    setMessages((m) => [
      ...m,
      { role: "user", text },
      { role: "assistant", text: assistantAnswer(text, state, f) },
    ]);
    setPrompt("");
  };
  return (
    <div className={`assistant ${standalone ? "standalone" : ""}`}>
      <div className="assistant-title">
        <div className="ai-icon">
          <Sparkles size={19} />
        </div>
        <div>
          <h2>Product assistant</h2>
          <p>{f ? f.name : "Your portfolio, in context"}</p>
        </div>
        <MockLabel />
      </div>
      <div className="assistant-body">
        {!messages.length ? (
          <>
            <div className="assistant-intro">
              <h2>
                A little clarity.
                <br />A better next step.
              </h2>
              <p>
                Explore progress, surface decisions and see what needs your
                attention.
              </p>
            </div>
            <div className="prompt-options">
              {[
                "Which features are at risk?",
                "What changed this week?",
                "Which features are waiting for me?",
                "Which features have pending GTM work?",
              ].map((p) => (
                <button key={p} onClick={() => ask(p)}>
                  {p}
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </div>
            <div className="info-box">
              Responses use local demo records and transparent rules. No model
              or source system is connected.
            </div>
          </>
        ) : (
          messages.map((m, i) => (
            <div className={`message ${m.role}`} key={i}>
              <small>
                {m.role === "user" ? "You" : "Product assistant · simulated"}
              </small>
              <p>{m.text}</p>
            </div>
          ))
        )}
        {messages.length > 0 && (
          <button className="text-btn" onClick={() => setMessages([])}>
            Clear conversation
          </button>
        )}
      </div>
      <form
        className="assistant-input"
        onSubmit={(e) => {
          e.preventDefault();
          ask(prompt);
        }}
      >
        <input
          aria-label="Ask the assistant"
          placeholder={
            f ? "Ask about this feature…" : "Ask about your portfolio…"
          }
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <button
          type="submit"
          aria-label="Send question"
          disabled={!prompt.trim()}
        >
          <ArrowRight size={18} />
        </button>
      </form>
      <p className="assistant-footnote">
        Simulated answers · verify before making decisions
      </p>
    </div>
  );
}
