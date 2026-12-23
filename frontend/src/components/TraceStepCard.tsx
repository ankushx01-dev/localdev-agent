"use client";

import { useState } from "react";
import {
  countDiffChanges,
  formatArgs,
  formatDuration,
  statusTone,
  type TraceEntry,
} from "../lib/types";
import { DiffView } from "./DiffView";
import { IconCheck, IconChevronRight, IconCopy, ToolIcon } from "./Icons";

function primaryArgSummary(entry: TraceEntry): string | null {
  const path = entry.edit_path ?? (typeof entry.args.path === "string" ? entry.args.path : null);
  if (path) return path;
  if (typeof entry.args.target === "string" && entry.args.target) return entry.args.target;
  return null;
}

export function TraceStepCard({ entry }: { entry: TraceEntry }) {
  const [expanded, setExpanded] = useState(entry.status === "error");
  const [copiedOutput, setCopiedOutput] = useState(false);

  const tone = statusTone(entry.status);
  const summary = primaryArgSummary(entry);
  const diffStats = entry.diff ? countDiffChanges(entry.diff) : null;

  const copyOutput = async () => {
    const content = entry.output ?? entry.diff ?? "";
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedOutput(true);
      window.setTimeout(() => setCopiedOutput(false), 1400);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  };

  return (
    <article
      className={`overflow-hidden rounded-xl border transition-colors ${
        entry.status === "error"
          ? "border-[#542c29] bg-[#191312]"
          : entry.status === "awaiting_approval"
            ? "border-[#54411f] bg-[#191611]"
            : "border-[#242a26] bg-[#151916]"
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded((open) => !open)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition hover:bg-[#1a201c]/70"
        aria-expanded={expanded}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <IconChevronRight
            className={`h-3.5 w-3.5 shrink-0 text-[#6e7b71] transition-transform ${
              expanded ? "rotate-90 text-[#a8b6ab]" : ""
            }`}
          />
          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[#6d7a70]">
            {String(entry.step_num).padStart(2, "0")}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#2d3830] bg-[#1c231e] px-2 py-0.5 font-mono text-[11px] font-medium text-[#cfe4d3]">
            <ToolIcon tool={entry.tool} className="h-3 w-3 text-[#7ee7a3]" />
            {entry.tool}
          </span>
          {summary && (
            <span className="truncate font-mono text-[11px] text-[#8d9a90]" title={summary}>
              {summary}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {diffStats && (
            <span className="hidden items-center gap-1 font-mono text-[10px] tabular-nums sm:inline-flex">
              <span className="text-[#8ef0af]">+{diffStats.added}</span>
              <span className="text-[#f8aba4]">−{diffStats.removed}</span>
            </span>
          )}
          {entry.retries > 0 && (
            <span className="rounded border border-[#54411e] bg-[#241d11] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#f5c879]">
              {entry.retries} {entry.retries === 1 ? "retry" : "retries"}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tone.badge}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
            {tone.label}
          </span>
        </div>
      </button>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1e2420] bg-[#121613]/60 px-3.5 py-1.5 text-[10.5px]">
        <p className="min-w-0 flex-1 truncate text-[#8d9a90]" title={entry.thought ?? ""}>
          {entry.thought || "Executing sandboxed tool call"}
        </p>
        <div className="flex shrink-0 items-center gap-3 font-mono text-[10px] tabular-nums text-[#728075]">
          <span>{formatDuration(entry.latency_ms)}</span>
          <span>
            {entry.tokens_per_sec > 0 ? `${entry.tokens_per_sec.toFixed(1)} tok/s` : "— tok/s"}
          </span>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-[#222824] bg-[#101411] p-3.5">
          {entry.thought && (
            <div>
              <div className="mb-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#6d7a70]">
                Thought
              </div>
              <p className="text-xs leading-5 text-[#c2cdc4]">{entry.thought}</p>
            </div>
          )}

          {entry.diff && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#6d7a70]">
                  Proposed diff
                </span>
                {entry.approved !== null && entry.approved !== undefined && (
                  <span
                    className={`font-mono text-[10px] font-medium ${
                      entry.approved ? "text-[#8ef0af]" : "text-[#f8aba4]"
                    }`}
                  >
                    {entry.approved ? "Approved & applied" : "Rejected (file unchanged)"}
                  </span>
                )}
              </div>
              <DiffView diff={entry.diff} maxHeightClass="max-h-[240px]" />
            </div>
          )}

          <div>
            <div className="mb-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#6d7a70]">
              Arguments
            </div>
            <pre className="scrollbar-thin max-h-36 overflow-auto rounded-lg border border-[#222824] bg-[#0b0e0c] p-2.5 font-mono text-[11px] leading-5 text-[#a9b7ac]">
              {formatArgs(entry.args)}
            </pre>
          </div>

          {entry.output && (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-[#6d7a70]">
                  Output
                </span>
                <button
                  type="button"
                  onClick={() => void copyOutput()}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[#7c897f] transition hover:bg-[#1a201c] hover:text-[#dce5de]"
                >
                  {copiedOutput ? (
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
              <pre className="scrollbar-thin max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-[#222824] bg-[#0b0e0c] p-2.5 font-mono text-[11px] leading-5 text-[#c2cdc4]">
                {entry.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
