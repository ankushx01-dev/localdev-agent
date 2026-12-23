import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function BaseIcon({ className = "h-4 w-4", children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function IconBrand(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m7.5 10 2.5 2-2.5 2" />
      <path d="M12.5 14h4" />
    </BaseIcon>
  );
}

export function IconFolder(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
    </BaseIcon>
  );
}

export function IconFile(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </BaseIcon>
  );
}

export function IconGitDiff(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="18" cy="18" r="2.2" />
      <path d="M6 8.2V16a2 2 0 0 0 2 2h4" />
      <path d="M13 6h3a2 2 0 0 1 2 2v7.8" />
      <path d="m14.5 4.5-2 1.5 2 1.5" />
    </BaseIcon>
  );
}

export function IconFlask(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M10 3v5l-5 9.5A2 2 0 0 0 6.8 20h10.4a2 2 0 0 0 1.8-2.5L14 8V3" />
      <path d="M8.5 3h7" />
      <path d="M7.5 14h9" />
    </BaseIcon>
  );
}

export function IconEdit(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </BaseIcon>
  );
}

export function IconListTree(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M4 6h16" />
      <path d="M8 12h12" />
      <path d="M8 18h12" />
      <circle cx="4.5" cy="12" r="0.7" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="18" r="0.7" fill="currentColor" stroke="none" />
    </BaseIcon>
  );
}

export function IconTerminal(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="m5 8 4 4-4 4" />
      <path d="M11 16h8" />
    </BaseIcon>
  );
}

export function IconShield(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M12 3 5 6v6c0 4.6 3.1 8 7 9 3.9-1 7-4.4 7-9V6z" />
      <path d="m9.5 12 1.8 1.8 3.7-3.8" />
    </BaseIcon>
  );
}

export function IconArrowUp(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M12 19V5" />
      <path d="m6 11 6-6 6 6" />
    </BaseIcon>
  );
}

export function IconCheck(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </BaseIcon>
  );
}

export function IconX(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </BaseIcon>
  );
}

export function IconChevronRight(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="m9 6 6 6-6 6" />
    </BaseIcon>
  );
}

export function IconRefresh(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M20 11a8 8 0 1 0 2 5.3" />
      <path d="M20 4v7h-7" />
    </BaseIcon>
  );
}

export function IconCopy(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </BaseIcon>
  );
}

export function IconClock(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </BaseIcon>
  );
}

export function IconTrash(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M7 7l1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12" />
    </BaseIcon>
  );
}

export function IconAlert(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
      <path d="M10.3 3.9 2.4 17.5A1.9 1.9 0 0 0 4.1 20h15.8a1.9 1.9 0 0 0 1.7-2.5L13.7 3.9a1.9 1.9 0 0 0-3.4 0z" />
    </BaseIcon>
  );
}

export function IconActivity(props: IconProps) {
  return (
    <BaseIcon {...props}>
      <path d="M3 12h4l3-7 4 14 3-7h4" />
    </BaseIcon>
  );
}

export function ToolIcon({ tool, className = "h-3.5 w-3.5" }: { tool: string; className?: string }) {
  switch (tool) {
    case "list_files":
      return <IconListTree className={className} />;
    case "read_file":
      return <IconFile className={className} />;
    case "git_diff":
      return <IconGitDiff className={className} />;
    case "run_pytest":
      return <IconFlask className={className} />;
    case "propose_edit":
      return <IconEdit className={className} />;
    case "final":
      return <IconCheck className={className} />;
    default:
      return <IconTerminal className={className} />;
  }
}
