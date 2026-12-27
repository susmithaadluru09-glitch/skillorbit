/** The student's portrait: a planet whose ring fills to their target-role match. */
export function ReadinessPlanet({ match }: { match: number }) {
  return (
    <svg viewBox="0 0 160 120" className="hidden w-44 shrink-0 sm:block" role="img" aria-label={`Target role match ${match.toFixed(1)} percent`}>
      <defs>
        <radialGradient id="rp-body" cx="36%" cy="24%" r="82%">
          <stop offset="0" stopColor="#FFF0D0" /><stop offset="0.4" stopColor="#F0A548" /><stop offset="0.78" stopColor="#8A3F14" /><stop offset="1" stopColor="#2B0F06" />
        </radialGradient>
        <clipPath id="rp-back"><rect x="0" y="0" width="160" height="60" /></clipPath>
        <clipPath id="rp-front"><rect x="0" y="60" width="160" height="60" /></clipPath>
      </defs>
      {(["rp-back", "rp-front"] as const).map((half) => (
        <g key={half}>
          {half === "rp-front" && <circle cx="80" cy="60" r="36" fill="url(#rp-body)" />}
          <g transform="rotate(-14 80 60)">
            <g clipPath={`url(#${half})`} fill="none" strokeWidth="7">
              <ellipse cx="80" cy="60" rx="66" ry="21" stroke="#2A3547" />
              <ellipse cx="80" cy="60" rx="66" ry="21" stroke="#FFB547" pathLength={100} strokeDasharray={`${match} 100`} transform="rotate(180 80 60)" />
            </g>
          </g>
        </g>
      ))}
    </svg>
  );
}
