import { useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, Clock, ExternalLink } from "lucide-react";
import { fetchStudyPlanner } from "@/lib/api";
import type { StudyPlannerResponse } from "@/types/api";

interface WeeklyStudyPlannerProps {
  studentId: string;
  activeRole: string;
  activeRoleName: string;
}

export function WeeklyStudyPlanner({
  studentId,
  activeRole,
  activeRoleName,
}: WeeklyStudyPlannerProps) {
  const [hoursPerWeek, setHoursPerWeek] = useState<number>(8);
  const [planner, setPlanner] = useState<StudyPlannerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchStudyPlanner(studentId, hoursPerWeek, activeRole)
      .then((res) => {
        if (!cancelled) setPlanner(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to compute plan.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [studentId, activeRole, hoursPerWeek]);

  return (
    <section className="space-y-6">
      <div className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 border-b border-[#232C3A] pb-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#3FD8C2]">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              <span>Prerequisite-safe Weekly Schedule</span>
            </div>
            <h2 className="mt-1 font-display text-3xl text-[#F3EFE6]">
              Weekly Study Planner for {activeRoleName}
            </h2>
            <p className="mt-1 text-sm text-[#9AA5B5]">
              Packs your topologically sorted learning path into realistic weekly blocks from your
              available study hours.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="well px-4 py-3 text-right">
              <div className="text-xs text-[#9AA5B5]">Estimated completion</div>
              <div
                data-testid="planner-total-weeks"
                className="mt-0.5 font-mono-tabular text-2xl font-semibold text-[#FFB547]"
              >
                {planner ? `${planner.total_weeks} weeks` : "—"}
              </div>
              <div className="text-xs text-[#9AA5B5]">
                {planner ? `${planner.total_hours}h total` : ""}
              </div>
            </div>
          </div>
        </div>

        {/* Hours slider */}
        <div className="mt-4 flex flex-col gap-3 well p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <label htmlFor="planner-hours-slider" className="text-xs font-semibold text-[#F3EFE6]">
              Available study hours per week:{" "}
              <span className="font-mono-tabular text-[#3FD8C2]">{hoursPerWeek}h / week</span>
            </label>
            <p className="text-xs text-[#9AA5B5]">
              Slide between 2h and 35h per week to rebalance the timeline.
            </p>
          </div>
          <input
            id="planner-hours-slider"
            type="range"
            min={2}
            max={35}
            step={1}
            value={hoursPerWeek}
            onChange={(e) => setHoursPerWeek(Number(e.target.value))}
            className="w-full accent-[#3FD8C2] sm:w-56"
          />
        </div>

        {error && (
          <p role="alert" className="mt-4 text-xs text-[#FF6B6B]">
            {error}
          </p>
        )}

        {loading && !planner ? (
          <p className="mt-6 text-sm text-[#9AA5B5]">Building weekly study plan...</p>
        ) : planner && planner.weeks.length === 0 ? (
          <div className="mt-6 rounded-xl border border-[#3FD8C2]/40 bg-[#0A0E14] p-6 text-center text-sm text-[#3FD8C2]">
            All target role skills are met—zero study hours remaining.
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {planner?.weeks.map((wk) => {
              const utilPct = Math.min(100, Math.round((wk.allocated_hours / planner.hours_per_week) * 100));
              return (
                <article
                  key={wk.week}
                  className="well p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-2xl text-[#F3EFE6]">Week {wk.week}</span>
                    <span className="inline-flex items-center gap-1 font-mono-tabular text-xs text-[#FFB547]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {wk.allocated_hours}h / {planner.hours_per_week}h
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#121822]">
                    <div
                      className="h-full rounded-full bg-[#3FD8C2]"
                      style={{ width: `${utilPct}%` }}
                    />
                  </div>

                  <div className="mt-4 space-y-2.5">
                    {wk.items.map((item, idx) => (
                      <div
                        key={`${wk.week}-${item.skill_id}-${idx}`}
                        className="rounded-lg border border-[#232C3A] bg-[#121822] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#F3EFE6]">
                            Step {item.step}: {item.skill_name}
                          </span>
                          <span className="font-mono-tabular text-[#3FD8C2]">
                            {item.hours_this_week}h
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9AA5B5]">
                          <span>
                            {item.completed_this_week ? (
                              <span className="inline-flex items-center gap-1 text-[#3FD8C2]">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                Completes skill
                              </span>
                            ) : (
                              "Continues next week"
                            )}
                          </span>
                          <a
                            href={item.resource_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#FFB547] hover:underline"
                          >
                            <span>{item.resource_title}</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
