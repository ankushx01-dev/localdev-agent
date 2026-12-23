"use client";

import { useState } from "react";
import {
  formatArgs,
  formatDuration,
  formatRelativeTime,
  statusTone,
  type RecentRun,
} from "../lib/types";
import { DiffView } from "./DiffView";
import {
  IconChevronRight,
  IconClock,
  IconRefresh,
  ToolIcon,
} from "./Icons";

export function HistoryPanel({
  runs,
  loading,
  error,
  onRefresh,
}: {
  runs: RecentRun[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
}) {
  const [expandedRunId, setExpandedRunId] = useState<number | null>(null);

  return (
    <div className="scrollbar-thin flex-1 overflow-y-auto p-4 md:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-[#dce4dd]">SQLite Run History</p>
          <p className="text-[11px] text-[#707d73]">
            Stored locally in <code className="font-mono text-[#96a69a]">.localdev_traces.db</code>
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#2a332d] bg-[#161b18] px-2.5 py-1.5 text-[11px] font-medium text-[#b9c6bc] transition hover:border-[#3c4a40] hover:text-white disabled:opacity-50"
        >
          <IconRefresh className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-[#5a2f2b] bg-[#241615] px-3.5 py-2.5 text-xs text-[#f7a8a1]">
          {error}
        </div>
      )}

      {!error && runs.length === 0 && (
        <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-[#28302b] bg-[#121613]/60 px-6 text-center">
          <div className="mb-3 grid h-10 w-10 place-items-center rounded-full border border-[#2c352f] bg-[#171c19] text-[#7c8a80]">
            <IconClock className="h-4 w-4" />
          </div>
          <p className="text-xs font-medium text-[#b7c4ba]">No recorded runs yet</p>
          <p className="mt-1 max-w-xs text-[11px] leading-5 text-[#6d7a70]">
            Completed CLI and UI runs for this repository will appear here with full step telemetry.
          </p>
        </div>
      )}

      <div className="space-y-2.5">
        {runs.map((run) => {
          const isOpen = expandedRunId === run.id;
          const tone = statusTone(run.status);

          return (
            <article
              key={run.id}
              className="overflow-hidden rounded-xl border border-[#242a26] bg-[#151916]"
            >
              <button
                type="button"
                onClick={() => setExpandedRunId(isOpen ? null : run.id)}
                className="w-full px-3.5 py-3 text-left transition hover:bg-[#1a201c]/70"
                aria-expanded={isOpen}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2">
                    <IconChevronRight
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6d7a70] transition-transform ${
                        isOpen ? "rotate-90 text-[#a8b6ab]" : ""
                      }`}
                    />
                    <p className="line-clamp-2 text-xs font-medium leading-5 text-[#e4ece5]">
                      {run.question}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tone.badge}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                    {tone.label}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-5 font-mono text-[10px] tabular-nums text-[#728075]">
                  <span>#{run.id}</span>
                  <span className="text-[#96a69a]">{run.model}</span>
                  <span>
                    {run.total_steps} {run.total_steps === 1 ? "step" : "steps"}
                  </span>
                  <span>{formatDuration(run.total_latency_ms)}</span>
                  <span className="ml-auto" title={new Date(run.created_at).toLocaleString()}>
                    {formatRelativeTime(run.created_at)}
                  </span>
                </div>
              </button>

              {isOpen && (
                <div className="space-y-2 border-t border-[#222824] bg-[#101411] p-3">
                  {run.steps.length === 0 ? (
                    <p className="px-1 py-2 text-[11px] text-[#6d7a70]">
                      No step details recorded for this run.
                    </p>
                  ) : (
                    run.steps.map((step) => {
                      const stepTone = statusTone(step.status);
                      const looksLikeDiff =
                        step.tool === "propose_edit" &&
                        (step.result_preview.startsWith("---") ||
                          step.result_preview.includes("\n@@ "));

                      return (
                        <div
                          key={`${run.id}-${step.step_num}`}
                          className="rounded-lg border border-[#222824] bg-[#141815] p-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[10px] tabular-nums text-[#6d7a70]">
                                {String(step.step_num).padStart(2, "0")}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded border border-[#2b352e] bg-[#1a211c] px-1.5 py-0.5 font-mono text-[10.5px] text-[#c8decb]">
                                <ToolIcon tool={step.tool} className="h-3 w-3 text-[#7ee7a3]" />
                                {step.tool}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] ${stepTone.badge}`}
                              >
                                {stepTone.label}
                              </span>
                              {step.retries > 0 && (
                                <span className="font-mono text-[10px] text-[#f5c879]">
                                  {step.retries}r
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2.5 font-mono text-[10px] tabular-nums text-[#728075]">
                              <span>{formatDuration(step.latency_ms)}</span>
                              {step.tokens_per_sec > 0 && (
                                <span>{step.tokens_per_sec.toFixed(1)} tok/s</span>
                              )}
                            </div>
                          </div>

                          {Object.keys(step.args).length > 0 && (
                            <pre className="scrollbar-thin mt-2 max-h-24 overflow-auto rounded border border-[#1f2621] bg-[#0b0e0c] px-2.5 py-1.5 font-mono text-[10px] leading-4 text-[#93a396]">
                              {formatArgs(step.args)}
                            </pre>
                          )}

                          {step.result_preview && (
                            <div className="mt-2">
                              {looksLikeDiff ? (
                                <DiffView
                                  diff={step.result_preview}
                                  maxHeightClass="max-h-40"
                                  showCopy={false}
                                />
                              ) : (
                                <pre className="scrollbar-thin max-h-32 overflow-auto whitespace-pre-wrap break-words rounded border border-[#1f2621] bg-[#0b0e0c] px-2.5 py-1.5 font-mono text-[10px] leading-4 text-[#b5c2b7]">
                                  {step.result_preview}
                                </pre>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
