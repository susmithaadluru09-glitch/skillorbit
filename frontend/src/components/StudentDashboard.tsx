import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  AlertCircle,
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileDown,
  Lock,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  Target,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  addAssessment,
  fetchStudentDashboard,
  fetchStudents,
  getStudentReportPdfUrl,
  markSkillComplete,
  updateTargetRole,
} from "@/lib/api";
import type { StudentDashboardResponse, StudentListItem } from "@/types/api";
import { AdaptiveTutor } from "./AdaptiveTutor";
import { MarksPanel } from "./MarksPanel";
import { ReadinessPlanet } from "./ReadinessPlanet";
import { RecordEditor } from "./RecordEditor";
import { ResumeSkillUpload } from "./ResumeSkillUpload";
import { SkillMapExplorer } from "./SkillMapExplorer";
import { StatusBadge } from "./StatusBadge";
import { StudentMentorChat } from "./StudentMentorChat";
import { WeeklyStudyPlanner } from "./WeeklyStudyPlanner";
import { WhatIfSimulator } from "./WhatIfSimulator";

interface StudentDashboardProps {
  studentId: string;
  /** Faculty can change records; students only read. The server enforces the same rule. */
  canEdit: boolean;
  /** Back to the list of every student; used by faculty only. */
  onShowAll: () => void;
  onChangeStudentId: (id: string) => void;
}

type StudentTab =
  | "overview"
  | "map"
  | "path"
  | "tutor"
  | "roles"
  | "whatif"
  | "planner"
  | "resume"
  | "mentor"
  | "edit";

export function StudentDashboard({ studentId, canEdit, onChangeStudentId, onShowAll }: StudentDashboardProps) {
  const [dashboard, setDashboard] = useState<StudentDashboardResponse | null>(null);
  const [studentsList, setStudentsList] = useState<StudentListItem[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<StudentTab>("overview");
  const [busySkillId, setBusySkillId] = useState<string | null>(null);
  const [updatingRole, setUpdatingRole] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Quick score entry form state
  const [assessSkillId, setAssessSkillId] = useState<string>("");
  const [assessScore, setAssessScore] = useState<string>("85");
  const [submittingScore, setSubmittingScore] = useState(false);

  const loadDashboard = useCallback(async (sid: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchStudentDashboard(sid);
      setDashboard(data);
      setAssessSkillId((prev) => prev || data.learning_path[0]?.skill_id || data.skills[0]?.skill_id || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load student dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(studentId);
  }, [studentId, loadDashboard]);

  useEffect(() => {
    if (!canEdit) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchStudents(studentSearch, 40)
        .then((res) => {
          if (!cancelled) setStudentsList(res.students);
        })
        .catch(() => {});
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [studentSearch, canEdit]);

  const handleMarkComplete = async (skillId: string, resourceId: string, skillName: string) => {
    if (!dashboard) return;
    setBusySkillId(skillId);
    setError(null);
    try {
      const updated = await markSkillComplete(dashboard.student.id, skillId, resourceId);
      setDashboard(updated);
      const waiting = updated.awaiting_assessment.some((w) => w.skill_id === skillId);
      setStatusMessage(
        `Completed ${skillName}. Role match is ${updated.active_role_match.match_pct.toFixed(1)}%.` +
          (waiting ? " Record an assessment for it to confirm the target is met." : ""),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record completion.");
    } finally {
      setBusySkillId(null);
    }
  };

  const handleTargetRoleChange = async (newRoleId: string) => {
    if (!dashboard || newRoleId === dashboard.active_role) return;
    setUpdatingRole(true);
    setError(null);
    try {
      const updated = await updateTargetRole(dashboard.student.id, newRoleId);
      setDashboard(updated);
      setStatusMessage(`Target role switched to ${updated.active_role_match.role_name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update target role.");
    } finally {
      setUpdatingRole(false);
    }
  };

  const handleAddScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dashboard || !assessSkillId) return;
    const numeric = Number(assessScore);
    if (Number.isNaN(numeric) || numeric < 0 || numeric > 100) {
      setError("Assessment score must be between 0 and 100.");
      return;
    }
    setSubmittingScore(true);
    setError(null);
    try {
      const prevMatch = dashboard.active_role_match.match_pct;
      const updated = await addAssessment(dashboard.student.id, assessSkillId, numeric);
      setDashboard(updated);
      const skillName =
        updated.skills.find((s) => s.skill_id === assessSkillId)?.skill_name ?? assessSkillId;
      setStatusMessage(
        `Recorded ${numeric}/100 for ${skillName}. Role match moved from ${prevMatch.toFixed(1)}% to ${updated.active_role_match.match_pct.toFixed(1)}%.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save assessment score.");
    } finally {
      setSubmittingScore(false);
    }
  };

  const recordedCount = useMemo(
    () => (dashboard ? dashboard.skills.filter((s) => s.has_data).length : 0),
    [dashboard],
  );

  if (loading && !dashboard) {
    return (
      <div className="mx-auto max-w-[1320px] px-5 py-12 sm:px-8">
        <div className="panel p-8 text-sm text-[#9AA5B5]">
          Loading student skill profile, role matches, and prerequisite path...
        </div>
      </div>
    );
  }

  if (error && !dashboard) {
    return (
      <div className="mx-auto max-w-[1320px] px-5 py-12 sm:px-8">
        <div className="rounded-xl border border-[#FF6B6B]/40 bg-[#121822] p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#FF6B6B]">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <span>Unable to load student analytics</span>
          </div>
          <p className="mt-2 text-sm text-[#9AA5B5]">{error}</p>
          <button
            type="button"
            onClick={() => loadDashboard(studentId)}
            className="mt-4 inline-flex h-9 items-center gap-2 btn-primary px-4 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  if (!dashboard) return null;

  return (
    <div className="mx-auto max-w-[1320px] space-y-6 px-5 py-8 sm:px-8">
      {canEdit && (
        <button type="button" onClick={onShowAll} className="btn-ghost h-10 px-4 text-sm">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to all students
        </button>
      )}
      {/* Top Student Profile & Switcher Bar */}
      <section className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-5">
            <ReadinessPlanet match={dashboard.active_role_match.match_pct} />
            <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-[#232C3A] bg-[#0A0E14] px-2 py-0.5 font-mono-tabular text-xs text-[#9AA5B5]">
                {dashboard.student.id}, synthetic student
              </span>
            </div>
            <h1 className="mt-2 font-display text-3xl leading-none text-[#F3EFE6] sm:text-6xl">
              {dashboard.student.name}
            </h1>
            <p className="mt-1 text-sm text-[#9AA5B5]">
              {dashboard.student.program}, semester {dashboard.student.semester}, aiming for{" "}
              <span className="font-medium text-[#F3EFE6]">
                {dashboard.active_role_match.role_name}
              </span>
            </p>
            </div>
          </div>

          {/* Demo Student Picker + Target Role Switcher */}
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end">
            {canEdit && <>
            <div className="w-full min-w-0 sm:w-56">
              <label
                htmlFor="student-search-input"
                className="block text-xs font-medium text-[#9AA5B5]"
              >
                Student
              </label>
              <div className="relative mt-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#9AA5B5]"
                  aria-hidden="true"
                />
                <input
                  id="student-search-input"
                  type="search"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Filter ID or name..."
                  className="h-8 w-full rounded-t-lg border border-[#232C3A] bg-[#0A0E14] pl-8 pr-2 text-xs text-[#F3EFE6] placeholder:text-[#9AA5B5]/60"
                />
              </div>
              <select
                aria-label="Select student profile"
                value={dashboard.student.id}
                onChange={(e) => onChangeStudentId(e.target.value)}
                className="h-9 w-full rounded-b-lg border border-t-0 border-[#232C3A] bg-[#0A0E14] px-2.5 text-xs text-[#F3EFE6]"
              >
                {!studentsList.some((s) => s.id === dashboard.student.id) && (
                  <option value={dashboard.student.id}>
                    {dashboard.student.id} · {dashboard.student.name}
                  </option>
                )}
                {studentsList.map((stu) => (
                  <option key={stu.id} value={stu.id}>
                    {stu.id} · {stu.name} (Sem {stu.semester})
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full min-w-0 sm:w-60">
              <label
                htmlFor="target-role-select"
                className="block text-xs font-medium text-[#9AA5B5]"
              >
                Target career role
              </label>
              <select
                id="target-role-select"
                disabled={updatingRole}
                value={dashboard.active_role}
                onChange={(e) => handleTargetRoleChange(e.target.value)}
                className="mt-1 h-10 w-full well px-3 text-xs font-medium text-[#F3EFE6] disabled:opacity-60"
              >
                {dashboard.role_matches.map((r) => (
                  <option key={r.role_id} value={r.role_id}>
                    {r.role_name} ({r.match_pct.toFixed(1)}%)
                  </option>
                ))}
              </select>
            </div>
            </>}

            <a
              href={getStudentReportPdfUrl(dashboard.student.id, dashboard.active_role)}
              download={`SkillOrbit_${dashboard.student.id}_Report.pdf`}
              data-testid="export-pdf-btn"
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 well px-3.5 text-xs font-medium text-[#3FD8C2] transition-colors hover:border-[#3FD8C2]"
            >
              <FileDown className="h-4 w-4" aria-hidden="true" />
              <span>Export PDF</span>
            </a>
          </div>
        </div>

        {/* Live Feedback Banner */}
        {statusMessage && (
          <div
            data-testid="student-status-banner"
            role="status"
            className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-[#3FD8C2]/40 bg-[#3FD8C2]/10 px-4 py-2.5 text-xs text-[#F3EFE6]"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3FD8C2]" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-[#9AA5B5] underline hover:text-[#F3EFE6]"
            >
              Dismiss
            </button>
          </div>
        )}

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
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="panel p-5">
          <div className="flex items-center justify-between text-xs text-[#9AA5B5]">
            <span>Target role match</span>
            <Target className="h-4 w-4 text-[#FFB547]" aria-hidden="true" />
          </div>
          <div
            data-testid="student-role-match"
            className="mt-3 font-display text-6xl leading-none tabular-nums text-[#FFB547]"
          >
            {dashboard.active_role_match.match_pct.toFixed(1)}%
          </div>
          <div className="mt-1 text-xs text-[#9AA5B5]">
            {dashboard.active_role_match.met_skills.length} met · {dashboard.gaps.length} gaps
          </div>
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between text-xs text-[#9AA5B5]">
            <span>Assessed skills</span>
            <Award className="h-4 w-4 text-[#3FD8C2]" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-6xl leading-none tabular-nums text-[#F3EFE6]">
            {recordedCount} / {dashboard.skills.length}
          </div>
          <div className="mt-1 text-xs text-[#9AA5B5]">
            {dashboard.skills.length - recordedCount} skills show No data
          </div>
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between text-xs text-[#9AA5B5]">
            <span>Recommended path</span>
            <Clock className="h-4 w-4 text-[#3FD8C2]" aria-hidden="true" />
          </div>
          <div className="mt-3 font-display text-6xl leading-none tabular-nums text-[#F3EFE6]">
            {dashboard.total_path_hours}h
          </div>
          <div className="mt-1 text-xs text-[#9AA5B5]">
            {dashboard.learning_path.length} steps, in order
          </div>
        </div>

        <div className="panel p-5">
          <div className="flex items-center justify-between text-xs text-[#9AA5B5]">
            <span>Support indicators</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                dashboard.support_flags.length > 0 ? "text-[#FF6B6B]" : "text-[#3FD8C2]"
              }`}
              aria-hidden="true"
            />
          </div>
          <div className="mt-3 font-display text-6xl leading-none tabular-nums text-[#F3EFE6]">
            {dashboard.support_flags.length === 0 ? "On track" : `${dashboard.support_flags.length} flags`}
          </div>
          <div className="mt-1 text-xs text-[#9AA5B5]">
            {dashboard.support_flags[0]?.rule ?? "No risk rules triggered"}
          </div>
        </div>
      </section>

      {/* Transparent Support Flag Details */}
      {dashboard.support_flags.length > 0 && (
        <section className="rounded-xl border border-[#FF6B6B]/40 bg-[#FF6B6B]/10 p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#FF6B6B]">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <span>Active Support Signals ({dashboard.support_flags.length})</span>
          </h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {dashboard.support_flags.map((flag) => (
              <div
                key={flag.rule}
                className="rounded-lg border border-[#FF6B6B]/30 bg-[#0A0E14] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-[#F3EFE6]">
                  <span>{flag.rule}</span>
                  <span className="uppercase text-[#FF6B6B]">{flag.severity}</span>
                </div>
                <p className="mt-1 text-[#9AA5B5]">{flag.detail}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section Tabs */}
      <nav
        aria-label="Student dashboard sections"
        className="flex flex-wrap gap-2 border-b border-[#232C3A] pb-3"
      >
        {(
          [
            { id: "overview", label: "Overview & Charts" },
            { id: "path", label: `Learning Path (${dashboard.learning_path.length})` },
            { id: "tutor", label: "AI Tutor" },
            { id: "map", label: "3D Skill Map & List" },
            { id: "roles", label: `Career Roles (${dashboard.role_matches.length})` },
            { id: "whatif", label: "What-If Simulator" },
            { id: "planner", label: "Study Planner" },
            { id: "resume", label: "Resume Upload" },
            { id: "mentor", label: "Data Mentor" },
            ...(canEdit ? [{ id: "edit", label: "Edit Data" } as const] : []),
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg border px-4 py-2 text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? "border-[#FFB547] bg-[#FFB547] text-[#0A0E14]"
                : "border-[#232C3A] bg-[#121822] text-[#9AA5B5] hover:text-[#F3EFE6]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* Tab 1: Overview, Radar, Progress Over Time, Strengths/Gaps, Score Update */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Category Radar */}
            <div className="min-w-0 panel p-5">
              <h2 className="font-display text-2xl tracking-normal text-[#F3EFE6]">Skill category radar</h2>
              <p className="mt-1 text-xs text-[#9AA5B5]">
                Average of assessed skills, against the average target for this role
              </p>
              <div className="mt-4 h-[270px] w-full sm:h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={dashboard.category_radar} outerRadius="62%">
                    <PolarGrid stroke="#232C3A" />
                    <PolarAngleAxis
                      dataKey="category"
                      tick={{ fill: "#9AA5B5", fontSize: 10 }}
                    />
                    <PolarRadiusAxis
                      angle={30}
                      domain={[0, 100]}
                      tick={{ fill: "#9AA5B5", fontSize: 10 }}
                    />
                    <Radar
                      isAnimationActive={false}
                      name="Role target"
                      dataKey="target"
                      stroke="#9AA5B5"
                      strokeDasharray="4 4"
                      fill="#9AA5B5"
                      fillOpacity={0.08}
                    />
                    <Radar
                      isAnimationActive={false}
                      name="Student"
                      dataKey="proficiency"
                      stroke="#3FD8C2"
                      fill="#3FD8C2"
                      fillOpacity={0.28}
                    />
                    <Tooltip
                      formatter={(value) => (value === null || value === undefined ? "No data" : Number(value).toFixed(1))}
                      contentStyle={{
                        backgroundColor: "#0A0E14",
                        border: "1px solid #232C3A",
                        borderRadius: "8px",
                        color: "#F3EFE6",
                        fontSize: "12px",
                      }}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
              {dashboard.category_radar.some((c) => c.proficiency === null) && (
                <p className="mt-2 text-xs text-[#9AA5B5]">
                  No data yet for {dashboard.category_radar.filter((c) => c.proficiency === null).map((c) => c.category).join(", ")}.
                </p>
              )}
            </div>

            {/* Progress Over Time */}
            <div className="min-w-0 panel p-5">
              <h2 className="font-display text-2xl tracking-normal text-[#F3EFE6]">Progress over time</h2>
              <p className="mt-1 text-xs text-[#9AA5B5]">
                Monthly composite score across assessments, projects, and courses
              </p>
              <div className="mt-4 h-[270px] w-full sm:h-[300px]">
                {dashboard.progress_over_time.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-sm text-[#9AA5B5]">
                    No monthly history recorded yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dashboard.progress_over_time}>
                      <CartesianGrid stroke="#232C3A" strokeDasharray="3 3" />
                      <XAxis dataKey="month" tick={{ fill: "#9AA5B5", fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fill: "#9AA5B5", fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0A0E14",
                          border: "1px solid #232C3A",
                          borderRadius: "8px",
                          color: "#F3EFE6",
                          fontSize: "12px",
                        }}
                      />
                      <Area
                      isAnimationActive={false}
                        type="monotone"
                        dataKey="composite_score"
                        name="Composite Score"
                        stroke="#FFB547"
                        fill="#FFB547"
                        fillOpacity={0.22}
                        strokeWidth={2}
                      />
                      <Area
                      isAnimationActive={false}
                        type="monotone"
                        dataKey="assessment_avg"
                        name="Assessment Avg"
                        stroke="#3FD8C2"
                        fill="none"
                        strokeWidth={1.8}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* Strengths, Gaps, and Quick Score Simulator / Entry */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Strengths */}
            <div className="min-w-0 panel p-5 lg:col-span-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#3FD8C2]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Top Strengths</span>
              </div>
              <div className="mt-4 space-y-2.5">
                {dashboard.strengths.length === 0 ? (
                  <p className="text-xs text-[#9AA5B5]">No skills at 70+ recorded yet.</p>
                ) : (
                  dashboard.strengths.map((sk) => (
                    <div
                      key={sk.skill_id}
                      className="flex items-center justify-between gap-2 well px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#F3EFE6]">{sk.skill_name}</div>
                        <div className="text-xs text-[#9AA5B5]">
                          {sk.category}, {sk.confidence.toLowerCase()} confidence
                        </div>
                      </div>
                      <StatusBadge
                        status="mastered"
                        proficiency={sk.proficiency}
                        hasData={sk.has_data}
                      />
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Priority Gaps */}
            <div className="min-w-0 panel p-5 lg:col-span-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#FF6B6B]">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <span>Target Role Gaps ({dashboard.gaps.length})</span>
              </div>
              <div className="mt-4 space-y-2.5">
                {dashboard.gaps.length === 0 ? (
                  <p className="text-xs text-[#3FD8C2]">
                    All required skills for {dashboard.active_role_match.role_name} are met.
                  </p>
                ) : (
                  dashboard.gaps.slice(0, 6).map((g) => (
                    <div
                      key={g.skill_id}
                      className="flex items-center justify-between gap-2 well px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#F3EFE6]">{g.skill_name}</div>
                        <div className="text-xs text-[#9AA5B5]">
                          Target {Math.round(g.required_level)} · Gap -{Math.round(g.gap)} pts
                        </div>
                      </div>
                      <StatusBadge
                        status="gap"
                        proficiency={g.proficiency}
                        hasData={g.confidence !== "None"}
                      />
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Record Assessment Score (Live Recalculation) */}
            {canEdit ? (
            <div className="min-w-0 panel p-5 lg:col-span-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#FFB547]">
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Record Assessment Score</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#9AA5B5]">
                Saving a score updates your proficiency, gaps, role match and learning path straight away.
              </p>

              <form onSubmit={handleAddScore} className="mt-4 space-y-3">
                <div>
                  <label htmlFor="assess-skill" className="block text-xs text-[#9AA5B5]">
                    Skill
                  </label>
                  <select
                    id="assess-skill"
                    value={assessSkillId}
                    onChange={(e) => setAssessSkillId(e.target.value)}
                    className="mt-1 h-9 w-full well px-2.5 text-xs text-[#F3EFE6]"
                  >
                    {dashboard.skills.map((s) => (
                      <option key={s.skill_id} value={s.skill_id}>
                        {s.skill_name} ({s.has_data ? `${Math.round(s.proficiency)}/100` : "No data"})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="assess-score" className="block text-xs text-[#9AA5B5]">
                    Score (0-100)
                  </label>
                  <input
                    id="assess-score"
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={assessScore}
                    onChange={(e) => setAssessScore(e.target.value)}
                    className="mt-1 h-9 w-full well px-3 font-mono-tabular text-xs text-[#F3EFE6]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingScore}
                  className="inline-flex h-9 w-full items-center justify-center gap-2 btn-primary px-4 text-xs disabled:opacity-50"
                >
                  {submittingScore ? "Recalculating..." : "Save score & recalculate"}
                </button>
              </form>
            </div>
            ) : (
            <div data-testid="read-only-note" className="min-w-0 panel p-5 lg:col-span-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#FFB547]">
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>Your next step</span>
              </div>
              {dashboard.learning_path[0] ? (
                <div className="well mt-4 p-4">
                  <h3 className="font-display text-2xl leading-tight">{dashboard.learning_path[0].skill_name}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#C9C3B8]">{dashboard.learning_path[0].reason}</p>
                  <button type="button" onClick={() => setActiveTab("path")} className="btn-primary mt-4 h-9 px-4 text-sm">Open my learning path</button>
                </div>
              ) : (
                <p className="mt-3 text-sm text-[#3FD8C2]">Every target for this role is met.</p>
              )}
              <p className="mt-4 text-sm leading-relaxed text-[#9AA5B5]">
                Your record is read-only. Faculty add and correct marks, and everything here updates when they do.
                If a mark looks wrong, tell them the skill and the date.
              </p>
              <button type="button" onClick={() => setActiveTab("whatif")} className="btn-ghost mt-4 h-9 px-4 text-sm">
                Try scores in the simulator
              </button>
            </div>
            )}
          </div>

          <MarksPanel dashboard={dashboard} />
        </div>
      )}

      {/* Tab 2: Ordered Topological Learning Path */}
      {activeTab === "path" && (
        <section className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-3xl text-[#F3EFE6]">
                Ordered learning path for {dashboard.active_role_match.role_name}
              </h2>
              <p className="mt-1 text-sm text-[#9AA5B5]">
                Every skill comes after everything it depends on, so you can work straight down the list.
              </p>
            </div>
            <span className="font-mono-tabular text-xs text-[#FFB547]">
              Total remaining effort: {dashboard.total_path_hours}h
            </span>
          </div>

          {dashboard.awaiting_assessment.length > 0 && (
            <div data-testid="awaiting-assessment" className="rounded-xl border border-[#FFB547]/40 bg-[#FFB547]/8 p-5">
              <h3 className="text-base font-semibold text-[#F3EFE6]">Finished, waiting for an assessment</h3>
              <p className="mt-1 text-sm text-[#9AA5B5]">
                A course on its own doesn&apos;t prove the target is met. {canEdit ? "Record a score for these to settle it." : "Ask your faculty to assess you on these."}
              </p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {dashboard.awaiting_assessment.map((w) => (
                  <li key={w.skill_id}>
                    {canEdit ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAssessSkillId(w.skill_id);
                        setActiveTab("overview");
                      }}
                      className="btn-ghost h-9 px-4 text-sm"
                    >
                      Record {w.skill_name} (now {Math.round(w.proficiency)}, target {Math.round(w.required_level)})
                    </button>
                    ) : (
                    <span className="well inline-flex min-h-9 items-center px-4 text-sm">
                      {w.skill_name}, now {Math.round(w.proficiency)}, target {Math.round(w.required_level)}
                    </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {dashboard.learning_path.length === 0 ? (
            <div className="rounded-xl border border-[#3FD8C2]/40 bg-[#121822] p-8 text-center">
              <CheckCircle2 className="mx-auto h-8 w-8 text-[#3FD8C2]" aria-hidden="true" />
              <h3 className="mt-3 font-display text-2xl text-[#F3EFE6]">
                {dashboard.awaiting_assessment.length > 0 ? "Every step finished" : "Target role requirements satisfied"}
              </h3>
              <p className="mt-1 text-sm text-[#9AA5B5]">
                {dashboard.awaiting_assessment.length > 0
                  ? (canEdit ? "Record the assessments above to confirm the new levels." : "An assessment will confirm the new levels.")
                  : `All required skills for ${dashboard.active_role_match.role_name} meet their targets. Try another role in the Career Roles tab.`}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {dashboard.learning_path.map((step) => {
                const isBusy = busySkillId === step.skill_id;
                return (
                  <article
                    key={step.skill_id}
                    data-testid={`path-step-${step.skill_id}`}
                    className="panel p-5"
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="rounded-md bg-[#FFB547]/15 px-2.5 py-0.5 font-mono-tabular text-xs font-semibold text-[#FFB547]">
                            Step {String(step.step).padStart(2, "0")}
                          </span>
                          <span className="text-xs text-[#9AA5B5]">{step.category}</span>
                          <StatusBadge
                            status={step.has_data ? (step.current_proficiency && step.current_proficiency >= 55 ? "developing" : "gap") : "no_data"}
                            proficiency={step.current_proficiency}
                            hasData={step.has_data}
                          />
                          <span className="font-mono-tabular text-xs text-[#9AA5B5]">
                            Target {Math.round(step.required_level)} · {step.estimated_hours}h ·{" "}
                            {step.resource_level}
                          </span>
                        </div>

                        <h3 className="mt-2 font-display text-2xl text-[#F3EFE6]">
                          {step.skill_name}
                        </h3>

                        <p className="mt-2 text-sm leading-relaxed text-[#D8D3C9]">
                          {step.reason}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                          <a
                            href={step.resource_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 well px-3 py-1.5 font-medium text-[#3FD8C2] hover:border-[#3FD8C2]"
                          >
                            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{step.resource_title}</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>

                          {step.prerequisite_names.length > 0 && (
                            <span className="text-[#9AA5B5]">
                              Prerequisites: {step.prerequisite_names.join(", ")}
                            </span>
                          )}
                        </div>
                      </div>

                      {canEdit && <div className="shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleMarkComplete(step.skill_id, step.resource_id, step.skill_name)
                          }
                          className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#3FD8C2] px-4 text-xs font-semibold text-[#0A0E14] transition-colors hover:bg-[#5ee6d2] disabled:opacity-50"
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                          <span>{isBusy ? "Updating..." : "Mark as complete"}</span>
                        </button>
                      </div>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === "tutor" && (
        <AdaptiveTutor key={dashboard.student.id} studentId={dashboard.student.id} studentName={dashboard.student.name} canAnswer={!canEdit} />
      )}

      {/* Tab 3: Interactive 3D Skill Map & 2D List */}
      {activeTab === "map" && (
        <SkillMapExplorer
          nodes={dashboard.constellation.nodes}
          edges={dashboard.constellation.edges}
          categories={dashboard.constellation.categories}
          learningPath={dashboard.learning_path}
          title={`${dashboard.student.name}'s skill map`}
          subtitle="Pick a planet to see its score, what it needs first and what it unlocks. The list shows the same skills."
        />
      )}

      {/* Tab 4: Career Role Match (8 Roles) */}
      {activeTab === "roles" && (
        <section className="space-y-4">
          <div>
            <h2 className="font-display text-3xl text-[#F3EFE6]">
              Career role readiness ({dashboard.role_matches.length} roles)
            </h2>
            <p className="mt-1 text-sm text-[#9AA5B5]">
              Each match is the weighted share of the role's targets that this student has reached.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {dashboard.role_matches.map((role) => {
              const isActive = role.role_id === dashboard.active_role;
              return (
                <article
                  key={role.role_id}
                  className={`panel flex flex-col justify-between p-5 ${isActive ? "border-[#FFB547]" : ""}`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-2xl text-[#F3EFE6]">{role.role_name}</h3>
                        <p className="mt-1 text-xs text-[#9AA5B5]">{role.summary}</p>
                      </div>
                      <span className="font-mono-tabular text-2xl font-semibold text-[#FFB547]">
                        {role.match_pct.toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#0A0E14]">
                      <div
                        className="h-full rounded-full bg-[#3FD8C2]"
                        style={{ width: `${Math.min(100, role.match_pct)}%` }}
                      />
                    </div>

                    <div className="mt-4">
                      <div className="text-xs font-semibold uppercase tracking-wider text-[#9AA5B5]">
                        Missing skills ({role.missing_skills.length})
                      </div>
                      {role.missing_skills.length === 0 ? (
                        <p className="mt-1.5 text-xs text-[#3FD8C2]">All role targets met.</p>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {role.missing_skills.map((ms) => (
                            <span
                              key={ms.skill_id}
                              className="rounded border border-[#FF6B6B]/30 bg-[#FF6B6B]/10 px-2 py-0.5 text-xs text-[#F3EFE6]"
                            >
                              {ms.skill_name} (
                              {ms.confidence === "None"
                                ? "No data"
                                : `${Math.floor(ms.proficiency)}/${Math.round(ms.required_level)}`}
                              )
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-[#232C3A] pt-4">
                    <span className="text-xs text-[#9AA5B5]">
                      {role.met_skills.length} of {role.met_skills.length + role.missing_skills.length}{" "}
                      skills met
                    </span>
                    {canEdit ? (
                    <button
                      type="button"
                      disabled={isActive || updatingRole}
                      onClick={() => handleTargetRoleChange(role.role_id)}
                      className={`inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold transition-colors ${
                        isActive
                          ? "border border-[#3FD8C2]/40 bg-[#3FD8C2]/15 text-[#3FD8C2]"
                          : "bg-[#FFB547] text-[#0A0E14] hover:bg-[#ffc368]"
                      }`}
                    >
                      {isActive ? "Active target role" : "Set as target role"}
                    </button>
                    ) : (
                    isActive && <span className="text-xs font-semibold text-[#3FD8C2]">Your target role</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Tab 5: What-If Simulator */}
      {activeTab === "whatif" && (
        <WhatIfSimulator
          studentId={dashboard.student.id}
          activeRole={dashboard.active_role}
          activeRoleName={dashboard.active_role_match.role_name}
          baselineMatch={dashboard.active_role_match.match_pct}
          gaps={dashboard.gaps}
          allSkills={dashboard.skills}
          roleMatches={dashboard.role_matches}
        />
      )}

      {/* Tab 6: Weekly Study Planner */}
      {activeTab === "planner" && (
        <WeeklyStudyPlanner
          studentId={dashboard.student.id}
          activeRole={dashboard.active_role}
          activeRoleName={dashboard.active_role_match.role_name}
        />
      )}

      {/* Tab 7: Resume Upload & Skill Confirmation */}
      {activeTab === "resume" && (
        <ResumeSkillUpload
          studentId={dashboard.student.id}
          canEdit={canEdit}
          roleName={dashboard.active_role_match.role_name}
          requirements={[...dashboard.active_role_match.missing_skills, ...dashboard.active_role_match.met_skills]}
          onDashboardUpdated={(updated, msg) => {
            setDashboard(updated);
            setStatusMessage(msg);
          }}
        />
      )}

      {/* Tab 8: Local Data-Grounded Mentor */}
      {activeTab === "mentor" && (
        <StudentMentorChat
          studentId={dashboard.student.id}
          studentName={dashboard.student.name}
          activeRole={dashboard.active_role}
          dashboard={dashboard}
        />
      )}

      {canEdit && activeTab === "edit" && (
        <RecordEditor key={dashboard.student.id} dashboard={dashboard} onChanged={() => loadDashboard(dashboard.student.id)} />
      )}
    </div>
  );
}
