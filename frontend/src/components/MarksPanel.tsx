import { useEffect, useMemo, useState } from "react";
import { fetchStudentRecords } from "@/lib/api";
import type { StudentDashboardResponse, StudentRecords } from "@/types/api";

const FIRST = 10;
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** Every mark behind the scores, one line per skill, and the latest edits faculty made. */
export function MarksPanel({ dashboard }: { dashboard: StudentDashboardResponse }) {
  const [data, setData] = useState<StudentRecords | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [category, setCategory] = useState("");
  const [all, setAll] = useState(false);
  const id = dashboard.student.id;

  // The dashboard object is new after every saved change, so the marks reload with it.
  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetchStudentRecords(id)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((e: Error) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [id, dashboard, attempt]);

  const rows = useMemo(() => {
    if (!data) return [];
    return dashboard.skills
      .filter((s) => s.has_data && (!category || s.category === category))
      .map((s) => {
        const own = data.records.filter((r) => r.skill_id === s.skill_id);
        const tests = own.filter((r) => r.kind === "assessment");
        const project = own.find((r) => r.kind === "project");
        return {
          skill: s,
          test: tests[0],
          tests: tests.length,
          project: project?.value == null ? null : Math.round(project.value <= 5 ? project.value * 20 : project.value),
          courses: own.filter((r) => r.kind === "course").length,
        };
      })
      .sort((a, b) => b.skill.proficiency - a.skill.proficiency);
  }, [data, dashboard.skills, category]);

  if (error) {
    return (
      <section role="alert" className="panel p-6 text-sm text-[#FF8F8F]">
        {error} <button type="button" onClick={() => setAttempt((n) => n + 1)} className="btn-ghost ml-3 h-9 px-4 text-[#F3EFE6]">Try again</button>
      </section>
    );
  }
  if (!data) return <section role="status" className="panel min-h-72 animate-pulse p-6 text-sm text-muted">Loading marks…</section>;

  const shown = all ? rows : rows.slice(0, FIRST);
  return (
    <div className="grid gap-6 lg:grid-cols-[2.1fr_1fr] lg:items-start">
      <section aria-labelledby="marks-heading" data-testid="marks-panel" className="panel min-w-0 p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="marks-heading" className="font-display text-3xl">Marks by skill</h2>
            <p className="mt-1 text-sm text-muted">Every test, project and course behind the scores above.</p>
          </div>
          <label className="block text-sm text-[#AEB8C6]">Subject area
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="well mt-1.5 block h-10 w-full px-3 text-sm text-[#F3EFE6] sm:w-52">
              <option value="">All areas</option>
              {dashboard.constellation.categories.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
        </div>
        {rows.length === 0 ? (
          <p className="mt-6 text-sm text-muted">{category ? "No marks in this area yet." : "No marks yet. They appear here once faculty add them."}</p>
        ) : (
          <>
            <table className="mt-5 w-full text-left text-sm">
              <thead className="text-muted">
                <tr className="border-b border-[#232C3A] [&>th]:pb-2 [&>th]:pr-3 [&>th]:font-medium">
                  <th scope="col">Skill</th>
                  <th scope="col">Latest test</th>
                  <th scope="col" className="hidden sm:table-cell">Project</th>
                  <th scope="col" className="hidden sm:table-cell">Courses</th>
                  <th scope="col" className="w-24 sm:w-40">Overall</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1C2431]">
                {shown.map(({ skill, test, tests, project, courses }) => (
                  <tr key={skill.skill_id} className="[&>*]:py-2.5 [&>*]:pr-3">
                    <th scope="row" className="font-medium">{skill.skill_name}<span className="block font-normal text-muted">{skill.category}</span></th>
                    <td className="tabular-nums">
                      {test ? Math.round(test.value ?? 0) : <span className="text-muted">None</span>}
                      {test && <span className="block text-muted">{day(test.date)}{tests > 1 ? `, ${tests} taken` : ""}</span>}
                    </td>
                    <td className="hidden tabular-nums sm:table-cell">{project ?? <span className="text-muted">None</span>}</td>
                    <td className="hidden tabular-nums sm:table-cell">{courses || <span className="text-muted">None</span>}</td>
                    <td>
                      <span className="font-semibold tabular-nums">{Math.round(skill.proficiency)}</span><span className="text-muted"> of 100</span>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[#0A0E14]"><span className="block h-full rounded-full bg-[#3FD8C2]" style={{ width: `${skill.proficiency}%` }} /></span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > FIRST && (
              <button type="button" onClick={() => setAll((a) => !a)} className="btn-ghost mt-4 h-10 px-5 text-sm">
                {all ? "Show fewer" : `Show all ${rows.length} skills`}
              </button>
            )}
          </>
        )}
      </section>

      <div className="grid min-w-0 gap-6">
        <section aria-labelledby="latest-heading" className="panel p-5 sm:p-6">
          <h2 id="latest-heading" className="font-display text-3xl">Latest activity</h2>
          {data.records.length === 0 ? <p className="mt-3 text-sm text-muted">Nothing recorded yet.</p> : (
            <ol className="mt-4 space-y-3 text-sm">
              {data.records.slice(0, 7).map((r) => (
                <li key={`${r.kind}-${r.id}`} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">{r.skill_name}<span className="block text-muted">{r.kind === "course" ? "Course finished" : r.kind === "project" ? "Project" : "Test"}, {day(r.date)}</span></span>
                  {r.value !== null && <span className="font-semibold tabular-nums">{Math.round(r.kind === "project" && r.value <= 5 ? r.value * 20 : r.value)}</span>}
                </li>
              ))}
            </ol>
          )}
        </section>
        <section aria-labelledby="edits-heading" className="panel p-5 sm:p-6">
          <h2 id="edits-heading" className="font-display text-3xl">Faculty edits</h2>
          {data.changes.length === 0 ? <p className="mt-3 text-sm text-muted">Faculty haven&apos;t changed this record.</p> : (
            <ol className="mt-4 space-y-3 text-sm">
              {data.changes.slice(0, 5).map((c) => (
                <li key={c.id} className="break-words">{c.summary}<span className="block text-muted">{c.user_name}, {new Date(c.at).toLocaleDateString(undefined, { dateStyle: "medium" })}</span></li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
