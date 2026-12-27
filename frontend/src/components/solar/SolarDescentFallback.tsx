import { stepStatus, STATUS_HEX } from "@/lib/status";
import type { LearningPathStep } from "@/types/api";

interface Props {
  learningPath: LearningPathStep[];
  targetRoleName: string;
  studentName: string;
  onExploreStudent: () => void;
  onExploreFaculty: () => void;
}

const PLANETS = [
  ["#F6D9A8", "#D9702F", "#3A130A"], ["#E9E2CF", "#2F9A93", "#07262B"], ["#FFF0D0", "#E2B26B", "#4A2C12"],
  ["#D8D6CD", "#7C8794", "#181D25"], ["#FFB38A", "#C9434A", "#310B12"], ["#EFE3B2", "#7E9A55", "#13261B"],
  ["#FFFFFF", "#B9D3CD", "#12313A"],
];

/** The ring gauge from the 3D scene, drawn flat: arc is the score, pin is the target. */
function Gauge({ step, index }: { step: LearningPathStep; index: number }) {
  const status = stepStatus(step);
  const score = status === "no_data" ? 0 : step.current_proficiency ?? 0;
  const [light, mid, dark] = PLANETS[index % PLANETS.length];
  const pin = (step.required_level / 100) * Math.PI * 2 - Math.PI / 2;
  return (
    <svg viewBox="0 0 120 120" className="h-24 w-24 shrink-0 sm:h-32 sm:w-32" aria-hidden="true">
      <defs>
        <radialGradient id={`planet-${index}`} cx="38%" cy="26%" r="78%">
          <stop offset="0" stopColor={light} /><stop offset="0.45" stopColor={mid} /><stop offset="1" stopColor={dark} />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="31" fill={`url(#planet-${index})`} />
      <circle cx="60" cy="60" r="48" fill="none" stroke="#F3EFE6" strokeOpacity="0.16" strokeWidth="6" strokeDasharray={status === "no_data" ? "3 4" : undefined} />
      {score > 0 && (
        <circle cx="60" cy="60" r="48" fill="none" stroke={STATUS_HEX[status]} strokeWidth="6" pathLength={100} strokeDasharray={`${score} 100`} transform="rotate(-90 60 60)" />
      )}
      <line x1={60 + Math.cos(pin) * 41} y1={60 + Math.sin(pin) * 41} x2={60 + Math.cos(pin) * 57} y2={60 + Math.sin(pin) * 57} stroke="#F3EFE6" strokeWidth="2.5" />
    </svg>
  );
}

/** Small screens, reduced motion and browsers without WebGL: the same descent as a still, scrollable column. */
export function SolarDescentFallback({ learningPath, targetRoleName, studentName, onExploreStudent, onExploreFaculty }: Props) {
  return (
    <section aria-label="The learning path as a descent from the sun" className="descent-still relative overflow-clip">
      <div aria-hidden="true" className="still-sun" />
      <div className="relative mx-auto max-w-[1080px] px-5 pt-[23rem] sm:px-10 sm:pt-[31rem]">
        <h1 className="max-w-[11ch] font-display text-[clamp(3.6rem,15vw,8.5rem)] leading-[0.88] tracking-[-0.03em] text-text">
          See what you know. Know what&apos;s next.
        </h1>
        <p className="mt-6 max-w-[44ch] text-lg leading-relaxed text-[#DAD4C8]">
          SkillOrbit turns scores, projects and courses into one honest skill map, then plots the shortest way
          down to the job you want.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" onClick={onExploreStudent} className="btn-primary h-12 px-6 text-base">Student sign in</button>
          <button type="button" onClick={onExploreFaculty} className="btn-ghost h-12 px-6 text-base">Faculty sign in</button>
        </div>

        <div className="relative mt-20 pl-16 sm:pl-56">
          <div aria-hidden="true" className="still-pole absolute bottom-0 left-6 top-0 w-1 sm:left-20" />
          {/* Sticky keeps the student in view, so scrolling the page slides them down the pole. */}
          <div aria-hidden="true" className="pointer-events-none absolute bottom-0 left-0 top-0 w-16 sm:w-40">
            <img src="/astronaut.webp" alt="" width={300} height={420} className="sticky top-[34vh] w-[4.6rem] max-w-none sm:ml-[1.6rem] sm:w-40" />
          </div>
          <ol>
            {learningPath.map((step, i) => {
              const status = stepStatus(step);
              return (
                <li key={step.skill_id} className="py-10 sm:py-14">
                  <div className="flex items-center gap-4 sm:gap-7">
                    <Gauge step={step} index={i} />
                    <p>
                      <span className="block font-display text-6xl leading-[0.9] sm:text-7xl" style={{ color: STATUS_HEX[status] }}>
                        {status === "no_data" ? "–" : Math.round(step.current_proficiency ?? 0)}
                      </span>
                      <span className="mt-1 block text-sm text-muted">
                        {status === "no_data" ? "No data yet" : "Score today"}, target {Math.round(step.required_level)}
                      </span>
                    </p>
                  </div>
                  <p className="mt-5 text-sm text-muted">Step {step.step} of {learningPath.length}</p>
                  <h2 className="mt-1 font-display text-4xl leading-[0.98] tracking-[-0.015em] text-text sm:text-6xl">{step.skill_name}</h2>
                  <p className="mt-3 max-w-[58ch] text-base leading-relaxed text-[#CFC8BA]">{step.reason}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <div className="still-horizon relative px-5 pb-40 pt-44 text-center">
        <p className="text-lg text-mastered">{studentName}&apos;s target role</p>
        <h2 className="mx-auto mt-2 max-w-[12ch] font-display text-[clamp(3.2rem,12vw,7.5rem)] leading-[0.9] tracking-[-0.025em] text-text">{targetRoleName}</h2>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={onExploreStudent} className="btn-primary h-12 px-6 text-base">Student sign in</button>
          <button type="button" onClick={onExploreFaculty} className="btn-ghost h-12 px-6 text-base">Faculty sign in</button>
        </div>
      </div>
    </section>
  );
}
