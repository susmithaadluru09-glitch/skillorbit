import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { Atmosphere, GLOW, linear, LOOKS, planetUniforms, seeded, Sky, Sun, useShader, Warmup } from "./solar/parts";
import * as glsl from "./solar/shaders";
import { mix, smooth } from "./solar/solarTiming";
import type { UserRole } from "@/types/api";

/** Written by the form, read by the scene every frame. */
export interface LoginSignal {
  /** 0 to 1, bumped by every keystroke. */
  energy: number;
  /** How much of the email is typed, 0 to 1; orbits light up one after another. */
  progress: number;
  /** Set once the server accepts the login. */
  launch: boolean;
}

interface Props {
  signal: RefObject<LoginSignal>;
  role: UserRole;
  paused: boolean;
  onReady: () => void;
}

// Distance from the sun, size, speed and starting place of each planet.
const PLANETS = [
  { r: 2.75, size: 0.2, speed: 0.34, start: 2.3, look: 3 },
  { r: 3.5, size: 0.31, speed: 0.26, start: 5.3, look: 0 },
  { r: 4.45, size: 0.4, speed: 0.2, start: 1.05, look: 1, moon: true },
  { r: 5.35, size: 0.27, speed: 0.165, start: 3.75, look: 4 },
  { r: 7.0, size: 0.74, speed: 0.105, start: 0.3, look: 2, ring: true },
  { r: 8.35, size: 0.5, speed: 0.08, start: 2.75, look: 6 },
  { r: 9.6, size: 0.42, speed: 0.062, start: 4.55, look: 5 },
];

function Planet({ index, signal, time }: { index: number; signal: RefObject<LoginSignal>; time: { value: number } }) {
  const p = PLANETS[index];
  const look = LOOKS[p.look];
  const place = useRef<THREE.Group>(null);
  const globe = useRef<THREE.Mesh>(null);
  const moon = useRef<THREE.Group>(null);
  const surface = useMemo(() => ({ ...planetUniforms(look, index * 9.1 + 4, 1.35), uFromSun: { value: 1 } }), [look, index]);
  const orbit = useMemo(
    () => ({ uColor: { value: linear(look.rim) }, uRadius: { value: p.r }, uAngle: { value: 0 }, uLit: { value: 0.15 } }),
    [look, p.r],
  );
  const moonSurface = useMemo(() => ({ ...planetUniforms(LOOKS[3], 77, 1.2), uFromSun: { value: 1 } }), []);
  const material = useShader(glsl.surfaceVertex, glsl.planetFragment, surface);
  const moonMaterial = useShader(glsl.surfaceVertex, glsl.planetFragment, moonSurface);
  const orbitMaterial = useShader(glsl.uvVertex, glsl.orbitFragment, orbit, { ...GLOW, side: THREE.DoubleSide });
  const ringMaterial = useShader(glsl.uvVertex, glsl.planetRingFragment, surface, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const swept = useRef(p.start);
  const last = useRef(0);

  useFrame(() => {
    const step = time.value - last.current;
    last.current = time.value;
    const rush = signal.current.launch ? 14 : 1;
    swept.current += step * p.speed * rush;
    const a = swept.current;
    place.current?.position.set(Math.cos(a) * p.r, 0, Math.sin(a) * p.r);
    if (globe.current) globe.current.rotation.y = time.value * 0.16;
    moon.current?.position.set(Math.cos(time.value * 0.9) * 0.78, 0.12, Math.sin(time.value * 0.9) * 0.78);
    const lit = signal.current.launch || signal.current.progress * PLANETS.length > index ? 1 : 0.15;
    orbit.uAngle.value = a;
    orbit.uLit.value = mix(orbit.uLit.value, lit, 0.07);
  });

  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} material={orbitMaterial}>
        <ringGeometry args={[p.r - 0.14, p.r + 0.14, 192, 1]} />
      </mesh>
      <group ref={place}>
        <mesh ref={globe} material={material} scale={p.size}>
          <sphereGeometry args={[1, 56, 56]} />
        </mesh>
        <Atmosphere radius={p.size * 1.16} color={look.rim} power={2.4} gain={0.85} segments={32} />
        {p.ring && (
          <mesh rotation={[-1.2, 0.28, 0]} material={ringMaterial} scale={1.45}>
            <ringGeometry args={[0.62, 1.14, 96, 1]} />
          </mesh>
        )}
        {p.moon && (
          <group ref={moon}>
            <mesh material={moonMaterial} scale={0.09}>
              <sphereGeometry args={[1, 24, 24]} />
            </mesh>
          </group>
        )}
      </group>
    </>
  );
}

/** Rubble between the inner and outer planets. */
function Belt({ time }: { time: { value: number } }) {
  const rocks = useRef<THREE.InstancedMesh>(null);
  const count = 420;
  useEffect(() => {
    const rnd = seeded(91);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2, r = 6.05 + (rnd() + rnd() - 1) * 0.36, s = 0.012 + rnd() ** 3 * 0.05;
      q.setFromEuler(e.set(rnd() * 6, rnd() * 6, rnd() * 6));
      m.compose(new THREE.Vector3(Math.cos(a) * r, (rnd() - 0.5) * 0.18, Math.sin(a) * r), q, new THREE.Vector3(s, s * (0.6 + rnd() * 0.5), s));
      rocks.current?.setMatrixAt(i, m);
    }
    if (rocks.current) rocks.current.instanceMatrix.needsUpdate = true;
  }, []);
  useFrame(() => {
    if (rocks.current) rocks.current.rotation.y = -time.value * 0.035;
  });
  return (
    <instancedMesh ref={rocks} args={[undefined, undefined, count]} frustumCulled={false}>
      <icosahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#B79B78" roughness={0.9} flatShading />
    </instancedMesh>
  );
}

function System({ signal, role, paused, onBuilt }: Omit<Props, "onReady"> & { onBuilt: () => void }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const time = useMemo(() => ({ value: 0 }), []);
  const haze = useMemo(() => ({ value: 0.12 }), []);
  const energy = useRef(0);
  const height = useRef(role === "faculty" ? 1 : 0);
  const dive = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const drift = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX / window.innerWidth - 0.5, y: e.clientY / window.innerHeight - 0.5 };
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  // One part per turn, so building the scene never blocks typing.
  const [built, setBuilt] = useState(0);
  const parts = PLANETS.length + 2;
  useEffect(() => {
    if (built >= parts) {
      onBuilt();
      return;
    }
    const next = setTimeout(() => setBuilt((n) => n + 1), 0);
    return () => clearTimeout(next);
  }, [built, parts, onBuilt]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const s = signal.current;
    if (!paused) time.value += delta;
    s.energy = Math.max(0, s.energy - delta * 1.6);
    energy.current = mix(energy.current, paused ? 0 : s.energy, 0.2);
    // A student looks along the plane at their own path; faculty look down on every orbit at once.
    const target = role === "faculty" ? 1 : 0;
    height.current = paused ? target : mix(height.current, target, 1 - Math.exp(-delta * 2.4));
    dive.current = s.launch ? Math.min(1, dive.current + delta / 0.95) : 0;

    drift.current.x = mix(drift.current.x, paused ? 0 : pointer.current.x, 0.04);
    drift.current.y = mix(drift.current.y, paused ? 0 : pointer.current.y, 0.04);
    const h = smooth(height.current);
    const d = dive.current ** 3;
    const narrow = size.width < 900;
    const back = narrow ? 1.35 : 1;
    camera.position.set(
      mix(mix(-1.6, 0, h) + drift.current.x * 2.2, 0, d),
      mix((mix(4.1, 16, h) - drift.current.y * 1.4) * back, 0.3, d),
      mix(mix(12.8, 9.6, h) * back, 1.9, d),
    );
    camera.lookAt(0, 0, 0);
    // The system sits left of centre; the form takes the right side.
    const at = narrow ? 0.5 : mix(0.33, 0.5, d);
    // Raised a little on wide screens, clear of the headline below it.
    const raise = narrow ? 0 : mix(0.08, 0, d);
    (camera as THREE.PerspectiveCamera).setViewOffset(size.width, size.height, (0.5 - at) * size.width, raise * size.height, size.width, size.height);
  });

  return (
    <>
      <Sky time={time} descent={haze} />
      <pointLight intensity={60} distance={0} decay={1.4} color="#FFD7A0" />
      <ambientLight intensity={0.12} color="#9FC4C8" />
      {built > 0 && <Sun time={time} energy={energy} />}
      <group>
        {PLANETS.slice(0, Math.max(0, built - 1)).map((p, i) => <Planet key={p.r} index={i} signal={signal} time={time} />)}
        {built > PLANETS.length + 1 && <Belt time={time} />}
      </group>
    </>
  );
}

export default function LoginScene({ onReady, ...system }: Props) {
  const [warm, setWarm] = useState(false);
  const [built, setBuilt] = useState(false);
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio, 1.5));
  const finish = useCallback(() => setBuilt(true), []);
  const start = useCallback(() => {
    setWarm(true);
    onReady();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- warming up must happen once
  }, []);
  return (
    <Canvas
      dpr={dpr}
      frameloop={warm ? "always" : "never"}
      camera={{ position: [-1.6, 4.1, 12.8], fov: 42, near: 0.1, far: 140 }}
      gl={{ antialias: false, powerPreference: "high-performance", stencil: false }}
      aria-hidden="true"
    >
      <PerformanceMonitor onDecline={() => setDpr((d) => Math.max(0.8, d - 0.25))} flipflops={2}>
        <System {...system} onBuilt={finish} />
        {built && <Warmup onWarm={start} />}
        {built && (
          <EffectComposer multisampling={4} enableNormalPass={false}>
            <Bloom mipmapBlur intensity={0.8} luminanceThreshold={0.85} luminanceSmoothing={0.3} radius={0.72} />
            <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
            <Vignette eskil={false} offset={0.2} darkness={0.6} />
            <Noise premultiply opacity={0.1} />
          </EffectComposer>
        )}
      </PerformanceMonitor>
    </Canvas>
  );
}
