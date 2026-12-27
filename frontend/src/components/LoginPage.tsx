import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowRight, Eye, EyeOff, GraduationCap, Pause, Play, Users } from "lucide-react";
import { ApiError, fetchDemoLogins, signIn } from "@/lib/api";
import { canUseWebGL, useMediaQuery } from "@/lib/environment";
import type { AuthUser, UserRole } from "@/types/api";
import type { LoginSignal } from "./LoginScene";
import { SignupForm } from "./SignupForm";
import { Wordmark } from "./Wordmark";

const LoginScene = lazy(() => import("./LoginScene"));

interface Props {
  initialRole: UserRole;
  /** Why the visitor landed here, when it wasn't their own choice. */
  notice: string | null;
  /** Show the form for a new account instead of the sign-in form. */
  signingUp: boolean;
  onSwitch: (role: UserRole, toSignUp: boolean) => void;
  onSignedIn: (user: AuthUser) => void;
  onHome: () => void;
}

const ROLES = [
  { id: "student", label: "Student", icon: GraduationCap, line: "See where you stand, and what to learn next.", can: "You can view your own record.", join: "Your roll number connects you to the marks your college has for you." },
  { id: "faculty", label: "Faculty", icon: Users, line: "See the whole class, and keep its records right.", can: "You can view and edit every student's record.", join: "Another faculty member confirms you teach here before you can see any student." },
] as const;

export const FIELD =
  "h-13 w-full rounded-xl border border-[#3A465A] bg-[#070A0F]/80 px-4 text-base text-[#F3EFE6] placeholder:text-[#7F8A9B] hover:border-[#5A6880] focus-visible:border-[#FFB547]";

/** The same system drawn flat, for browsers without 3D and while the 3D version loads. */
function StillSystem() {
  return (
    <svg viewBox="-500 -300 1000 600" className="absolute left-0 top-0 h-full w-full lg:w-[66%]" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="login-sun">
          <stop offset="0" stopColor="#FFF0C4" /><stop offset="0.4" stopColor="#FFC55E" /><stop offset="0.8" stopColor="#F08A20" /><stop offset="1" stopColor="#B8430A" />
        </radialGradient>
        <radialGradient id="login-glow">
          <stop offset="0" stopColor="#FF9A3C" stopOpacity="0.55" /><stop offset="1" stopColor="#FF7A1A" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r="250" fill="url(#login-glow)" />
      {[130, 175, 225, 285, 360, 440].map((r) => <ellipse key={r} rx={r} ry={r * 0.36} fill="none" stroke="#8F7A58" strokeOpacity="0.45" />)}
      <circle r="68" fill="url(#login-sun)" />
      <circle cx="-118" cy="20" r="9" fill="#9AA5B0" />
      <circle cx="150" cy="33" r="13" fill="#D9702F" />
      <circle cx="-160" cy="57" r="17" fill="#2F9A93" />
      <circle cx="250" cy="-50" r="12" fill="#C9434A" />
      <circle cx="285" cy="79" r="30" fill="#E2B26B" />
      <ellipse cx="285" cy="79" rx="52" ry="12" fill="none" stroke="#E2C391" strokeWidth="5" strokeOpacity="0.7" transform="rotate(-14 285 79)" />
      <circle cx="-405" cy="-62" r="19" fill="#D8E4DF" />
    </svg>
  );
}

export function LoginPage({ initialRole, notice, signingUp, onSwitch, onSignedIn, onHome }: Props) {
  const [role, setRole] = useState<UserRole>(initialRole);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState<Awaited<ReturnType<typeof fetchDemoLogins>> | null>(null);
  const [ready, setReady] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [stopped, setStopped] = useState(false);
  const webgl = useMemo(() => canUseWebGL(), []);
  const signal = useRef<LoginSignal>({ energy: 0, progress: 0, launch: false });
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const still = reduced || stopped;
  const markReady = useCallback(() => setReady(true), []);

  useEffect(() => setRole(initialRole), [initialRole]);
  useEffect(() => {
    fetchDemoLogins().then(setDemo).catch(() => undefined);
  }, []);

  const typedEmail = (value: string) => {
    setEmail(value);
    const complete = /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/.test(value.trim());
    signal.current.progress = complete ? 1 : Math.min(0.9, value.length / 24);
    signal.current.energy = Math.min(1, signal.current.energy + 0.4);
  };

  const typed = useCallback((progress: number) => {
    signal.current.progress = progress;
    signal.current.energy = Math.min(1, signal.current.energy + 0.4);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim()) {
      setError("Enter your email.");
      emailRef.current?.focus();
      return;
    }
    if (!password) {
      setError("Enter your password.");
      passwordRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const user = await signIn(email.trim(), password, role);
      if (webgl && ready && !still) {
        signal.current.launch = true;
        setLeaving(true);
        await new Promise((done) => setTimeout(done, 950));
      }
      onSignedIn(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Try again.");
      setBusy(false);
      if (err instanceof ApiError && err.status === 401) passwordRef.current?.select();
    }
  };

  const chosen = ROLES.find((r) => r.id === role) ?? ROLES[0];
  const demoLogin = demo?.[role];

  return (
    <main className="relative isolate min-h-svh overflow-hidden bg-[#06080C]">
      <div className="absolute inset-x-0 top-0 -z-10 h-[21rem] lg:h-full">
        <div className={`absolute inset-0 transition-opacity delay-300 duration-700 ${webgl && ready ? "opacity-0" : "opacity-100"}`}><StillSystem /></div>
        {webgl && (
          <div className={`absolute inset-0 transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`}>
            <Suspense fallback={null}>
              <LoginScene signal={signal} role={role} paused={still} onReady={markReady} />
            </Suspense>
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#06080C] to-transparent lg:hidden" />
        <div className="absolute inset-x-0 bottom-0 hidden h-[42%] bg-gradient-to-t from-[#06080C] via-[#06080C]/70 to-transparent lg:block" />
        <div className="absolute inset-y-0 right-0 hidden w-[46%] bg-gradient-to-l from-[#06080C] via-[#06080C]/75 to-transparent lg:block" />
      </div>
      {leaving && <div className="login-flash pointer-events-none fixed inset-0 z-50" />}

      <div className="flex min-h-svh flex-col">
        <header className="flex items-center justify-between px-5 py-4 sm:px-[3vw]">
          <button type="button" onClick={onHome} aria-label="SkillOrbit home" className="rounded-lg hover:opacity-85"><Wordmark /></button>
          {webgl && !reduced && (
            <button type="button" onClick={() => setStopped((s) => !s)} className="btn-ghost h-10 px-4 text-sm">
              {stopped ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
              {stopped ? "Play motion" : "Pause motion"}
            </button>
          )}
        </header>

        <div className={`grid flex-1 items-end gap-10 px-5 pb-10 pt-52 sm:px-[3vw] ${signingUp ? "lg:grid-cols-[1fr_34rem]" : "lg:grid-cols-[1fr_27rem] xl:grid-cols-[1fr_29rem]"} lg:items-center lg:pt-0 xl:pr-[6vw]`}>
          <p key={role} className="login-line hidden max-w-[11em] self-end pb-6 font-display text-5xl leading-[1.02] text-[#F3EFE6] lg:block xl:text-6xl">
            {chosen.line}
          </p>

          <div className={`login-card mx-auto w-full p-6 sm:p-8 lg:max-w-none ${signingUp ? "max-w-xl" : "max-w-md"}`}>
            <h1 className="font-display text-5xl leading-none text-[#F3EFE6]">{signingUp ? "Create your account" : "Sign in"}</h1>
            {notice && <p role="status" className="mt-3 text-base text-[#FFCB7D]">{notice}</p>}

            <fieldset className="mt-6">
              <legend className="sr-only">{signingUp ? "I am joining as" : "I am signing in as"}</legend>
              <div className="grid grid-cols-2 gap-1 rounded-full border border-[#2A3444] bg-[#070A0F]/80 p-1">
                {ROLES.map(({ id, label, icon: Icon }) => (
                  <label
                    key={id}
                    className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full text-base font-semibold transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#FFB547] ${
                      role === id ? "bg-[#FFB547] text-[#0A0E14]" : "text-[#CFC8BA] hover:text-[#F3EFE6]"
                    }`}
                  >
                    <input type="radio" name="role" value={id} checked={role === id} onChange={() => { setRole(id); setError(null); }} className="sr-only" />
                    <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                    {label}
                  </label>
                ))}
              </div>
              <p id="login-role-note" className="mt-3 text-sm text-[#AEB8C6]">{signingUp ? chosen.join : chosen.can}</p>
            </fieldset>

            {signingUp ? (
              <SignupForm key={role} role={role} onTyped={typed} onDone={() => onSwitch(role, false)} />
            ) : (
            <form onSubmit={submit} noValidate aria-describedby="login-role-note">

            <label htmlFor="login-email" className="mt-5 block text-sm font-medium text-[#E4DED2]">Email</label>
            <input
              ref={emailRef} id="login-email" type="email" autoComplete="username" inputMode="email" spellCheck={false} maxLength={254}
              placeholder="you@college.edu" value={email} onChange={(e) => typedEmail(e.target.value)} aria-invalid={Boolean(error)}
              aria-describedby={error ? "login-error" : undefined} className={`mt-2 ${FIELD}`}
            />

            <label htmlFor="login-password" className="mt-5 block text-sm font-medium text-[#E4DED2]">Password</label>
            <div className="relative mt-2">
              <input
                ref={passwordRef} id="login-password" type={visible ? "text" : "password"} autoComplete="current-password" maxLength={200}
                value={password} onChange={(e) => { setPassword(e.target.value); signal.current.energy = Math.min(1, signal.current.energy + 0.4); }}
                aria-invalid={Boolean(error)} aria-describedby={error ? "login-error" : undefined} className={`${FIELD} pr-13`}
              />
              <button type="button" onClick={() => setVisible((v) => !v)} aria-label={visible ? "Hide password" : "Show password"} className="absolute right-1.5 top-1.5 grid h-10 w-10 place-items-center rounded-lg text-[#AEB8C6] hover:text-[#F3EFE6]">
                {visible ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>

            {error && (
              <p id="login-error" role="alert" className="mt-4 flex items-start gap-2 text-sm text-[#FF8F8F]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}
              </p>
            )}

            <button type="submit" disabled={busy} className="btn-primary mt-6 h-13 w-full text-base">
              {busy ? "Signing in…" : `Sign in as ${chosen.label.toLowerCase()}`}
              {!busy && <ArrowRight className="h-5 w-5" aria-hidden="true" />}
            </button>

            {demoLogin && (
              <button
                type="button"
                onClick={() => { typedEmail(demoLogin.email); setPassword(demoLogin.password); setError(null); }}
                className="mt-4 w-full rounded-lg py-2 text-sm font-medium text-[#3FD8C2] underline decoration-[#3FD8C2]/40 underline-offset-4 hover:decoration-[#3FD8C2]"
              >
                Fill in the demo {role} login
              </button>
            )}
            <p className="mt-3 text-sm text-[#AEB8C6]">Forgot your password? Ask faculty to set a new one.</p>
            </form>
            )}

            <p className="mt-6 border-t border-[#2A3444] pt-5 text-base text-[#CFC8BA]">
              {signingUp ? "Already have an account?" : "New here?"}{" "}
              <button
                type="button" onClick={() => { setError(null); onSwitch(role, !signingUp); }}
                className="rounded font-semibold text-[#FFB547] underline decoration-[#FFB547]/40 underline-offset-4 hover:decoration-[#FFB547]"
              >
                {signingUp ? "Sign in" : `Create a ${role} account`}
              </button>
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
