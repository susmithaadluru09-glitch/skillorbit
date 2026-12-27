import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Pause, Play } from "lucide-react";
import type { LearningPathStep } from "@/types/api";
import { canUseWebGL, useMediaQuery } from "@/lib/environment";
import { stepStatus, STATUS_HEX } from "@/lib/status";
import { SolarDescentFallback } from "./solar/SolarDescentFallback";
import { clamp, computeBeatPhase, mix } from "./solar/solarTiming";

const SolarDescent3D = lazy(() => import("./solar/SolarDescent3D"));

interface HeroSectionProps {
  learningPath: LearningPathStep[];
  targetRoleName: string;
  studentName: string;
  onExploreStudent: () => void;
  onExploreFaculty: () => void;
}

export function HeroSection(props: HeroSectionProps) {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const compact = useMediaQuery("(max-width: 1023px)");
  const webgl = useMemo(() => canUseWebGL(), []);
  if (!webgl || reducedMotion || compact) return <SolarDescentFallback {...props} />;
  return <Descent {...props} />;
}

function Descent({ learningPath, targetRoleName, studentName, onExploreStudent, onExploreFaculty }: HeroSectionProps) {
  const track = useRef<HTMLElement>(null);
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const beat = useRef(0);
  const [activeBeat, setActiveBeat] = useState(0);
  const [paused, setPaused] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [ready, setReady] = useState(false);

  const steps = learningPath.length;
  const beats = steps + 2;

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let shown = true;
    const sync = () => setOnScreen(shown && !document.hidden);
    const io = new IntersectionObserver(([entry]) => {
      shown = entry.isIntersecting;
      sync();
    });
    io.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  // One loop drives both the 3D scene and the text, so they can never drift apart.
  useEffect(() => {
    if (!onScreen) return;
    let frame = 0;
    let last = performance.now();
    let eased = -1;
    const tick = (now: number) => {
      const el = track.current;
      if (el) {
        const range = Math.max(1, el.offsetHeight - window.innerHeight);
        const progress = clamp(-el.getBoundingClientRect().top / range, 0, 1);
        eased = eased < 0 ? progress : mix(eased, progress, 1 - Math.exp(-(now - last) / 110));
        const phase = computeBeatPhase(eased, steps);
        beat.current = phase.beatFloat;
        setActiveBeat(phase.activeBeat);
        panels.current.forEach((panel, i) => {
          if (!panel) return;
          const distance = i - phase.beatFloat;
          const opacity = clamp(1 - Math.abs(distance) * 2.6, 0, 1);
          panel.style.opacity = String(opacity);
          panel.style.visibility = opacity === 0 ? "hidden" : "visible";
          panel.style.transform = `translate3d(0, ${(distance * 46).toFixed(2)}vh, 0)`;
        });
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [onScreen, steps]);

  const goTo = (index: number) => {
    const el = track.current;
    if (!el) return;
    const range = el.offsetHeight - window.innerHeight;
    // The middle of each plateau, where the ring has settled and the text is fully visible.
    const progress = index === 0 ? 0 : index === steps + 1 ? 1 : (index - 0.08) / (steps + 1);
    window.scrollTo({ top: el.offsetTop + range * progress, behavior: "smooth" });
  };

  const stops = ["Start", ...learningPath.map((s) => s.skill_name), targetRoleName];

  return (
    <section ref={track} aria-label="The learning path as a descent from the sun" className="relative" style={{ height: `${beats * 92}vh` }}>
      <div className="sticky top-0 h-screen overflow-hidden bg-bg">
        <div className={`absolute inset-0 transition-opacity duration-1000 ${ready ? "opacity-100" : "opacity-0"}`}>
          <Suspense fallback={null}>
            <SolarDescent3D learningPath={learningPath} beat={beat} paused={paused} active={onScreen} onReady={() => setReady(true)} />
          </Suspense>
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-bg to-transparent" />

        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-bg/75 to-transparent" />

        {/* Opening */}
        <div ref={(el) => { panels.current[0] = el; }} className="absolute inset-0 flex items-end bg-[radial-gradient(ellipse_70%_75%_at_12%_82%,rgb(10_8_10/0.82),transparent_72%)] px-[5vw] pb-[9vh]">
          <div className="max-w-[64vw]">
            <h1 className="font-display text-[clamp(4rem,min(9.4vw,17vh),11rem)] leading-[0.86] tracking-[-0.03em] text-text">
              See what you know. Know what&apos;s next.
            </h1>
            <div className="mt-8 flex items-center gap-6">
              <p className="max-w-[44ch] text-lg leading-relaxed text-[#CFC8BA]">
                SkillOrbit turns scores, projects and courses into one honest skill map, then plots the
                shortest way down to the job you want.
              </p>
              <button type="button" onClick={() => goTo(1)} className="btn-primary h-13 shrink-0 px-6 text-base">
                Begin the descent
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* One level per skill */}
        {learningPath.map((step, i) => {
          const status = stepStatus(step);
          const known = status !== "no_data";
          return (
            <div key={step.skill_id} ref={(el) => { panels.current[i + 1] = el; }} style={{ visibility: "hidden" }}
              className="absolute inset-y-0 right-[6vw] flex w-[38vw] max-w-[620px] items-center">
              <div>
                <p className="text-base text-muted">Step {step.step} of {steps}</p>
                <h2 className="mt-2 font-display text-[clamp(2.8rem,5vw,5.6rem)] leading-[0.94] tracking-[-0.02em] text-text">
                  {step.skill_name}
                </h2>
                <dl className="mt-10 flex items-end gap-9">
                  <div>
                    <dd className="font-display text-[clamp(4.5rem,8vw,8.5rem)] leading-[0.8] tabular-nums" style={{ color: STATUS_HEX[status] }}>
                      {known ? Math.round(step.current_proficiency ?? 0) : "–"}
                    </dd>
                    <dt className="mt-3 text-sm text-muted">{known ? "Score today" : "No data yet"}</dt>
                  </div>
                  <div>
                    <dd className="font-display text-5xl leading-[0.8] tabular-nums text-text">{Math.round(step.required_level)}</dd>
                    <dt className="mt-3 text-sm text-muted">Target, at the pin</dt>
                  </div>
                  <div>
                    <dd className="font-display text-5xl leading-[0.8] tabular-nums text-text">{step.estimated_hours}h</dd>
                    <dt className="mt-3 text-sm text-muted">Study time</dt>
                  </div>
                </dl>
                <p className="mt-7 max-w-[52ch] text-base leading-relaxed text-[#DAD4C8]">{step.reason}</p>
                <a href={step.resource_url} target="_blank" rel="noopener noreferrer"
                  className="mt-4 inline-block text-base text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
                  {step.resource_title}
                </a>
              </div>
            </div>
          );
        })}

        {/* Arrival */}
        <div ref={(el) => { panels.current[steps + 1] = el; }} style={{ visibility: "hidden" }}
          className="absolute inset-y-0 right-[5vw] flex w-[46vw] items-center pb-[20vh]">
          <div>
            <p className="text-lg text-mastered">{studentName}&apos;s target role</p>
            <h2 className="mt-2 font-display text-[clamp(3.6rem,7vw,8rem)] leading-[0.88] tracking-[-0.025em] text-text">
              {targetRoleName}
            </h2>
            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" onClick={onExploreStudent} className="btn-primary h-13 px-7 text-base">Student sign in</button>
              <button type="button" onClick={onExploreFaculty} className="btn-ghost h-13 px-7 text-base">Faculty sign in</button>
            </div>
          </div>
        </div>

        {/* Stops along the pole */}
        <nav aria-label="Stops on the descent" className="absolute right-3 top-1/2 flex -translate-y-1/2 flex-col">
          {stops.map((label, i) => (
            <button key={`${label}-${i}`} type="button" onClick={() => goTo(i)} aria-label={`Go to ${label}`}
              aria-current={i === activeBeat ? "step" : undefined} className="group flex h-7 w-7 items-center justify-center">
              <span className={`block w-1.5 rounded-full transition-all duration-200 ${i === activeBeat ? "h-6 bg-accent" : "h-1.5 bg-muted/60 group-hover:bg-text"}`} />
            </button>
          ))}
        </nav>

        <button type="button" onClick={() => setPaused((p) => !p)} aria-pressed={paused}
          className="absolute bottom-6 right-6 inline-flex h-10 items-center gap-2 rounded-full border border-white/15 bg-bg/60 px-4 text-sm text-[#CFC8BA] hover:text-text">
          {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
          {paused ? "Resume motion" : "Pause motion"}
        </button>
      </div>
    </section>
  );
}
