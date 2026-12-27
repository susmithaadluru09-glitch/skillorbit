import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import { fetchTutor } from "@/lib/api";
import { BEHAVIOURS, PATHWAYS, percent } from "@/lib/tutor";
import type { TutorState } from "@/types/api";
import { TutorPractice } from "./TutorPractice";

interface AdaptiveTutorProps {
  studentId: string;
  studentName: string;
  /** Only the student answers questions; faculty watch the results. */
  canAnswer: boolean;
}

/** Where a chance falls on the three pathways, with the limits marked. */
function ZoneGauge({ chance, limits }: { chance: number; limits: TutorState["limits"] }) {
  const low = limits.remediate_below * 100;
  const high = limits.advance_above * 100;
  return (
    <div className="mt-5" role="img" aria-label={`${percent(chance)} chance of a right answer. Below ${low}% is remediation, ${low}% to ${high}% is scaffolding, above ${high}% is advancement.`}>
      <div className="relative h-3">
        <div className="flex h-3 gap-[3px] overflow-hidden rounded-full">
          <span style={{ width: `${low}%`, background: `${PATHWAYS.remediation.color}66` }} />
          <span style={{ width: `${high - low}%`, background: `${PATHWAYS.scaffolding.color}66` }} />
          <span className="flex-1" style={{ background: `${PATHWAYS.advancement.color}66` }} />
        </div>
        <span className="absolute -top-1.5 h-6 w-1 rounded-full bg-[#F3EFE6] shadow-[0_0_0_3px_#0A0E14]" style={{ left: `calc(${Math.min(99, chance * 100)}% - 2px)` }} />
      </div>
      <div className="relative mt-2 h-5 text-xs text-muted">
        <span className="absolute left-0">0</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${low}%` }}>{low}%</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${high}%` }}>{high}%</span>
        <span className="absolute right-0">100%</span>
      </div>
    </div>
  );
}

function NextStep({ decision, limits }: { decision: NonNullable<TutorState["decision"]>; limits: TutorState["limits"] }) {
  const way = PATHWAYS[decision.pathway];
  const back = decision.pathway === "remediation";
  return (
    <section aria-labelledby="tutor-next" className="panel p-5 sm:p-6" data-testid="tutor-decision">
      <h2 id="tutor-next" className="font-display text-3xl">Next: {decision.target_name}</h2>
      <p className="mt-2 text-base"><span className="font-semibold" style={{ color: way.color }}>{way.label}</span>: {way.plain}</p>
      <ZoneGauge chance={decision.current_chance} limits={limits} />
      <p className="mt-3 max-w-prose text-sm leading-relaxed">{decision.reason}</p>
      {decision.trail.length > 1 && (
        <ol className="mt-4 flex flex-wrap items-center gap-2 text-sm" aria-label={back ? "Traced back through what it builds on" : "Next in the skill map"}>
          {decision.trail.map((s, i) => (
            <li key={s.skill_id} className="flex items-center gap-2">
              {i > 0 && (back ? <ArrowLeft className="h-4 w-4 text-muted" aria-hidden="true" /> : <ArrowRight className="h-4 w-4 text-muted" aria-hidden="true" />)}
              <span className="well px-3 py-2">{s.skill_name} <span className="tabular-nums text-muted">{percent(s.chance)}</span></span>
            </li>
          ))}
        </ol>
      )}
      {decision.evidence.length > 0 && (
        <p className="mt-4 text-sm text-muted">
          Past practice that weighed most: {decision.evidence.map((e) => `${e.skill_name} (${percent(e.share)})`).join(", ")}.
        </p>
      )}
    </section>
  );
}

function Behaviour({ items, title }: { items: TutorState["behaviour"]; title: string }) {
  return (
    <section aria-labelledby="tutor-behaviour" className="panel p-5 sm:p-6" data-testid="tutor-behaviour">
      <h2 id="tutor-behaviour" className="font-display text-2xl">{title}</h2>
      <ul className="mt-4 space-y-5">
        {items.map((b) => {
          const text = BEHAVIOURS[b.id];
          return (
            <li key={b.id}>
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-medium">{text.label}</span>
                <span className="text-sm font-semibold tabular-nums">{b.observed === null ? <span className="font-normal text-muted">No data</span> : <>{b.observed}<span className="font-normal text-muted"> of 100</span></>}</span>
              </div>
              <div className="mt-2 h-2 rounded-full bg-[#0A0E14]" aria-hidden="true">
                {b.observed !== null && <div className="h-2 rounded-full bg-[#3FD8C2]" style={{ width: `${b.observed}%` }} />}
              </div>
              <p className="mt-1.5 text-sm text-muted">
                {b.observed === null ? text.missing : `${text.plain}. Seen in ${b.evidence} ${b.evidence === 1 ? "answer" : "answers"}${b.score === null ? "" : `; the model expects ${b.score} next`}.`}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SkillChances({ skills, onPractise }: { skills: TutorState["skills"]; onPractise?: (id: string) => void }) {
  const [everything, setEverything] = useState(false);
  const shown = skills.filter((s) => everything || s.in_career).sort((a, b) => a.chance - b.chance);
  return (
    <section aria-labelledby="tutor-skills" className="panel p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="tutor-skills" className="font-display text-2xl">Chance of a right answer</h2>
          <p className="mt-1 text-sm text-muted">Predicted for a medium question today. This is separate from marks and targets.</p>
        </div>
        <button type="button" onClick={() => setEverything(!everything)} className="btn-ghost h-9 px-4 text-sm">
          {everything ? "Only career skills" : `All ${skills.length} skills`}
        </button>
      </div>
      <ul className="mt-4 grid gap-x-8 sm:grid-cols-2">
        {shown.map((s) => (
          <li key={s.skill_id} className="flex items-center gap-3 border-t border-[#232C3A] py-3 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block">{s.skill_name}</span>
              <span className="block text-muted"><span style={{ color: PATHWAYS[s.pathway].color }}>{PATHWAYS[s.pathway].label}</span>, {s.answers === 0 ? "not practised yet" : `${s.answers} practised`}</span>
            </span>
            <span className="font-semibold tabular-nums">{percent(s.chance)}</span>
            {onPractise && <button type="button" onClick={() => onPractise(s.skill_id)} aria-label={`Practise ${s.skill_name}`} className="btn-ghost h-9 px-3 text-sm">Practise</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

const DIFFICULTY = ["", "Easy", "Medium", "Hard"];

function Recent({ items, simulated }: { items: TutorState["recent"]; simulated: number }) {
  return (
    <section aria-labelledby="tutor-recent" className="panel p-5 sm:p-6">
      <h2 id="tutor-recent" className="font-display text-2xl">Latest answers</h2>
      {simulated > 0 && <p className="mt-1 text-sm text-muted">{simulated} answers so far are simulated demo history.</p>}
      <ul className="mt-3">
        {items.map((r, i) => (
          <li key={`${r.at}-${i}`} className="flex items-start gap-3 border-t border-[#232C3A] py-3 text-sm">
            {r.correct ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3FD8C2]" aria-hidden="true" /> : r.solved ? <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-[#FFB547]" aria-hidden="true" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF8F8F]" aria-hidden="true" />}
            <span className="min-w-0 flex-1">
              <span className="block">{r.skill_name}</span>
              <span className="block text-muted">
                {DIFFICULTY[r.difficulty]}{r.kind === "code" ? " code" : ""}, {r.correct ? "right first time" : r.solved ? `solved in ${r.attempts} ${r.attempts === 1 ? "try" : "tries"}${r.hints ? ` with ${r.hints} ${r.hints === 1 ? "hint" : "hints"}` : ""}` : "not solved"}
              </span>
            </span>
            <span className="tabular-nums text-muted">{r.seconds < 90 ? `${Math.round(r.seconds)}s` : `${Math.round(r.seconds / 60)} min`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The paper's adaptive loop: practice feeds the model, the model picks the pathway, the pathway picks the next question. */
export function AdaptiveTutor({ studentId, studentName, canAnswer }: AdaptiveTutorProps) {
  const [state, setState] = useState<TutorState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wanted, setWanted] = useState<{ skillId?: string; round: number } | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await fetchTutor(studentId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The tutor didn't load.");
    }
  }, [studentId]);
  useEffect(() => void load(), [load]);

  const practise = (skillId?: string) => {
    setWanted((w) => ({ skillId, round: (w?.round ?? 0) + 1 }));
    requestAnimationFrame(() => document.getElementById("tutor-practice")?.scrollIntoView({ block: "center" }));
  };

  if (error && !state) {
    return (
      <div role="alert" className="panel p-6">
        <p>{error}</p>
        <button type="button" onClick={() => void load()} className="btn-ghost mt-4 h-10 px-5 text-sm">Try again</button>
      </div>
    );
  }
  if (!state) return <div role="status" className="panel h-72 animate-pulse p-6 text-muted">Reading practice history…</div>;

  const left = state.answers_needed - state.answers;
  return (
    <div className="space-y-6" data-testid="adaptive-tutor">
      <div className={`grid gap-6 ${state.decision ? "lg:grid-cols-[3fr_2fr] lg:items-start" : ""}`}>
        {state.decision ? <NextStep decision={state.decision} limits={state.limits} /> : (
          <section className="panel p-5 sm:p-6" data-testid="tutor-decision">
            <h2 className="font-display text-3xl">{canAnswer ? "Answer a few questions first" : "Not enough practice yet"}</h2>
            <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">
              The tutor needs {state.answers_needed} answers before it can say anything about {canAnswer ? "you" : studentName}. {left} to go, starting with {state.start?.skill_name}.
            </p>
          </section>
        )}
        {state.ready && <Behaviour items={state.behaviour} title={canAnswer ? "How you work" : `How ${studentName} works`} />}
      </div>
      {canAnswer ? (
        <TutorPractice studentId={studentId} request={wanted} onNext={() => practise()} onAnswered={load} languageModel={state.language_model} />
      ) : (
        <p className="well p-4 text-sm text-muted">Practice questions appear here for {studentName} only, so the model learns from the student&apos;s own answers.</p>
      )}
      {state.ready && (
        <div className="grid gap-6 lg:grid-cols-[3fr_2fr] lg:items-start">
          <SkillChances skills={state.skills} onPractise={canAnswer ? practise : undefined} />
          <Recent items={state.recent} simulated={state.simulated_answers} />
        </div>
      )}
      {!state.ready && state.recent.length > 0 && <Recent items={state.recent} simulated={state.simulated_answers} />}
    </div>
  );
}
