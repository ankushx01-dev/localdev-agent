export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE?.replace(/\/$/, "") ?? "http://localhost:8000";

export const PRESET_MODELS = ["qwen2.5-coder:7b", "llama3.2:3b"] as const;

export const SANDBOX_TOOLS = [
  { name: "list_files", label: "List files" },
  { name: "read_file", label: "Read file" },
  { name: "git_diff", label: "Git diff" },
  { name: "run_pytest", label: "Run pytest" },
  { name: "propose_edit", label: "Propose edit" },
] as const;

export const STARTER_PROMPTS = [
  {
    title: "Summarize repository",
    prompt: "Summarize this repository's structure, key modules, and how to run it.",
  },
  {
    title: "Run tests",
    prompt: "Run pytest and summarize any passing or failing tests.",
  },
  {
    title: "Inspect git diff",
    prompt: "Inspect the current git diff and explain what changed.",
  },
  {
    title: "Review & fix",
    prompt: "Find any bugs in this repository and propose a minimal, tested fix.",
  },
] as const;

export type ChatMessage =
  | {
      id: string;
      role: "user";
      content: string;
      timestamp: string;
    }
  | {
      id: string;
      role: "assistant";
      content: string;
      timestamp: string;
      steps?: number;
      latency_ms?: number;
      tokens_per_sec?: number;
    }
  | {
      id: string;
      role: "notice";
      tone: "error" | "warning" | "info";
      content: string;
      timestamp: string;
    };

export type TraceEntry = {
  step_num: number;
  tool: string;
  thought?: string;
  args: Record<string, unknown>;
  status: string;
  output?: string;
  diff?: string;
  edit_path?: string;
  edit_reason?: string;
  retries: number;
  latency_ms: number;
  tokens_per_sec: number;
  approved?: boolean | null;
};

export type EditProposal = {
  step_num: number;
  path: string;
  diff: string;
  reason: string;
};

export type RunMetrics = {
  status: string;
  steps: number;
  retries: number;
  total_latency_ms: number;
  avg_tokens_per_sec: number;
};

export type TraceStepRecord = {
  step_num: number;
  action: string;
  tool: string;
  args: Record<string, unknown>;
  status: string;
  retries: number;
  latency_ms: number;
  tokens_per_sec: number;
  approved?: boolean | null;
  result_preview: string;
};

export type RecentRun = {
  id: number;
  repo_path: string;
  model: string;
  question: string;
  status: string;
  total_steps: number;
  total_latency_ms: number;
  created_at: string;
  steps: TraceStepRecord[];
};

export type AgentEvent = Record<string, unknown> & { type: string };

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatArgs(args: Record<string, unknown>): string {
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return String(args);
  }
}

export function countDiffChanges(diff: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
  }
  return { added, removed };
}

export function statusTone(status: string): {
  badge: string;
  dot: string;
  label: string;
} {
  switch (status) {
    case "running":
      return {
        badge: "border-[#2f5140] bg-[#14231c] text-[#8be6ae]",
        dot: "bg-[#6ee7a0] animate-pulse",
        label: "running",
      };
    case "approved":
      return {
        badge: "border-[#2a5438] bg-[#14251a] text-[#8ef0af]",
        dot: "bg-[#6ee7a0]",
        label: "approved",
      };
    case "completed":
    case "success":
      return {
        badge: "border-[#284733] bg-[#132018] text-[#9de3b4]",
        dot: "bg-[#6ee7a0]",
        label: status,
      };
    case "awaiting_approval":
      return {
        badge: "border-[#5d4720] bg-[#261f12] text-[#f6cd81]",
        dot: "bg-[#f5c16c] animate-pulse",
        label: "approval",
      };
    case "rejected":
      return {
        badge: "border-[#5c322e] bg-[#261716] text-[#f8aba4]",
        dot: "bg-[#f38b82]",
        label: "rejected",
      };
    case "max_steps":
      return {
        badge: "border-[#5b4721] bg-[#241e13] text-[#f5c879]",
        dot: "bg-[#f5c16c]",
        label: "max steps",
      };
    case "error":
      return {
        badge: "border-[#5e302d] bg-[#261615] text-[#f9a8a1]",
        dot: "bg-[#f38b82]",
        label: "error",
      };
    default:
      return {
        badge: "border-[#313a34] bg-[#1a201c] text-[#b4c0b7]",
        dot: "bg-[#87948a]",
        label: status,
      };
  }
}
