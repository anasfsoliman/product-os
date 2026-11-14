"use client";
import React, { createContext, useContext } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  X,
  ArrowUpRight,
  Inbox,
  Check,
  ChevronDown,
  FileText,
  Sparkles,
} from "lucide-react";
import type { State, Feature, Source } from "@/lib/domain";
import { progress } from "@/lib/domain";
export const PAGES = [
  "Home",
  "Features",
  "My To-Dos",
  "Documents",
  "AI Assistant",
  "Integrations",
  "Settings",
] as const;
export type Page = (typeof PAGES)[number];
export type Route = { page: Page; featureId?: string; tab?: string };
type Context = {
  serverMode?: boolean;
  state: State;
  update: (fn: (s: State) => State) => void;
  nav: (page: Page, featureId?: string, tab?: string) => void;
  notify: (message: string) => void;
  showSource: (s: Source) => void;
  route: Route;
};
export const AppContext = createContext<Context>(null!);
export const useApp = () => useContext(AppContext);
export function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  return (
    <span className={`badge ${tone}`}>
      <i />
      {children}
    </span>
  );
}
export function HealthBadge({ health }: { health: string }) {
  return (
    <Badge
      tone={
        health === "On Track"
          ? "green"
          : health === "Blocked"
            ? "red"
            : health === "At Risk"
              ? "amber"
              : "neutral"
      }
    >
      {health}
    </Badge>
  );
}
export function StageBadge({ stage }: { stage: string }) {
  return (
    <span className={`stage stage-${stage.toLowerCase().replaceAll(" ", "-")}`}>
      <span className="stage-icon" />
      {stage}
    </span>
  );
}
export function Progress({ feature }: { feature: Feature }) {
  const p = progress(feature);
  return (
    <div className="progress-cell">
      <div className="progress-track">
        <div style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} />
      </div>
      <span>{p.total ? `${p.done}/${p.total}` : "—"}</span>
    </div>
  );
}
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-overlay" />
        <Dialog.Content className={`modal ${wide ? "wide" : ""}`}>
          <div className="modal-heading">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description>
                {description ||
                  "Review and save changes in this local prototype."}
              </Dialog.Description>
            </div>
            <Dialog.Close className="icon-btn" aria-label="Close dialog">
              <X size={18} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Empty({
  title,
  text,
  action,
}: {
  title: string;
  text: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Inbox size={25} />
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}
export function SectionTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="section-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="heading-actions">{action}</div>}
    </div>
  );
}
export function Sources({ sources }: { sources: Source[] }) {
  const { showSource } = useApp();
  return (
    <div className="sources">
      {sources.map((s) => (
        <button key={s.id} onClick={() => showSource(s)}>
          <span
            className={`source-icon ${s.system.toLowerCase().replace(".", "")}`}
          >
            {s.system.slice(0, 1)}
          </span>
          <span>
            {s.system}
            <small>{s.id}</small>
          </span>
          <ArrowUpRight size={13} />
        </button>
      ))}
    </div>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function dateLabel(date: string) {
  return date
    ? new Date(
        date.length === 10 ? date + "T12:00:00Z" : date,
      ).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        timeZone: "Africa/Cairo",
      })
    : "Not set";
}
export function download(name: string, text: string) {
  const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[^\w. -]/g, "-") + ".md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      {text.split("\n").map((l, i) =>
        l.startsWith("### ") ? (
          <h3 key={i}>{l.slice(4)}</h3>
        ) : l.startsWith("## ") ? (
          <h2 key={i}>{l.slice(3)}</h2>
        ) : l.startsWith("# ") ? (
          <h1 key={i}>{l.slice(2)}</h1>
        ) : l === "---" ? (
          <hr key={i} />
        ) : l.startsWith("> ") ? (
          <blockquote key={i}>{l.slice(2)}</blockquote>
        ) : l.startsWith("- ") ? (
          <p className="md-bullet" key={i}>
            • {l.slice(2)}
          </p>
        ) : l ? (
          <p key={i}>{l}</p>
        ) : (
          <div className="md-space" key={i} />
        ),
      )}
    </div>
  );
}
export function MockLabel() {
  return (
    <span className="mock-label">
      <Sparkles size={12} /> Simulated AI
    </span>
  );
}
