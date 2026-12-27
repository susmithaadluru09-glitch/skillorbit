import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { fetchPublicCohort, fetchShowcaseStudent } from "@/lib/api";
import { canUseWebGL, useMediaQuery } from "@/lib/environment";
import { stepStatus, STATUS_HEX } from "@/lib/status";
import type { ConstellationResponse, PublicCohort, RoleSkillEntry, ShowcaseStudent } from "@/types/api";
import { EvidenceStack } from "./EvidenceStack";
import { NearViewport } from "./NearViewport";
import { ScoreBar } from "./ScoreBar";
import { SkillMapExplorer } from "./SkillMapExplorer";

const CohortTerrain3D = lazy(() => import("./CohortTerrain3D"));

interface LandingSectionsProps {
  constellation: ConstellationResponse;
  onExploreStudent: (studentId?: string) => void;
  onExploreFaculty: () => void;
}

const PREVIEW_STUDENTS = ["STU-0001", "STU-0004", "STU-0010"];
const WRAP = "mx-auto max-w-[1320px] px-5 sm:px-8";
const HEADING = "font-display text-[clamp(2.9rem,6.4vw,6rem)] leading-[0.92] tracking-[-0.025em] text-text";
const LEAD = "max-w-[52ch] text-lg leading-relaxed text-[#CFC8BA]";

function Offline({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="panel p-7">
      <p className="text-lg text-text">Live data isn&apos;t loading.</p>
      <p className="mt-1 text-base text-muted">The server may still be starting. Wait a minute, then try again.</p>
      <button type="button" onClick={onRetry} className="btn-primary mt-5 h-10 px-5 text-sm">Try again</button>
    </div>
  );
}

const entryStatus = (e: RoleSkillEntry) =>
  e.confidence === "None" ? "no_data" : e.gap <= 0 ? "mastered" : e.proficiency >= 55 ? "developing" : "gap";

export function LandingSections({ constellation, onExploreStudent, onExploreFaculty }: LandingSectionsProps) {
  const [studentId, setStudentId] = useState(PREVIEW_STUDENTS[0]);
  const [dash, setDash] = useState<ShowcaseStudent | null>(null);
  const [dashFailed, setDashFailed] = useState(false);
  const [roleId, setRoleId] = useState<string | null>(null);
  const [cohort, setCohort] = useState<PublicCohort | null>(null);
  const [cohortFailed, setCohortFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const compact = useMediaQuery("(max-width: 767px)");
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const webgl = useMemo(() => canUseWebGL(), []);

  useEffect(() => {
    let cancelled = false;
    setDashFailed(false);
    fetchShowcaseStudent(studentId)
      .then((data) => { if (!cancelled) { setDash(data); setRoleId(data.active_role); } })
      .catch(() => { if (!cancelled) setDashFailed(true); });
    return () => { cancelled = true; };
  }, [studentId, attempt]);

  useEffect(() => {
    let cancelled = false;
    setCohortFailed(false);
    fetchPublicCohort()
      .then((data) => { if (!cancelled) setCohort(data); })
      .catch(() => { if (!cancelled) setCohortFailed(true); });
    return () => { cancelled = true; };
  }, [attempt]);

  const role = dash?.role_matches.find((r) => r.role_id === roleId) ?? dash?.active_role_match ?? null;
  // The clearest worked example is the skill with the most kinds of evidence behind it.
  const example = useMemo(
    () => (dash ? [...dash.skills].sort((a, b) => b.sources_present.length - a.sources_present.length || b.evidence_count - a.evidence_count)[0] : null),
    [dash],
  );
  const requirements = useMemo(
    () => (dash ? [...dash.active_role_match.missing_skills, ...dash.active_role_match.met_skills].sort((a, b) => b.weight - a.weight).slice(0, 6) : []),
    [dash],
  );
  const mostShared = Math.max(1, ...(cohort?.common_gaps ?? []).map((g) => g.students_with_gap));
  const waiting = <div className="panel min-h-72 animate-pulse p-7 text-base text-muted">Loading the live numbers…</div>;

  return (
    <div className="bg-bg text-text">
      <section id="how-it-works" className={`${WRAP} scroll-mt-20 pb-28 pt-32`}>
        <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr] lg:items-end">
          <h2 className={HEADING}>Nothing here is a guess.</h2>
          <p className={LEAD}>
            Every score, match and step is calculated from a student&apos;s own records. Here is the working,
            using {dash ? `${dash.student.name}'s` : "a sample student's"} real numbers from the demo.
          </p>
        </div>

        {dashFailed && !dash ? (
          <div className="mt-16"><Offline onRetry={retry} /></div>
        ) : (
          <ol className="mt-20 space-y-28">
            <li className="grid items-center gap-10 lg:grid-cols-[1fr_1.35fr]">
              <div>
                <h3 className="font-display text-5xl leading-none sm:text-6xl">1. Weigh the evidence</h3>
                <p className={`mt-5 ${LEAD}`}>
                  Assessments count for half, projects for 30% and courses for 20%. A record loses half its
                  influence every 60 days, so what you can do now matters most.
                </p>
              </div>
              {example ? <EvidenceStack skill={example} /> : waiting}
            </li>
            <li className="grid items-center gap-10 lg:grid-cols-[1.35fr_1fr]">
              <div className="panel order-2 p-6 sm:p-9 lg:order-1">
                {dash ? (
                  <>
                    <p className="font-display text-3xl">{dash.active_role_match.role_name}</p>
                    <div className="mt-7 grid gap-x-10 gap-y-6 sm:grid-cols-2">
                      {requirements.map((r) => (
                        <ScoreBar key={r.skill_id} label={r.skill_name} score={r.confidence === "None" ? null : r.proficiency} target={r.required_level} status={entryStatus(r)} />
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-muted">Loading the live numbers…</p>
                )}
              </div>
              <div className="order-1 lg:order-2">
                <h3 className="font-display text-5xl leading-none sm:text-6xl">2. Measure the gap</h3>
                <p className={`mt-5 ${LEAD}`}>
                  Each role sets a target for every skill it needs, shown by the white pin. The distance from the
                  bar to the pin is the gap, and skills that matter more to the role count for more.
                </p>
              </div>
            </li>
            <li className="grid items-center gap-10 lg:grid-cols-[1fr_1.35fr]">
              <div>
                <h3 className="font-display text-5xl leading-none sm:text-6xl">3. Put the foundations first</h3>
                <p className={`mt-5 ${LEAD}`}>
                  The gaps are sorted so nothing ever appears before the skills it depends on, even through a chain
                  of several. Each step comes with a free resource that has been checked.
                </p>
              </div>
              <ol className="relative">
                <span aria-hidden="true" className="still-pole absolute bottom-6 left-[1.4rem] top-6 w-1" />
                {(dash?.learning_path ?? constellation.learning_path).slice(0, 5).map((s) => (
                  <li key={s.skill_id} className="relative flex items-center gap-5 py-3">
                    <span className="z-10 grid h-12 w-12 shrink-0 place-items-center rounded-full border-2 bg-bg font-display text-2xl" style={{ borderColor: STATUS_HEX[stepStatus(s)] }}>
                      {s.step}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-display text-3xl leading-tight">{s.skill_name}</span>
                      <span className="block text-base text-muted">
                        {s.prerequisite_names.length ? `Builds on ${s.prerequisite_names.join(", ")}` : "A foundation, start any time"}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            </li>
          </ol>
        )}
      </section>

      <section id="skill-map-preview" className="scroll-mt-16 bg-[radial-gradient(ellipse_90%_60%_at_50%_0%,#1d140c,transparent)] py-28">
        <div className={WRAP}>
          <div className="mb-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className={HEADING}>Forty skills, one system.</h2>
              <p className={`mt-5 ${LEAD}`}>
                Foundations orbit closest to the centre. The further out a skill sits, the more it builds on, and
                the glowing route is the recommended path.
              </p>
            </div>
            <div role="group" aria-label="Choose a sample student" className="flex flex-wrap gap-2">
              {PREVIEW_STUDENTS.map((id) => (
                <button key={id} type="button" aria-pressed={studentId === id} onClick={() => setStudentId(id)}
                  className={`h-10 rounded-full border px-4 text-sm font-semibold transition-colors ${studentId === id ? "border-accent bg-accent text-bg" : "border-[#3A465A] text-[#CFC8BA] hover:border-accent"}`}>
                  {id}
                </button>
              ))}
            </div>
          </div>
          <SkillMapExplorer
            nodes={dash?.constellation.nodes ?? constellation.nodes}
            edges={dash?.constellation.edges ?? constellation.edges}
            categories={dash?.constellation.categories ?? constellation.categories}
            learningPath={dash?.learning_path ?? constellation.learning_path}
            title={dash ? `${dash.student.name}'s skill map` : "Skill map"}
            subtitle="Pick a planet to see its score, what it needs first and what it unlocks."
          />
        </div>
      </section>

      <section id="career-match-demo" className={`${WRAP} scroll-mt-20 py-28`}>
        <h2 className={`${HEADING} max-w-[14ch]`}>How close are you to the job?</h2>
        <p className={`mt-5 ${LEAD}`}>
          {dash ? dash.student.name : "The sample student"} measured against eight careers. Pick one to see what is missing.
        </p>
        {dash && role ? (
          <div className="mt-12 grid gap-10 lg:grid-cols-[1.05fr_1fr]">
            <ul>
              {dash.role_matches.map((r) => {
                const active = r.role_id === role.role_id;
                return (
                  <li key={r.role_id}>
                    <button type="button" aria-pressed={active} onClick={() => setRoleId(r.role_id)} className="group block w-full py-3.5 text-left">
                      <span className="flex items-baseline justify-between gap-4">
                        <span className={`font-display text-3xl leading-none transition-colors sm:text-[2.6rem] ${active ? "text-accent" : "text-text group-hover:text-accent"}`}>{r.role_name}</span>
                        <span className={`font-display text-3xl leading-none tabular-nums sm:text-4xl ${active ? "text-accent" : "text-muted"}`}>{Math.round(r.match_pct)}%</span>
                      </span>
                      <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-[#1B2432]" aria-hidden="true">
                        <span className={`block h-full rounded-full ${active ? "bg-accent" : "bg-[#5B6B84]"}`} style={{ width: `${Math.min(100, r.match_pct)}%` }} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="panel self-start p-6 sm:p-9 lg:sticky lg:top-24">
              <p className="font-display text-[clamp(6rem,11vw,10rem)] leading-[0.78] text-accent">{Math.round(role.match_pct)}%</p>
              <p className="mt-6 font-display text-3xl">{role.role_name}</p>
              <p className="mt-1 text-base text-muted">{role.summary}</p>
              <h3 className="mt-8 text-base font-semibold">
                {role.missing_skills.length ? `${role.missing_skills.length} skills still below target` : "Every target met"}
              </h3>
              <div className="mt-4 space-y-5">
                {role.missing_skills.slice(0, 5).map((m) => (
                  <ScoreBar key={m.skill_id} label={m.skill_name} score={m.confidence === "None" ? null : m.proficiency} target={m.required_level} status={entryStatus(m)} />
                ))}
              </div>
              <button type="button" onClick={() => onExploreStudent(studentId)} className="btn-primary mt-9 h-12 px-6 text-base">
                See your own dashboard
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-12">{dashFailed ? <Offline onRetry={retry} /> : waiting}</div>
        )}
      </section>

      <section id="faculty-insights" className="scroll-mt-16 border-t border-[#232C3A] bg-[linear-gradient(180deg,#0d131c,#0A0E14_70%)] py-28">
        <div className={WRAP}>
          <h2 className={`${HEADING} max-w-[13ch]`}>See the whole class at once.</h2>
          {cohort ? (
            <>
              <p className={`mt-5 ${LEAD}`}>
                {cohort.total_students} synthetic students across {cohort.programs.length} programs. On average they
                are {Math.round(cohort.avg_role_match)}% ready for their chosen role, and {cohort.flagged_count} show a
                sign that they need support.
              </p>
              {webgl && !still && !compact ? (
                <NearViewport className="mt-6 min-h-[500px]">
                  <Suspense fallback={<div className="h-[500px]" />}>
                    <CohortTerrain3D rows={cohort.heatmap} programs={cohort.programs} />
                  </Suspense>
                </NearViewport>
              ) : null}
              <div className="mt-14 grid gap-12 lg:grid-cols-2">
                <div>
                  <h3 className="font-display text-4xl">Gaps the class shares</h3>
                  <ul className="mt-6 space-y-5">
                    {[...cohort.common_gaps].sort((a, b) => b.students_with_gap - a.students_with_gap).slice(0, 5).map((g) => (
                      <li key={g.skill_id}>
                        <span className="flex justify-between gap-4 text-base"><span>{g.skill_name}</span><span className="tabular-nums text-muted">{g.students_with_gap} students</span></span>
                        <span className="mt-2 block h-2 rounded-full bg-[#1B2432]" aria-hidden="true">
                          <span className="block h-full rounded-full bg-gap" style={{ width: `${(g.students_with_gap / mostShared) * 100}%` }} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="font-display text-4xl">Groups that learn alike</h3>
                  <ul className="mt-6 divide-y divide-[#232C3A]">
                    {cohort.clusters.map((c) => (
                      <li key={c.cluster_id} className="flex items-baseline gap-5 py-3">
                        <span className="w-14 shrink-0 font-display text-4xl leading-none text-mastered">{c.student_count}</span>
                        <span className="text-base text-[#CFC8BA]">
                          strongest in <span className="text-text">{c.strongest_skills[0]?.skill_name}</span>, most room to grow in{" "}
                          <span className="text-text">{c.weakest_skills[0]?.skill_name}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
              <button type="button" onClick={onExploreFaculty} className="btn-primary mt-14 h-12 px-6 text-base">Open the faculty console</button>
            </>
          ) : (
            <div className="mt-10">{cohortFailed ? <Offline onRetry={retry} /> : waiting}</div>
          )}
        </div>
      </section>

      <section className="still-horizon relative px-5 pb-12 pt-48 text-center">
        <h2 className="mx-auto max-w-[11ch] font-display text-[clamp(3.6rem,10vw,9.5rem)] leading-[0.86] tracking-[-0.03em]">Start from where you are.</h2>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => onExploreStudent("STU-0001")} className="btn-primary h-13 px-7 text-base">Student sign in</button>
          <button type="button" onClick={onExploreFaculty} className="btn-ghost h-13 px-7 text-base">Faculty sign in</button>
        </div>
        <footer className="mx-auto mt-40 max-w-[70ch] text-sm text-[#B4BECD]">
          SkillOrbit is a college project. All 300 students are synthetic, and no real student records are stored.
        </footer>
      </section>
    </div>
  );
}
