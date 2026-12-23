"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  formatDuration,
  SANDBOX_TOOLS,
  STARTER_PROMPTS,
  type ChatMessage,
} from "../lib/types";
import {
  IconAlert,
  IconArrowUp,
  IconCheck,
  IconCopy,
  IconShield,
  IconTrash,
  ToolIcon,
} from "./Icons";

function AssistantBubble({
  message,
}: {
  message: Extract<ChatMessage, { role: "assistant" }>;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  };

  return (
    <article className="group rounded-xl border border-[#242a26] bg-[#141815] px-4 py-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-[#7ee7a3]" />
          <span className="font-mono text-[10.5px] font-medium uppercase tracking-[0.14em] text-[#9eb0a2]">
            localdev-agent
          </span>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[#6d7a70] opacity-0 transition hover:bg-[#1e2420] hover:text-[#dce5de] focus:opacity-100 group-hover:opacity-100"
          aria-label="Copy answer"
        >
          {copied ? (
            <>
              <IconCheck className="h-3 w-3 text-[#7ee7a3]" />
              Copied
            </>
          ) : (
            <>
              <IconCopy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>

      <div className="markdown-answer text-[13.5px] leading-[1.65] text-[#e5ece6]">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
      </div>

      {(message.steps || message.latency_ms || message.tokens_per_sec) && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#1e2420] pt-2 font-mono text-[10px] tabular-nums text-[#6d7a70]">
          {message.steps !== undefined && (
            <span>
              {message.steps} {message.steps === 1 ? "step" : "steps"}
            </span>
          )}
          {message.latency_ms !== undefined && message.latency_ms > 0 && (
            <span>{formatDuration(message.latency_ms)}</span>
          )}
          {message.tokens_per_sec !== undefined && message.tokens_per_sec > 0 && (
            <span>{message.tokens_per_sec.toFixed(1)} tok/s</span>
          )}
        </div>
      )}
    </article>
  );
}

export function ChatPanel({
  messages,
  question,
  setQuestion,
  busy,
  connected,
  status,
  model,
  repoPath,
  runId,
  awaitingApproval,
  onSubmit,
  onClear,
}: {
  messages: ChatMessage[];
  question: string;
  setQuestion: (value: string) => void;
  busy: boolean;
  connected: boolean;
  status: string;
  model: string;
  repoPath: string;
  runId: string | null;
  awaitingApproval: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  const pickPrompt = (prompt: string) => {
    setQuestion(prompt);
    inputRef.current?.focus();
  };

  return (
    <section className="flex min-h-[520px] flex-col border-b border-[#202622] lg:h-full lg:min-h-0 lg:border-b-0 lg:border-r">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-[#202622] px-5">
        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8d9a90]">
            Session
          </span>
          <span className="hidden rounded border border-[#262e29] bg-[#141815] px-2 py-0.5 font-mono text-[10px] text-[#8d9a90] sm:inline">
            {model}
          </span>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#262e29] px-2 py-1 text-[11px] text-[#8d9a90] transition hover:border-[#37433b] hover:text-[#e5eee7] disabled:opacity-40"
            title="Clear current conversation and live trace"
          >
            <IconTrash className="h-3 w-3" />
            New session
          </button>
        )}
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto px-5 py-6 md:px-7">
        {messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-xl flex-col justify-center py-6">
            <div className="mb-5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#274431] bg-[#122017] px-2.5 py-1 text-[10.5px] font-medium text-[#8be6ae]">
                <IconShield className="h-3 w-3" />
                Sandboxed · Human-in-the-loop · 100% Local
              </span>
              <h1 className="mt-4 text-[24px] font-semibold leading-tight tracking-[-0.025em] text-[#f2f6f3]">
                Inspect, test, and edit your repo locally.
              </h1>
              <p className="mt-2.5 text-[13.5px] leading-6 text-[#909e93]">
                A framework-free ReAct coding agent powered by Ollama. Every tool call streams live
                in the trace panel, and every file edit pauses for your explicit diff approval.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => pickPrompt(item.prompt)}
                  className="group rounded-xl border border-[#242a26] bg-[#141815] p-3.5 text-left transition hover:border-[#36523f] hover:bg-[#181f1a]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#e3ebe4] group-hover:text-white">
                      {item.title}
                    </span>
                    <IconArrowUp className="h-3 w-3 rotate-45 text-[#5c6a60] transition group-hover:text-[#7ee7a3]" />
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-[1.45] text-[#7a877d]">
                    {item.prompt}
                  </p>
                </button>
              ))}
            </div>

            <div className="mt-6 border-t border-[#1e2420] pt-4">
              <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.14em] text-[#667369]">
                Sandboxed tools
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SANDBOX_TOOLS.map((tool) => (
                  <span
                    key={tool.name}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#232a25] bg-[#131714] px-2 py-1 font-mono text-[10.5px] text-[#98a79b]"
                  >
                    <ToolIcon tool={tool.name} className="h-3 w-3 text-[#74cf94]" />
                    {tool.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-4">
            {messages.map((message) => {
              if (message.role === "user") {
                return (
                  <article
                    key={message.id}
                    className="ml-auto max-w-[88%] rounded-xl border border-[#294331] bg-[#15221a] px-4 py-3"
                  >
                    <div className="mb-1 text-[10px] font-medium uppercase tracking-[0.14em] text-[#83ad8e]">
                      You
                    </div>
                    <p className="whitespace-pre-wrap text-[13.5px] leading-6 text-[#edf5ee]">
                      {message.content}
                    </p>
                  </article>
                );
              }

              if (message.role === "notice") {
                const styles =
                  message.tone === "error"
                    ? "border-[#5a2f2b] bg-[#231514] text-[#f8aba4]"
                    : message.tone === "warning"
                      ? "border-[#56431f] bg-[#211b11] text-[#f6cc7f]"
                      : "border-[#2a332d] bg-[#151916] text-[#aebbb0]";

                return (
                  <div
                    key={message.id}
                    className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs leading-5 ${styles}`}
                  >
                    <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="min-w-0 break-words">{message.content}</span>
                  </div>
                );
              }

              return <AssistantBubble key={message.id} message={message} />;
            })}

            {busy && (
              <div className="flex items-center gap-2.5 px-1 text-xs text-[#9cb0a0]">
                <span
                  className={`h-2 w-2 rounded-full ${
                    awaitingApproval
                      ? "animate-pulse bg-[#f5c16c]"
                      : "animate-pulse bg-[#7ee7a3]"
                  }`}
                />
                <span>{status}</span>
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <form
        onSubmit={onSubmit}
        className="shrink-0 border-t border-[#202622] bg-[#0f1210] px-5 py-4 md:px-7"
      >
        <div className="mx-auto max-w-2xl">
          {!connected && (
            <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-[#542e2a] bg-[#211413] px-3 py-2 text-[11px] text-[#f5a7a0]">
              <IconAlert className="h-3.5 w-3.5 shrink-0" />
              <span>
                Backend API unreachable. Start it with{" "}
                <code className="font-mono text-[#ffd0cb]">
                  uvicorn backend.main:app --port 8000
                </code>
                .
              </span>
            </div>
          )}

          <div className="rounded-xl border border-[#2a332d] bg-[#141815] transition focus-within:border-[#4b7759]">
            <label htmlFor="prompt" className="sr-only">
              Task prompt
            </label>
            <textarea
              ref={inputRef}
              id="prompt"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              rows={2}
              placeholder="Ask about the codebase, run tests, or request a fix…"
              className="w-full resize-none bg-transparent px-4 pt-3 pb-2 text-[13.5px] leading-6 text-[#edf2ee] outline-none placeholder:text-[#667369]"
            />
            <div className="flex items-center justify-between gap-3 px-3 pb-2.5 pt-1">
              <div className="flex min-w-0 items-center gap-2 text-[10.5px] text-[#6d7a70]">
                <span className="truncate font-mono" title={repoPath}>
                  {repoPath || "."}
                </span>
                <span className="hidden text-[#3c463f] sm:inline">·</span>
                <span className="hidden sm:inline">Enter to send · Shift+Enter newline</span>
              </div>
              <button
                type="submit"
                disabled={busy || !question.trim() || !connected}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-[#7ee7a3] px-3.5 text-xs font-semibold text-[#0d1f13] transition hover:bg-[#99f0b7] disabled:bg-[#2a332d] disabled:text-[#6d7a70]"
              >
                <span>{busy ? "Running…" : "Run"}</span>
                {!busy && <IconArrowUp className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px] text-[#68756b]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#5ab97b]" />
              Ollama local inference · no hosted API
            </span>
            {runId && (
              <span className="font-mono tabular-nums text-[#7b8a7e]">
                run {runId.slice(0, 8)}
              </span>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}
