import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { addStudentRecord, deleteStudentRecord, fetchStudentRecords, updateStudentDetails, updateStudentRecord } from "@/lib/api";
import type { RecordKind, StudentDashboardResponse, StudentRecord, StudentRecords } from "@/types/api";

interface Props {
  dashboard: StudentDashboardResponse;
  /** Called after every saved change, so scores and the learning path recalculate. */
  onChanged: () => Promise<void> | void;
}

const KINDS: Record<RecordKind, string> = { assessment: "Assessment", project: "Project", course: "Course" };
const INPUT = "well block h-10 w-full min-w-0 px-3 text-sm text-[#F3EFE6]";
const LABEL = "block text-sm text-[#AEB8C6]";
const PAGE = 12;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const shown = (r: StudentRecord) => (r.value === null ? "Finished" : r.kind === "project" && r.value <= 5 ? `${r.value} of 5` : `${r.value} of 100`);

export function RecordEditor({ dashboard, onChanged }: Props) {
  const { student } = dashboard;
  const [data, setData] = useState<StudentRecords | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const [details, setDetails] = useState({ name: student.name, program: student.program, semester: String(student.semester), target_role: student.target_role, email: "", password: "" });
  const [entry, setEntry] = useState({ kind: "assessment" as RecordKind, skill_id: dashboard.learning_path[0]?.skill_id ?? dashboard.skills[0].skill_id, value: "", date: today() });
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<{ key: string; value: string; date: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const show = useCallback((next: StudentRecords) => {
    setData(next);
    setDetails((d) => ({ ...d, email: next.email ?? "", password: "" }));
  }, []);

  const load = useCallback(() => {
    setError(null);
    fetchStudentRecords(student.id).then(show).catch((e: Error) => setError(e.message));
  }, [student.id, show]);
  useEffect(load, [load]);

  const save = async (action: () => Promise<StudentRecords>, message: string) => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      show(await action());
      setEditing(null);
      setDeleting(null);
      setSaved(message);
      await onChanged();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That change wasn't saved.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const readValue = (kind: RecordKind, text: string): number | null | undefined => {
    if (kind === "course") return null;
    const n = Number(text);
    if (text.trim() === "" || Number.isNaN(n) || n < 0 || n > 100) {
      setSaved(null);
      setError("Enter a score from 0 to 100.");
      return undefined;
    }
    return n;
  };

  const submitDetails = (e: React.FormEvent) => {
    e.preventDefault();
    const { password, email, ...rest } = details;
    save(
      () => updateStudentDetails(student.id, { ...rest, semester: Number(details.semester), ...(email ? { email } : {}), ...(password ? { password } : {}) }),
      "Student details saved.",
    );
  };

  const submitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = readValue(entry.kind, entry.value);
    if (value === undefined) return;
    if (await save(() => addStudentRecord(student.id, { ...entry, value }), `${KINDS[entry.kind]} added.`)) setEntry((x) => ({ ...x, value: "" }));
  };

  const matching = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (data?.records ?? []).filter((r) => !q || r.skill_name.toLowerCase().includes(q) || r.kind.includes(q));
  }, [data, filter]);

  if (!data) {
    return error ? (
      <div role="alert" className="panel p-6 text-sm text-[#FF8F8F]">
        {error} <button type="button" onClick={load} className="btn-ghost ml-3 h-9 px-4 text-[#F3EFE6]">Try again</button>
      </div>
    ) : (
      <div role="status" className="panel min-h-60 animate-pulse p-6 text-sm text-muted">Loading this student&apos;s records…</div>
    );
  }

  return (
    <section className="space-y-6" data-testid="record-editor">
      <div aria-live="polite" className="sticky top-3 z-20 sm:top-20">
        {error && <p role="alert" className="flex items-center gap-2 rounded-xl border border-[#FF6B6B]/50 bg-[#2A161C] px-4 py-3 text-sm text-[#FF9C9C]"><AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>}
        {saved && <p data-testid="record-saved" className="flex items-center gap-2 rounded-xl border border-[#3FD8C2]/50 bg-[#10292B] px-4 py-3 text-sm"><Check className="h-4 w-4 shrink-0 text-[#3FD8C2]" aria-hidden="true" />{saved}</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <form onSubmit={submitDetails} className="panel min-w-0 p-5 sm:p-6">
          <h2 className="font-display text-3xl">Student details</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className={LABEL}>Name
              <input required maxLength={100} value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} className={`mt-1.5 ${INPUT}`} />
            </label>
            <label className={LABEL}>Program
              <input required maxLength={100} value={details.program} onChange={(e) => setDetails({ ...details, program: e.target.value })} className={`mt-1.5 ${INPUT}`} />
            </label>
            <label className={LABEL}>Semester
              <input required type="number" min={1} max={12} value={details.semester} onChange={(e) => setDetails({ ...details, semester: e.target.value })} className={`mt-1.5 ${INPUT}`} />
            </label>
            <label className={LABEL}>Target career role
              <select value={details.target_role} onChange={(e) => setDetails({ ...details, target_role: e.target.value })} className={`mt-1.5 ${INPUT}`}>
                {dashboard.role_matches.map((r) => <option key={r.role_id} value={r.role_id}>{r.role_name}</option>)}
              </select>
            </label>
            <label className={LABEL}>Login email
              <input type="email" required maxLength={254} autoComplete="off" value={details.email} onChange={(e) => setDetails({ ...details, email: e.target.value })} className={`mt-1.5 ${INPUT}`} />
            </label>
            <label className={LABEL}>New password
              <input type="password" minLength={8} maxLength={200} autoComplete="new-password" placeholder="Leave empty to keep it" value={details.password} onChange={(e) => setDetails({ ...details, password: e.target.value })} className={`mt-1.5 ${INPUT} placeholder:text-[#8B96A6]`} />
            </label>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button type="submit" disabled={busy} className="btn-primary h-10 px-5 text-sm">Save details</button>
            <span className="text-sm text-muted">{data.last_login_at ? `Last signed in ${when(data.last_login_at)}` : "Has not signed in yet"}</span>
          </div>
        </form>

        <form onSubmit={submitEntry} className="panel min-w-0 p-5 sm:p-6">
          <h2 className="font-display text-3xl">Add a record</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className={LABEL}>Type
              <select value={entry.kind} onChange={(e) => setEntry({ ...entry, kind: e.target.value as RecordKind })} className={`mt-1.5 ${INPUT}`}>
                {Object.entries(KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className={LABEL}>Skill
              <select value={entry.skill_id} onChange={(e) => setEntry({ ...entry, skill_id: e.target.value })} className={`mt-1.5 ${INPUT}`}>
                {dashboard.skills.map((s) => <option key={s.skill_id} value={s.skill_id}>{s.skill_name}</option>)}
              </select>
            </label>
            {entry.kind !== "course" && (
              <label className={LABEL}>{entry.kind === "project" ? "Rating" : "Score"}
                <input type="number" min={0} max={100} step="any" required value={entry.value} onChange={(e) => setEntry({ ...entry, value: e.target.value })} className={`mt-1.5 ${INPUT}`} />
              </label>
            )}
            <label className={LABEL}>Date
              <input type="date" required max={today()} value={entry.date} onChange={(e) => setEntry({ ...entry, date: e.target.value })} className={`mt-1.5 ${INPUT}`} />
            </label>
          </div>
          {entry.kind === "project" && <p className="mt-3 text-sm text-muted">Up to 5 counts as stars; anything higher counts out of 100.</p>}
          <button type="submit" disabled={busy} className="btn-primary mt-5 h-10 px-5 text-sm"><Plus className="h-4 w-4" aria-hidden="true" />Add record</button>
        </form>
      </div>

      <div className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-3xl">Scores and history</h2>
            <p className="mt-1 text-sm text-muted">{matching.length} of {data.records.length} records, newest first</p>
          </div>
          <label className={`${LABEL} sm:w-64`}>Filter by skill or type
            <input type="search" value={filter} onChange={(e) => { setFilter(e.target.value); setLimit(PAGE); }} className={`mt-1.5 ${INPUT}`} />
          </label>
        </div>
        {matching.length === 0 && <p className="mt-6 text-sm text-muted">{data.records.length === 0 ? "No records yet. Add the first one above." : "No records match that filter."}</p>}
        <ul className="mt-5 divide-y divide-[#232C3A]">
          {matching.slice(0, limit).map((r) => {
            const key = `${r.kind}-${r.id}`;
            const name = `${r.skill_name} ${KINDS[r.kind].toLowerCase()} from ${r.date}`;
            if (editing?.key === key) {
              return (
                <li key={key} className="py-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const value = readValue(r.kind, editing.value);
                      if (value !== undefined) save(() => updateStudentRecord(student.id, r, { value, date: editing.date }), `${r.skill_name} ${KINDS[r.kind].toLowerCase()} updated.`);
                    }}
                    className="flex flex-wrap items-end gap-3"
                  >
                    <span className="w-full self-center text-sm font-medium sm:w-60">{r.skill_name}<span className="block font-normal text-muted">{KINDS[r.kind]}</span></span>
                    {r.kind !== "course" && (
                      <label className={LABEL}>Score
                        <input autoFocus type="number" min={0} max={100} step="any" required value={editing.value} onChange={(e) => setEditing({ ...editing, value: e.target.value })} className={`mt-1 max-w-24 ${INPUT}`} />
                      </label>
                    )}
                    <label className={LABEL}>Date
                      <input type="date" required max={today()} value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} className={`mt-1 max-w-44 ${INPUT}`} />
                    </label>
                    <button type="submit" disabled={busy} className="btn-primary h-10 px-4 text-sm"><Check className="h-4 w-4" aria-hidden="true" />Save</button>
                    <button type="button" onClick={() => setEditing(null)} className="btn-ghost h-10 px-4 text-sm"><X className="h-4 w-4" aria-hidden="true" />Cancel</button>
                  </form>
                </li>
              );
            }
            return (
              <li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <span className="w-full font-medium sm:w-60">{r.skill_name}<span className="block font-normal text-muted">{KINDS[r.kind]}</span></span>
                <span className="w-24 tabular-nums">{shown(r)}</span>
                <span className="w-28 tabular-nums text-muted">{r.date}</span>
                <span className="ml-auto flex gap-2">
                  {deleting === key ? (
                    <>
                      <button type="button" autoFocus disabled={busy} onClick={() => save(() => deleteStudentRecord(student.id, r), `${r.skill_name} ${KINDS[r.kind].toLowerCase()} deleted.`)} className="h-9 rounded-full bg-[#FF6B6B] px-4 font-semibold text-[#0A0E14]">Delete it</button>
                      <button type="button" onClick={() => setDeleting(null)} className="btn-ghost h-9 px-4">Keep it</button>
                    </>
                  ) : (
                    <>
                      <button type="button" aria-label={`Edit ${name}`} onClick={() => { setDeleting(null); setEditing({ key, value: String(r.value ?? ""), date: r.date }); }} className="btn-ghost h-9 px-4"><Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit</button>
                      <button type="button" aria-label={`Delete ${name}`} onClick={() => { setEditing(null); setDeleting(key); }} className="grid h-9 w-9 place-items-center rounded-full border border-[#3A465A] text-[#FF8F8F] hover:border-[#FF6B6B]"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        {matching.length > limit && <button type="button" onClick={() => setLimit((n) => n + 24)} className="btn-ghost mt-4 h-10 px-5 text-sm">Show more</button>}
      </div>

      <div className="panel p-5 sm:p-6">
        <h2 className="font-display text-3xl">What changed, and who changed it</h2>
        {data.changes.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nobody has edited this student yet.</p>
        ) : (
          <ol data-testid="change-history" className="mt-4 max-h-80 space-y-3 overflow-y-auto text-sm" tabIndex={0} aria-label="Change history">
            {data.changes.map((c) => (
              <li key={c.id} className="border-l-2 border-[#FFB547]/60 pl-4">
                {c.summary}
                <span className="block text-muted">{c.user_name}, {when(c.at)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
