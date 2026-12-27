import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const NEBULA_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const NEBULA_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.05 + vec3(1.7, 9.2, 4.1);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float t = uTime * 0.024;

    vec3 q = vec3(
      fbm(dir * 2.2 + vec3(t, -t * 0.5, 0.0)),
      fbm(dir * 2.2 + vec3(4.3, 1.8, t * 0.6)),
      fbm(dir * 2.2 + vec3(-2.1, t * 0.4, 2.7))
    );
    float n1 = fbm(dir * 3.0 + q * 1.3);
    float n2 = fbm(dir * 4.4 - q * 1.0 + vec3(t * 0.4));

    // Abyssal near-black navy with subtle deep-teal and restrained amber cosmic wisps (zero milky haze)
    vec3 abyssNavy = vec3(0.011, 0.019, 0.041);
    vec3 deepNavy  = vec3(0.019, 0.039, 0.082);
    vec3 darkTeal  = vec3(0.035, 0.195, 0.235);
    vec3 warmAmber = vec3(0.295, 0.155, 0.045);

    float band = exp(-abs(dir.y + 0.04) * 3.4);
    vec3 col = mix(abyssNavy, deepNavy, smoothstep(0.32, 0.85, n1));

    float tealMask = smoothstep(0.54, 0.86, n1) * (0.35 + 0.65 * band);
    col = mix(col, darkTeal, tealMask * 0.34);

    float amberMask = smoothstep(0.64, 0.92, n2) * smoothstep(-0.15, 0.65, dir.x + 0.2);
    col += warmAmber * amberMask * 0.22;

    gl_FragColor = vec4(col, 1.0);
  }
`;

function buildStarLayer(
  count: number,
  minR: number,
  maxR: number,
  seedOffset: number,
  palette: THREE.Color[]
): THREE.BufferGeometry {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = ((Math.sin(i * 12.9898 + seedOffset) * 43758.5453) % 1 + 1) % 1;
    const v = ((Math.sin(i * 78.233 + seedOffset * 1.7) * 43758.5453) % 1 + 1) % 1;
    const w = ((Math.sin(i * 41.17 + seedOffset * 2.3) * 43758.5453) % 1 + 1) % 1;

    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = minR + w * (maxR - minR);

    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi) * 0.78;
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function NebulaBackdrop({ paused, lowQuality }: { paused: boolean; lowQuality: boolean }) {
  const layer1Ref = useRef<THREE.Points>(null);
  const layer2Ref = useRef<THREE.Points>(null);
  const layer3Ref = useRef<THREE.Points>(null);

  const nebulaUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  const palette = useMemo(
    () => [
      new THREE.Color("#DCE3EE"),
      new THREE.Color("#63B8AF"),
      new THREE.Color("#D6A05A"),
      new THREE.Color("#738AA8"),
    ],
    []
  );

  const { farStars, midStars, nearStars } = useMemo(
    () => ({
      farStars: buildStarLayer(lowQuality ? 300 : 520, 26, 40, 11, palette),
      midStars: buildStarLayer(lowQuality ? 150 : 240, 15, 25, 37, palette),
      nearStars: buildStarLayer(lowQuality ? 36 : 64, 8, 14.5, 73, palette),
    }),
    [lowQuality, palette]
  );

  useEffect(() => {
    return () => {
      farStars.dispose();
      midStars.dispose();
      nearStars.dispose();
    };
  }, [farStars, midStars, nearStars]);

  useFrame((_, delta) => {
    if (paused) return;
    nebulaUniforms.uTime.value += delta;
    if (layer1Ref.current) layer1Ref.current.rotation.y += delta * 0.003;
    if (layer2Ref.current) layer2Ref.current.rotation.y += delta * 0.008;
    if (layer3Ref.current) layer3Ref.current.rotation.y += delta * 0.015;
  });

  return (
    <group>
      <mesh scale={48}>
        <sphereGeometry args={[1, 32, 24]} />
        <shaderMaterial
          vertexShader={NEBULA_VERT}
          fragmentShader={NEBULA_FRAG}
          uniforms={nebulaUniforms}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      <points ref={layer1Ref} geometry={farStars}>
        <pointsMaterial size={0.045} vertexColors transparent opacity={0.48} sizeAttenuation depthWrite={false} />
      </points>
      <points ref={layer2Ref} geometry={midStars}>
        <pointsMaterial size={0.068} vertexColors transparent opacity={0.6} sizeAttenuation depthWrite={false} />
      </points>
      <points ref={layer3Ref} geometry={nearStars}>
        <pointsMaterial size={0.095} vertexColors transparent opacity={0.72} sizeAttenuation depthWrite={false} />
      </points>
    </group>
  );
}
