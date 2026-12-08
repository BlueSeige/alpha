// Browser-safe. One mapping from a status word (PENDING, APPROVED, OPEN, ...) to a tone and an icon name, used by StatusPill.

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";
export type StatusIcon = "check" | "clock" | "x" | "dot" | "flag" | "snowflake" | "ban" | "shield";

type StatusStyle = { tone: StatusTone; icon: StatusIcon; label: string };

const STYLES: Record<string, StatusStyle> = {
  PENDING: { tone: "warning", icon: "clock", label: "Pending" },
  REQUESTED: { tone: "warning", icon: "clock", label: "Requested" },
  IN_REVIEW: { tone: "warning", icon: "clock", label: "In review" },
  NOT_SUBMITTED: { tone: "neutral", icon: "dot", label: "Not submitted" },
  COMPLETED: { tone: "success", icon: "check", label: "Completed" },
  CONFIRMED: { tone: "success", icon: "check", label: "Confirmed" },
  APPROVED: { tone: "success", icon: "check", label: "Approved" },
  VERIFIED: { tone: "success", icon: "shield", label: "Verified" },
  ACTIVE: { tone: "success", icon: "check", label: "Active" },
  COPYING: { tone: "success", icon: "check", label: "Copying" },
  DECLINED: { tone: "danger", icon: "x", label: "Declined" },
  REJECTED: { tone: "danger", icon: "x", label: "Rejected" },
  FAILED: { tone: "danger", icon: "x", label: "Failed" },
  SUSPENDED: { tone: "danger", icon: "ban", label: "Suspended" },
  OPEN: { tone: "info", icon: "dot", label: "Open" },
  CLOSED: { tone: "neutral", icon: "flag", label: "Closed" },
  CANCELLED: { tone: "neutral", icon: "ban", label: "Cancelled" },
  FROZEN: { tone: "info", icon: "snowflake", label: "Frozen" },
};

const titleCase = (status: string) => {
  const text = status.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Unknown statuses fall back to a neutral pill with a readable label, so a new enum value never breaks a page. */
export function statusStyle(status: string): StatusStyle {
  return STYLES[status.toUpperCase()] ?? { tone: "neutral", icon: "dot", label: titleCase(status) };
}

export const TONE_CLASS: Record<StatusTone, string> = {
  success: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  warning: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  danger: "border-red-500/30 bg-red-500/10 text-red-300",
  info: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  neutral: "border-border bg-secondary text-muted-foreground",
};
