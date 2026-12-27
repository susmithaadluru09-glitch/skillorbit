import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

function createSoftAura(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255, 198, 120, 0.48)");
    g.addColorStop(0.28, "rgba(63, 216, 194, 0.16)");
    g.addColorStop(0.62, "rgba(14, 42, 68, 0.05)");
    g.addColorStop(1, "rgba(3, 6, 12, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

const CORE_RIM_VERT = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CORE_RIM_FRAG = /* glsl */ `
  varying vec3 vNormalView;
  varying vec3 vViewPos;
  void main() {
    vec3 n = normalize(vNormalView);
    vec3 v = normalize(vViewPos);
    float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);
    vec3 rim = mix(vec3(0.247, 0.847, 0.760), vec3(1.0, 0.71, 0.28), fresnel * 0.35);
    gl_FragColor = vec4(rim, fresnel * 0.62 + 0.02);
  }
`;

export function StudentCore({ paused, lowQuality }: { paused: boolean; lowQuality: boolean }) {
  const coreRef = useRef<THREE.Mesh>(null);
  const innerRef = useRef<THREE.Mesh>(null);
  const ring1Ref = useRef<THREE.Group>(null);
  const ring2Ref = useRef<THREE.Group>(null);
  const ring3Ref = useRef<THREE.Group>(null);

  const auraTex = useMemo(() => createSoftAura(), []);
  useEffect(() => () => auraTex.dispose(), [auraTex]);

  const fresnelMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: CORE_RIM_VERT,
        fragmentShader: CORE_RIM_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    []
  );
  useEffect(() => () => fresnelMat.dispose(), [fresnelMat]);

  useFrame((state, delta) => {
    if (paused) return;
    const t = state.clock.elapsedTime;
    if (coreRef.current) {
      coreRef.current.rotation.y += delta * 0.1;
    }
    if (innerRef.current) {
      const pulse = 1 + Math.sin(t * 1.6) * 0.035;
      innerRef.current.scale.setScalar(pulse);
      innerRef.current.rotation.y -= delta * 0.22;
    }
    if (ring1Ref.current) ring1Ref.current.rotation.z += delta * 0.14;
    if (ring2Ref.current) ring2Ref.current.rotation.z -= delta * 0.11;
    if (ring3Ref.current) ring3Ref.current.rotation.z += delta * 0.08;
  });

  const segs = lowQuality ? 22 : 36;

  return (
    <group position={[0, 0.1, 0]}>
      {/* Quiet ambient core glow */}
      <sprite scale={[3.8, 3.8, 1]}>
        <spriteMaterial
          map={auraTex}
          transparent
          opacity={0.42}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>

      {/* Calm inner ember (blooms gently above 1.08 threshold) */}
      <mesh ref={innerRef}>
        <icosahedronGeometry args={[0.19, 2]} />
        <meshStandardMaterial
          color="#FFB547"
          emissive="#FFB547"
          emissiveIntensity={1.3}
          roughness={0.22}
          toneMapped={false}
        />
      </mesh>

      {/* Smoked dark glass shell + crisp Fresnel rim */}
      <mesh ref={coreRef}>
        <sphereGeometry args={[0.5, segs, segs]} />
        <meshPhysicalMaterial
          color="#091522"
          emissive="#0A2233"
          emissiveIntensity={0.22}
          roughness={0.08}
          metalness={0.25}
          clearcoat={1.0}
          clearcoatRoughness={0.08}
          envMapIntensity={1.25}
          transparent
          opacity={0.48}
          depthWrite={false}
        />
      </mesh>
      <mesh material={fresnelMat}>
        <sphereGeometry args={[0.508, segs, segs]} />
      </mesh>

      {/* 3 Calm, Thin Orbital Rings */}
      <group rotation={[0.48, 0.28, 0.15]}>
        <group ref={ring1Ref}>
          <mesh>
            <torusGeometry args={[0.92, 0.005, 8, 96]} />
            <meshBasicMaterial color="#3FD8C2" transparent opacity={0.48} />
          </mesh>
          <mesh position={[0.92, 0, 0]}>
            <sphereGeometry args={[0.022, 10, 10]} />
            <meshBasicMaterial color="#3FD8C2" />
          </mesh>
        </group>
      </group>

      <group rotation={[-0.62, 0.42, 0.72]}>
        <group ref={ring2Ref}>
          <mesh>
            <torusGeometry args={[1.18, 0.0045, 8, 96]} />
            <meshBasicMaterial color="#FFB547" transparent opacity={0.42} />
          </mesh>
          <mesh position={[-1.18, 0, 0]}>
            <sphereGeometry args={[0.024, 10, 10]} />
            <meshBasicMaterial color="#FFB547" />
          </mesh>
        </group>
      </group>

      <group rotation={[1.08, -0.36, -0.45]}>
        <group ref={ring3Ref}>
          <mesh>
            <torusGeometry args={[1.44, 0.004, 8, 96]} />
            <meshBasicMaterial color="#6D84A3" transparent opacity={0.28} />
          </mesh>
        </group>
      </group>
    </group>
  );
}
