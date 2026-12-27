import { useEffect, useState } from "react";
import { ArrowRight, UserPlus } from "lucide-react";
import { createAccount, fetchConstellation, fetchStudents } from "@/lib/api";
import type { RoleSummary, StudentListItem, UserRole } from "@/types/api";

interface Props {
  /** Changes whenever the class data does, so the list refreshes with it. */
  version: unknown;
  onInspectStudent: (id: string) => void;
  onCreated: () => Promise<void> | void;
}

const INPUT = "well block h-10 w-full min-w-0 px-3 text-sm text-[#F3EFE6]";
const LABEL = "block text-sm text-[#AEB8C6]";
const EMPTY = { role: "student" as UserRole, name: "", email: "", password: "", program: "", semester: "1", target_role: "" };

export function AccountsPanel({ version, onInspectStudent, onCreated }: Props) {
  const [search, setSearch] = useState("");
  const [students, setStudents] = useState<StudentListItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchStudents(search, 8)
        .then((r) => { if (!cancelled) { setStudents(r.students); setListError(null); } })
        .catch((e: Error) => { if (!cancelled) setListError(e.message); });
    }, 150);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, version]);

  useEffect(() => {
    if (adding && roles.length === 0) fetchConstellation().then((c) => setRoles(c.roles)).catch((e: Error) => setError(e.message));
  }, [adding, roles.length]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { name, email, password, role } = form;
      const account = await createAccount(role === "faculty" ? { role, name, email, password } : { ...form, semester: Number(form.semester) });
      setCreated(`${account.name} can now sign in with ${account.email}.`);
      setForm(EMPTY);
      setAdding(false);
      await onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The account wasn't created.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="accounts-heading" className="panel p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="accounts-heading" className="font-display text-3xl">Find and edit a student</h2>
          <p className="mt-1 text-sm text-muted">Open a record to see its dashboard, correct scores or reset a login.</p>
        </div>
        <button type="button" aria-expanded={adding} onClick={() => { setAdding((a) => !a); setCreated(null); }} className="btn-ghost h-10 px-5 text-sm">
          <UserPlus className="h-4 w-4" aria-hidden="true" />{adding ? "Close form" : "Add an account"}
        </button>
      </div>

      {created && <p role="status" className="mt-4 text-sm text-[#3FD8C2]">{created}</p>}

      {adding && (
        <form onSubmit={submit} className="well mt-5 p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className={LABEL}>Account type
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })} className={`mt-1.5 ${INPUT}`}>
                <option value="student">Student (read-only)</option>
                <option value="faculty">Faculty (can edit)</option>
              </select>
            </label>
            <label className={LABEL}>Full name
              <input required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`mt-1.5 ${INPUT}`} />
            </label>
            <label className={LABEL}>Email
              <input required type="email" maxLength={254} autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={`mt-1.5 ${INPUT}`} />
            </label>
            <label className={LABEL}>First password
              <input required type="password" minLength={8} maxLength={200} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={`mt-1.5 ${INPUT}`} />
            </label>
            {form.role === "student" && (
              <>
                <label className={LABEL}>Program
                  <input required maxLength={100} value={form.program} onChange={(e) => setForm({ ...form, program: e.target.value })} className={`mt-1.5 ${INPUT}`} />
                </label>
                <label className={LABEL}>Semester
                  <input required type="number" min={1} max={12} value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} className={`mt-1.5 ${INPUT}`} />
                </label>
                <label className={LABEL}>Target career role
                  <select required value={form.target_role} onChange={(e) => setForm({ ...form, target_role: e.target.value })} className={`mt-1.5 ${INPUT}`}>
                    <option value="">Choose one</option>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
              </>
            )}
          </div>
          {error && <p role="alert" className="mt-4 text-sm text-[#FF8F8F]">{error}</p>}
          <button type="submit" disabled={busy} className="btn-primary mt-5 h-10 px-5 text-sm">{busy ? "Creating…" : "Create account"}</button>
        </form>
      )}

      <label className={`${LABEL} mt-5 sm:max-w-sm`}>Search by name, ID, program or email
        <input type="search" data-testid="roster-search" value={search} onChange={(e) => setSearch(e.target.value)} className={`mt-1.5 ${INPUT}`} />
      </label>
      {listError && <p role="alert" className="mt-4 text-sm text-[#FF8F8F]">{listError}</p>}
      {!students && !listError && <p role="status" className="mt-4 text-sm text-muted">Loading students…</p>}
      {students?.length === 0 && <p className="mt-4 text-sm text-muted">No student matches that search.</p>}
      <ul className="mt-4 divide-y divide-[#232C3A]">
        {students?.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3 text-sm">
            <span className="w-full min-w-0 sm:w-56"><span className="font-medium">{s.name}</span><span className="block text-muted">{s.id}, semester {s.semester}</span></span>
            <span className="min-w-0 flex-1 basis-56 break-words text-muted">{s.email}</span>
            <span className="text-muted">{s.last_login_at ? `Signed in ${new Date(s.last_login_at).toLocaleDateString(undefined, { dateStyle: "medium" })}` : "Not signed in yet"}</span>
            <button type="button" onClick={() => onInspectStudent(s.id)} aria-label={`Open ${s.name}'s record`} className="btn-ghost h-9 px-4">
              Open<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {students && students.length === 8 && <p className="mt-3 text-sm text-muted">Showing the first 8. Search to find anyone else.</p>}
    </section>
  );
}
