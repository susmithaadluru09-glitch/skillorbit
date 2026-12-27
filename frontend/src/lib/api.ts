import type {
  ClassTutorResponse,
  TutorHint,
  TutorQuestion,
  TutorResult,
  TutorState,
  StudentOverviewRow,
  SignupInput,
  SignupRequest,
  AuthUser,
  NewAccountInput,
  PublicCohort,
  RecordKind,
  ShowcaseStudent,
  StudentDetailsInput,
  StudentRecord,
  StudentRecords,
  UserRole,
  ConstellationResponse,
  CsvImportResponse,
  FacultyOverviewResponse,
  MentorResponse,
  ResumeParseResponse,
  StudentDashboardResponse,
  StudentsListResponse,
  StudyPlannerResponse,
  WhatIfSimulationResponse,
} from "@/types/api";

const API_BASE = "/api";

/** Fired when the server says nobody is signed in any more, so the app can show the login page. */
export const SIGNED_OUT_EVENT = "skillorbit:signed-out";

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Turns any failed response into one sentence that can be shown as it is. */
async function toError(resp: Response): Promise<ApiError> {
  if (resp.status === 401 && !resp.url.endsWith("/auth/login")) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  if (resp.status >= 500) return new ApiError("The server isn't responding. Check that the backend is running, then try again.", resp.status);
  const body = (await resp.json().catch(() => null)) as { detail?: string | { loc: (string | number)[]; msg: string }[] } | null;
  const detail = body?.detail;
  // The framework's own wording for an address it doesn't have: the page is newer than the running backend.
  if (resp.status === 404 && detail === "Not Found") return new ApiError("The backend is running an older version of SkillOrbit. Stop it, start it again, then try again.", 404);
  if (typeof detail === "string") return new ApiError(detail, resp.status);
  if (Array.isArray(detail) && detail.length > 0) {
    const text = detail
      .map((d) => `${String(d.loc.at(-1) ?? "")}: ${d.msg.replace(/^Value error, /, "")}`)
      .join(" ");
    return new ApiError(text.charAt(0).toUpperCase() + text.slice(1), resp.status);
  }
  return new ApiError(`That didn't work (error ${resp.status}).`, resp.status);
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${url}`, init);
  } catch {
    throw new ApiError("Can't reach the server. Check that the backend is running, then try again.", 0);
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await request(url, init);
  if (!resp.ok) throw await toError(resp);
  return resp.json() as Promise<T>;
}

function sendJson<T>(method: "POST" | "PATCH", url: string, body: unknown): Promise<T> {
  return fetchJson<T>(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export const fetchCurrentUser = () => fetchJson<{ user: AuthUser | null }>("/auth/me").then((r) => r.user);
export const signIn = (email: string, password: string, role: UserRole) =>
  sendJson<{ user: AuthUser }>("POST", "/auth/login", { email, password, role }).then((r) => r.user);
export const requestAccount = (body: SignupInput) => sendJson<{ status: string }>("POST", "/auth/signup", body);
export const fetchAllStudents = () => fetchJson<{ students: StudentOverviewRow[] }>("/faculty/students").then((r) => r.students);
export const fetchSignups = () => fetchJson<{ requests: SignupRequest[] }>("/faculty/signups").then((r) => r.requests);
export const decideSignup = (id: number, approve: boolean) =>
  sendJson<{ requests: SignupRequest[] }>("POST", `/faculty/signups/${id}`, { approve }).then((r) => r.requests);
export const signOut = () => fetchJson<{ status: string }>("/auth/logout", { method: "POST" });
export const fetchDemoLogins = () => fetchJson<Record<UserRole, { email: string; password: string } | null>>("/auth/demo");

export const fetchShowcaseStudent = (id: string) => fetchJson<ShowcaseStudent>(`/public/students/${encodeURIComponent(id)}`);
export const fetchPublicCohort = () => fetchJson<PublicCohort>("/public/cohort");

const studentUrl = (id: string) => `/students/${encodeURIComponent(id)}`;
export const fetchStudentRecords = (id: string) => fetchJson<StudentRecords>(`${studentUrl(id)}/records`);
export const addStudentRecord = (id: string, body: { kind: RecordKind; skill_id: string; value: number | null; date: string }) =>
  sendJson<StudentRecords>("POST", `${studentUrl(id)}/records`, body);
export const updateStudentRecord = (id: string, record: StudentRecord, body: { value: number | null; date: string }) =>
  sendJson<StudentRecords>("PATCH", `${studentUrl(id)}/records/${record.kind}/${record.id}`, body);
export const deleteStudentRecord = (id: string, record: StudentRecord) =>
  fetchJson<StudentRecords>(`${studentUrl(id)}/records/${record.kind}/${record.id}`, { method: "DELETE" });
export const updateStudentDetails = (id: string, body: StudentDetailsInput) => sendJson<StudentRecords>("PATCH", studentUrl(id), body);
export const createAccount = (body: NewAccountInput) =>
  sendJson<{ role: UserRole; name: string; email: string; student_id: string | null }>("POST", "/faculty/accounts", body);

export const fetchTutor = (id: string) => fetchJson<TutorState>(`${studentUrl(id)}/tutor`);
export const openTutorQuestion = (id: string, skillId?: string) =>
  sendJson<TutorQuestion>("POST", `${studentUrl(id)}/tutor/question`, { skill_id: skillId ?? null });
export const answerTutorQuestion = (id: string, questionId: string, answer: { choice: string } | { code: string }) =>
  sendJson<TutorResult>("POST", `${studentUrl(id)}/tutor/answer`, { question_id: questionId, ...answer });
export const askTutorHint = (id: string, questionId: string) =>
  sendJson<TutorHint>("POST", `${studentUrl(id)}/tutor/hint`, { question_id: questionId });
export const giveUpTutorQuestion = (id: string, questionId: string) =>
  sendJson<TutorResult>("POST", `${studentUrl(id)}/tutor/give-up`, { question_id: questionId });
export const fetchClassTutor = () => fetchJson<ClassTutorResponse>("/faculty/tutor");

export function fetchConstellation(studentId?: string): Promise<ConstellationResponse> {
  const qs = studentId ? `?student_id=${encodeURIComponent(studentId)}` : "";
  return fetchJson<ConstellationResponse>(`/constellation${qs}`);
}

export function fetchStudents(search = "", limit = 50): Promise<StudentsListResponse> {
  const params = new URLSearchParams();
  if (search.trim()) params.set("search", search.trim());
  params.set("limit", String(limit));
  return fetchJson<StudentsListResponse>(`/students?${params.toString()}`);
}

export function fetchStudentDashboard(
  studentId: string,
  roleId?: string,
): Promise<StudentDashboardResponse> {
  const qs = roleId ? `?role_id=${encodeURIComponent(roleId)}` : "";
  return fetchJson<StudentDashboardResponse>(
    `/students/${encodeURIComponent(studentId)}/dashboard${qs}`,
  );
}

export function markSkillComplete(
  studentId: string,
  skillId: string,
  resourceId?: string,
): Promise<StudentDashboardResponse> {
  return fetchJson<StudentDashboardResponse>(
    `/students/${encodeURIComponent(studentId)}/complete`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skill_id: skillId, resource_id: resourceId ?? null }),
    },
  );
}

export function updateTargetRole(
  studentId: string,
  targetRole: string,
): Promise<StudentDashboardResponse> {
  return fetchJson<StudentDashboardResponse>(
    `/students/${encodeURIComponent(studentId)}/target-role`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target_role: targetRole }),
    },
  );
}

export function addAssessment(
  studentId: string,
  skillId: string,
  score: number,
  date?: string,
): Promise<StudentDashboardResponse> {
  return fetchJson<StudentDashboardResponse>(
    `/students/${encodeURIComponent(studentId)}/assessments`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skill_id: skillId, score, date: date ?? null }),
    },
  );
}

export function fetchFacultyOverview(): Promise<FacultyOverviewResponse> {
  return fetchJson<FacultyOverviewResponse>("/faculty/overview");
}

export async function importCohortCsv(file: File): Promise<CsvImportResponse> {
  const form = new FormData();
  form.append("file", file);
  const resp = await request("/faculty/import-csv", { method: "POST", body: form });
  // A file with mistakes comes back as 422 with a list of them, which the page shows.
  if (!resp.ok && resp.status !== 422) throw await toError(resp);
  const payload = (await resp.json()) as CsvImportResponse;
  return payload;
}

export function resetDemoData(): Promise<{ status: string; counts: Record<string, number> }> {
  return fetchJson<{ status: string; counts: Record<string, number> }>("/faculty/reset-demo", {
    method: "POST",
  });
}

export function simulateWhatIf(
  studentId: string,
  skills: { skill_id: string; proficiency?: number }[],
  roleId?: string,
): Promise<WhatIfSimulationResponse> {
  return fetchJson<WhatIfSimulationResponse>(
    `/students/${encodeURIComponent(studentId)}/simulate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skills, role_id: roleId ?? null }),
    },
  );
}

export function fetchStudyPlanner(
  studentId: string,
  hoursPerWeek: number,
  roleId?: string,
): Promise<StudyPlannerResponse> {
  const params = new URLSearchParams({ hours_per_week: String(hoursPerWeek) });
  if (roleId) params.set("role_id", roleId);
  return fetchJson<StudyPlannerResponse>(
    `/students/${encodeURIComponent(studentId)}/study-planner?${params.toString()}`,
  );
}

export function getStudentReportPdfUrl(studentId: string, roleId?: string): string {
  const qs = roleId ? `?role_id=${encodeURIComponent(roleId)}` : "";
  return `${API_BASE}/students/${encodeURIComponent(studentId)}/report.pdf${qs}`;
}

export async function fetchSampleResumeText(): Promise<string> {
  const resp = await request("/students/sample-resume");
  if (!resp.ok) throw await toError(resp);
  return resp.text();
}

export async function parseStudentResume(
  studentId: string,
  payload: { file?: File; resumeText?: string },
): Promise<ResumeParseResponse> {
  const form = new FormData();
  if (payload.file) form.append("file", payload.file);
  if (payload.resumeText) form.append("resume_text", payload.resumeText);
  return fetchJson<ResumeParseResponse>(`${studentUrl(studentId)}/resume-parse`, { method: "POST", body: form });
}

export function confirmResumeSkills(
  studentId: string,
  skills: { skill_id: string; proficiency: number }[],
): Promise<StudentDashboardResponse> {
  return fetchJson<StudentDashboardResponse>(
    `/students/${encodeURIComponent(studentId)}/confirm-skills`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skills }),
    },
  );
}

export function askStudentMentor(
  studentId: string,
  message: string,
  roleId?: string,
): Promise<MentorResponse> {
  return fetchJson<MentorResponse>(
    `/students/${encodeURIComponent(studentId)}/mentor`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, role_id: roleId ?? null }),
    },
  );
}
