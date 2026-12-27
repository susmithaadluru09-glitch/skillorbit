import { useEffect, useState } from "react";
import { RotateCcw, Sliders, TrendingUp } from "lucide-react";
import { simulateWhatIf } from "@/lib/api";
import type {
  RoleMatchItem,
  RoleSkillEntry,
  SkillProficiencyItem,
  WhatIfSimulationResponse,
} from "@/types/api";

interface WhatIfSimulatorProps {
  studentId: string;
  activeRole: string;
  activeRoleName: string;
  baselineMatch: number;
  gaps: RoleSkillEntry[];
  roleMatches: RoleMatchItem[];
  allSkills: SkillProficiencyItem[];
}

export function WhatIfSimulator({
  studentId,
  activeRole,
  activeRoleName,
  baselineMatch,
  gaps,
  roleMatches,
  allSkills,
}: WhatIfSimulatorProps) {
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  const [targetLevel, setTargetLevel] = useState<number>(85);
  const [simResult, setSimResult] = useState<WhatIfSimulationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset selections when student or role changes
  useEffect(() => {
    setSelectedSkillIds([]);
    setSimResult(null);
  }, [studentId, activeRole]);

  useEffect(() => {
    if (selectedSkillIds.length === 0) {
      setSimResult(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    simulateWhatIf(
      studentId,
      selectedSkillIds.map((skill_id) => ({ skill_id, proficiency: targetLevel })),
      activeRole,
    )
      .then((data) => {
        if (!cancelled) setSimResult(data);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Simulation failed.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId, activeRole, selectedSkillIds, targetLevel]);

  const toggleSkill = (sid: string) => {
    setSelectedSkillIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid],
    );
  };

  // Prioritize target-role gap skills first, then any skills below targetLevel
  const candidateSkills = [
    ...gaps.map((g) => ({
      skill_id: g.skill_id,
      skill_name: g.skill_name,
      current: g.confidence === "None" ? null : g.proficiency,
      required: g.required_level,
      isGap: true,
    })),
    ...allSkills
      .filter((s) => !gaps.some((g) => g.skill_id === s.skill_id) && (!s.has_data || s.proficiency < targetLevel))
      .slice(0, 10)
      .map((s) => ({
        skill_id: s.skill_id,
        skill_name: s.skill_name,
        current: s.has_data ? s.proficiency : null,
        required: null,
        isGap: false,
      })),
  ];

  const displayedMatch = simResult ? simResult.simulated_match : baselineMatch;
  const displayedDelta = simResult ? simResult.match_delta : 0;

  return (
    <section className="space-y-6">
      <div className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 border-b border-[#232C3A] pb-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-[#FFB547]">
              <Sliders className="h-4 w-4" aria-hidden="true" />
              <span>Counterfactual Sandbox (No database changes saved)</span>
            </div>
            <h2 className="mt-1 font-display text-3xl text-[#F3EFE6]">
              What-If Career Match Simulator
            </h2>
            <p className="mt-1 text-sm text-[#9AA5B5]">
              Select skills to master for <span className="text-[#F3EFE6]">{activeRoleName}</span>{" "}
              and watch your role match percentages and remaining path update in real time.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="well px-4 py-3 text-right">
              <div className="text-xs text-[#9AA5B5]">Simulated {activeRoleName} match</div>
              <div className="mt-0.5 flex items-baseline justify-end gap-2">
                <span
                  data-testid="whatif-simulated-match"
                  className="font-mono-tabular text-2xl font-semibold text-[#3FD8C2]"
                >
                  {displayedMatch.toFixed(1)}%
                </span>
                {displayedDelta > 0 && (
                  <span className="font-mono-tabular text-xs font-semibold text-[#FFB547]">
                    +{displayedDelta.toFixed(1)}%
                  </span>
                )}
              </div>
            </div>

            {selectedSkillIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedSkillIds([])}
                className="inline-flex h-9 items-center gap-1.5 well px-3 text-xs text-[#9AA5B5] hover:text-[#F3EFE6]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Target Mastery Slider */}
        <div className="mt-4 flex flex-col gap-2 well p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <label htmlFor="whatif-target-slider" className="text-xs font-semibold text-[#F3EFE6]">
              Simulated mastery score for chosen skills:{" "}
              <span className="font-mono-tabular text-[#FFB547]">{targetLevel} / 100</span>
            </label>
            <p className="text-xs text-[#9AA5B5]">
              Adjust to see how partial progress (e.g. 70) vs full mastery (90+) impacts all 8 roles.
            </p>
          </div>
          <input
            id="whatif-target-slider"
            type="range"
            min={50}
            max={100}
            step={5}
            value={targetLevel}
            onChange={(e) => setTargetLevel(Number(e.target.value))}
            className="w-full accent-[#FFB547] sm:w-56"
          />
        </div>

        {error && (
          <p role="alert" className="mt-3 text-xs text-[#FF6B6B]">
            {error}
          </p>
        )}

        {/* Skill Pickers & Live Role Deltas */}
        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9AA5B5]">
              Pick skills to simulate ({selectedSkillIds.length} selected)
            </h3>
            <div className="mt-3 max-h-[480px] space-y-2 overflow-y-auto pr-1">
              {candidateSkills.map((sk) => {
                const checked = selectedSkillIds.includes(sk.skill_id);
                return (
                  <label
                    key={sk.skill_id}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs transition-colors ${
                      checked
                        ? "border-[#3FD8C2] bg-[#3FD8C2]/10"
                        : "border-[#232C3A] bg-[#0A0E14] hover:border-[#3A4659]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSkill(sk.skill_id)}
                        data-testid={`whatif-skill-${sk.skill_id}`}
                        className="h-4 w-4 rounded border-[#232C3A] accent-[#3FD8C2]"
                      />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#F3EFE6]">{sk.skill_name}</div>
                        <div className="text-xs text-[#9AA5B5]">
                          {sk.isGap ? `Target ${Math.round(sk.required ?? 75)}` : "Additional skill"}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono-tabular text-[#9AA5B5]">
                      {sk.current === null ? "No data" : `${Math.round(sk.current)}`} →{" "}
                      <span className={checked ? "font-semibold text-[#3FD8C2]" : ""}>
                        {targetLevel}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9AA5B5]">
                Impact across all 8 career roles
              </h3>
              {loading && <span className="text-xs text-[#FFB547]">Simulating...</span>}
            </div>

            {!simResult ? (
              <div className="mt-3 space-y-2.5">
                {roleMatches.map((r) => (
                  <div key={r.role_id} className="well px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#F3EFE6]">{r.role_name}</span>
                      <span className="font-mono-tabular text-[#9AA5B5]">{r.match_pct.toFixed(1)}% today</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#1A2230]">
                      <div className="h-full rounded-full bg-[#3FD8C2]" style={{ width: `${r.match_pct}%` }} />
                    </div>
                  </div>
                ))}
                <p className="text-xs text-[#9AA5B5]">Tick skills to see how each match would change.</p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {simResult.role_deltas.map((rd) => (
                  <div
                    key={rd.role_id}
                    className="well px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#F3EFE6]">{rd.role_name}</span>
                      <div className="flex items-center gap-2 font-mono-tabular">
                        <span className="text-[#9AA5B5]">{rd.baseline_pct.toFixed(1)}%</span>
                        <span className="text-[#F3EFE6]">→ {rd.simulated_pct.toFixed(1)}%</span>
                        {rd.delta > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-[#3FD8C2]/15 px-1.5 py-0.5 text-xs font-semibold text-[#3FD8C2]">
                            <TrendingUp className="h-3 w-3" aria-hidden="true" />+
                            {rd.delta.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

                <div className="rounded-lg border border-[#FFB547]/35 bg-[#FFB547]/10 p-3 text-xs text-[#F3EFE6]">
                  Remaining gaps: <strong className="font-mono-tabular">{simResult.remaining_gaps.length}</strong>{" "}
                  · Updated path: <strong className="font-mono-tabular">{simResult.simulated_learning_path.length}</strong>{" "}
                  steps ({simResult.simulated_total_hours}h)
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
