'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Float, Lightformer, MeshTransmissionMaterial } from '@react-three/drei'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { GlassPass } from './glass-pass'

export type SceneMode = 'home' | 'chat' | 'thinking' | 'workspace'
/** Fancy is the full scene. Optimized keeps the same motion with lighter geometry, shading, resolution, and frame rate. */
export type Graphics = 'fancy' | 'optimized'

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}`

// Slow, layered aurora light. The glass refracts this, and the UI frosts it.
const fragmentShader = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uEnergy;
uniform vec2 uRes;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < OCTAVES; i++) { v += a * noise(p); p = p * 2.02 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}

void main() {
  vec2 p = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float t = uTime * (0.035 + uEnergy * 0.05);
  vec2 q = vec2(fbm(p * 1.3 + t), fbm(p * 1.3 - t + 4.3));
  vec2 r = vec2(fbm(p * 1.7 + q * 1.6 + vec2(t * 1.4, -t)), fbm(p * 1.7 + q * 1.6 - vec2(t, t * 0.6) + 2.1));
  float f = fbm(p * 1.2 + r * 1.8);

  vec3 col = vec3(0.012, 0.016, 0.04);
  vec3 blue = vec3(0.10, 0.46, 1.00);
  vec3 violet = vec3(0.55, 0.30, 1.00);
  vec3 peach = vec3(1.00, 0.52, 0.40);
  vec3 teal = vec3(0.10, 0.85, 0.80);

  col += blue * smoothstep(0.3, 0.85, f) * 0.75;
  col += violet * smoothstep(0.4, 0.95, r.x) * 0.55;
  col += peach * pow(smoothstep(0.45, 1.0, r.y * f * 1.7), 1.4) * 0.8;
  col += teal * pow(smoothstep(0.55, 1.0, q.y), 2.0) * 0.45;

  // Ribbons of light drifting across the field.
  float ribbon = exp(-pow((p.y + 0.25 * sin(p.x * 1.8 + t * 6.0) - 0.1 * f) * 5.5, 2.0));
  col += mix(blue, violet, vUv.x) * ribbon * (0.22 + uEnergy * 0.35);

  col *= 1.0 - 0.6 * dot(p * vec2(0.7, 1.0), p * vec2(0.7, 1.0));
  col += (hash(vUv * uRes + fract(uTime)) - 0.5) * 0.018;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`

function Aurora({ mode, lite }: { mode: SceneMode; lite: boolean }) {
  const size = useThree((state) => state.size)
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    defines: { OCTAVES: lite ? 3 : 5 },
    uniforms: { uTime: { value: 0 }, uEnergy: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  }), [])
  useEffect(() => () => material.dispose(), [material])
  useFrame((_, delta) => {
    const uniforms = material.uniforms
    uniforms.uTime.value += Math.min(delta, 0.1)
    uniforms.uRes.value.set(size.width, size.height)
    uniforms.uEnergy.value = THREE.MathUtils.damp(uniforms.uEnergy.value, mode === 'thinking' ? 1 : 0, 2, delta)
  })
  return (
    <mesh frustumCulled={false} renderOrder={-10} material={material}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  )
}

function Blob({ mode, lite, shift }: { mode: SceneMode; lite: boolean; shift: number }) {
  const size = useThree((state) => state.size)
  const group = useRef<THREE.Group>(null)
  const viewport = useThree((state) => state.viewport)
  const geometry = useMemo(() => {
    const shape = mergeVertices(new THREE.IcosahedronGeometry(1, lite ? 14 : 28))
    shape.userData.base = Float32Array.from(shape.attributes.position.array)
    return shape
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])
  const motion = useRef({ amp: 0.14, speed: 0.6, time: 0 })

  useFrame((state, delta) => {
    const m = motion.current
    const thinking = mode === 'thinking'
    m.amp = THREE.MathUtils.damp(m.amp, thinking ? 0.2 : mode === 'workspace' ? 0.09 : 0.13, 2.5, delta)
    m.speed = THREE.MathUtils.damp(m.speed, thinking ? 2.2 : 0.6, 2.5, delta)
    m.time += Math.min(delta, 0.1) * m.speed
    const t = m.time
    const base = geometry.userData.base as Float32Array
    const position = geometry.attributes.position as THREE.BufferAttribute
    const array = position.array as Float32Array
    for (let i = 0; i < array.length; i += 3) {
      const x = base[i]
      const y = base[i + 1]
      const z = base[i + 2]
      const wave =
        0.5 * Math.sin(x * 1.4 + y * 0.6 + t) +
        0.35 * Math.sin(y * 1.7 - z * 0.8 + t * 1.3) +
        0.3 * Math.sin(z * 1.9 + x * 0.7 - t * 0.9) +
        0.12 * Math.sin((x + y + z) * 2.6 + t * 1.7)
      const k = 1 + m.amp * wave
      array[i] = x * k
      array[i + 1] = y * k
      array[i + 2] = z * k
    }
    position.needsUpdate = true
    geometry.computeVertexNormals()

    const g = group.current
    if (!g) return
    const wide = viewport.aspect > 1.1
    const target = mode === 'workspace'
      ? new THREE.Vector3(wide ? viewport.width * 0.32 : 0, wide ? -0.35 : -1.1, -1.2)
      : mode === 'chat'
        ? new THREE.Vector3(viewport.width * (wide ? 0.4 : 0.3), viewport.height * 0.22, -2)
        : new THREE.Vector3(0, viewport.height * 0.27, -0.4)
    // On the start screen, center over the content column when a sidebar takes space on the left.
    if (mode === 'home' || mode === 'thinking') target.x += (shift / size.width) * viewport.width
    const scale = mode === 'workspace' ? 1.3 : mode === 'chat' ? 0.8 : Math.min(0.6, viewport.width * 0.14)
    g.position.lerp(target, 1 - Math.exp(-2.2 * delta))
    g.scale.setScalar(THREE.MathUtils.damp(g.scale.x, scale, 2.2, delta))
    g.rotation.y += delta * (thinking ? 0.6 : 0.12)
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, state.pointer.y * 0.35, 2, delta)
    g.rotation.z = THREE.MathUtils.damp(g.rotation.z, -state.pointer.x * 0.25, 2, delta)
  })

  return (
    <group ref={group} scale={0.6}>
      <mesh geometry={geometry}>
        <MeshTransmissionMaterial
          samples={lite ? 3 : 6}
          resolution={lite ? 256 : 512}
          thickness={1.1}
          roughness={0.03}
          transmission={1}
          ior={1.32}
          chromaticAberration={0.09}
          anisotropicBlur={0.12}
          distortion={0.3}
          distortionScale={0.4}
          temporalDistortion={0.1}
          clearcoat={1}
          clearcoatRoughness={0.04}
          iridescence={0.8}
          iridescenceIOR={1.25}
          iridescenceThicknessRange={[120, 560]}
          color="#f4f9ff"
          attenuationColor="#d9e8ff"
          attenuationDistance={2.6}
        />
      </mesh>
    </group>
  )
}

function Droplets({ mode, lite }: { mode: SceneMode; lite: boolean }) {
  const group = useRef<THREE.Group>(null)
  const viewport = useThree((state) => state.viewport)
  useFrame((state, delta) => {
    const g = group.current
    if (!g) return
    g.position.x = THREE.MathUtils.damp(g.position.x, state.pointer.x * 0.25, 1.5, delta)
    g.position.y = THREE.MathUtils.damp(g.position.y, state.pointer.y * 0.18, 1.5, delta)
    const visible = mode === 'workspace' || mode === 'chat' ? 0.55 : 1
    g.scale.setScalar(THREE.MathUtils.damp(g.scale.x, visible, 2, delta))
  })
  const spots: [number, number, number, number][] = [
    [-0.36, 0.3, -1, 0.22],
    [0.38, 0.1, -0.6, 0.15],
    [-0.28, -0.32, -0.4, 0.12],
    [0.32, -0.36, -1.4, 0.26],
    [0.08, 0.42, -2, 0.1],
  ]
  return (
    <group ref={group}>
      {spots.map(([x, y, z, r], index) => (
        <Float key={index} speed={1 + index * 0.3} rotationIntensity={0.6} floatIntensity={1.4}>
          <mesh position={[x * viewport.width, y * viewport.height, z]}>
            <sphereGeometry args={lite ? [r, 24, 24] : [r, 48, 48]} />
            <meshPhysicalMaterial transmission={1} thickness={0.6} roughness={0.02} ior={1.4} clearcoat={1} iridescence={0.6} color="#eef6ff" />
          </mesh>
        </Float>
      ))}
    </group>
  )
}

function Throttle({ active, fps }: { active: boolean; fps: number }) {
  const invalidate = useThree((state) => state.invalidate)
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => invalidate(), 1000 / fps)
    return () => window.clearInterval(timer)
  }, [active, fps, invalidate])
  return null
}

/**
 * Full-screen glass scene. Fancy runs at the display's frame rate and drops to 24 fps while
 * the model generates. Optimized runs at 30 fps, and 15 fps while the model generates.
 * Changing `graphics` needs a remount, so the caller keys the component on it.
 */
export default function LiquidScene({ mode, busy, graphics, shift = 0, onReady, onLost }: { mode: SceneMode; busy: boolean; graphics: Graphics; shift?: number; onReady: () => void; onLost: () => void }) {
  const lite = graphics === 'optimized'
  return (
    <Canvas
      dpr={lite ? 1 : [1, 1.25]}
      camera={{ position: [0, 0, 6], fov: 35 }}
      // The scene is multisampled in the glass pass's render target; the canvas only shows the composite.
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      frameloop={busy || lite ? 'demand' : 'always'}
      onCreated={({ gl }) => {
        // The model and the scene share one GPU; if the browser reclaims this context, let the app rebuild it.
        gl.domElement.addEventListener('webglcontextlost', (event) => {
          event.preventDefault()
          onLost()
        }, { once: true })
        requestAnimationFrame(onReady)
      }}
      aria-hidden="true"
    >
      <Throttle active={busy || lite} fps={lite ? (busy ? 15 : 30) : 24} />
      <Aurora mode={mode} lite={lite} />
      <Environment resolution={lite ? 128 : 256} frames={1}>
        <Lightformer form="rect" intensity={3} color="#a9dcff" position={[-4, 3, 2]} rotation={[0, Math.PI / 3, 0]} scale={[7, 1.4, 1]} />
        <Lightformer form="rect" intensity={2.4} color="#c9adff" position={[4, -1, 3]} rotation={[0, -Math.PI / 3, 0]} scale={[2, 6, 1]} />
        <Lightformer form="rect" intensity={1.8} color="#ffc6a8" position={[0, -4, -1]} rotation={[-Math.PI / 2, 0, 0]} scale={[9, 1, 1]} />
        <Lightformer form="rect" intensity={4} color="#ffffff" position={[0, 6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[6, 6, 1]} />
      </Environment>
      <Blob mode={mode} lite={lite} shift={shift} />
      <Droplets mode={mode} lite={lite} />
      <GlassPass veil={mode === 'workspace' ? 1 : 0} lite={lite} />
    </Canvas>
  )
}
