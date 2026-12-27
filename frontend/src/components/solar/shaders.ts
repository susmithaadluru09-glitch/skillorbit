// Every surface in the hero is generated here, so the scene ships without a single texture file.

const NOISE = /* glsl */ `
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
float fbm3(vec3 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.1 + 7.3; a *= 0.5; }
  return v;
}`;

export const surfaceVertex = /* glsl */ `
varying vec3 vObj; varying vec3 vNormalW; varying vec3 vWorld; varying mat3 vModel;
void main(){
  vObj = normalize(position); vModel = mat3(normalize(modelMatrix[0].xyz), normalize(modelMatrix[1].xyz), normalize(modelMatrix[2].xyz));
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const uvVertex = /* glsl */ `
varying vec2 vUv; varying vec3 vPos;
void main(){ vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const sunFragment = /* glsl */ `
uniform float uTime; varying vec3 vObj; varying vec3 vNormalW; varying vec3 vWorld;
${NOISE}
void main(){
  vec3 V = normalize(cameraPosition - vWorld);
  float facing = max(dot(normalize(vNormalW), V), 0.0);
  vec3 p = vObj * 3.2;
  float warp = fbm(p + vec3(0.0, uTime * 0.05, uTime * 0.03));
  float n = fbm(p * 1.5 + warp * 2.4 - uTime * 0.04);
  float grain = noise(vObj * 34.0 + uTime * 0.25);
  float heat = smoothstep(0.28, 0.72, n) * 0.85 + grain * 0.18;
  vec3 deep = vec3(0.62, 0.085, 0.006), mid = vec3(1.25, 0.40, 0.035), hot = vec3(2.6, 1.55, 0.55);
  vec3 col = mix(deep, mid, smoothstep(0.0, 0.5, heat));
  col = mix(col, hot, smoothstep(0.62, 1.05, heat));
  col *= mix(0.55, 1.15, pow(facing, 0.55));
  col += vec3(1.9, 0.62, 0.10) * pow(1.0 - facing, 3.0);
  gl_FragColor = vec4(col, 1.0);
}`;

export const coronaFragment = /* glsl */ `
uniform float uTime; varying vec2 vUv;
${NOISE}
void main(){
  vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float a = atan(p.y, p.x);
  float edge = 0.262;
  float d = max(r - edge, 0.0);
  float rays = fbm3(vec3(cos(a) * 3.0, sin(a) * 3.0, uTime * 0.06 - r * 1.6));
  float glow = exp(-d * 9.0) * (0.35 + rays * 0.95) + exp(-d * 3.4) * 0.16;
  glow *= smoothstep(1.0, 0.45, r);
  gl_FragColor = vec4(mix(vec3(1.0, 0.24, 0.03), vec3(1.5, 0.75, 0.25), exp(-d * 12.0)) * glow, glow);
}`;

export const planetFragment = /* glsl */ `
uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform vec3 uRim;
uniform float uBand; uniform float uSeed; uniform float uScale; uniform float uBump; uniform float uLights; uniform float uGain; uniform float uFromSun; varying mat3 vModel;
varying vec3 vObj; varying vec3 vNormalW; varying vec3 vWorld;
${NOISE}
float height(vec3 q){
  vec3 p = q * uScale + uSeed;
  float w = fbm3(p * 0.9);
  return fbm(vec3(p.x * mix(1.0, 0.35, uBand), p.y * mix(1.0, 3.4, uBand), p.z * mix(1.0, 0.35, uBand)) + w * 1.3);
}
void main(){
  vec3 N = normalize(vNormalW); vec3 V = normalize(cameraPosition - vWorld);
  float h = height(vObj);
  // Slope of the terrain, sampled along two directions on the surface.
  vec3 T = normalize(cross(vObj, vec3(0.0, 1.0, 0.31))); vec3 B = cross(vObj, T);
  float e = 0.045 / uScale;
  vec2 slope = vec2(height(normalize(vObj + T * e)) - h, height(normalize(vObj + B * e)) - h) / 0.045;
  vec3 Nb = normalize(N - (vModel * T * slope.x + vModel * B * slope.y) * uBump);
  // Where the sun sits at the origin, light comes from it; elsewhere from a fixed studio direction.
  vec3 L = uFromSun > 0.5 ? normalize(-vWorld) : normalize(vec3(0.34, 0.86, 0.55));
  float lit = max(dot(Nb, L), 0.0); float soft = max(dot(N, L) * 0.5 + 0.5, 0.0);
  vec3 col = mix(uA, uB, smoothstep(0.34, 0.54, h));
  col = mix(col, uC, smoothstep(0.56, 0.74, h));
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.2);
  vec3 outc = col * (lit * 1.75 * vec3(1.0, 0.93, 0.82) + soft * soft * 0.10 + 0.012 + uFromSun * 0.17 * max(dot(Nb, V), 0.0)) * uGain;
  outc += uRim * fres * (0.25 + soft * 1.2);
  if (uLights > 0.0) {
    float city = smoothstep(0.70, 0.92, noise(vObj * 330.0)) * smoothstep(0.46, 0.56, h) * smoothstep(0.45, 0.62, fbm3(vObj * 40.0));
    outc += vec3(2.4, 1.35, 0.5) * city * uLights;
  }
  gl_FragColor = vec4(outc, 1.0);
}`;

export const atmosphereFragment = /* glsl */ `
uniform vec3 uColor; uniform float uPower; uniform float uGain;
varying vec3 vNormalW; varying vec3 vWorld;
void main(){
  vec3 V = normalize(cameraPosition - vWorld);
  float rim = pow(clamp(dot(normalize(vNormalW), -V), 0.0, 1.0), uPower);
  gl_FragColor = vec4(uColor * rim * uGain, rim);
}`;

export const skyFragment = /* glsl */ `
uniform float uDescent; uniform float uTime; varying vec3 vPos;
${NOISE}
void main(){
  vec3 d = normalize(vPos);
  float up = d.y * 0.5 + 0.5;
  vec3 ink = vec3(0.0030, 0.0044, 0.0070);
  vec3 ember = vec3(0.115, 0.030, 0.006), rust = vec3(0.036, 0.010, 0.006);
  vec3 sea = vec3(0.004, 0.050, 0.048), dusk = vec3(0.040, 0.030, 0.012);
  float cloud = fbm(vec3(d.x * 2.6, d.y * 3.4 + uDescent * 1.4, d.z * 2.6) + 3.0);
  float veil = smoothstep(0.42, 0.78, cloud);
  float warm = 1.0 - smoothstep(0.0, 0.55, uDescent);
  float cool = smoothstep(0.45, 1.0, uDescent);
  vec3 col = ink;
  col += mix(rust, ember, up) * warm * (0.35 + veil * 0.95);
  col += dusk * veil * (1.0 - abs(uDescent - 0.45) * 2.0) * 1.5;
  col += sea * cool * (0.12 + veil * 0.75) * smoothstep(0.95, 0.30, up);
  gl_FragColor = vec4(col, 1.0);
}`;

// One flat annulus draws the whole instrument: glass floor, 100 ticks, score arc and target pin.
export const gaugeFragment = /* glsl */ `
uniform vec3 uColor; uniform float uFill; uniform float uTarget; uniform float uReveal; uniform float uNoData; uniform float uTime;
varying vec3 vPos;
const float TAU = 6.2831853;
float band(float v, float lo, float hi, float w){ return smoothstep(lo - w, lo + w, v) * (1.0 - smoothstep(hi - w, hi + w, v)); }
void main(){
  float r = length(vPos.xy);
  float a = fract(atan(vPos.x, -vPos.y) / TAU + 1.0);
  float w = max(fwidth(r), 0.002);
  float aw = 0.9 * w / (TAU * r);
  float floorGlass = smoothstep(0.35, 2.3, r) * band(r, 0.3, 2.42, w) * 0.10;
  float t100 = abs(fract(a * 100.0 + 0.5) - 0.5) / 100.0;
  float t10 = abs(fract(a * 10.0 + 0.5) - 0.5) / 10.0;
  float ticks = (1.0 - smoothstep(0.0007, 0.0007 + aw, t100)) * band(r, 1.98, 2.05, w) * 0.5
              + (1.0 - smoothstep(0.0011, 0.0011 + aw, t10)) * band(r, 1.86, 2.05, w) * 0.9;
  float track = band(r, 2.14, 2.34, w);
  float dash = mix(1.0, step(0.5, fract(a * 60.0)), uNoData);
  float filled = (1.0 - smoothstep(uFill - aw, uFill + aw, a)) * step(0.0001, uFill);
  float head = exp(-abs(a - uFill) * 90.0) * step(0.0001, uFill);
  float sweep = 0.75 + 0.25 * sin(a * TAU * 3.0 - uTime * 1.4);
  float pin = (1.0 - smoothstep(0.0024, 0.0024 + aw, abs(a - uTarget))) * band(r, 1.80, 2.52, w) * step(0.001, uTarget);
  vec3 ivory = vec3(0.90, 0.85, 0.76);
  vec3 col = uColor * floorGlass * 1.4 + ivory * ticks * 0.55;
  col += track * dash * (1.0 - filled) * ivory * 0.09;
  col += track * filled * uColor * (0.95 * sweep + head * 1.8);
  col = mix(col, ivory * 2.1, pin);
  float alpha = clamp(floorGlass + ticks + track * dash * mix(0.42, 1.0, filled) + pin, 0.0, 1.0) * uReveal;
  gl_FragColor = vec4(col * uReveal, alpha);
}`;

export const poleFragment = /* glsl */ `
uniform float uTime; uniform float uLength; varying vec2 vUv;
void main(){
  float y = vUv.y * uLength;
  float pulse = pow(0.5 + 0.5 * sin(y * 1.5 + uTime * 2.6), 14.0);
  vec3 warm = vec3(1.5, 0.82, 0.32), cool = vec3(0.32, 1.15, 1.02);
  gl_FragColor = vec4(mix(cool, warm, smoothstep(0.0, 0.85, vUv.y)) * (0.75 + pulse * 1.5), 1.0);
}`;

export const glassFragment = /* glsl */ `
varying vec3 vNormalW; varying vec3 vWorld;
void main(){
  vec3 V = normalize(cameraPosition - vWorld);
  float f = pow(1.0 - abs(dot(normalize(vNormalW), V)), 2.2);
  gl_FragColor = vec4(vec3(0.95, 0.88, 0.74) * f * 0.6, f * 0.6);
}`;

export const starVertex = /* glsl */ `
attribute float aSize; attribute vec3 aTint; varying vec3 vTint; uniform float uDpr;
void main(){
  vTint = aTint; vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uDpr * (30.0 / -mv.z); gl_Position = projectionMatrix * mv;
}`;
export const starFragment = /* glsl */ `
varying vec3 vTint;
void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vTint * a * a, a); }`;

// Dust is drawn as short lines that stretch with descent speed.
export const dustVertex = /* glsl */ `
attribute float aEnd; attribute float aTone; uniform float uVelocity; varying float vA;
void main(){
  vec3 p = position; p.y += aEnd * (0.012 + uVelocity);
  vA = (1.0 - aEnd) * aTone; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
export const dustFragment = /* glsl */ `
varying float vA; void main(){ gl_FragColor = vec4(vec3(0.95, 0.82, 0.6) * vA, vA); }`;

// An orbit drawn as a thin line that glows behind its planet, like a trail.
export const orbitFragment = /* glsl */ `
uniform vec3 uColor; uniform float uRadius; uniform float uAngle; uniform float uLit; varying vec3 vPos;
void main(){
  float r = length(vPos.xy); float w = max(fwidth(r), 0.0015);
  float line = 1.0 - smoothstep(0.006, 0.006 + w * 1.4, abs(r - uRadius));
  float halo = exp(-abs(r - uRadius) * 26.0);
  float behind = fract((uAngle - atan(-vPos.y, vPos.x)) / 6.2831853 + 1.0);
  float trail = pow(1.0 - behind, 5.0);
  vec3 col = mix(vec3(0.62, 0.52, 0.38), uColor, uLit);
  float a = line * (0.16 + 0.34 * uLit + trail * 1.5 * uLit) + halo * trail * 0.55 * uLit;
  gl_FragColor = vec4(col * a, a);
}`;

export const planetRingFragment = /* glsl */ `
varying vec3 vPos;
void main(){
  float r = length(vPos.xy); float t = (r - 0.62) / 0.52;
  float bands = 0.55 + 0.45 * sin(t * 46.0) * sin(t * 17.0 + 1.0);
  float gap = smoothstep(0.03, 0.06, abs(t - 0.62));
  float a = bands * gap * smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.9, t);
  gl_FragColor = vec4(vec3(0.95, 0.76, 0.5) * 0.75, a * 0.8);
}`;
