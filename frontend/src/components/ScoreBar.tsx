import { STATUS_HEX } from "@/lib/status";
import type { SkillStatus } from "@/types/api";

interface ScoreBarProps {
  label: string;
  /** null when the skill has never been assessed. */
  score: number | null;
  target?: number;
  status: SkillStatus;
  note?: string;
}

/** The hero's ring gauge laid flat: fill is the score, pin is the target, dashes mean no data. */
export function ScoreBar({ label, score, target, status, note }: ScoreBarProps) {
  // Rounding 87.6 up to a target of 88 would look like the target was met.
  const belowTarget = score !== null && target !== undefined && score < target;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 truncate text-base text-[#F3EFE6]">{label}</span>
        <span className="shrink-0 text-sm tabular-nums text-[#9AA5B5]">
          <span className="font-semibold" style={{ color: STATUS_HEX[status] }}>{score === null ? "No data" : belowTarget ? Math.floor(score) : Math.round(score)}</span>
          {target !== undefined && <> of {Math.round(target)}</>}
        </span>
      </div>
      <div className="relative mt-2 h-2" aria-hidden="true">
        <div
          className="absolute inset-0 rounded-full"
          style={score === null ? { background: "repeating-linear-gradient(90deg,#3A465A 0 5px,transparent 5px 10px)" } : { background: "#1B2432", boxShadow: "inset 0 1px 2px #000a" }}
        />
        {score !== null && (
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.min(100, score)}%`, background: `linear-gradient(180deg, #ffffff55, transparent 60%), ${STATUS_HEX[status]}` }} />
        )}
        {target !== undefined && <div className="absolute -top-1 h-4 w-[3px] rounded-full bg-[#F3EFE6] shadow-[0_0_0_2px_#0A0E14]" style={{ left: `calc(${Math.min(100, target)}% - 1.5px)` }} />}
      </div>
      {note && <p className="mt-1.5 text-sm text-[#9AA5B5]">{note}</p>}
    </div>
  );
}
