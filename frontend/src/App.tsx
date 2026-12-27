import { Suspense, lazy, useEffect, useState } from "react";
import { GraduationCap, LogOut, Users } from "lucide-react";
import { MotionConfig } from "motion/react";
import { HeroSection } from "@/components/HeroSection";
import { LandingHeader } from "@/components/LandingHeader";
import { LandingSections } from "@/components/LandingSections";
import { fetchConstellation, fetchCurrentUser, SIGNED_OUT_EVENT, signOut } from "@/lib/api";
import { HERO_LOCAL_CONSTELLATION } from "@/lib/constellationFallback";
import { Wordmark } from "@/components/Wordmark";
import type { AuthUser, ConstellationResponse, UserRole } from "@/types/api";

const StudentDashboard = lazy(() =>
  import("@/components/StudentDashboard").then((m) => ({ default: m.StudentDashboard })),
);
const FacultyDashboard = lazy(() =>
  import("@/components/FacultyDashboard").then((m) => ({ default: m.FacultyDashboard })),
);
const AllStudents = lazy(() => import("@/components/AllStudents").then((m) => ({ default: m.AllStudents })));
const LoginPage = lazy(() => import("@/components/LoginPage").then((m) => ({ default: m.LoginPage })));

// Name of STU-0001, the student whose path the landing page follows.
const HERO_STUDENT = "Farhan Desai";

type AppRoute = "landing" | "login" | "student" | "faculty";

interface Location {
  route: AppRoute;
  /** Which student to show; null means the signed-in student, or the list of everyone for faculty. */
  studentId: string | null;
  loginAs: UserRole;
  signingUp: boolean;
}

function readHashRoute(): Location {
  const [path, query] = window.location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query ?? "");
  const loginAs: UserRole = path.startsWith("/faculty") || params.get("as") === "faculty" ? "faculty" : "student";
  const signingUp = path.startsWith("/signup");
  const route = signingUp ? "login" : (["login", "student", "faculty"] as const).find((r) => path.startsWith(`/${r}`)) ?? "landing";
  return { route, studentId: route === "student" ? params.get("id") : null, loginAs, signingUp };
}

export function App() {
  const [{ route, studentId, loginAs, signingUp }, setLocation] = useState(readHashRoute);
  // undefined while the server is asked, null when nobody is signed in
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [constellation, setConstellation] = useState<ConstellationResponse>(
    HERO_LOCAL_CONSTELLATION,
  );

  useEffect(() => {
    let cancelled = false;
    fetchConstellation("STU-0001")
      .then((data) => {
        if (!cancelled) {
          setConstellation(data);
        }
      })
      .catch(() => {
        // Keep local fallback snapshot if backend is not started yet
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    fetchCurrentUser().then(setUser).catch(() => setUser(null));
    const onHashChange = () => setLocation(readHashRoute());
    const onSignedOut = () => {
      setUser(null);
      setNotice("Your session ended. Sign in again to carry on.");
    };
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
    };
  }, []);

  const go = (hash: string) => {
    window.location.hash = hash;
    setLocation(readHashRoute());
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const openStudent = (sid?: string) => go(sid ? `/student?id=${encodeURIComponent(sid)}` : "/student");
  const openFaculty = () => go("/faculty");
  const openLogin = (as: UserRole) => {
    setNotice(null);
    go(`/login?as=${as}`);
  };
  const enterStudent = (sid?: string) => (user ? openStudent(user.role === "faculty" ? sid : undefined) : openLogin("student"));
  const enterFaculty = () => (user?.role === "faculty" ? openFaculty() : openLogin("faculty"));

  const handleSignedIn = (next: AuthUser) => {
    setUser(next);
    setNotice(null);
    // Faculty who followed a link to a student go on to that student.
    if (next.role === "student") openStudent();
    else if (route !== "student") openFaculty();
    else window.scrollTo({ top: 0, behavior: "instant" });
  };
  const handleSignOut = async () => {
    await signOut().catch(() => undefined);
    setUser(null);
    openLogin(user?.role ?? "student");
  };

  const needsLogin = route === "login" || (route !== "landing" && user === null);
  // Students always see their own record, whatever the address says.
  const showFaculty = route === "faculty" && user?.role === "faculty";
  const shownStudent = user?.role === "student" ? user.student_id : studentId;

  const learningPath = constellation.learning_path ?? HERO_LOCAL_CONSTELLATION.learning_path;
  const targetRole =
    constellation.roles.find((r) => r.id === "ml_engineer")?.name ?? "Machine Learning Engineer";

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#0A0E14] text-[#F3EFE6]">
        {route === "landing" ? (
          <main>
            <LandingHeader
              signedIn={Boolean(user)}
              onOpenDashboard={() => (user?.role === "faculty" ? openFaculty() : openStudent())}
              onExploreStudent={() => enterStudent("STU-0001")}
              onExploreFaculty={enterFaculty}
            />
            <HeroSection
              learningPath={learningPath}
              targetRoleName={targetRole}
              studentName={HERO_STUDENT}
              onExploreStudent={() => enterStudent("STU-0001")}
              onExploreFaculty={enterFaculty}
            />

            <LandingSections
              constellation={constellation}
              onExploreStudent={(sid) => enterStudent(sid ?? "STU-0001")}
              onExploreFaculty={enterFaculty}
            />
          </main>
        ) : needsLogin ? (
          <Suspense fallback={<div className="min-h-svh bg-[#06080C]" />}>
            <LoginPage initialRole={loginAs} notice={notice} signingUp={signingUp}
              onSwitch={(as, toSignUp) => { setNotice(null); go(`/${toSignUp ? "signup" : "login"}?as=${as}`); }}
              onSignedIn={handleSignedIn} onHome={() => go("/")} />
          </Suspense>
        ) : !user ? (
          <p role="status" className="p-12 text-base text-muted">Checking your sign-in…</p>
        ) : (
          <>
            <header className="top-0 sm:sticky z-30 border-b border-[#232C3A] bg-[#0A0E14]">
              <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
                <button type="button" onClick={() => go("/")} aria-label="SkillOrbit home" className="rounded-lg hover:opacity-85">
                  <Wordmark />
                </button>
                <span className="hidden text-sm text-muted xl:inline">Synthetic demo data, no real students</span>
                <div className="flex flex-wrap items-center gap-3">
                {user.role === "faculty" && <nav aria-label="Workspace switcher" className="well flex items-center gap-1 rounded-full! p-1">
                  {(
                    [
                      ["student", "All students", GraduationCap],
                      ["faculty", "Class overview", Users],
                    ] as const
                  ).map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => (id === "faculty" ? openFaculty() : openStudent())}
                      aria-current={route === id ? "page" : undefined}
                      className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full px-3 text-sm sm:px-3.5 font-semibold transition-colors ${
                        route === id ? "bg-[#FFB547] text-[#0A0E14]" : "text-[#CFC8BA] hover:text-[#F3EFE6]"
                      }`}
                    >
                      <Icon className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </nav>}
                  <span data-testid="signed-in-as" className="hidden max-w-56 truncate text-sm md:inline">
                    {user.name}<span className="text-muted"> ({user.role})</span>
                  </span>
                  <button type="button" onClick={handleSignOut} className="btn-ghost h-10 px-4 text-sm">
                    <LogOut className="h-4 w-4" aria-hidden="true" />Sign out
                  </button>
                </div>
              </div>
            </header>

            <main>
              <Suspense
                fallback={
                  <div className="mx-auto max-w-[1320px] px-5 py-12 text-sm text-[#9AA5B5] sm:px-8">
                    Loading workspace...
                  </div>
                }
              >
                {showFaculty ? (
                  <FacultyDashboard onInspectStudent={openStudent} />
                ) : !shownStudent ? (
                  <AllStudents onOpen={openStudent} />
                ) : (
                  <StudentDashboard
                    studentId={shownStudent}
                    canEdit={user.role === "faculty"}
                    onChangeStudentId={openStudent}
                    onShowAll={() => openStudent()}
                  />
                )}
              </Suspense>
            </main>
          </>
        )}
      </div>
    </MotionConfig>
  );
}

export default App;
