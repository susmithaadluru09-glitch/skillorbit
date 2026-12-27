// Pieces shared by the landing descent and the login solar system.
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import * as glsl from "./shaders";
import { mix } from "./solarTiming";

export type Look = { a: string; b: string; c: string; rim: string; band: number; scale: number; bump: number };
export const LOOKS: Look[] = [
  { a: "#6E2A14", b: "#D9702F", c: "#F6D9A8", rim: "#FF9A4A", band: 0, scale: 2.3, bump: 0.16 },
  { a: "#0E3B42", b: "#2F9A93", c: "#E9E2CF", rim: "#5FE6D4", band: 0, scale: 1.9, bump: 0.1 },
  { a: "#8A5A2B", b: "#E2B26B", c: "#FFF0D0", rim: "#FFCF82", band: 1, scale: 1.7, bump: 0.02 },
  { a: "#2B323D", b: "#7C8794", c: "#D8D6CD", rim: "#B8C7D6", band: 0, scale: 3.4, bump: 0.22 },
  { a: "#5A1720", b: "#C9434A", c: "#FFB38A", rim: "#FF7F70", band: 1, scale: 1.4, bump: 0.03 },
  { a: "#24402F", b: "#7E9A55", c: "#EFE3B2", rim: "#CFE69A", band: 0, scale: 2.1, bump: 0.12 },
  { a: "#12313A", b: "#D8E4DF", c: "#FFFFFF", rim: "#A8FFF2", band: 0, scale: 2.7, bump: 0.14 },
];

/** Builds the material here rather than in JSX, so its uniforms stay the shared objects we animate. */
export function useShader(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, options?: THREE.ShaderMaterialParameters) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- options are constants at every call site
  const material = useMemo(() => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, ...options }), [vertexShader, fragmentShader, uniforms]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}
export const GLOW: THREE.ShaderMaterialParameters = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };

export const linear = (hex: string) => new THREE.Color(hex);

export function planetUniforms(look: Look, seed: number, gain = 1, lights = 0) {
  return {
    uA: { value: linear(look.a) }, uB: { value: linear(look.b) }, uC: { value: linear(look.c) }, uRim: { value: linear(look.rim) },
    uBand: { value: look.band }, uSeed: { value: seed }, uScale: { value: look.scale }, uBump: { value: look.bump },
    uLights: { value: lights }, uGain: { value: gain }, uFromSun: { value: 0 },
  };
}

export function Atmosphere({ radius, color, power, gain, segments = 48 }: { radius: number; color: string; power: number; gain: number; segments?: number }) {
  const uniforms = useMemo(
    () => ({ uColor: { value: linear(color) }, uPower: { value: power }, uGain: { value: gain } }),
    [color, power, gain],
  );
  const material = useShader(glsl.surfaceVertex, glsl.atmosphereFragment, uniforms, { ...GLOW, side: THREE.BackSide });
  return (
    <mesh material={material}>
      <sphereGeometry args={[radius, segments, segments]} />
    </mesh>
  );
}

/** `energy` (0 to 1) makes the corona swell; the login page feeds it keystrokes. */
export function Sun({ time, energy }: { time: { value: number }; energy?: RefObject<number> }) {
  const corona = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(() => ({ uTime: time }), [time]);
  const surface = useShader(glsl.surfaceVertex, glsl.sunFragment, uniforms);
  const halo = useShader(glsl.uvVertex, glsl.coronaFragment, uniforms, GLOW);
  useFrame(({ camera }) => {
    corona.current?.quaternion.copy(camera.quaternion);
    if (energy) corona.current?.scale.setScalar(1 + energy.current * 0.3);
  });
  return (
    <group>
      <mesh material={surface}>
        <sphereGeometry args={[1.7, 96, 96]} />
      </mesh>
      <mesh ref={corona} material={halo}>
        <planeGeometry args={[13, 13]} />
      </mesh>
    </group>
  );
}

export function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export function Sky({ time, descent }: { time: { value: number }; descent: { value: number } }) {
  const group = useRef<THREE.Group>(null);
  const dome = useRef<THREE.Mesh>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  const uniforms = useMemo(() => ({ uTime: time, uDescent: descent }), [time, descent]);
  const starUniforms = useMemo(() => ({ uDpr: { value: 1 } }), []);
  const stars = useMemo(() => {
    const rnd = seeded(42);
    const n = 1900;
    const pos = new Float32Array(n * 3), size = new Float32Array(n), tint = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, z = rnd() * 2 - 1, r = Math.sqrt(1 - z * z) * 52;
      pos.set([Math.cos(a) * r, z * 52, Math.sin(a) * r], i * 3);
      const bright = rnd() ** 5;
      size[i] = 1.6 + bright * 4.6;
      const warm = rnd(), k = 0.35 + bright * 1.5;
      tint.set([k, k * mix(0.8, 0.96, warm), k * mix(0.58, 1.0, warm)], i * 3);
    }
    return { pos, size, tint };
  }, []);
  const starMaterial = useShader(glsl.starVertex, glsl.starFragment, starUniforms, GLOW);
  const skyMaterial = useShader(glsl.uvVertex, glsl.skyFragment, uniforms, { side: THREE.BackSide, depthWrite: false });
  useFrame(({ camera }) => {
    // Stars trail the camera slightly, so the descent keeps a sense of distance.
    group.current?.position.set(camera.position.x, camera.position.y * 0.86, camera.position.z);
    dome.current?.position.copy(camera.position);
    starUniforms.uDpr.value = dpr;
  });
  return (
    <>
      <group ref={group}>
        <points frustumCulled={false} material={starMaterial}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[stars.pos, 3]} />
            <bufferAttribute attach="attributes-aSize" args={[stars.size, 1]} />
            <bufferAttribute attach="attributes-aTint" args={[stars.tint, 3]} />
          </bufferGeometry>
        </points>
      </group>
      <mesh ref={dome} frustumCulled={false} renderOrder={-10} material={skyMaterial}>
        <sphereGeometry args={[78, 32, 24]} />
      </mesh>
    </>
  );
}

/** Compiles every shader off the main thread before the first frame, so the page never freezes. */
export function Warmup({ onWarm }: { onWarm: () => void }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    let cancelled = false;
    // Shaders depend on where they draw to, so compile for the same kind of target the effects use.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    const previous = gl.toneMapping;
    gl.toneMapping = THREE.NoToneMapping;
    gl.setRenderTarget(target);
    const compiled = gl.compileAsync(scene, camera);
    gl.setRenderTarget(null);
    gl.toneMapping = previous;
    const done = () => {
      target.dispose();
      if (!cancelled) onWarm();
    };
    compiled.then(done, done);
    return () => { cancelled = true; };
  }, [gl, scene, camera, onWarm]);
  return null;
}

