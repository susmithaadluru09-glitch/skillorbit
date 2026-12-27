import { AlertTriangle, CheckCircle2, CircleDashed, TrendingUp } from "lucide-react";
import type { SkillStatus } from "@/types/api";

interface StatusBadgeProps {
  status: SkillStatus;
  proficiency?: number | null;
  hasData?: boolean;
  compact?: boolean;
}

const STATUS_CONFIG: Record<
  SkillStatus,
  { label: string; border: string; bg: string; text: string; Icon: typeof CheckCircle2 }
> = {
  mastered: {
    label: "Mastered",
    border: "border-[#3FD8C2]/40",
    bg: "bg-[#3FD8C2]/10",
    text: "text-[#3FD8C2]",
    Icon: CheckCircle2,
  },
  developing: {
    label: "Developing",
    border: "border-[#FFB547]/40",
    bg: "bg-[#FFB547]/10",
    text: "text-[#FFB547]",
    Icon: TrendingUp,
  },
  gap: {
    label: "Gap",
    border: "border-[#FF6B6B]/40",
    bg: "bg-[#FF6B6B]/10",
    text: "text-[#FF6B6B]",
    Icon: AlertTriangle,
  },
  no_data: {
    label: "No data",
    border: "border-[#232C3A]",
    bg: "bg-[#121822]",
    text: "text-[#9AA5B5]",
    Icon: CircleDashed,
  },
  neutral: {
    label: "Unassessed",
    border: "border-[#232C3A]",
    bg: "bg-[#121822]",
    text: "text-[#9AA5B5]",
    Icon: CircleDashed,
  },
};

export function StatusBadge({ status, proficiency, hasData = true, compact = false }: StatusBadgeProps) {
  const effectiveStatus = !hasData ? "no_data" : status;
  const cfg = STATUS_CONFIG[effectiveStatus] ?? STATUS_CONFIG.neutral;
  const { Icon } = cfg;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${cfg.border} ${cfg.bg} ${cfg.text}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
      {!compact && hasData && proficiency !== null && proficiency !== undefined && (
        <span className="font-mono-tabular text-xs opacity-90">
          {Math.round(proficiency)}/100
        </span>
      )}
    </span>
  );
}

export function formatScore(proficiency: number | null | undefined, hasData?: boolean): string {
  if (!hasData || proficiency === null || proficiency === undefined) {
    return "No data";
  }
  return `${Math.round(proficiency)} / 100`;
}
