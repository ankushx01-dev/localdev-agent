"use client";

import { useMemo, useState } from "react";
import { IconCheck, IconCopy } from "./Icons";

type DiffRow = {
  kind: "meta" | "hunk" | "added" | "removed" | "context";
  lineNo: string;
  sign: string;
  text: string;
};

function parseDiff(diff: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let oldLine = 0;
  let newLine = 0;

  for (const raw of diff.split("\n")) {
    if (raw.startsWith("---") || raw.startsWith("+++")) {
      rows.push({ kind: "meta", lineNo: "", sign: "", text: raw });
    } else if (raw.startsWith("@@")) {
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      if (match) {
        oldLine = Number(match[1]);
        newLine = Number(match[2]);
      }
      rows.push({ kind: "hunk", lineNo: "···", sign: "", text: raw });
    } else if (raw.startsWith("+")) {
      rows.push({
        kind: "added",
        lineNo: newLine > 0 ? String(newLine) : "",
        sign: "+",
        text: raw.slice(1),
      });
      if (newLine > 0) newLine += 1;
    } else if (raw.startsWith("-")) {
      rows.push({
        kind: "removed",
        lineNo: oldLine > 0 ? String(oldLine) : "",
        sign: "−",
        text: raw.slice(1),
      });
      if (oldLine > 0) oldLine += 1;
    } else if (raw.length > 0 || rows.length > 0) {
      const isContext = raw.startsWith(" ");
      rows.push({
        kind: "context",
        lineNo: newLine > 0 ? String(newLine) : "",
        sign: "",
        text: isContext ? raw.slice(1) : raw,
      });
      if (oldLine > 0) oldLine += 1;
      if (newLine > 0) newLine += 1;
    }
  }
  return rows;
}

export function DiffView({
  diff,
  maxHeightClass = "max-h-[340px]",
  showCopy = true,
}: {
  diff: string;
  maxHeightClass?: string;
  showCopy?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const rows = useMemo(() => parseDiff(diff), [diff]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(diff);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  if (!diff.trim()) {
    return (
      <div className="rounded-lg border border-[#242a26] bg-[#0c0f0d] px-4 py-3 font-mono text-xs text-[#707d73]">
        No diff lines returned.
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-[#262e29] bg-[#0b0e0c]">
      {showCopy && (
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="absolute right-2 top-2 z-10 inline-flex items-center gap-1 rounded border border-[#2c3630] bg-[#141916]/90 px-2 py-1 text-[10px] font-medium text-[#9aa89d] backdrop-blur transition hover:border-[#3e4c43] hover:text-[#e5eee7]"
          title="Copy unified diff"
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
      )}
      <div
        className={`scrollbar-thin overflow-auto py-2 font-mono text-[11.5px] leading-[1.55] tabular-nums ${maxHeightClass}`}
      >
        {rows.map((row, index) => (
          <div className={`diff-row ${row.kind}`} key={`${index}-${row.lineNo}`}>
            <span className="select-none px-2.5 text-right text-[10px] opacity-55">
              {row.lineNo}
            </span>
            <span className="select-none text-center opacity-75">{row.sign}</span>
            <span className="whitespace-pre-wrap break-all pr-4">
              {row.text || " "}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
