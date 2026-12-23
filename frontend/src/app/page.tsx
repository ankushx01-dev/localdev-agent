"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApprovalCard } from "../components/ApprovalCard";
import { ChatPanel } from "../components/ChatPanel";
import { HistoryPanel } from "../components/HistoryPanel";
import {
  IconActivity,
  IconBrand,
  IconClock,
  IconFolder,
  IconTerminal,
} from "../components/Icons";
import { TraceStepCard } from "../components/TraceStepCard";
import {
  API_BASE,
  formatDuration,
  PRESET_MODELS,
  type AgentEvent,
  type ChatMessage,
  type EditProposal,
  type RecentRun,
  type RunMetrics,
  type TraceEntry,
} from "../lib/types";

type RightTab = "trace" | "history";

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function Home() {
  const [repoPath, setRepoPath] = useState(".");
  const [model, setModel] = useState<string>(PRESET_MODELS[0]);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [maxSteps, setMaxSteps] = useState(6);
  const [connected, setConnected] = useState(false);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [trace, setTrace] = useState<TraceEntry[]>([]);
  const [proposal, setProposal] = useState<EditProposal | null>(null);
  const [metrics, setMetrics] = useState<RunMetrics | null>(null);
  const [status, setStatus] = useState("Ready");
  const [busy, setBusy] = useState(false);
  const [runId, setRunId] = useState<string | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);

  const [rightTab, setRightTab] = useState<RightTab>("trace");
  const [recentRuns, setRecentRuns] = useState<RecentRun[]>([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [recentError, setRecentError] = useState("");

  const sourceRef = useRef<EventSource | null>(null);
  const busyRef = useRef(false);
  const thoughtsRef = useRef<Map<number, string>>(new Map());
  const traceEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  const checkHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const response = await fetch(`${API_BASE}/health`);
      setConnected(response.ok);
    } catch {
      setConnected(false);
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    const timer = window.setInterval(() => {
      void checkHealth();
    }, 8000);
    return () => {
      window.clearInterval(timer);
      sourceRef.current?.close();
    };
  }, [checkHealth]);

  useEffect(() => {
    if (rightTab === "trace") {
      traceEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [trace, proposal, rightTab]);

  const loadRecentRuns = useCallback(async () => {
    setRecentLoading(true);
    setRecentError("");
    try {
      const params = new URLSearchParams({ repo_path: repoPath.trim() || "." });
      const response = await fetch(`${API_BASE}/traces?${params.toString()}`);
      const data = (await response.json()) as { runs?: RecentRun[]; detail?: string };
      if (!response.ok) throw new Error(data.detail ?? "Could not load traces");
      setRecentRuns(data.runs ?? []);
    } catch (error) {
      setRecentError(error instanceof Error ? error.message : "Could not load traces");
    } finally {
      setRecentLoading(false);
    }
  }, [repoPath]);

  const selectTab = (tab: RightTab) => {
    setRightTab(tab);
    if (tab === "history") {
      void loadRecentRuns();
    }
  };

  const handleEvent = useCallback(
    (event: AgentEvent) => {
      if (event.type === "thinking") {
        const stepNum = Number(event.step_num);
        const msg = String(event.message ?? "Thinking…");
        if (Number.isFinite(stepNum) && msg && msg !== "Requesting the next agent action") {
          thoughtsRef.current.set(stepNum, msg);
        }
        setStatus(msg);
      } else if (event.type === "tool_call") {
        const stepNum = Number(event.step_num);
        const tool = String(event.tool);
        const thought = thoughtsRef.current.get(stepNum);
        setStatus(`Running ${tool}…`);
        setTrace((current) => [
          ...current,
          {
            step_num: stepNum,
            tool,
            thought,
            args: (event.args as Record<string, unknown>) ?? {},
            status: "running",
            retries: Number(event.retries ?? 0),
            latency_ms: Number(event.latency_ms ?? 0),
            tokens_per_sec: Number(event.tokens_per_sec ?? 0),
          },
        ]);
      } else if (event.type === "approval_required") {
        const stepNum = Number(event.step_num);
        const path = String(event.path);
        const diff = String(event.diff ?? "");
        const reason = String(event.reason ?? "");
        setProposal({ step_num: stepNum, path, diff, reason });
        setTrace((current) =>
          current.map((item) =>
            item.step_num === stepNum
              ? {
                  ...item,
                  status: "awaiting_approval",
                  diff,
                  edit_path: path,
                  edit_reason: reason,
                }
              : item,
          ),
        );
        setRightTab("trace");
        setStatus("Waiting for your approval");
      } else if (event.type === "tool_result") {
        const stepNum = Number(event.step_num);
        const stepStatus = String(event.status);
        setTrace((current) =>
          current.map((item) =>
            item.step_num === stepNum
              ? {
                  ...item,
                  status: stepStatus,
                  output: String(event.output ?? ""),
                  approved: event.approved as boolean | null | undefined,
                  latency_ms: Number(event.latency_ms ?? item.latency_ms),
                  tokens_per_sec: Number(event.tokens_per_sec ?? item.tokens_per_sec),
                }
              : item,
          ),
        );
        setStatus(
          stepStatus === "rejected"
            ? "Edit rejected · file unchanged"
            : stepStatus === "approved"
              ? "Edit approved & applied"
              : stepStatus === "error"
                ? "Tool returned an error"
                : "Tool complete",
        );
      } else if (event.type === "final_answer") {
        setMessages((current) => [
          ...current,
          {
            id: makeId(),
            role: "assistant",
            content: String(event.answer ?? ""),
            timestamp: new Date().toISOString(),
            steps: Number(event.step_num ?? 0) || undefined,
            latency_ms: Number(event.latency_ms ?? 0) || undefined,
            tokens_per_sec: Number(event.tokens_per_sec ?? 0) || undefined,
          },
        ]);
        setStatus("Complete");
      } else if (event.type === "error") {
        const message = String(event.message ?? "Agent run failed");
        setMessages((current) => [
          ...current,
          {
            id: makeId(),
            role: "notice",
            tone: "error",
            content: message,
            timestamp: new Date().toISOString(),
          },
        ]);
        setStatus(`Error: ${message}`);
      } else if (event.type === "run_finished") {
        const runStatus = String(event.status ?? "completed");
        const steps = Number(event.steps ?? 0);
        const retries = Number(event.retries ?? 0);
        const totalLatency = Number(event.total_latency_ms ?? 0);
        const avgRate = Number(event.avg_tokens_per_sec ?? 0);

        setMetrics({
          status: runStatus,
          steps,
          retries,
          total_latency_ms: totalLatency,
          avg_tokens_per_sec: avgRate,
        });

        if (runStatus === "max_steps") {
          setMessages((current) => [
            ...current,
            {
              id: makeId(),
              role: "notice",
              tone: "warning",
              content: `Reached the step limit (${steps} steps) before producing a final answer. Increase Max steps or narrow the prompt.`,
              timestamp: new Date().toISOString(),
            },
          ]);
        }

        setBusy(false);
        busyRef.current = false;
        setStatus(
          runStatus === "completed"
            ? `Complete · ${steps} ${steps === 1 ? "step" : "steps"}`
            : `Run finished · ${runStatus}`,
        );
        sourceRef.current?.close();
        sourceRef.current = null;
        setRunId(null);
        setProposal(null);
        void loadRecentRuns();
      }
    },
    [loadRecentRuns],
  );

  const startRun = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const prompt = question.trim();
    const resolvedModel = model.trim() || PRESET_MODELS[0];
    const resolvedRepo = repoPath.trim() || ".";
    const clampedSteps = Math.max(1, Math.min(20, Number(maxSteps) || 6));

    if (!prompt || busy) return;
    sourceRef.current?.close();
    thoughtsRef.current.clear();

    setBusy(true);
    busyRef.current = true;
    setQuestion("");
    setTrace([]);
    setProposal(null);
    setMetrics(null);
    setRightTab("trace");
    setMessages((current) => [
      ...current,
      {
        id: makeId(),
        role: "user",
        content: prompt,
        timestamp: new Date().toISOString(),
      },
    ]);
    setStatus("Starting local run…");

    try {
      const response = await fetch(`${API_BASE}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo_path: resolvedRepo,
          question: prompt,
          model: resolvedModel,
          max_steps: clampedSteps,
        }),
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
        if (source.readyState === EventSource.CLOSED && busyRef.current) {
          setBusy(false);
          busyRef.current = false;
          setStatus("Stream disconnected");
          setMessages((current) => [
            ...current,
            {
              id: makeId(),
              role: "notice",
              tone: "error",
              content: "SSE stream disconnected before the run finished.",
              timestamp: new Date().toISOString(),
            },
          ]);
        }
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not start run";
      setBusy(false);
      busyRef.current = false;
      setStatus(message);
      setMessages((current) => [
        ...current,
        {
          id: makeId(),
          role: "notice",
          tone: "error",
          content: message,
          timestamp: new Date().toISOString(),
        },
      ]);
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
      setStatus(approved ? "Approved · applying edit…" : "Rejected · file unchanged");
      setProposal(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not send decision";
      setStatus(message);
    } finally {
      setApprovalBusy(false);
    }
  };

  const clearSession = () => {
    if (busy) return;
    thoughtsRef.current.clear();
    setMessages([]);
    setTrace([]);
    setProposal(null);
    setMetrics(null);
    setStatus("Ready");
  };

  const liveSummary = useMemo(() => {
    if (metrics) {
      return {
        steps: metrics.steps,
        retries: metrics.retries,
        latencyMs: metrics.total_latency_ms,
        tokPerSec: metrics.avg_tokens_per_sec,
      };
    }
    if (trace.length === 0) return null;
    const retries = trace.reduce((sum, item) => sum + item.retries, 0);
    const latencyMs = trace.reduce((sum, item) => sum + item.latency_ms, 0);
    const rates = trace.map((item) => item.tokens_per_sec).filter((r) => r > 0);
    const tokPerSec = rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
    return {
      steps: trace.length,
      retries,
      latencyMs,
      tokPerSec,
    };
  }, [metrics, trace]);

  return (
    <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
      <header className="z-20 flex min-h-[56px] shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#202622] bg-[#0f1210]/95 px-4 py-2 backdrop-blur md:px-5">
        <div className="flex items-center gap-2.5">
          <div className="grid h-8 w-8 place-items-center rounded-lg border border-[#2d533a] bg-[#14251a] text-[#7ee7a3]">
            <IconBrand className="h-4 w-4" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[13.5px] font-semibold tracking-tight text-[#f0f4f1]">
              localdev-agent
            </span>
            <span className="hidden rounded border border-[#252c27] bg-[#151916] px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#7c8a80] sm:inline">
              local
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-8 items-center gap-1.5 rounded-md border border-[#272f29] bg-[#141815] px-2.5 focus-within:border-[#4b7759]">
            <IconFolder className="h-3.5 w-3.5 shrink-0 text-[#6e7b71]" />
            <label className="sr-only" htmlFor="repo-path">
              Repository path
            </label>
            <input
              id="repo-path"
              value={repoPath}
              onChange={(event) => setRepoPath(event.target.value)}
              className="w-[min(42vw,210px)] bg-transparent font-mono text-[11.5px] text-[#dfe7e1] outline-none placeholder:text-[#637066]"
              placeholder="."
              title="Local repository path (sandbox root)"
            />
          </div>

          {customModelMode ? (
            <div className="flex h-8 items-center gap-1 rounded-md border border-[#272f29] bg-[#141815] px-2 focus-within:border-[#4b7759]">
              <label className="sr-only" htmlFor="custom-model">
                Custom Ollama model
              </label>
              <input
                id="custom-model"
                value={model}
                onChange={(event) => setModel(event.target.value)}
                className="w-36 bg-transparent font-mono text-[11.5px] text-[#dfe7e1] outline-none"
                placeholder="model:tag"
                autoFocus
              />
              <button
                type="button"
                onClick={() => {
                  setCustomModelMode(false);
                  if (!PRESET_MODELS.includes(model as (typeof PRESET_MODELS)[number])) {
                    setModel(PRESET_MODELS[0]);
                  }
                }}
                className="text-[10px] text-[#7c8a80] hover:text-white"
                title="Back to preset models"
              >
                Presets
              </button>
            </div>
          ) : (
            <>
              <label className="sr-only" htmlFor="model-select">
                Ollama model
              </label>
              <select
                id="model-select"
                value={model}
                onChange={(event) => {
                  if (event.target.value === "__custom__") {
                    setCustomModelMode(true);
                  } else {
                    setModel(event.target.value);
                  }
                }}
                className="h-8 rounded-md border border-[#272f29] bg-[#141815] px-2.5 font-mono text-[11.5px] text-[#dfe7e1] outline-none focus:border-[#4b7759]"
              >
                {PRESET_MODELS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
                <option value="__custom__">Custom model…</option>
              </select>
            </>
          )}

          <div
            className="flex h-8 items-center gap-1.5 rounded-md border border-[#272f29] bg-[#141815] px-2"
            title="Maximum ReAct steps per run"
          >
            <label htmlFor="max-steps" className="text-[10.5px] text-[#728075]">
              Steps
            </label>
            <input
              id="max-steps"
              type="number"
              min={1}
              max={20}
              value={maxSteps}
              onChange={(event) =>
                setMaxSteps(Math.max(1, Math.min(20, Number(event.target.value) || 6)))
              }
              className="w-10 bg-transparent text-center font-mono text-[11.5px] tabular-nums text-[#dfe7e1] outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => void checkHealth()}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition ${
              connected
                ? "border-[#284c35] bg-[#122017] text-[#8be6ae] hover:bg-[#16291d]"
                : "border-[#5a312d] bg-[#241615] text-[#f5a7a0] hover:bg-[#2d1b19]"
            }`}
            title="Click to re-check FastAPI backend health"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                checkingHealth
                  ? "animate-ping bg-[#f5c16c]"
                  : connected
                    ? "bg-[#6ee7a0]"
                    : "bg-[#f38b82]"
              }`}
            />
            {connected ? "API online" : "API offline"}
          </button>
        </div>
      </header>

      <main className="grid flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        <ChatPanel
          messages={messages}
          question={question}
          setQuestion={setQuestion}
          busy={busy}
          connected={connected}
          status={status}
          model={model}
          repoPath={repoPath}
          runId={runId}
          awaitingApproval={proposal !== null}
          onSubmit={startRun}
          onClear={clearSession}
        />

        <section className="flex min-h-[560px] flex-col bg-[#101311] lg:h-full lg:min-h-0">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#202622] px-4">
            <div className="flex items-center gap-1" role="tablist" aria-label="Observability panels">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === "trace"}
                onClick={() => selectTab("trace")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  rightTab === "trace"
                    ? "bg-[#1a221d] text-[#eef4ef]"
                    : "text-[#7d8b80] hover:text-[#c7d3c9]"
                }`}
              >
                <IconActivity className="h-3.5 w-3.5 text-[#7ee7a3]" />
                Live trace
                {trace.length > 0 && (
                  <span className="rounded-full bg-[#242e27] px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums text-[#b8c7bb]">
                    {trace.length}
                  </span>
                )}
                {proposal && (
                  <span
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#f5c16c]"
                    title="Approval pending"
                  />
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={rightTab === "history"}
                onClick={() => selectTab("history")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                  rightTab === "history"
                    ? "bg-[#1a221d] text-[#eef4ef]"
                    : "text-[#7d8b80] hover:text-[#c7d3c9]"
                }`}
              >
                <IconClock className="h-3.5 w-3.5" />
                History
                {recentRuns.length > 0 && (
                  <span className="rounded-full bg-[#242e27] px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums text-[#b8c7bb]">
                    {recentRuns.length}
                  </span>
                )}
              </button>
            </div>

            <span className="hidden font-mono text-[10px] uppercase tracking-[0.12em] text-[#647167] sm:inline">
              {proposal ? "Diff gate open" : "SSE stream"}
            </span>
          </div>

          {rightTab === "trace" ? (
            <>
              {liveSummary && (
                <div className="grid shrink-0 grid-cols-4 divide-x divide-[#202622] border-b border-[#202622] bg-[#121613]">
                  <div className="px-3.5 py-2">
                    <div className="text-[9.5px] uppercase tracking-[0.12em] text-[#6a786d]">
                      Steps
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-[#e5eee7]">
                      {liveSummary.steps}
                    </div>
                  </div>
                  <div className="px-3.5 py-2">
                    <div className="text-[9.5px] uppercase tracking-[0.12em] text-[#6a786d]">
                      Retries
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-xs font-medium tabular-nums ${
                        liveSummary.retries > 0 ? "text-[#f5c879]" : "text-[#e5eee7]"
                      }`}
                    >
                      {liveSummary.retries}
                    </div>
                  </div>
                  <div className="px-3.5 py-2">
                    <div className="text-[9.5px] uppercase tracking-[0.12em] text-[#6a786d]">
                      Latency
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-[#e5eee7]">
                      {formatDuration(liveSummary.latencyMs)}
                    </div>
                  </div>
                  <div className="px-3.5 py-2">
                    <div className="text-[9.5px] uppercase tracking-[0.12em] text-[#6a786d]">
                      Speed
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-[#e5eee7]">
                      {liveSummary.tokPerSec > 0
                        ? `${liveSummary.tokPerSec.toFixed(1)} tok/s`
                        : "—"}
                    </div>
                  </div>
                </div>
              )}

              <div className="scrollbar-thin flex-1 space-y-2.5 overflow-y-auto p-4 md:p-5">
                {trace.length === 0 && !proposal && (
                  <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-[#252d27] bg-[#121613]/50 px-6 text-center">
                    <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl border border-[#29322b] bg-[#161b18] text-[#7ee7a3]">
                      <IconTerminal className="h-5 w-5" />
                    </div>
                    <p className="text-xs font-medium text-[#c5d1c8]">
                      Real-time tool trace
                    </p>
                    <p className="mt-1.5 max-w-xs text-[11.5px] leading-5 text-[#6e7c71]">
                      Each ReAct thought, sandboxed tool call, latency metric, and proposed diff
                      approval gate streams here over SSE.
                    </p>
                  </div>
                )}

                {trace.map((entry) => (
                  <TraceStepCard key={`${entry.step_num}-${entry.tool}`} entry={entry} />
                ))}

                {proposal && (
                  <ApprovalCard
                    proposal={proposal}
                    busy={approvalBusy}
                    onDecide={(approved) => void decideApproval(approved)}
                  />
                )}
                <div ref={traceEndRef} />
              </div>
            </>
          ) : (
            <HistoryPanel
              runs={recentRuns}
              loading={recentLoading}
              error={recentError}
              onRefresh={() => void loadRecentRuns()}
            />
          )}

          <footer className="flex h-9 shrink-0 items-center justify-between gap-3 border-t border-[#202622] bg-[#0e110f] px-4 text-[10.5px] text-[#738076]">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  proposal
                    ? "animate-pulse bg-[#f5c16c]"
                    : busy
                      ? "animate-pulse bg-[#7ee7a3]"
                      : connected
                        ? "bg-[#4f8f63]"
                        : "bg-[#f38b82]"
                }`}
              />
              <span className="truncate">{status}</span>
            </span>
            <span className="shrink-0 font-mono text-[10px] text-[#5e6b61]">
              SQLite · SSE · Sandboxed
            </span>
          </footer>
        </section>
      </main>
    </div>
  );
}
