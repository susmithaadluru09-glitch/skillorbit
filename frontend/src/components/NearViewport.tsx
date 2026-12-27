import { useEffect, useRef, useState, type ReactNode } from "react";

/** Holds a 3D scene's space, and only starts it once the reader is about a screen away. */
export function NearViewport({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return <div ref={ref} className={className}>{near ? children : null}</div>;
}
