"use client";
import { useEffect, useRef, useState } from "react";
import { PageHeading } from "./shared";

type Message = { id?: string; role: "user" | "assistant"; content: string; proposal_ids?: string[] };

async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch("/api/os/" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "operation_failed");
  return data;
}

export default function PmChat({ workspaceId }: { workspaceId: string }) {
  const [conversations, setConversations] = useState<{ id: string; title: string }[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ id: string; title: string }[]>("chat/conversations").then(setConversations).catch(() => {});
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function openConversation(id: string) {
    setConversationId(id);
    const msgs = await api<Message[]>(`chat/messages?conversationId=${id}`);
    setMessages(msgs);
  }

  async function send() {
    if (!input.trim() || sending) return;
    setError("");
    setSending(true);
    const text = input;
    setInput("");
    setMessages((m) => [...m, { role: "user", content: text }]);
    try {
      const result = await api<{ conversationId: string; reply: string; proposalIds: string[] }>(
        "chat",
        {
          method: "POST",
          body: JSON.stringify({ workspaceId, conversationId, message: text }),
        },
      );
      setConversationId(result.conversationId);
      setMessages((m) => [
        ...m,
        { role: "assistant", content: result.reply, proposal_ids: result.proposalIds },
      ]);
      if (!conversationId) {
        const rows = await api<{ id: string; title: string }[]>("chat/conversations");
        setConversations(rows);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "operation_failed");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="panel" style={{ display: "flex", gap: 16 }}>
      <aside style={{ width: 220 }}>
        <h3>Conversations</h3>
        <button
          className="btn"
          onClick={() => {
            setConversationId(null);
            setMessages([]);
          }}
        >
          + New
        </button>
        <ul>
          {conversations.map((c) => (
            <li key={c.id}>
              <button className="btn" onClick={() => openConversation(c.id)}>
                {c.title || "Untitled"}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <div style={{ flex: 1 }}>
        <PageHeading eyebrow="PM chat" title="Ask about the workspace" />
        <p>
          Shared workspace context plus your own private sources. Requests to
          change a record are queued for approval, never applied directly.
        </p>
        {error && <div role="alert">{error}</div>}
        <div style={{ minHeight: 300, maxHeight: 500, overflowY: "auto" }}>
          {messages.map((m, i) => (
            <div key={m.id || i} className={`request-card ${m.role}`}>
              <strong>{m.role === "user" ? "You" : "Assistant"}</strong>
              <p style={{ whiteSpace: "pre-wrap" }}>{m.content}</p>
              {!!m.proposal_ids?.length && (
                <span className="segmented">
                  {m.proposal_ids.length} proposal{m.proposal_ids.length === 1 ? "" : "s"} queued
                  for approval
                </span>
              )}
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          style={{ display: "flex", gap: 8 }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="What changed on this project this week?"
            style={{ flex: 1 }}
          />
          <button className="btn primary" type="submit" disabled={sending}>
            {sending ? "Sending…" : "Send"}
          </button>
        </form>
      </div>
    </main>
  );
}
