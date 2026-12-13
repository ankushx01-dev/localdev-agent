"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const API_BASE = "http://localhost:8000";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type TraceEntry = {
  step_num: number;
  tool: string;
  args: Record<string, unknown>;
  status: string;
  output?: string;
  latency_ms: number;
  tokens_per_sec: number;
  approved?: boolean | null;
};

type EditProposal = {
  step_num: number;
  path: string;
  diff: string;
  reason: string;
};

type RecentRun = {
  id: number;
  question: string;
  status: string;
  model: string;
  created_at: string;
  total_steps: number;
};

type AgentEvent = Record<string, unknown> & { type: string };

function formatArgs(args: Record<string, unknown>) {
  return JSON.stringify(args, null, 2);
}

function DiffView({ diff }: { diff: string }) {
  return (
    <pre className="scrollbar-thin max-h-[360px] overflow-auto rounded-lg border border-[#303830] bg-[#101310] py-3 text-xs leading-6">
      {diff.split("\n").map((line, index) => {
        const kind = line.startsWith("+")
          ? "added"
          : line.startsWith("-")
            ? "removed"
            : line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")
              ? "meta"
              : "";
        return (
          <div className={`diff-line px-4 ${kind}`} key={`${index}-${line}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

export default function Home() {
  const [repoPath, setRepoPath] = useState(".");
  const [model, setModel] = useState("qwen2.5-coder:7b");
  const [connected, setConnected] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [trace, setTrace] = useState<TraceEntry[]>([]);
  const [proposal, setProposal] = useState<EditProposal | null>(null);
  const [status, setStatus] = useState("Ready for a local task");
  const [busy, setBusy] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [recentOpen, setRecentOpen] = useState(false);
  const [recentRuns, setRecentRuns] = useState<RecentRun[]>([]);
  const [recentError, setRecentError] = useState("");
  const [approvalBusy, setApprovalBusy] = useState(false);
  const sourceRef = useRef<EventSource | null>(null);
  const traceEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/health`)
      .then((response) => response.ok)
      .then((ok) => {
        if (active) setConnected(ok);
      })
      .catch(() => {
        if (active) setConnected(false);
      });
    const timer = window.setInterval(() => {
      fetch(`${API_BASE}/health`)
        .then((response) => response.ok)
        .then((ok) => {
          if (active) setConnected(ok);
        })
        .catch(() => {
          if (active) setConnected(false);
        });
    }, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
      sourceRef.current?.close();
    };
  }, []);

  useEffect(() => {
    traceEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [trace, proposal]);

  const loadRecentRuns = useCallback(async () => {
    setRecentError("");
    try {
      const params = new URLSearchParams({ repo_path: repoPath });
      const response = await fetch(`${API_BASE}/traces?${params.toString()}`);
      const data = (await response.json()) as { runs?: RecentRun[]; detail?: string };
      if (!response.ok) throw new Error(data.detail ?? "Could not load traces");
      setRecentRuns(data.runs ?? []);
    } catch (error) {
      setRecentError(error instanceof Error ? error.message : "Could not load traces");
    }
  }, [repoPath]);

  const toggleRecentRuns = () => {
    const opening = !recentOpen;
    setRecentOpen(opening);
    if (opening) void loadRecentRuns();
  };

  const handleEvent = useCallback((event: AgentEvent) => {
    if (event.type === "thinking") {
      setStatus(String(event.message ?? "Thinking…"));
    } else if (event.type === "tool_call") {
      const tool = String(event.tool);
      setStatus(`Running ${tool}…`);
      setTrace((current) => [
        ...current,
        {
          step_num: Number(event.step_num),
          tool,
          args: (event.args as Record<string, unknown>) ?? {},
          status: "running",
          latency_ms: Number(event.latency_ms ?? 0),
          tokens_per_sec: Number(event.tokens_per_sec ?? 0),
        },
      ]);
    } else if (event.type === "tool_result") {
      setTrace((current) =>
        current.map((item) =>
          item.step_num === Number(event.step_num)
            ? {
                ...item,
                status: String(event.status),
                output: String(event.output ?? ""),
                approved: event.approved as boolean | null | undefined,
                latency_ms: Number(event.latency_ms ?? item.latency_ms),
                tokens_per_sec: Number(event.tokens_per_sec ?? item.tokens_per_sec),
              }
            : item,
        ),
      );
      setStatus(String(event.status) === "rejected" ? "Edit rejected" : "Tool complete");
    } else if (event.type === "approval_required") {
      setProposal({
        step_num: Number(event.step_num),
        path: String(event.path),
        diff: String(event.diff ?? ""),
        reason: String(event.reason ?? ""),
      });
      setStatus("Waiting for your approval");
    } else if (event.type === "final_answer") {
      setMessages((current) => [
        ...current,
        { role: "assistant", content: String(event.answer ?? "") },
      ]);
      setStatus("Complete");
    } else if (event.type === "error") {
      setStatus(`Error: ${String(event.message ?? "Agent failed")}`);
    } else if (event.type === "run_finished") {
      setBusy(false);
      setStatus(
        event.status === "completed"
          ? `Complete · ${String(event.steps)} steps`
          : `Run ${String(event.status)}`,
      );
      sourceRef.current?.close();
      sourceRef.current = null;
      setRunId(null);
      setProposal(null);
      void loadRecentRuns();
    }
  }, [loadRecentRuns]);

  const startRun = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const prompt = question.trim();
    if (!prompt || busy) return;
    sourceRef.current?.close();
    setBusy(true);
    setQuestion("");
    setTrace([]);
    setProposal(null);
    setMessages((current) => [...current, { role: "user", content: prompt }]);
    setStatus("Starting local run…");
    try {
      const response = await fetch(`${API_BASE}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repo_path: repoPath, question: prompt, model, max_steps: 6 }),
      });
      const data = (await response.json()) as { run_id?: string; detail?: string };
      if (!response.ok || !data.run_id) {
        throw new Error(data.detail ?? "Could not start run");
      }
      setRunId(data.run_id);
      const source = new EventSource(`${API_BASE}/runs/${data.run_id}/stream`);
      sourceRef.current = source;
      source.onmessage = (message) => {
        try {
          handleEvent(JSON.parse(message.data) as AgentEvent);
        } catch {
          setStatus("Received an unreadable event from the local agent");
        }
      };
      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED && busy) {
          setStatus("Stream disconnected");
          setBusy(false);
        }
      };
    } catch (error) {
      setBusy(false);
      setStatus(error instanceof Error ? error.message : "Could not start run");
    }
  };

  const decideApproval = async (approved: boolean) => {
    if (!runId || !proposal || approvalBusy) return;
    setApprovalBusy(true);
    try {
      const response = await fetch(`${API_BASE}/runs/${runId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved }),
      });
      const data = (await response.json()) as { detail?: string };
      if (!response.ok) throw new Error(data.detail ?? "Could not send decision");
      setStatus(approved ? "Approved · applying edit" : "Rejected · file unchanged");
      setProposal(null);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not send decision");
    } finally {
      setApprovalBusy(false);
    }
  };

  return (
    <main className="min-h-screen">
      <header className="flex min-h-[76px] flex-wrap items-center justify-between gap-4 border-b border-[#262c26] px-5 py-3 md:px-8">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-lg border border-[#46694e] bg-[#1a2a1d] font-mono text-sm text-[#9be9a9]">
            ld
          </div>
          <div>
            <div className="text-sm font-semibold tracking-wide">localdev-agent</div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-[#788278]">
              Local coding workspace
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="repo-path">Repository path</label>
          <input
            id="repo-path"
            value={repoPath}
            onChange={(event) => setRepoPath(event.target.value)}
            className="h-9 w-[min(48vw,280px)] rounded-md border border-[#303830] bg-[#151915] px-3 font-mono text-xs text-[#dce4da] outline-none focus:border-[#63846a]"
            placeholder="Repository path"
            title="Repository path on this machine"
          />
          <label className="sr-only" htmlFor="model-select">Ollama model</label>
          <select
            id="model-select"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            className="h-9 rounded-md border border-[#303830] bg-[#151915] px-2 text-xs text-[#dce4da] outline-none focus:border-[#63846a]"
          >
            <option value="qwen2.5-coder:7b">qwen2.5-coder:7b</option>
            <option value="llama3.2:3b">llama3.2:3b</option>
          </select>
          <span
            className={`inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[11px] ${
              connected
                ? "border-[#35573b] bg-[#18251a] text-[#9be4a4]"
                : "border-[#553b39] bg-[#241918] text-[#e29a91]"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-[#8ee6a3]" : "bg-[#f28a86]"}`} />
            {connected ? "API connected" : "API offline"}
          </span>
          <button
            type="button"
            onClick={toggleRecentRuns}
            className={`h-9 rounded-md border px-3 text-xs transition ${
              recentOpen
                ? "border-[#63846a] bg-[#202b21] text-white"
                : "border-[#303830] text-[#b8c2b6] hover:border-[#526252]"
            }`}
          >
            Recent traces
          </button>
        </div>
      </header>

      <div className="grid min-h-[calc(100vh-76px)] grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <section className="flex min-h-[calc(100vh-76px)] flex-col border-b border-[#262c26] lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between px-6 py-5 md:px-9">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#7d897d]">Session</p>
              <h1 className="mt-1 text-xl font-medium tracking-tight">What are we working on?</h1>
            </div>
            <div className="rounded border border-[#303830] px-2 py-1 font-mono text-[10px] text-[#929d91]">
              PHASE 03
            </div>
          </div>

          <div className="scrollbar-thin flex-1 space-y-5 overflow-y-auto px-6 pb-5 md:px-9">
            {messages.length === 0 && (
              <div className="mt-10 max-w-md rounded-xl border border-dashed border-[#313931] bg-[#151815]/70 p-5">
                <p className="text-sm text-[#cbd4c8]">A local-first coding loop.</p>
                <p className="mt-2 text-xs leading-6 text-[#899488]">
                  Ask about this repository. Tool activity streams live, and every proposed
                  edit waits for your approval before it touches a file.
                </p>
              </div>
            )}
            {messages.map((message, index) => (
              <article
                key={`${message.role}-${index}`}
                className={`max-w-[92%] rounded-xl border p-4 ${
                  message.role === "user"
                    ? "ml-auto border-[#354537] bg-[#1b241c]"
                    : "border-[#2b322b] bg-[#151815]"
                }`}
              >
                <div className="mb-2 text-[10px] uppercase tracking-[0.17em] text-[#829080]">
                  {message.role === "user" ? "You" : "localdev-agent"}
                </div>
                <div className="markdown-answer text-sm leading-6 text-[#e1e8df]">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {message.content}
                  </ReactMarkdown>
                </div>
              </article>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-xs text-[#a3b09f]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8ee6a3]" />
                {status}
              </div>
            )}
          </div>

          <form onSubmit={startRun} className="border-t border-[#262c26] p-5 md:p-8">
            <label htmlFor="prompt" className="mb-2 block text-[11px] uppercase tracking-[0.16em] text-[#7d897d]">
              Prompt
            </label>
            <div className="rounded-xl border border-[#343c34] bg-[#151915] p-2 focus-within:border-[#63846a]">
              <textarea
                id="prompt"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                rows={3}
                placeholder="Describe a task or ask about the codebase…"
                className="w-full resize-none bg-transparent px-2 py-1 text-sm leading-6 text-[#e5ebe3] outline-none placeholder:text-[#697469]"
              />
              <div className="flex items-center justify-between border-t border-[#293029] px-2 pt-2">
                <span className="text-[10px] text-[#737e73]">Enter to send · Shift + Enter for newline</span>
                <button
                  type="submit"
                  disabled={busy || !question.trim() || !connected}
                  className="rounded-md bg-[#a7e9ae] px-4 py-2 text-xs font-semibold text-[#142117] transition hover:bg-[#c1f2c5] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {busy ? "Running…" : "Run agent"}
                </button>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-[10px] text-[#778277]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#7bbd86]" />
              Local model · no hosted API
              {runId && <span className="ml-auto font-mono">run {runId.slice(0, 8)}</span>}
            </div>
          </form>
        </section>

        <section className="relative flex min-h-[650px] flex-col bg-[#121512]/70 lg:min-h-0">
          <div className="flex items-center justify-between border-b border-[#262c26] px-6 py-5 md:px-8">
            <div>
              <p className="text-[11px] uppercase tracking-[0.2em] text-[#7d897d]">Observability</p>
              <h2 className="mt-1 text-base font-medium">Live tool trace</h2>
            </div>
            <span className="font-mono text-[10px] text-[#768176]">{trace.length} events</span>
          </div>

          {recentOpen ? (
            <div className="scrollbar-thin flex-1 space-y-3 overflow-y-auto p-5 md:p-7">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-medium">Recent runs</h3>
                <button onClick={() => void loadRecentRuns()} className="text-xs text-[#9fe3a7] hover:text-white">
                  Refresh
                </button>
              </div>
              {recentError && <p className="text-xs text-[#f28a86]">{recentError}</p>}
              {recentRuns.length === 0 && !recentError && (
                <p className="text-xs text-[#879187]">No runs found for this repository.</p>
              )}
              {recentRuns.map((run) => (
                <article key={run.id} className="rounded-lg border border-[#2b332b] bg-[#171b17] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-xs text-[#d9e1d7]">{run.question}</span>
                    <span className="shrink-0 rounded border border-[#354637] px-2 py-1 text-[10px] text-[#a2d9a8]">
                      {run.status}
                    </span>
                  </div>
                  <div className="mt-3 flex gap-3 font-mono text-[10px] text-[#778277]">
                    <span>{run.model}</span><span>{run.total_steps} steps</span>
                    <span>{new Date(run.created_at).toLocaleString()}</span>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="scrollbar-thin flex-1 space-y-3 overflow-y-auto p-5 md:p-7">
              {trace.length === 0 && !proposal && (
                <div className="grid min-h-[300px] place-items-center text-center">
                  <div>
                    <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full border border-[#303830] font-mono text-[#91a18f]">
                      &gt;_
                    </div>
                    <p className="text-xs text-[#879187]">Tool calls and approval gates appear here.</p>
                    <p className="mt-1 text-[10px] text-[#606b60]">Waiting for a run</p>
                  </div>
                </div>
              )}
              {trace.map((entry) => (
                <article key={`${entry.step_num}-${entry.tool}`} className="rounded-lg border border-[#2c332c] bg-[#171b17]">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[10px] text-[#718071]">{String(entry.step_num).padStart(2, "0")}</span>
                      <span className="rounded border border-[#3b493b] bg-[#202820] px-2 py-1 font-mono text-xs text-[#b6d5b6]">
                        {entry.tool}
                      </span>
                      <span className="text-[10px] text-[#8b978a]">{entry.status}</span>
                    </div>
                    <div className="flex gap-3 font-mono text-[10px] text-[#7e8a7e]">
                      <span>{entry.latency_ms.toFixed(0)} ms</span>
                      <span>{entry.tokens_per_sec > 0 ? `${entry.tokens_per_sec.toFixed(1)} tok/s` : "— tok/s"}</span>
                    </div>
                  </div>
                  <details className="border-t border-[#282f28]">
                    <summary className="cursor-pointer px-4 py-2 text-[10px] text-[#8a9689] hover:text-[#d4ddd2]">
                      Arguments and output
                    </summary>
                    <pre className="scrollbar-thin max-h-48 overflow-auto px-4 pb-4 font-mono text-[10px] leading-5 text-[#99a498]">
                      {formatArgs(entry.args)}
                      {entry.output ? `\n\n${entry.output}` : ""}
                    </pre>
                  </details>
                </article>
              ))}

              {proposal && (
                <article className="overflow-hidden rounded-xl border border-[#748c58] bg-[#191e16] shadow-[0_0_35px_rgba(114,147,81,0.10)]">
                  <div className="flex items-start justify-between gap-4 border-b border-[#3a4730] px-5 py-4">
                    <div>
                      <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.17em] text-[#bfdf9e]">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#c4ec77]" />
                        Approval required
                      </div>
                      <h3 className="mt-2 font-mono text-sm text-[#e4ebdf]">{proposal.path}</h3>
                      <p className="mt-1 text-xs leading-5 text-[#9ca995]">{proposal.reason}</p>
                    </div>
                    <span className="rounded border border-[#526043] px-2 py-1 font-mono text-[9px] text-[#b7ca9b]">
                      DIFF GATE
                    </span>
                  </div>
                  <div className="p-4">
                    <DiffView diff={proposal.diff} />
                    <div className="mt-4 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={approvalBusy}
                        onClick={() => void decideApproval(false)}
                        className="rounded-md border border-[#77413f] bg-[#2a1b1a] px-4 py-2.5 text-xs font-medium text-[#ffaaa4] transition hover:bg-[#3a211f] disabled:opacity-50"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={approvalBusy}
                        onClick={() => void decideApproval(true)}
                        className="rounded-md border border-[#54835d] bg-[#263b29] px-4 py-2.5 text-xs font-semibold text-[#baf2c1] transition hover:bg-[#314c35] disabled:opacity-50"
                      >
                        Approve &amp; Apply
                      </button>
                    </div>
                  </div>
                </article>
              )}
              <div ref={traceEndRef} />
            </div>
          )}

          <footer className="flex items-center justify-between border-t border-[#262c26] px-6 py-3 text-[10px] text-[#6f7a6f] md:px-8">
            <span>{status}</span>
            <span className="font-mono">LOCAL TRACE · SSE</span>
          </footer>
        </section>
      </div>
    </main>
  );
}
