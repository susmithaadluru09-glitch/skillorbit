import { useEffect, useState } from "react";
import { fetchClassTutor } from "@/lib/api";
import { BEHAVIOURS, PATHWAYS } from "@/lib/tutor";
import type { BehaviourId, ClassTutorResponse, Pathway } from "@/types/api";

const MODELS: Record<string, { name: string; plain: string }> = {
  bkt: { name: "BKT", plain: "One simple probability per skill" },
  dkt: { name: "DKT", plain: "Neural network that remembers right and wrong" },
  akt: { name: "AKT", plain: "Attention over past answers" },
  mtakt: { name: "MT-AKT", plain: "Attention, plus how the student works. Used here" },
};

/** The class on the three pathways, and how the knowledge-tracing model did when tested. */
export function ClassTutorPanel() {
  const [data, setData] = useState<ClassTutorResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchClassTutor().then(setData).catch((e: Error) => setError(e.message));
  }, []);

  const total = data ? Object.values(data.pathways).reduce((a, b) => a + b, 0) : 0;
  const { evaluation } = data ?? {};
  return (
    <section aria-labelledby="class-tutor" className="panel p-5 sm:p-6" data-testid="class-tutor">
      <h2 id="class-tutor" className="font-display text-3xl">AI Tutor</h2>
      <p className="mt-1 max-w-prose text-sm text-muted">
        MT-AKT reads each student&apos;s practice and predicts their next answer. That puts every student on one of three pathways.
      </p>
      {error && <p role="alert" className="mt-4 text-sm text-[#FF8F8F]">{error}</p>}
      {!data && !error && <div role="status" className="mt-5 h-64 animate-pulse text-sm text-muted">Working out where each student stands…</div>}
      {data && evaluation && (
        <div className="mt-6 grid gap-8 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="text-lg font-medium">Where students stand</h3>
            <div className="mt-3 flex h-4 gap-[3px] overflow-hidden rounded-full" aria-hidden="true">
              {(Object.keys(PATHWAYS) as Pathway[]).map((p) => data.pathways[p] > 0 && <span key={p} style={{ flexGrow: data.pathways[p], background: PATHWAYS[p].color }} />)}
            </div>
            <ul className="mt-3 text-sm">
              {(Object.keys(PATHWAYS) as Pathway[]).map((p) => (
                <li key={p} className="flex items-baseline justify-between gap-4 border-b border-[#232C3A] py-2.5">
                  <span><span className="font-medium" style={{ color: PATHWAYS[p].color }}>{PATHWAYS[p].label}</span><span className="text-muted">, {PATHWAYS[p].plain}</span></span>
                  <span className="shrink-0 font-semibold tabular-nums">{data.pathways[p]} <span className="font-normal text-muted">({total ? Math.round((data.pathways[p] / total) * 100) : 0}%)</span></span>
                </li>
              ))}
            </ul>
            {data.not_enough_practice > 0 && <p className="mt-3 text-sm text-muted">{data.not_enough_practice} {data.not_enough_practice === 1 ? "student hasn't" : "students haven't"} practised enough yet.</p>}
            {data.strengthen_first.length > 0 && (
              <>
                <h3 className="mt-6 text-lg font-medium">Basics to strengthen first</h3>
                <ul className="mt-2 text-sm">
                  {data.strengthen_first.map((s) => (
                    <li key={s.skill_name} className="flex justify-between gap-4 border-b border-[#232C3A] py-2.5"><span>{s.skill_name}</span><span className="shrink-0 tabular-nums text-muted">{s.students} {s.students === 1 ? "student" : "students"}</span></li>
                  ))}
                </ul>
              </>
            )}
            <h3 className="mt-6 text-lg font-medium">How the class works</h3>
            <dl className="mt-2 text-sm">
              {(Object.keys(BEHAVIOURS) as BehaviourId[]).map((b) => (
                <div key={b} className="flex justify-between gap-4 border-b border-[#232C3A] py-2.5"><dt>{BEHAVIOURS[b].label}</dt><dd className="tabular-nums text-muted">{data.behaviour[b] === null ? "No data" : `${data.behaviour[b]} of 100`}</dd></div>
              ))}
            </dl>
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-medium">How well the model predicts</h3>
            <table className="mt-2 w-full text-left text-sm" data-testid="model-table">
              <thead className="text-muted"><tr><th scope="col" className="py-2 font-normal">Model</th><th scope="col" className="py-2 pl-3 text-right font-normal">AUC</th><th scope="col" className="py-2 pl-3 text-right font-normal">RMSE</th></tr></thead>
              <tbody>
                {evaluation.models.map((m) => (
                  <tr key={m.model} className={`border-t border-[#232C3A] ${m.model === "mtakt" ? "text-[#FFCB7D]" : ""}`}>
                    <th scope="row" className="py-2.5 font-medium">{MODELS[m.model].name}<span className="block font-normal text-muted">{MODELS[m.model].plain}</span></th>
                    <td className="py-2.5 pl-3 text-right align-top font-semibold tabular-nums">{m.auc.toFixed(3)}</td>
                    <td className="py-2.5 pl-3 text-right align-top tabular-nums">{m.rmse.toFixed(3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              AUC: higher is better, 0.5 is guessing. RMSE: lower is better. Measured on {evaluation.models[0].answers.toLocaleString("en-IN")} answers from {evaluation.learners.test} simulated students the models never saw, averaged over repeated training runs. These aren&apos;t results from real students.
            </p>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Hint check: {evaluation.hint_check.caught} of {evaluation.hint_check.wrong_hints} wrong hints planted on purpose were blocked, and all {evaluation.hint_check.built_in_passed} built-in hints passed.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
