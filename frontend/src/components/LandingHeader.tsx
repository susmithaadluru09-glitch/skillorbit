import { useEffect, useState } from "react";
import { Wordmark } from "./Wordmark";

interface Props {
  signedIn: boolean;
  onOpenDashboard: () => void;
  onExploreStudent: () => void;
  onExploreFaculty: () => void;
}

const LINKS = [
  ["how-it-works", "How it works"],
  ["skill-map-preview", "Skill map"],
  ["career-match-demo", "Career match"],
  ["faculty-insights", "Faculty"],
] as const;

/** Clear over the hero, solid once the sections below it start. */
export function LandingHeader({ signedIn, onOpenDashboard, onExploreStudent, onExploreFaculty }: Props) {
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const first = document.getElementById("how-it-works");
      // Narrow screens have no pinned hero, so page text would run behind a clear bar.
      const narrow = window.innerWidth < 1024 && window.scrollY > 40;
      setSolid(narrow || (first ? first.getBoundingClientRect().top < 90 : false));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const jump = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    // The hero is many screens tall, so an animated jump past it would take too long.
    document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
  };

  return (
    <header className={`fixed inset-x-0 top-0 z-40 transition-colors duration-200 ${solid ? "border-b border-[#232C3A] bg-[#0A0E14]" : "border-b border-transparent"}`}>
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-[3vw] sm:py-4">
        <Wordmark />
        <nav aria-label="Page sections" className="hidden items-center gap-8 text-[0.95rem] lg:flex">
          {LINKS.map(([id, label]) => (
            <a key={id} href={`#${id}`} onClick={(e) => jump(e, id)} className="text-[#E4DED2] hover:text-accent">
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          {signedIn ? (
            <button type="button" onClick={onOpenDashboard} className="btn-primary h-10 px-5 text-sm">Open dashboard</button>
          ) : (
            <>
              <button type="button" onClick={onExploreStudent} className="btn-primary h-10 px-4 text-sm sm:px-5">Student sign in</button>
              <button type="button" onClick={onExploreFaculty} className="btn-ghost hidden! h-10 px-5 text-sm sm:inline-flex!">Faculty sign in</button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
