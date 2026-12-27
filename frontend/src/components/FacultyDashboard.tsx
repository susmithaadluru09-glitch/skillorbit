import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AccountsPanel } from "./AccountsPanel";
import { ClassTutorPanel } from "./ClassTutorPanel";
import { SignupRequests } from "./SignupRequests";
import { fetchFacultyOverview, importCohortCsv, resetDemoData } from "@/lib/api";
import { canUseWebGL, useMediaQuery } from "@/lib/environment";
import type { CsvImportResponse, FacultyOverviewResponse } from "@/types/api";

const CohortTerrain3D = lazy(() => import("./CohortTerrain3D"));

const SUPPORT_COLUMNS = "lg:grid-cols-[12rem_15rem_minmax(0,1fr)_5.75rem] lg:gap-6";

interface FacultyDashboardProps {
  onInspectStudent: (studentId: string) => void;
}

function heatCellClass(score: number | null): string {
  if (score === null) return "border-dashed border-[#3A465A] text-[#9AA5B5]";
  if (score >= 72) return "border-[#3FD8C2]/40 bg-[#3FD8C2]/15 text-[#3FD8C2]";
  if (score >= 52) return "border-[#FFB547]/40 bg-[#FFB547]/15 text-[#FFB547]";
  return "border-[#FF6B6B]/40 bg-[#FF6B6B]/15 text-[#FF6B6B]";
}

export function FacultyDashboard({ onInspectStudent }: FacultyDashboardProps) {
  const [overview, setOverview] = useState<FacultyOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const compact = useMediaQuery("(max-width: 767px)");
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const show3D = useMemo(() => canUseWebGL(), []) && !compact && !still;

  // Filters
  const [heatmapCategory, setHeatmapCategory] = useState("All");
  const [heatmapSearch, setHeatmapSearch] = useState("");
  const [supportShown, setSupportShown] = useState(10);
  const [supportSearch, setSupportSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"all" | "high" | "medium">("all");

  // CSV Import & Reset
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [importResult, setImportResult] = useState<CsvImportResponse | null>(null);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchFacultyOverview();
      setOverview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load faculty overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const categories = useMemo(() => {
    if (!overview) return [];
    return Array.from(new Set(overview.heatmap.map((r) => r.category))).sort();
  }, [overview]);

  const filteredHeatmap = useMemo(() => {
    if (!overview) return [];
    const q = heatmapSearch.trim().toLowerCase();
    return overview.heatmap
      .filter((r) => heatmapCategory === "All" || r.category === heatmapCategory)
      .filter((r) => !q || r.skill_name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q));
  }, [overview, heatmapCategory, heatmapSearch]);

  const filteredSupport = useMemo(() => {
    if (!overview) return [];
    const q = supportSearch.trim().toLowerCase();
    return overview.students_needing_support
      .filter((s) => severityFilter === "all" || s.max_severity === severityFilter)
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.student_id.toLowerCase().includes(q) ||
          s.program.toLowerCase().includes(q),
      );
  }, [overview, supportSearch, severityFilter]);

  const handleCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCsv(true);
    setImportResult(null);
    setError(null);
    try {
      const result = await importCohortCsv(file);
      // Refresh first, so the success message never appears above numbers that are still old.
      if (result.ok) {
        await loadOverview();
      }
      setImportResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to process CSV upload.");
    } finally {
      setUploadingCsv(false);
      e.target.value = "";
    }
  };

  const handleResetDemo = async () => {
    setConfirmReset(false);
    setResetting(true);
    setError(null);
    try {
      await resetDemoData();
      setImportResult(null);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset demo data.");
    } finally {
      setResetting(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="mx-auto max-w-[1320px] px-5 py-12 sm:px-8">
        <div className="panel p-8 text-sm text-[#9AA5B5]">
          Computing cohort heatmap, K-means student clusters, and support alerts...
        </div>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="mx-auto max-w-[1320px] px-5 py-12 sm:px-8">
        <div className="rounded-xl border border-[#FF6B6B]/40 bg-[#121822] p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#FF6B6B]">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <span>Unable to load faculty analytics</span>
          </div>
          <p className="mt-2 text-sm text-[#9AA5B5]">{error}</p>
          <button
            type="button"
            onClick={loadOverview}
            className="mt-4 inline-flex h-9 items-center gap-2 btn-primary px-4 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  if (!overview) return null;

  return (
    <div className="mx-auto max-w-[1320px] space-y-6 px-5 py-8 sm:px-8">
      {/* Header */}
      <section className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-[#232C3A] bg-[#0A0E14] px-2 py-0.5 font-mono-tabular text-xs text-[#9AA5B5]">
                Synthetic cohort, as of {overview.reference_date}
              </span>
            </div>
            <h1 className="mt-2 font-display text-3xl leading-none text-[#F3EFE6] sm:text-6xl">
              The class at a glance
            </h1>
            <p className="mt-1 text-sm text-[#9AA5B5]">
              Where the cohort is strong, where it is stuck, and who could use a conversation.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {confirmReset ? (
              <div role="group" aria-label="Confirm reset" className="well flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <span className="max-w-72">This replaces every student, score and student login with the original demo data.</span>
                <button type="button" onClick={handleResetDemo} className="h-9 rounded-full bg-[#FF6B6B] px-4 font-semibold text-[#0A0E14]">Reset everything</button>
                <button type="button" onClick={() => setConfirmReset(false)} className="btn-ghost h-9 px-4">Keep data</button>
              </div>
            ) : (
            <button
              type="button"
              disabled={resetting}
              onClick={() => setConfirmReset(true)}
              className="inline-flex h-9 items-center gap-1.5 well px-3.5 text-xs font-medium text-[#F3EFE6] transition-colors hover:border-[#FFB547] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{resetting ? "Resetting..." : "Reset demo data"}</span>
            </button>
            )}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-lg border border-[#FF6B6B]/40 bg-[#FF6B6B]/10 px-4 py-2.5 text-xs text-[#FF6B6B]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* KPI Strip */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="panel p-5">
          <div className="flex items-center justify-between text-xs text-[#9AA5B5]">
            <span>Total enrolled students</span>
            <Users className="h-4 w-4 text-[#3FD8C2]" aria-hidden="true" />
          </div>
          <div
            data-testid="faculty-total-students"
            className="mt-3 font-display text-6xl leading-none tabular-nums text-[#F3EFE6]"
          >
            {overview.total_students}
          </div>
          <div className="mt-1 text-xs text-[#9AA5B5]">Across {overview.programs.length} programs</div>
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between text-xs text-[#9AA5B5]">
            <span>Cohort avg role match</span>
            <Layers className="h-4 w-4 text-[#FFB547]" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-6xl leading-none tabular-nums text-[#3FD8C2]">
            {overview.avg_role_match.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-[#9AA5B5]">Across 8 target career paths</div>
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between text-xs text-[#9AA5B5]">
            <span>Students needing support</span>
            <AlertTriangle className="h-4 w-4 text-[#FF6B6B]" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-6xl leading-none tabular-nums text-[#FF6B6B]">
            {overview.flagged_count}
          </div>
          <div className="mt-1 text-xs text-[#9AA5B5]">
            Transparent rules (falling scores, large gaps, inactivity)
          </div>
        </div>
      </section>

      <SignupRequests onApproved={loadOverview} />

      <AccountsPanel version={overview} onInspectStudent={onInspectStudent} onCreated={loadOverview} />

      {/* CSV Upload & Validation Panel */}
      <section className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="flex items-center gap-3 font-display text-3xl">
              <FileSpreadsheet className="h-6 w-6 text-[#FFB547]" aria-hidden="true" />
              Upload a class
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              One CSV adds the students, their logins and all their marks. Give each student a row and each skill a
              column, with marks from 0 to 100. Leave a cell empty if there is no mark.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/api/faculty/sample-csv/marks"
              download="skillorbit_class_marks.csv"
              className="inline-flex h-9 items-center gap-1.5 well px-3 text-xs font-medium text-[#3FD8C2] hover:border-[#3FD8C2]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download the marks sheet</span>
            </a>
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 btn-primary px-4 text-xs focus-within:outline-none focus-within:ring-2 focus-within:ring-[#FFB547] focus-within:ring-offset-2 focus-within:ring-offset-[#0A0E14]">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{uploadingCsv ? "Validating..." : "Upload CSV"}</span>
              <input
                data-testid="csv-upload-input"
                type="file"
                accept=".csv,text/csv"
                disabled={uploadingCsv}
                onChange={handleCsvFile}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        <details className="mt-4 text-sm text-muted">
          <summary className="cursor-pointer text-[#CFC8BA] hover:text-[#F3EFE6]">Column names, and the one-mark-per-row layout</summary>
          <div className="mt-3 max-w-3xl space-y-2">
            <p>Needed: Student ID, Name, Program, Semester and Target Role. Optional: Email for the login, and Date as YYYY-MM-DD (today if left out).</p>
            <p>
              Projects and courses need the other layout, with skill_id, record_type (assessment, project or course), value and date columns.
              See a <a className="text-[#3FD8C2] underline underline-offset-4" href="/api/faculty/sample-csv/good" download="skillorbit_sample_valid.csv">working example</a> or
              one <a className="text-[#3FD8C2] underline underline-offset-4" href="/api/faculty/sample-csv/bad" download="skillorbit_sample_errors.csv">with mistakes to try</a>.
            </p>
          </div>
        </details>

        {/* Validation Feedback */}
        {importResult && (
          <div className="mt-4">
            {importResult.ok ? (
              <div data-testid="csv-import-success" role="status" className="rounded-xl border border-[#3FD8C2]/40 bg-[#3FD8C2]/10 p-4 text-sm sm:p-5">
                <p className="flex items-start gap-2 font-medium">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3FD8C2]" aria-hidden="true" />
                  Added {importResult.new_students} new {importResult.new_students === 1 ? "student" : "students"} and {importResult.marks_added} marks.
                  {importResult.marks_skipped ? ` ${importResult.marks_skipped} were already stored, so they were not added again.` : ""}
                </p>
                <ul className="mt-3 max-h-72 divide-y divide-[#3FD8C2]/15 overflow-y-auto" tabIndex={0} aria-label="Imported students">
                  {importResult.students?.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 py-2.5">
                      <span className="w-full sm:w-52"><span className="font-medium">{s.name}</span><span className="block text-muted">{s.id}{s.is_new ? ", new" : ", updated"}</span></span>
                      <span className="min-w-0 flex-1 basis-52 break-words text-muted">{s.email}</span>
                      <span className="tabular-nums">{s.marks} marks</span>
                      <button type="button" onClick={() => onInspectStudent(s.id)} aria-label={`Open ${s.name}'s record`} className="btn-ghost h-9 px-4">Open</button>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-muted">New students start with the shared demo password. Set their own under Edit Data.</p>
              </div>
            ) : (
              <div
                data-testid="csv-import-errors"
                role="alert"
                className="rounded-lg border border-[#FF6B6B]/40 bg-[#FF6B6B]/10 p-4"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-[#FF6B6B]">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Import rejected ({importResult.errors.length} row-level validation errors). Fix
                    all errors and re-upload.
                  </span>
                </div>
                <div className="mt-3 max-h-48 overflow-auto rounded border border-[#232C3A] bg-[#0A0E14]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#232C3A] text-[#9AA5B5]">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Column</th>
                        <th className="px-3 py-2">Error explanation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#232C3A] text-[#F3EFE6]">
                      {importResult.errors.map((err, i) => (
                        <tr key={`${err.row}-${err.column}-${i}`}>
                          <td className="px-3 py-2 font-mono-tabular text-[#FF6B6B]">
                            Row {err.row}
                          </td>
                          <td className="px-3 py-2 font-mono-tabular text-[#FFB547]">
                            {err.column}
                          </td>
                          <td className="px-3 py-2">{err.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {show3D && (
        <section className="panel p-5 sm:p-6">
          <h2 className="font-display text-2xl text-[#F3EFE6]">Skill landscape</h2>
          <p className="mt-1 text-xs text-[#9AA5B5]">Taller is stronger. The table below holds the same numbers.</p>
          <Suspense fallback={<div className="h-[500px]" />}>
            <CohortTerrain3D rows={overview.heatmap} programs={overview.programs} />
          </Suspense>
        </section>
      )}

      <ClassTutorPanel />

      {/* Common Class Gaps Chart + K-Means Clusters */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="min-w-0 panel p-5 lg:col-span-6">
          <h2 className="font-display text-2xl text-[#F3EFE6]">Common class-wide gaps</h2>
          <p className="mt-1 text-xs text-[#9AA5B5]">
            Skills with the most students below their target role requirement
          </p>
          <div className="mt-4 h-[320px] w-full lg:h-[560px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={[...overview.common_gaps].sort((a, b) => b.students_with_gap - a.students_with_gap).slice(0, 10)}
                layout="vertical"
                margin={{ left: 10, right: 16, top: 4, bottom: 4 }}
              >
                <CartesianGrid stroke="#232C3A" strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tick={{ fill: "#9AA5B5", fontSize: 11 }} />
                <YAxis
                  type="category"
                  dataKey="skill_name"
                  width={145}
                  tick={{ fill: "#F3EFE6", fontSize: 11 }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0A0E14",
                    border: "1px solid #232C3A",
                    borderRadius: "8px",
                    color: "#F3EFE6",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="students_with_gap"
                  name="Students with gap"
                  fill="#FF6B6B"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="min-w-0 panel p-5 lg:col-span-6">
          <h2 className="font-display text-2xl text-[#F3EFE6]">Groups of similar students</h2>
          <p className="mt-1 text-xs text-[#9AA5B5]">
            Found by K-means, a machine learning method, from scores in all 40 skills
          </p>
          <div className="mt-4 space-y-3">
            {overview.clusters.map((cluster) => (
              <div key={cluster.cluster_id} className="well p-4 text-sm">
                <h3 className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="text-base font-semibold">{cluster.student_count} students</span>
                  <span className="tabular-nums text-[#3FD8C2]">{cluster.avg_role_match}% career match</span>
                </h3>
                <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                  {([["Strongest", cluster.strongest_skills], ["Weakest", cluster.weakest_skills]] as const).map(([label, skills]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-muted">{label}</dt>
                      {skills.map((k) => (
                        <dd key={k.skill_id} className="mt-1 flex justify-between gap-3"><span className="truncate" title={k.skill_name}>{k.skill_name}</span><span className="tabular-nums text-muted">{Math.round(k.avg)}</span></dd>
                      ))}
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Cohort Skill Heatmap */}
      <section className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#232C3A] pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl text-[#F3EFE6]">Cohort proficiency heatmap</h2>
            <p className="mt-1 text-xs text-[#9AA5B5]">
              Average score per skill and program, counting only students who have been assessed
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter heatmap category"
              value={heatmapCategory}
              onChange={(e) => setHeatmapCategory(e.target.value)}
              className="h-8 well px-2.5 text-xs text-[#F3EFE6]"
            >
              <option value="All">All categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input
              type="search"
              value={heatmapSearch}
              onChange={(e) => setHeatmapSearch(e.target.value)}
              placeholder="Search skill..."
              className="h-8 well px-3 text-xs text-[#F3EFE6] placeholder:text-[#9AA5B5]/60"
            />
          </div>
        </div>

        <div className="mt-4 max-h-[380px] overflow-auto well">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[#232C3A] bg-[#121822] text-[#9AA5B5]">
              <tr>
                <th className="px-3.5 py-2.5 font-medium">Skill</th>
                <th className="px-3 py-2.5 font-medium">Cohort Avg</th>
                <th className="px-3 py-2.5 font-medium">Below 50</th>
                {overview.programs.map((prog) => (
                  <th key={prog} className="px-3 py-2.5 font-medium">
                    {prog}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#232C3A]">
              {filteredHeatmap.map((row) => (
                <tr key={row.skill_id} className="hover:bg-[#121822]/70">
                  <td className="px-3.5 py-2">
                    <div className="font-medium text-[#F3EFE6]">{row.skill_name}</div>
                    <div className="text-xs text-[#9AA5B5]">{row.category}, {row.assessed_students} assessed</div>
                  </td>
                  <td className="px-3 py-2 font-mono-tabular">
                    <span
                      className={`inline-block rounded border px-2 py-0.5 font-semibold ${heatCellClass(
                        row.cohort_avg,
                      )}`}
                    >
                      {row.cohort_avg === null ? "No data" : row.cohort_avg.toFixed(1)}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono-tabular text-[#9AA5B5]">
                    {row.below_50_pct === null ? "–" : `${row.below_50_pct.toFixed(0)}%`}
                  </td>
                  {overview.programs.map((prog) => {
                    const val = row.by_program[prog] ?? null;
                    return (
                      <td key={prog} className="px-3 py-2 font-mono-tabular">
                        <span
                          className={`inline-block rounded border px-2 py-0.5 ${heatCellClass(
                            val,
                          )}`}
                        >
                          {val === null ? "No data" : val.toFixed(1)}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Students Needing Support */}
      <section className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#232C3A] pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl text-[#F3EFE6]">
              Students needing support ({filteredSupport.length})
            </h2>
            <p className="mt-1 text-xs text-[#9AA5B5]">
              Lowest career match first within each level. Each reason comes from a fixed rule.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["all", "high", "medium"] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`h-8 rounded-lg border px-2.5 text-xs font-medium capitalize ${
                  severityFilter === sev
                    ? "border-[#FFB547] bg-[#FFB547]/15 text-[#FFB547]"
                    : "border-[#232C3A] bg-[#0A0E14] text-[#9AA5B5]"
                }`}
              >
                {sev}
              </button>
            ))}

            <label className="relative">
              <span className="sr-only">Search flagged students</span>
              <Search
                className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#9AA5B5]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={supportSearch}
                onChange={(e) => setSupportSearch(e.target.value)}
                placeholder="Search student or ID..."
                className="h-8 well pl-8 pr-3 text-xs text-[#F3EFE6] placeholder:text-[#9AA5B5]/60"
              />
            </label>
          </div>
        </div>

        {filteredSupport.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">No students match these filters.</p>
        ) : (
          <>
            <div aria-hidden="true" className={`mt-5 hidden border-b border-[#232C3A] pb-2 text-sm text-muted lg:grid ${SUPPORT_COLUMNS}`}>
              <span>Student</span><span>Career match</span><span>Why they need support</span><span />
            </div>
            <ul data-testid="support-list" className="divide-y divide-[#232C3A] text-sm">
              {filteredSupport.slice(0, supportShown).map((stu) => (
                <li key={stu.student_id} className={`grid gap-3 py-5 sm:grid-cols-2 lg:items-start ${SUPPORT_COLUMNS}`}>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold">{stu.name}</h3>
                    <p className="text-muted">{stu.student_id}, semester {stu.semester}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-semibold tabular-nums">{stu.role_match_pct.toFixed(1)}%</p>
                    <p className="text-muted">{stu.target_role_name}</p>
                  </div>
                  <ul className="space-y-2 sm:col-span-2 lg:col-span-1">
                    {stu.flags.map((f) => (
                      <li key={f.rule} className="flex items-start gap-2.5 leading-relaxed">
                        <AlertTriangle className={`mt-1 h-4 w-4 shrink-0 ${f.severity === "high" ? "text-[#FF6B6B]" : "text-[#FFB547]"}`} aria-hidden="true" />
                        <span><span className="sr-only">{f.severity} priority: </span>{f.detail}</span>
                      </li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => onInspectStudent(stu.student_id)} aria-label={`Open ${stu.name}'s record`} className="btn-ghost h-10 justify-self-start px-4 text-sm lg:justify-self-end">
                    Open<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
            {filteredSupport.length > supportShown && (
              <button type="button" onClick={() => setSupportShown((n) => n + 20)} className="btn-ghost mt-4 h-10 px-5 text-sm">
                Show more ({filteredSupport.length - supportShown} left)
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
