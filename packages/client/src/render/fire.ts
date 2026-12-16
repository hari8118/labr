import * as THREE from 'three';

/**
 * Animated flames (v0.4): a camera-facing quad with a procedural fire shader instead of a plain cone.
 * Rising noise shapes a teardrop that licks and flickers; the core runs hot. One shared time uniform,
 * works on plain and instanced meshes, and outputs HDR so the bloom pass makes it glow.
 */
export const fireTime = { value: 0 };

const VERT = /* glsl */ `
varying vec2 vUv;
varying float vSeed;
void main() {
  vUv = uv;
#ifdef USE_INSTANCING
  mat4 m = modelMatrix * instanceMatrix;
#else
  mat4 m = modelMatrix;
#endif
  vec3 center = (m * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float sx = length(m[0].xyz);
  float sy = length(m[1].xyz);
  // turn around the vertical axis to face the camera
  vec3 toCam = cameraPosition - center;
  toCam.y = 0.0;
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam) + vec3(1e-5, 0.0, 0.0));
  vec3 wp = center + right * position.x * sx + vec3(0.0, 1.0, 0.0) * position.y * sy;
  vSeed = fract(center.x * 0.37 + center.z * 0.71) * 10.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float time;
uniform vec3 colorA;
uniform vec3 colorB;
uniform float intensity;
varying vec2 vUv;
varying float vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}
void main() {
  float t = time + vSeed;
  float n = fbm(vec2(vUv.x * 3.0 + vSeed, vUv.y * 2.4 - t * 2.6));
  float x = (vUv.x - 0.5) * 2.0 + (n - 0.5) * 0.7 * vUv.y;
  // teardrop: round, wide base, tapering licking tip
  float y = vUv.y;
  float w = mix(0.62, 0.03, pow(y, 0.7)) * (0.85 + 0.3 * n);
  float body = 1.0 - smoothstep(w * 0.15, w, abs(x));
  float top = 1.0 - smoothstep(0.25, 0.95, y + (n - 0.5) * 0.6);
  float base = smoothstep(0.0, 0.2, y);
  float f = body * top * base;
  if (f < 0.015) discard;
  float core = smoothstep(0.45, 1.0, f) * (1.0 - smoothstep(0.35, 0.8, y));
  vec3 col = mix(colorA, colorB, core) * intensity;
  // soft edges: the outer flame is thin and red, the core dense and hot
  gl_FragColor = vec4(col * pow(f, 1.4), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function fireMaterial(outer: number, inner = 0xfff0b0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      time: fireTime,
      colorA: { value: new THREE.Color(outer) },
      colorB: { value: new THREE.Color(inner) },
      intensity: { value: 1 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

/** A flame quad standing on its base, `w` wide and `h` tall. */
export function fireGeometry(w: number, h: number): THREE.PlaneGeometry {
  return new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
}
