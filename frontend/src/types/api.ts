export type SkillStatus = "mastered" | "developing" | "gap" | "no_data" | "neutral";

export interface ConstellationNode {
  id: string;
  name: string;
  category: string;
  depth: number;
  position: [number, number, number];
  prerequisites: string[];
  dependents: string[];
  proficiency: number | null;
  has_data: boolean;
  required_level?: number | null;
  confidence: string | null;
  status: SkillStatus;
  importance?: number;
  in_recommended_path: boolean;
  path_step?: number | null;
}

export interface ConstellationEdge {
  source: string;
  target: string;
}

export interface RoleSummary {
  id: string;
  name: string;
  summary: string;
}

export interface LearningPathStep {
  step: number;
  skill_id: string;
  skill_name: string;
  category: string;
  current_proficiency: number | null;
  has_data: boolean;
  required_level: number;
  gap: number;
  importance_weight: number;
  priority_score: number;
  prerequisites: string[];
  prerequisite_names: string[];
  resource_id: string;
  resource_title: string;
  resource_url: string;
  resource_level: string;
  estimated_hours: number;
  reason: string;
}

export interface ConstellationResponse {
  synthetic_data: boolean;
  roles: RoleSummary[];
  learning_path: LearningPathStep[];
  nodes: ConstellationNode[];
  edges: ConstellationEdge[];
  categories: string[];
}

export interface StudentListItem {
  id: string;
  name: string;
  program: string;
  semester: number;
  target_role: string;
  target_role_name: string | null;
  email: string | null;
  last_login_at: string | null;
}

export interface StudentsListResponse {
  synthetic_data: boolean;
  total: number;
  students: StudentListItem[];
}

export interface SkillProficiencyItem {
  skill_id: string;
  skill_name: string;
  category: string;
  proficiency: number;
  has_data: boolean;
  confidence: string;
  sources_present: string[];
  weights_used: Record<string, number>;
  assessment_avg: number | null;
  project_avg: number | null;
  course_avg: number | null;
  evidence_count: number;
}

export interface RoleSkillEntry {
  skill_id: string;
  skill_name: string;
  category: string;
  proficiency: number;
  required_level: number;
  weight: number;
  gap: number;
  weighted_gap: number;
  confidence: string;
}

export interface RoleMatchItem {
  role_id: string;
  role_name: string;
  summary: string;
  match_pct: number;
  missing_skills: RoleSkillEntry[];
  met_skills: RoleSkillEntry[];
  total_weighted_gap: number;
}

export interface CategoryRadarPoint {
  category: string;
  /** Average of assessed skills only; null when none has been assessed. */
  proficiency: number | null;
  assessed: number;
  total: number;
  target: number;
}

export interface AwaitingAssessment {
  skill_id: string;
  skill_name: string;
  proficiency: number;
  required_level: number;
}

export interface ProgressTimelinePoint {
  month: string;
  composite_score: number;
  assessment_avg: number | null;
  project_avg: number | null;
  courses_completed: number;
  activities: number;
}

export interface SupportFlag {
  rule: string;
  severity: "high" | "medium";
  detail: string;
}

export interface StudentDashboardResponse {
  synthetic_data: boolean;
  reference_date: string;
  student: {
    id: string;
    name: string;
    program: string;
    semester: number;
    target_role: string;
  };
  active_role: string;
  active_role_match: RoleMatchItem;
  role_matches: RoleMatchItem[];
  skills: SkillProficiencyItem[];
  category_radar: CategoryRadarPoint[];
  strengths: SkillProficiencyItem[];
  gaps: RoleSkillEntry[];
  learning_path: LearningPathStep[];
  /** Finished on the path but still below target until a new assessment is recorded. */
  awaiting_assessment: AwaitingAssessment[];
  total_path_hours: number;
  progress_over_time: ProgressTimelinePoint[];
  support_flags: SupportFlag[];
  constellation: {
    nodes: ConstellationNode[];
    edges: ConstellationEdge[];
    categories: string[];
  };
}

export interface FacultyHeatmapRow {
  skill_id: string;
  skill_name: string;
  category: string;
  cohort_avg: number | null;
  assessed_students: number;
  below_50_pct: number | null;
  by_program: Record<string, number | null>;
}

export interface FacultyCommonGap {
  skill_id: string;
  skill_name: string;
  category: string;
  students_with_gap: number;
  avg_gap: number;
}

export interface FacultyClusterSkill {
  skill_id: string;
  skill_name: string;
  avg: number;
}

export interface FacultyCluster {
  cluster_id: number;
  label: string;
  student_count: number;
  avg_proficiency: number;
  avg_role_match: number;
  strongest_skills: FacultyClusterSkill[];
  weakest_skills: FacultyClusterSkill[];
  sample_students: string[];
}

export interface FacultyFlaggedStudent {
  student_id: string;
  name: string;
  program: string;
  semester: number;
  target_role: string;
  target_role_name: string;
  role_match_pct: number;
  flags: SupportFlag[];
  flag_count: number;
  max_severity: "high" | "medium";
}

export interface FacultyOverviewResponse {
  synthetic_data: boolean;
  total_students: number;
  programs: string[];
  avg_role_match: number;
  flagged_count: number;
  heatmap: FacultyHeatmapRow[];
  common_gaps: FacultyCommonGap[];
  clusters: FacultyCluster[];
  students_needing_support: FacultyFlaggedStudent[];
  reference_date: string;
}

export interface CsvImportRowError {
  row: number;
  column: string;
  message: string;
}

export interface CsvImportResponse {
  ok: boolean;
  accepted_rows: number;
  total_rows: number;
  students_affected?: string[];
  marks_added?: number;
  /** Marks already stored from an earlier upload. */
  marks_skipped?: number;
  new_students?: number;
  students?: { id: string; name: string; email: string; marks: number; is_new: boolean }[];
  errors: CsvImportRowError[];
}

export interface WhatIfRoleDelta {
  role_id: string;
  role_name: string;
  baseline_pct: number;
  simulated_pct: number;
  delta: number;
}

export interface WhatIfSimulationResponse {
  synthetic_data: boolean;
  active_role: string;
  role_name: string;
  applied_skills: {
    skill_id: string;
    skill_name: string;
    before: number | null;
    simulated: number;
  }[];
  baseline_match: number;
  simulated_match: number;
  match_delta: number;
  remaining_gaps: RoleSkillEntry[];
  simulated_learning_path: LearningPathStep[];
  simulated_total_hours: number;
  role_deltas: WhatIfRoleDelta[];
}

export interface StudyPlannerItem {
  step: number;
  skill_id: string;
  skill_name: string;
  category: string;
  hours_this_week: number;
  total_skill_hours: number;
  resource_title: string;
  resource_url: string;
  resource_level: string;
  prerequisite_names: string[];
  completed_this_week: boolean;
}

export interface StudyPlannerWeek {
  week: number;
  allocated_hours: number;
  remaining_capacity: number;
  items: StudyPlannerItem[];
}

export interface StudyPlannerResponse {
  synthetic_data: boolean;
  student_id: string;
  active_role: string;
  hours_per_week: number;
  total_hours: number;
  total_weeks: number;
  weeks: StudyPlannerWeek[];
}

export interface ResumeSkillSuggestion {
  skill_id: string;
  skill_name: string;
  category: string;
  current_proficiency: number | null;
  has_data: boolean;
  /** True when real evidence exists, which a self-reported level never overrides. */
  measured: boolean;
  suggested_proficiency: number;
  matched_terms: string[];
  snippet: string;
}

export interface ResumeParseResponse {
  synthetic_data: boolean;
  student_id: string;
  filename: string;
  extracted_chars: number;
  suggestions: ResumeSkillSuggestion[];
}

export interface MentorResponse {
  synthetic_data: boolean;
  student_id: string;
  reply: string;
  grounded_facts: string[];
  out_of_scope: boolean;
  used_llm: boolean;
}

export type UserRole = "student" | "faculty";

export interface AuthUser {
  id: number;
  email: string;
  role: UserRole;
  name: string;
  student_id: string | null;
}

export type ShowcaseStudent = Omit<StudentDashboardResponse, "support_flags" | "progress_over_time">;
export type PublicCohort = Pick<
  FacultyOverviewResponse,
  "synthetic_data" | "total_students" | "programs" | "avg_role_match" | "flagged_count" | "heatmap" | "common_gaps"
> & { clusters: Omit<FacultyCluster, "sample_students">[] };

export type RecordKind = "assessment" | "project" | "course";

export interface StudentRecord {
  id: number;
  kind: RecordKind;
  skill_id: string;
  skill_name: string;
  /** Null for courses, which are only finished or not. */
  value: number | null;
  date: string;
}

export interface StudentRecords {
  student_id: string;
  email: string | null;
  last_login_at: string | null;
  records: StudentRecord[];
  changes: { id: number; at: string; user_name: string; summary: string }[];
}

export interface StudentDetailsInput {
  name?: string;
  program?: string;
  semester?: number;
  target_role?: string;
  email?: string;
  password?: string;
}

export interface NewAccountInput {
  role: UserRole;
  name: string;
  email: string;
  password: string;
  program?: string;
  semester?: number;
  target_role?: string;
}

/** For faculty, program holds the department they teach in. */
export interface SignupInput extends NewAccountInput {
  program: string;
  student_id?: string;
}

export interface SignupRequest {
  id: number;
  role: UserRole;
  email: string;
  name: string;
  program: string;
  student_id: string | null;
  semester: number | null;
  created_at: string;
  /** Whose record this roll number already belongs to, if any. */
  record_name: string | null;
  /** Set when somebody already uses that record's account. */
  in_use_by: string | null;
}

/** One student's overview, as listed for faculty. */
export interface StudentOverviewRow {
  id: string;
  name: string;
  program: string;
  semester: number;
  target_role_name: string;
  role_match_pct: number;
  skills_met: number;
  skills_needed: number;
  assessed_skills: number;
  /** null when the student has no marks yet. */
  avg_score: number | null;
  category_scores: Record<string, number>;
  strongest: { skill_name: string; score: number } | null;
  biggest_gap: { skill_name: string; score: number | null; required: number } | null;
  flags: string[];
}

export type Pathway = "remediation" | "scaffolding" | "advancement";
export type BehaviourId = "persistence" | "decomposition" | "velocity";

export interface TutorState {
  /** False until the student has answered enough questions for the model to say something about them. */
  ready: boolean;
  answers: number;
  answers_needed: number;
  simulated_answers: number;
  limits: { remediate_below: number; advance_above: number };
  language_model: boolean;
  start: { skill_id: string; skill_name: string } | null;
  decision: {
    pathway: Pathway;
    current_id: string;
    current_name: string;
    current_chance: number;
    target_id: string;
    target_name: string;
    target_chance: number;
    trail: { skill_id: string; skill_name: string; chance: number }[];
    evidence: { skill_id: string; skill_name: string; share: number }[];
    reason: string;
  } | null;
  skills: { skill_id: string; skill_name: string; chance: number; pathway: Pathway; answers: number; in_career: boolean }[];
  /** observed is the average measured so far; score is the model's forecast, null where testing found it no better than guessing. */
  behaviour: { id: BehaviourId; score: number | null; observed: number | null; evidence: number }[];
  recent: {
    skill_id: string;
    skill_name: string;
    difficulty: number;
    kind: "choice" | "code";
    correct: boolean;
    solved: boolean;
    attempts: number;
    hints: number;
    seconds: number;
    benchmark: number;
    at: string;
    source: "simulated" | "live";
  }[];
}

export interface TutorQuestion {
  id: string;
  kind: "choice" | "code";
  skill_id: string;
  difficulty: number;
  text: string;
  benchmark: number;
  options?: string[];
  starter?: string;
  attempts: number;
  hints_used: number;
  last_code: string | null;
}

export interface TutorResult {
  solved: boolean;
  done: boolean;
  attempts: number;
  message: string;
  solution: { answer: string | null; facts: string[] } | null;
}

export interface TutorHint {
  text: string;
  level: number;
  source: "built in" | "language model";
  /** Suggestions thrown away by the check before this one was shown. */
  rejected: number;
}

export interface ClassTutorResponse {
  pathways: Record<Pathway, number>;
  not_enough_practice: number;
  behaviour: Record<BehaviourId, number | null>;
  strengthen_first: { skill_name: string; students: number }[];
  evaluation: {
    learners: { train: number; tune: number; test: number };
    models: { model: "bkt" | "dkt" | "akt" | "mtakt"; runs: number; answers: number; auc: number; auc_low: number; auc_high: number; rmse: number }[];
    hint_check: { wrong_hints: number; caught: number; built_in_hints: number; built_in_passed: number };
  };
}
