import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Check } from "lucide-react";
import { fetchConstellation, requestAccount } from "@/lib/api";
import type { RoleSummary, UserRole } from "@/types/api";
import { FIELD } from "./LoginPage";

interface Props {
  role: UserRole;
  /** How much of the form is filled in, from 0 to 1. The planets answer to it. */
  onTyped: (progress: number) => void;
  onDone: () => void;
}

const LABEL = "block text-sm font-medium text-[#E4DED2]";
const EMPTY = { name: "", student_id: "", email: "", password: "", program: "", semester: "1", target_role: "" };
type FieldName = keyof typeof EMPTY;

export function SignupForm({ role, onTyped, onDone }: Props) {
  const [form, setForm] = useState(EMPTY);
  const [careers, setCareers] = useState<RoleSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: FieldName | null; text: string } | null>(null);
  const [sent, setSent] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const sentRef = useRef<HTMLHeadingElement>(null);
  const isStudent = role === "student";

  useEffect(() => {
    if (isStudent) {
      fetchConstellation()
        .then((c) => setCareers(c.roles))
        .catch((e: Error) => setError({ field: null, text: e.message }));
    }
  }, [isStudent]);
  useEffect(() => { if (sent) sentRef.current?.focus(); }, [sent]);

  const needed: [FieldName, string][] = [
    ["name", "Enter your full name."],
    ...(isStudent ? [["student_id", "Enter your roll number."] as [FieldName, string]] : []),
    ["email", "Enter your email."],
    ["password", "Choose a password with at least 8 characters."],
    ["program", isStudent ? "Enter your program." : "Enter your department."],
    ...(isStudent ? [["target_role", "Choose the career you're aiming for."] as [FieldName, string]] : []),
  ];

  const set = (field: FieldName, value: string) => {
    const next = { ...form, [field]: value };
    setForm(next);
    onTyped(needed.filter(([f]) => next[f].trim()).length / needed.length);
  };
  const props = (field: FieldName) => ({
    id: `signup-${field}`,
    name: field,
    value: form[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set(field, e.target.value),
    "aria-invalid": error?.field === field,
    "aria-describedby": error?.field === field ? "signup-error" : undefined,
    className: `mt-2 ${FIELD}`,
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing = needed.find(([f]) => !form[f].trim() || (f === "password" && form.password.length < 8));
    if (missing) {
      setError({ field: missing[0], text: missing[1] });
      formRef.current?.querySelector<HTMLElement>(`#signup-${missing[0]}`)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const { name, email, password, program } = form;
    try {
      await requestAccount(isStudent ? { ...form, role, semester: Number(form.semester) } : { role, name, email, password, program });
      onTyped(1);
      setSent(true);
    } catch (err) {
      setError({ field: null, text: err instanceof Error ? err.message : "Your request wasn't sent. Try again." });
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="mt-6" data-testid="signup-sent">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-[#3FD8C2]/15 text-[#3FD8C2]"><Check className="h-6 w-6" aria-hidden="true" /></span>
        <h2 ref={sentRef} tabIndex={-1} className="mt-4 font-display text-3xl outline-none">Request sent</h2>
        <p className="mt-2 text-base leading-relaxed text-[#CFC8BA]">
          Faculty will check your details. Once they approve, sign in with <strong className="break-words font-semibold text-[#F3EFE6]">{form.email.trim()}</strong> and the password you just chose.
        </p>
        <button type="button" onClick={onDone} className="btn-primary mt-6 h-13 w-full text-base">Go to sign in</button>
      </div>
    );
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-describedby="login-role-note" className="mt-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={LABEL}>Full name<input {...props("name")} autoComplete="name" maxLength={100} /></label>
        {isStudent
          ? <label className={LABEL}>Roll number<input {...props("student_id")} autoComplete="off" spellCheck={false} maxLength={40} placeholder="CS-24-001" /></label>
          : <label className={LABEL}>Department<input {...props("program")} maxLength={100} placeholder="Computer Science" /></label>}
        <label className={LABEL}>Email<input {...props("email")} type="email" autoComplete="username" maxLength={254} placeholder="you@college.edu" /></label>
        <label className={LABEL}>Password<input {...props("password")} type="password" autoComplete="new-password" maxLength={200} placeholder="8 or more characters" /></label>
        {isStudent && (
          <>
            <label className={LABEL}>Program<input {...props("program")} maxLength={100} placeholder="B.Tech Computer Science" /></label>
            <label className={LABEL}>Semester
              <select {...props("semester")}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
            </label>
            <label className={`${LABEL} sm:col-span-2`}>Career you&apos;re aiming for
              <select {...props("target_role")}>
                <option value="">Choose one</option>
                {careers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
          </>
        )}
      </div>
      {error && (
        <p id="signup-error" role="alert" className="mt-4 flex items-start gap-2 text-sm text-[#FF8F8F]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error.text}
        </p>
      )}
      <button type="submit" disabled={busy} className="btn-primary mt-6 h-13 w-full text-base">
        {busy ? "Sending…" : "Ask for my account"}{!busy && <ArrowRight className="h-5 w-5" aria-hidden="true" />}
      </button>
    </form>
  );
}
