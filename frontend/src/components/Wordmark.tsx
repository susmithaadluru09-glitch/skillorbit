export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg viewBox="0 0 40 40" className="h-8 w-8" aria-hidden="true">
        <circle cx="20" cy="20" r="7" fill="#FFB547" />
        <ellipse cx="20" cy="20" rx="17.5" ry="7" fill="none" stroke="#F3EFE6" strokeWidth="1.8" transform="rotate(-24 20 20)" />
        <circle cx="35.4" cy="13.4" r="3.2" fill="#3FD8C2" />
      </svg>
      <span className="font-display text-[1.7rem] leading-none tracking-[-0.01em] text-[#F3EFE6]">SkillOrbit</span>
    </span>
  );
}
