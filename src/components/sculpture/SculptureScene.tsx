'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { coreStore } from '@/store/coreStore';
import { FrameBudget } from '@/lib/utils/frameBudget';
import { AdaptiveQuality, type SculptureProfile } from '@/lib/graphics/quality';
import { createDust, createGlowAttributes, createKnotAttributes, createOrbitAttributes, createStrandLines, damp, pulseAt } from './sculptureGeometry';
import {
  dustVertex,
  glowFragment,
  glowVertex,
  knotFragment,
  knotVertex,
  lineFragment,
  orbitVertex,
  pointFragment,
  strandVertex,
} from './sculptureShaders';

/**
 * The home sculpture: a flowing (2,3) torus-knot ribbon of luminous strands
 * (fine lines with particles travelling along them), a soft glow along its
 * centre line, two fine orbits with trailing particles and a sparse dust field.
 *
 * Seven draw calls in total. All motion happens in vertex shaders driven by a
 * handful of uniforms; React never re-renders per frame. The canvas lives
 * inside its own container and is unmounted (releasing the WebGL context)
 * whenever Home is not shown.
 */

const ORBITS = [
  { radii: [2.55, 1.05] as [number, number], tilt: [1.28, 0, -0.32] as [number, number, number], color: '#b9a2ff', heads: 3 },
  { radii: [2.15, 0.82] as [number, number], tilt: [1.36, 0.18, 0.42] as [number, number, number], color: '#78dfff', heads: 2 },
];

interface LiveState {
  rotX: number;
  rotY: number;
  spin: number;
  flow: number;
  dim: number;
  lastSignalSeq: number;
  signalAt: number;
  signalKind: 'save' | 'release' | 'complete' | null;
}

function Sculpture({ profile, adaptive }: { profile: SculptureProfile; adaptive: AdaptiveQuality | null }) {
  const group = useRef<THREE.Group>(null);
  const knotPoints = useRef<THREE.Points>(null);
  const knotMat = useRef<THREE.ShaderMaterial>(null);
  const glowMat = useRef<THREE.ShaderMaterial>(null);
  const strandMat = useRef<THREE.ShaderMaterial>(null);
  const orbitMats = useRef<Array<THREE.ShaderMaterial | null>>([]);
  const dustMat = useRef<THREE.ShaderMaterial>(null);
  const viewport = useThree((s) => s.size);

  const knot = useMemo(() => {
    const { params, seeds } = createKnotAttributes(profile.particles);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(params, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setDrawRange(0, Math.floor(profile.particles * profile.startFraction));
    return geometry;
  }, [profile.particles, profile.startFraction]);

  const glow = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(createGlowAttributes(profile.glow), 3));
    return g;
  }, [profile.glow]);

  const strands = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(createStrandLines(profile.strandSegments), 3));
    return g;
  }, [profile.strandSegments]);

  const orbitGeometries = useMemo(
    () =>
      ORBITS.map((o, i) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(createOrbitAttributes(o.heads, profile.orbitTrail, 5 + i), 3));
        return g;
      }),
    [profile.orbitTrail],
  );

  const orbitLines = useMemo(
    () =>
      ORBITS.map((o) => {
        const curve = new THREE.EllipseCurve(0, 0, o.radii[0], o.radii[1], 0, Math.PI * 2, false, 0);
        const pts = curve.getPoints(160).map((p) => new THREE.Vector3(p.x, 0, p.y));
        return new THREE.BufferGeometry().setFromPoints(pts);
      }),
    [],
  );

  const dust = useMemo(() => {
    const { positions, seeds } = createDust(profile.dust);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    return g;
  }, [profile.dust]);

  useEffect(
    () => () => {
      knot.dispose();
      glow.dispose();
      strands.dispose();
      dust.dispose();
      orbitGeometries.forEach((g) => g.dispose());
      orbitLines.forEach((g) => g.dispose());
    },
    [knot, glow, strands, dust, orbitGeometries, orbitLines],
  );

  const knotUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uFlow: { value: 0.045 },
      uPulse: { value: 0 },
      uPulseFront: { value: 0 },
      uSize: { value: 15 },
      uPixelRatio: { value: 1 },
      uDim: { value: 0 },
    }),
    [],
  );
  const strandUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uFlow: { value: 0.045 }, uPulse: { value: 0 }, uPulseFront: { value: 0 }, uDim: { value: 0 }, uOpacity: { value: 0.3 } }),
    [],
  );
  const glowUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uFlow: { value: 0.045 }, uSize: { value: 440 }, uPixelRatio: { value: 1 }, uPulse: { value: 0 } }),
    [],
  );
  const orbitUniforms = useMemo(
    () =>
      ORBITS.map((o) => ({
        uTime: { value: 0 },
        uSize: { value: 30 },
        uPixelRatio: { value: 1 },
        uRadii: { value: new THREE.Vector2(...o.radii) },
        uColor: { value: new THREE.Color(o.color) },
      })),
    [],
  );
  const dustUniforms = useMemo(() => ({ uTime: { value: 0 }, uPixelRatio: { value: 1 } }), []);

  const live = useRef<LiveState>({ rotX: 0, rotY: 0, spin: 0, flow: 0.045, dim: 0, lastSignalSeq: -1, signalAt: 0, signalKind: null });

  // Smaller canvases (phones) get proportionally finer particles.
  const sizeScale = Math.min(1.15, Math.max(0.7, Math.min(viewport.width, viewport.height) / 620));

  useFrame((state, rawDt) => {
    const dt = Math.min(Math.max(rawDt, 0), 0.1);
    const g = group.current;
    if (!g) return;
    const L = live.current;
    const s = coreStore.getState();
    const t = state.clock.elapsedTime;

    if (adaptive) knotPoints.current?.geometry.setDrawRange(0, Math.floor(profile.particles * adaptive.fraction));

    if (s.signal && s.signal.seq !== L.lastSignalSeq) {
      L.lastSignalSeq = s.signal.seq;
      L.signalAt = t;
      L.signalKind = s.signal.kind;
    }
    const since = L.signalKind ? t - L.signalAt : Infinity;
    const pulse = L.signalKind === 'save' || L.signalKind === 'complete' ? pulseAt(since) : { intensity: 0, front: 0 };
    const releasing = L.signalKind === 'release' && since < 2.2;

    // Gentle pointer parallax and a slow drift.
    L.rotX = damp(L.rotX, s.pointer.y * 0.22, 2.2, dt);
    L.rotY = damp(L.rotY, s.pointer.x * 0.32, 2.2, dt);
    L.spin += dt * 0.035;
    L.flow = damp(L.flow, 0.045 + pulse.intensity * 0.12, 3, dt);
    L.dim = damp(L.dim, releasing ? 0.55 : 0, releasing ? 4 : 1.2, dt);
    g.rotation.set(0.32 + L.rotX, -0.28 + Math.sin(L.spin) * 0.35 + L.rotY, 0.12 + L.spin * 0.6);

    const pr = state.viewport.dpr;
    const ku = knotMat.current?.uniforms;
    if (ku) {
      ku.uTime!.value = t;
      ku.uFlow!.value = L.flow;
      ku.uPulse!.value = pulse.intensity;
      ku.uPulseFront!.value = pulse.front;
      ku.uPixelRatio!.value = pr;
      ku.uSize!.value = 24 * sizeScale;
      ku.uDim!.value = L.dim;
    }
    const su = strandMat.current?.uniforms;
    if (su) {
      su.uTime!.value = t;
      su.uFlow!.value = L.flow;
      su.uPulse!.value = pulse.intensity;
      su.uPulseFront!.value = pulse.front;
      su.uDim!.value = L.dim;
    }
    const gu = glowMat.current?.uniforms;
    if (gu) {
      gu.uTime!.value = t;
      gu.uFlow!.value = L.flow;
      gu.uPixelRatio!.value = pr;
      gu.uSize!.value = 440 * sizeScale;
      gu.uPulse!.value = pulse.intensity;
    }
    for (const m of orbitMats.current) {
      if (!m) continue;
      m.uniforms.uTime!.value = t;
      m.uniforms.uPixelRatio!.value = pr;
      m.uniforms.uSize!.value = 34 * sizeScale;
    }
    const du = dustMat.current?.uniforms;
    if (du) {
      du.uTime!.value = t;
      du.uPixelRatio!.value = pr;
    }
  });

  return (
    <group>
      <group ref={group}>
        <points geometry={glow} frustumCulled={false}>
          <shaderMaterial
            ref={glowMat}
            vertexShader={glowVertex}
            fragmentShader={glowFragment}
            uniforms={glowUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>
        <lineSegments geometry={strands} frustumCulled={false}>
          <shaderMaterial
            ref={strandMat}
            vertexShader={strandVertex}
            fragmentShader={lineFragment}
            uniforms={strandUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </lineSegments>
        <points ref={knotPoints} geometry={knot} frustumCulled={false}>
          <shaderMaterial
            ref={knotMat}
            vertexShader={knotVertex}
            fragmentShader={knotFragment}
            uniforms={knotUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>
      </group>
      {ORBITS.map((o, i) => (
        <group key={i} rotation={o.tilt}>
          <lineLoop geometry={orbitLines[i]}>
            <lineBasicMaterial color={o.color} transparent opacity={0.24} depthWrite={false} />
          </lineLoop>
          <points geometry={orbitGeometries[i]} frustumCulled={false}>
            <shaderMaterial
              ref={(m) => {
                orbitMats.current[i] = m;
              }}
              vertexShader={orbitVertex}
              fragmentShader={pointFragment}
              uniforms={orbitUniforms[i]}
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </points>
        </group>
      ))}
      <points geometry={dust} frustumCulled={false}>
        <shaderMaterial
          ref={dustMat}
          vertexShader={dustVertex}
          fragmentShader={pointFragment}
          uniforms={dustUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}

/**
 * Owns the manual frame loop: renders at the profile's frame-rate cap, only
 * while the page is visible and the canvas is on screen, and never catches up
 * after a pause. Auto quality samples the delivered frame rate here.
 */
function FrameDriver({
  profile,
  adaptive,
  container,
  onFailure,
}: {
  profile: SculptureProfile;
  adaptive: AdaptiveQuality | null;
  container: HTMLElement | null;
  onFailure: (reason: string) => void;
}) {
  const advance = useThree((s) => s.advance);
  const setDpr = useThree((s) => s.setDpr);
  const elapsed = useRef(0);

  useEffect(() => {
    const budget = new FrameBudget();
    let raf: number | null = null;
    let onScreen = true;
    let delivered = 0;
    let sampledAt = 0;
    const frame = (now: number) => {
      raf = null;
      if (document.hidden || !onScreen) return;
      const fps = adaptive ? adaptive.fps : profile.fps;
      if (!sampledAt) sampledAt = now;
      const dt = budget.step(now, fps);
      if (dt !== null) {
        elapsed.current += dt;
        try {
          advance(elapsed.current, false);
        } catch {
          onFailure('render-failed');
          return;
        }
        delivered++;
      }
      if (adaptive && now - sampledAt >= 2000) {
        const decision = adaptive.sample(delivered, now - sampledAt);
        if (decision.changed) setDpr(decision.dpr);
        sampledAt = now;
        delivered = 0;
      }
      raf = requestAnimationFrame(frame);
    };
    const restart = () => {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      budget.reset();
      sampledAt = 0;
      delivered = 0;
      if (!document.hidden && onScreen) raf = requestAnimationFrame(frame);
    };
    const observer =
      container && typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            onScreen = entries.some((e) => e.isIntersecting);
            restart();
          })
        : null;
    if (observer && container) observer.observe(container);
    document.addEventListener('visibilitychange', restart);
    restart();
    return () => {
      if (raf !== null) cancelAnimationFrame(raf);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', restart);
    };
  }, [advance, setDpr, profile, adaptive, container, onFailure]);
  return null;
}

function ContextLifecycle({ onFailure }: { onFailure: (reason: string) => void }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = (event: Event) => {
      event.preventDefault();
      onFailure('context-lost');
    };
    canvas.addEventListener('webglcontextlost', onLost);
    return () => canvas.removeEventListener('webglcontextlost', onLost);
  }, [gl, onFailure]);
  return null;
}

function ReadySignal() {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    coreStore.setState({ webglReady: true });
  });
  useEffect(() => () => coreStore.setState({ webglReady: false }), []);
  return null;
}

export interface SculptureSceneProps {
  profile: SculptureProfile;
  container: HTMLElement | null;
  onFailure: (reason: string) => void;
}

export default function SculptureScene({ profile, container, onFailure }: SculptureSceneProps) {
  const adaptive = useMemo(() => (profile.adaptive ? new AdaptiveQuality(profile) : null), [profile]);
  const initialDpr = adaptive ? adaptive.dpr : profile.maxDpr;
  return (
    <Canvas
      frameloop={profile.still ? 'demand' : 'never'}
      camera={{ position: [0, 0, 6.2], fov: 35, near: 0.1, far: 50 }}
      dpr={[1, initialDpr]}
      gl={{ antialias: false, alpha: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false }}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      aria-hidden="true"
      data-testid="core-canvas"
      onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}
    >
      <Sculpture profile={profile} adaptive={adaptive} />
      <ContextLifecycle onFailure={onFailure} />
      {!profile.still && <FrameDriver profile={profile} adaptive={adaptive} container={container} onFailure={onFailure} />}
      <ReadySignal />
    </Canvas>
  );
}
