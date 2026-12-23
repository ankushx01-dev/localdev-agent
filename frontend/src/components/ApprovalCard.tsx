"use client";

import { countDiffChanges, type EditProposal } from "../lib/types";
import { DiffView } from "./DiffView";
import { IconCheck, IconShield, IconX } from "./Icons";

export function ApprovalCard({
  proposal,
  busy,
  onDecide,
}: {
  proposal: EditProposal;
  busy: boolean;
  onDecide: (approved: boolean) => void;
}) {
  const { added, removed } = countDiffChanges(proposal.diff);

  return (
    <article
      className="overflow-hidden rounded-xl border border-[#5d4720] bg-[#181611] shadow-[0_12px_36px_rgba(0,0,0,0.4)]"
      role="region"
      aria-label="Edit approval required"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#3a2f19] bg-[#1e1a12] px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f5c16c]">
            <IconShield className="h-3.5 w-3.5 shrink-0" />
            <span>Human approval required</span>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#f5c16c]" />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <h3 className="truncate font-mono text-[13px] font-medium text-[#f2f5f2]">
              {proposal.path}
            </h3>
            <span className="inline-flex items-center gap-1.5 rounded border border-[#2c342e] bg-[#111512] px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
              <span className="text-[#8ef0af]">+{added}</span>
              <span className="text-[#f8aba4]">−{removed}</span>
            </span>
          </div>
          {proposal.reason && (
            <p className="mt-1 text-xs leading-5 text-[#c7beab]">{proposal.reason}</p>
          )}
        </div>
        <span className="shrink-0 rounded border border-[#54411e] bg-[#261f12] px-2 py-0.5 font-mono text-[10px] text-[#e7c580]">
          step {String(proposal.step_num).padStart(2, "0")}
        </span>
      </div>

      <div className="space-y-3.5 p-4">
        <DiffView diff={proposal.diff} maxHeightClass="max-h-[320px]" />

        <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
          <p className="text-[11px] text-[#9b9384]">
            File stays untouched until you approve this diff.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(false)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#5c322e] bg-[#261716] px-3.5 py-2 text-xs font-medium text-[#f8aba4] transition hover:border-[#7b433e] hover:bg-[#321d1b] disabled:opacity-50"
            >
              <IconX className="h-3.5 w-3.5" />
              Reject
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#3e8b59] bg-[#1d442b] px-4 py-2 text-xs font-semibold text-[#d9fceb] transition hover:border-[#50a96e] hover:bg-[#245536] disabled:opacity-50"
            >
              <IconCheck className="h-3.5 w-3.5" />
              {busy ? "Sending…" : "Approve & Apply"}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
