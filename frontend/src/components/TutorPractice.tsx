import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, Lightbulb, ShieldCheck } from "lucide-react";
import { answerTutorQuestion, askTutorHint, giveUpTutorQuestion, openTutorQuestion } from "@/lib/api";
import type { TutorHint, TutorQuestion, TutorResult } from "@/types/api";

interface TutorPracticeProps {
  studentId: string;
  /** null until the student starts; a new round opens a question, on one skill if given. */
  request: { skillId?: string; round: number } | null;
  onNext: () => void;
  onAnswered: () => Promise<void>;
  languageModel: boolean;
}

const LEVEL = ["", "Easy", "Medium", "Hard"];

export function TutorPractice({ studentId, request, onNext, onAnswered, languageModel }: TutorPracticeProps) {
  const [question, setQuestion] = useState<TutorQuestion | null>(null);
  const [choice, setChoice] = useState("");
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState<string[]>([]);
  const [hints, setHints] = useState<TutorHint[]>([]);
  const [result, setResult] = useState<TutorResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!request) return;
    let current = true;
    setBusy(true);
    setError(null);
    openTutorQuestion(studentId, request.skillId)
      .then((q) => {
        if (!current) return;
        setQuestion(q);
        setChoice("");
        setCode(q.last_code ?? q.starter ?? "");
        setWrong([]);
        setHints([]);
        setResult(null);
        requestAnimationFrame(() => heading.current?.focus());
      })
      .catch((e: Error) => current && setError(e.message))
      .finally(() => current && setBusy(false));
    return () => {
      current = false;
    };
  }, [studentId, request]);

  const run = async (work: () => Promise<TutorResult | TutorHint>) => {
    setBusy(true);
    setError(null);
    try {
      const reply = await work();
      if ("level" in reply) setHints((h) => [...h.filter((x) => x.level !== reply.level), reply]);
      else {
        setResult(reply);
        if (reply.done) await onAnswered();
        else if (question?.kind === "choice") {
          setWrong((w) => [...w, choice]);
          setChoice("");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (question) void run(() => answerTutorQuestion(studentId, question.id, question.kind === "choice" ? { choice } : { code }));
  };

  if (!question) {
    return (
      <section id="tutor-practice" className="panel flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div>
          <h2 className="font-display text-2xl">Practise</h2>
          <p className="mt-1 text-sm text-muted">The tutor picks the skill and difficulty from your answers so far. Practice never changes your marks.</p>
          {error && <p role="alert" className="mt-2 text-sm text-[#FF8F8F]">{error}</p>}
        </div>
        <button type="button" disabled={busy} onClick={onNext} className="btn-primary h-11 px-6">Start practising</button>
      </section>
    );
  }

  const done = result?.done ?? false;
  const nextHint = Math.max(question.hints_used, hints.length) + 1;
  return (
    <section id="tutor-practice" aria-labelledby="tutor-question" className="panel p-5 sm:p-6" data-testid="tutor-question">
      <p className="text-sm text-muted">{LEVEL[question.difficulty]} {question.kind === "code" ? "coding question" : "question"}, about {question.benchmark < 60 ? `${question.benchmark} seconds` : `${Math.round(question.benchmark / 60)} min`}</p>
      <h2 id="tutor-question" ref={heading} tabIndex={-1} className="mt-1 max-w-prose text-lg font-medium leading-relaxed outline-none">{question.text}</h2>

      <form onSubmit={submit} className="mt-4">
        {question.kind === "choice" ? (
          <fieldset disabled={busy || done} className="grid gap-2 sm:grid-cols-2">
            <legend className="sr-only">Choose one answer</legend>
            {question.options?.map((o) => {
              const right = done && o === result?.solution?.answer;
              const tried = wrong.includes(o);
              return (
                <label key={o} className={`well flex cursor-pointer items-center gap-3 px-4 py-3 text-sm has-[:checked]:border-[#FFB547] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[#FFB547] ${right ? "border-[#3FD8C2]" : ""} ${tried ? "text-muted line-through" : ""}`}>
                  <input type="radio" name="answer" value={o} checked={choice === o} disabled={tried} onChange={() => setChoice(o)} className="h-4 w-4 shrink-0 accent-[#FFB547]" />
                  <span className="min-w-0 break-words">{o}</span>
                  {right && <CheckCircle2 className="ml-auto h-4 w-4 shrink-0 text-[#3FD8C2]" aria-label="Right answer" />}
                </label>
              );
            })}
          </fieldset>
        ) : (
          <label className="block text-sm">
            <span className="text-muted">Your Python code</span>
            <textarea value={code} onChange={(e) => setCode(e.target.value)} disabled={busy || done} rows={10} maxLength={3000} spellCheck={false} autoCapitalize="off" autoCorrect="off" className="well mt-2 block w-full p-4 font-mono text-sm leading-relaxed text-[#F3EFE6]" />
          </label>
        )}

        {hints.length > 0 && (
          <ul className="mt-4 space-y-2" aria-live="polite" data-testid="tutor-hints">
            {hints.map((h) => (
              <li key={h.level} className="well flex gap-3 p-4 text-sm leading-relaxed">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-[#FFB547]" aria-hidden="true" />
                <span>
                  {h.text}
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-[#3FD8C2]">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    Checked against the skill map{h.rejected > 0 ? `. ${h.rejected} other ${h.rejected === 1 ? "hint was" : "hints were"} rejected` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}

        <div aria-live="polite">
          {result && (
            <div className="mt-4 text-sm leading-relaxed" data-testid="tutor-result">
              <p className={`font-medium ${result.solved ? "text-[#3FD8C2]" : "text-[#FFCB7D]"}`}>{result.message}</p>
              {result.solution && <ul className="mt-1 max-w-prose text-muted">{result.solution.facts.map((f) => <li key={f}>{f}</li>)}</ul>}
            </div>
          )}
        </div>
        {error && <p role="alert" className="mt-4 text-sm text-[#FF8F8F]">{error}</p>}

        <div className="mt-5 flex flex-wrap gap-3">
          {done ? (
            <button type="button" disabled={busy} onClick={onNext} className="btn-primary h-11 px-6">Next question</button>
          ) : (
            <>
              <button type="submit" disabled={busy || (question.kind === "choice" && !choice)} className="btn-primary h-11 px-6">Check answer</button>
              <button type="button" disabled={busy || nextHint > 3} onClick={() => void run(() => askTutorHint(studentId, question.id))} className="btn-ghost h-11 px-5">
                {nextHint > 3 ? "No more hints" : `Hint ${nextHint} of 3`}
              </button>
              <button type="button" disabled={busy} onClick={() => void run(() => giveUpTutorQuestion(studentId, question.id))} className="btn-ghost h-11 px-5">Show the answer</button>
            </>
          )}
        </div>
      </form>
      <p className="mt-4 text-xs text-muted">
        {languageModel ? "Hints are suggested by Google Gemini, which sees only the question, never who you are." : "Hints are built from checked facts about this skill."} Practice never changes your marks.
      </p>
    </section>
  );
}
