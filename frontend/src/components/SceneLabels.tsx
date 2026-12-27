import { useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

export interface SceneLabel {
  key: string;
  position: [number, number, number];
  content: ReactNode;
}

/** Plain HTML labels laid over a canvas. Pair with a LabelProjector inside the scene. */
export function LabelLayer({ labels, layer }: { labels: SceneLabel[]; layer: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={layer} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {labels.map((l) => (
        <div key={l.key} className="absolute left-0 top-0 will-change-transform" style={{ visibility: "hidden" }}>{l.content}</div>
      ))}
    </div>
  );
}

/** Moves each label to its 3D point every frame, following any group it is placed in. */
export function LabelProjector({ labels, layer }: { labels: SceneLabel[]; layer: RefObject<HTMLDivElement | null> }) {
  const anchor = useRef<THREE.Group>(null);
  const widths = useRef<Record<string, number>>({});
  const point = useRef(new THREE.Vector3());
  useFrame(({ camera, size }) => {
    const items = layer.current?.children;
    if (!items || !anchor.current) return;
    const placed: { x: number; y: number; w: number }[] = [];
    labels.forEach((l, i) => {
      const el = items[i] as HTMLElement | undefined;
      if (!el) return;
      const p = point.current.set(...l.position).applyMatrix4(anchor.current!.matrixWorld).project(camera);
      el.style.visibility = p.z < 1 ? "visible" : "hidden";
      const x = ((p.x + 1) / 2) * size.width;
      let y = ((1 - p.y) / 2) * size.height;
      const w = (widths.current[l.key] ??= el.offsetWidth);
      // Lift a label clear of any it would cover.
      for (let tries = 0; tries < 6; tries++) {
        const hit = placed.find((o) => Math.abs(o.x - x) < (o.w + w) / 2 + 4 && Math.abs(o.y - y) < 24);
        if (!hit) break;
        y = hit.y - 25;
      }
      placed.push({ x, y, w });
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    });
  });
  return <group ref={anchor} />;
}
