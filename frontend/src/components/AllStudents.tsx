import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { fetchAllStudents } from "@/lib/api";
import type { StudentOverviewRow } from "@/types/api";

const PAGE = 25;
const INPUT = "well mt-1.5 block h-10 w-full min-w-0 px-3 text-sm text-[#F3EFE6]";
const LABEL = "block min-w-0 text-sm text-[#AEB8C6]";
// Full subject area, and the short name that fits above its score.
const AREAS = [["Programming & CS", "Coding"], ["Web & Frontend", "Web"], ["Backend & Data", "Data"], ["Data & ML", "ML"], ["Cloud & DevOps", "Cloud"], ["Product & Analytics", "Product"]] as const;
const COLUMNS = "xl:grid-cols-[9.5rem_14.75rem_minmax(0,1fr)_11.75rem_10.25rem_5.75rem]";

/** Short enough to sit on one line under the status. */
const REASONS: Record<string, string> = {
  "Falling assessment trend": "falling marks", "Multiple large skill gaps": "large gaps", "Low target role readiness": "low match",
  "Extended inactivity": "inactive", "No recorded activity": "no activity",
};
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const SORTS = {
  id: { label: "Student ID", compare: (a: StudentOverviewRow, b: StudentOverviewRow) => a.id.localeCompare(b.id) },
  name: { label: "Name", compare: (a: StudentOverviewRow, b: StudentOverviewRow) => a.name.localeCompare(b.name) },
  high: { label: "Highest career match", compare: (a: StudentOverviewRow, b: StudentOverviewRow) => b.role_match_pct - a.role_match_pct },
  low: { label: "Lowest career match", compare: (a: StudentOverviewRow, b: StudentOverviewRow) => a.role_match_pct - b.role_match_pct },
  score: { label: "Highest average score", compare: (a: StudentOverviewRow, b: StudentOverviewRow) => (b.avg_score ?? -1) - (a.avg_score ?? -1) },
};
type SortKey = keyof typeof SORTS;

const START = { search: "", program: "", role: "", status: "", sort: "id" as SortKey, page: 0 };
// Kept while the app is open, so coming back from a student returns to the same place in the list.
let remembered = START;

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const tone = (score: number) => (score >= 70 ? "bg-[#3FD8C2]/15 text-[#7FE9DA]" : score >= 50 ? "bg-[#FFB547]/15 text-[#FFCB7D]" : "bg-[#FF6B6B]/15 text-[#FF9C9C]");

function AreaScore({ area, short, score }: { area: string; short: string; score: number | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted xl:sr-only"><span aria-hidden="true">{short}</span><span className="sr-only">{area}</span></dt>
      <dd className={`mt-1 rounded-lg px-2 py-1.5 text-center text-sm font-semibold tabular-nums xl:mt-0 ${score === undefined ? "text-muted" : tone(Math.round(score))}`}>
        {score === undefined ? <><span aria-hidden="true">–</span><span className="sr-only">No marks</span></> : Math.round(score)}
      </dd>
    </div>
  );
}

function StudentRow({ s, onOpen }: { s: StudentOverviewRow; onOpen: (id: string) => void }) {
  return (
    <li className={`grid gap-4 py-5 text-sm sm:grid-cols-2 xl:items-center xl:gap-4 xl:py-4 ${COLUMNS}`}>
      <div className="min-w-0">
        <h3 className="truncate text-base font-semibold" title={s.name}>{s.name}</h3>
        <p className="mt-1 text-muted">{s.id}, sem {s.semester}</p>
      </div>
      <div className="min-w-0">
        <p className="truncate" title={s.target_role_name}>{s.target_role_name}</p>
        <div className="mt-1 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#0A0E14]"><div className="h-full rounded-full bg-[#3FD8C2]" style={{ width: `${s.role_match_pct}%` }} /></div>
          <span className="w-12 text-right font-semibold tabular-nums">{s.role_match_pct.toFixed(1)}%</span>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-3 sm:col-span-2 sm:grid-cols-6 xl:col-span-1 xl:gap-1.5">
        {AREAS.map(([area, short]) => <AreaScore key={area} area={area} short={short} score={s.category_scores[area]} />)}
      </dl>
      <div className="min-w-0">
        <p className="xl:truncate" title={s.biggest_gap?.skill_name}><span className="text-muted xl:sr-only">Biggest gap: </span>{s.biggest_gap?.skill_name ?? "None left"}</p>
        <p className="mt-1 text-muted">{s.biggest_gap ? (s.biggest_gap.score === null ? "No marks yet" : `${Math.floor(s.biggest_gap.score)}, needs ${Math.round(s.biggest_gap.required)}`) : "Every target met"}</p>
      </div>
      <div>
        {s.flags.length > 0 ? (
          <>
            <p className="flex items-start gap-1.5 text-[#FF9C9C]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />Needs support</p>
            <p className="mt-1 text-muted">{sentence(s.flags.map((f) => REASONS[f] ?? f).join(", "))}</p>
          </>
        ) : (
          <p className="flex items-start gap-1.5 text-[#3FD8C2]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />On track</p>
        )}
      </div>
      <button type="button" onClick={() => onOpen(s.id)} aria-label={`Open ${s.name}'s overview`} className="btn-ghost h-10 justify-self-start px-4 text-sm sm:col-span-2 xl:col-span-1 xl:justify-self-end">
        Open<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

/** Every student's overview in one list, for faculty to search, filter, sort and open. */
export function AllStudents({ onOpen }: { onOpen: (id: string) => void }) {
  const [students, setStudents] = useState<StudentOverviewRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState(remembered);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetchAllStudents()
      .then((all) => { if (!cancelled) setStudents(all); })
      .catch((e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [attempt]);

  const change = (next: Partial<typeof START>) => {
    remembered = { ...view, page: 0, ...next };
    setView(remembered);
  };

  const programs = useMemo(() => [...new Set(students?.map((s) => s.program))].sort(), [students]);
  const roles = useMemo(() => [...new Set(students?.map((s) => s.target_role_name))].sort(), [students]);
  const found = useMemo(() => {
    const words = view.search.toLowerCase().split(/\s+/).filter(Boolean);
    return (students ?? [])
      .filter((s) => {
        const text = `${s.id} ${s.name} ${s.program}`.toLowerCase();
        return words.every((w) => text.includes(w))
          && (!view.program || s.program === view.program)
          && (!view.role || s.target_role_name === view.role)
          && (!view.status || (view.status === "support") === s.flags.length > 0);
      })
      .sort(SORTS[view.sort].compare);
  }, [students, view]);

  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const page = Math.min(view.page, pages - 1);
  const filtered = Boolean(view.search || view.program || view.role || view.status);
  const match = mean(found.map((s) => s.role_match_pct));
  const score = mean(found.flatMap((s) => s.avg_score ?? []));
  const turn = (to: number) => {
    change({ page: to });
    document.getElementById("all-students-list")?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="mx-auto max-w-[1320px] space-y-6 px-5 py-8 sm:px-8">
      <div>
        <h1 className="font-display text-5xl leading-none">All students</h1>
        <p className="mt-3 max-w-2xl text-base text-muted">Everyone&apos;s overview in one place. Open a student for their charts, marks and learning path, or to edit their record.</p>
      </div>

      {error && (
        <div role="alert" className="panel p-6 text-sm text-[#FF8F8F]">
          {error} <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-ghost ml-3 h-9 px-4 text-[#F3EFE6]">Try again</button>
        </div>
      )}
      {!students && !error && <p role="status" className="panel min-h-[70vh] animate-pulse p-6 text-sm text-muted">Loading every student…</p>}

      {students && (
        <>
          <section aria-label="Totals" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {([
              ["Students", String(found.length), filtered ? `of ${students.length} in total` : "in the class"],
              ["Average career match", match === null ? "None" : `${match.toFixed(1)}%`, "for each student's own target"],
              ["Average score", score === null ? "None" : score.toFixed(1), "out of 100, across measured skills"],
              ["Need support", String(found.filter((s) => s.flags.length > 0).length), "falling, inactive or far from target"],
            ] as const).map(([label, value, note]) => (
              <div key={label} className="panel p-5">
                <p className="text-sm text-muted">{label}</p>
                <p className="mt-1 font-display text-4xl tabular-nums">{value}</p>
                <p className="mt-1 text-sm text-muted">{note}</p>
              </div>
            ))}
          </section>

          <section aria-labelledby="all-students-list" className="panel p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <label className={LABEL}>Search<input type="search" placeholder="Name, ID or program" value={view.search} onChange={(e) => change({ search: e.target.value })} className={INPUT} /></label>
              <label className={LABEL}>Program
                <select value={view.program} onChange={(e) => change({ program: e.target.value })} className={INPUT}><option value="">All programs</option>{programs.map((p) => <option key={p}>{p}</option>)}</select>
              </label>
              <label className={LABEL}>Target career
                <select value={view.role} onChange={(e) => change({ role: e.target.value })} className={INPUT}><option value="">All careers</option>{roles.map((r) => <option key={r}>{r}</option>)}</select>
              </label>
              <label className={LABEL}>Status
                <select value={view.status} onChange={(e) => change({ status: e.target.value })} className={INPUT}><option value="">Everyone</option><option value="support">Needs support</option><option value="ok">On track</option></select>
              </label>
              <label className={LABEL}>Sort by
                <select value={view.sort} onChange={(e) => change({ sort: e.target.value as SortKey })} className={INPUT}>{Object.entries(SORTS).map(([k, { label }]) => <option key={k} value={k}>{label}</option>)}</select>
              </label>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-muted">
              <h2 id="all-students-list" className="scroll-mt-24 text-[#F3EFE6]">
                <span role="status">{found.length === 0 ? "No students found" : `Showing ${page * PAGE + 1} to ${Math.min(found.length, (page + 1) * PAGE)} of ${found.length}`}</span>
              </h2>
              <p>Subject averages: <span className="text-[#7FE9DA]">70 and up</span>, <span className="text-[#FFCB7D]">50 to 69</span>, <span className="text-[#FF9C9C]">below 50</span></p>
            </div>

            <div aria-hidden="true" data-testid="all-students-headings" className={`mt-5 hidden items-end gap-4 border-b border-[#232C3A] pb-2 text-sm text-muted xl:grid ${COLUMNS}`}>
              <span>Student</span><span>Career match</span>
              <span className="grid grid-cols-6 gap-1.5 text-center text-xs">{AREAS.map(([area, short]) => <span key={area}>{short}</span>)}</span>
              <span>Biggest gap</span><span>Status</span><span />
            </div>

            {found.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted">
                <p>{students.length === 0 ? "There are no students yet. Upload a class from Class overview." : "Nobody matches these filters."}</p>
                {filtered && <button type="button" onClick={() => change({ ...START, sort: view.sort })} className="btn-ghost mt-4 h-10 px-5 text-sm text-[#F3EFE6]">Clear filters</button>}
              </div>
            ) : (
              <ul data-testid="all-students" className="divide-y divide-[#232C3A]">
                {found.slice(page * PAGE, (page + 1) * PAGE).map((s) => <StudentRow key={s.id} s={s} onOpen={onOpen} />)}
              </ul>
            )}

            {pages > 1 && (
              <nav aria-label="Pages of students" className="mt-4 flex items-center justify-between gap-3 border-t border-[#232C3A] pt-5 text-sm">
                <button type="button" disabled={page === 0} onClick={() => turn(page - 1)} className="btn-ghost h-10 px-4 text-sm disabled:opacity-40"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Previous</button>
                <span className="text-muted">Page {page + 1} of {pages}</span>
                <button type="button" disabled={page >= pages - 1} onClick={() => turn(page + 1)} className="btn-ghost h-10 px-4 text-sm disabled:opacity-40">Next<ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
              </nav>
            )}
          </section>
        </>
      )}
    </div>
  );
}
