/**
 * RobotViewer3D.tsx — Real-time 3D robot pose visualization.
 *
 * ROOT CAUSE OF BLACK SCREEN: Canvas (WebGL) needs a concrete pixel height
 * from its container. "h-full" fails when ancestor chain has no explicit
 * height. Fixed by using an explicit px height via the `height` prop.
 */
 
import React, { useRef, useMemo, Suspense  } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, Grid } from '@react-three/drei'
import * as THREE from 'three'
import { useRosStore } from '@/store/rosStore'
 
// ── DH Parameters (matching manipulator_6dof.xacro) ──────────────────────
const DH_PARAMS = [
  { alpha: 0,            a: 0,       d: 0.089159 },
  { alpha: Math.PI / 2,  a: 0,       d: 0 },
  { alpha: 0,            a: 0.425,   d: 0 },
  { alpha: 0,            a: 0.39225, d: 0.10915 },
  { alpha: Math.PI / 2,  a: 0,       d: 0.09465 },
  { alpha: -Math.PI / 2, a: 0,       d: 0.0823 },
]
 
const LINK_LENGTHS = [0.120, 0.425, 0.392, 0.120, 0.100, 0.080]
const LINK_RADII   = [0.035, 0.035, 0.030, 0.025, 0.025, 0.020]
 
function dhMatrix(alpha: number, a: number, d: number, theta: number): THREE.Matrix4 {
  const ct = Math.cos(theta), st = Math.sin(theta)
  const ca = Math.cos(alpha), sa = Math.sin(alpha)
  return new THREE.Matrix4().set(
    ct,    -st,    0,    a,
    st * ca, ct * ca, -sa, -d * sa,
    st * sa, ct * sa,  ca,  d * ca,
    0,      0,       0,   1
  )
}
 
// ── Single arm link ───────────────────────────────────────────────────────
function ArmLink({
  transform, length, radius, color,
}: { transform: THREE.Matrix4; length: number; radius: number; color: string }) {
  const pos = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const sc = new THREE.Vector3()
  transform.decompose(pos, quat, sc)
  // Offset along local Z — matches URDF cylinder visual origin (0, 0, length/2)
  // and DH convention where the Z-axis is the joint rotation axis.
  const offset = new THREE.Vector3(0, 0, length / 2).applyQuaternion(quat)
  return (
    <mesh position={[pos.x + offset.x, pos.y + offset.y, pos.z + offset.z]} quaternion={quat}>
      <cylinderGeometry args={[radius, radius, length, 16]} />
      <meshStandardMaterial color={color} metalness={0.6} roughness={0.3} />
    </mesh>
  )
}
 
// ── Joint sphere ──────────────────────────────────────────────────────────
function JointSphere({
  transform, radius, color,
}: { transform: THREE.Matrix4; radius: number; color: string }) {
  const p = new THREE.Vector3()
  transform.decompose(p, new THREE.Quaternion(), new THREE.Vector3())
  return (
    <mesh position={[p.x, p.y, p.z]}>
      <sphereGeometry args={[radius * 1.4, 12, 12]} />
      <meshStandardMaterial color={color} metalness={0.8} roughness={0.2} />
    </mesh>
  )
}
 
// ── End-effector marker ───────────────────────────────────────────────────
function EndEffectorMarker({ transform }: { transform: THREE.Matrix4 }) {
  const p = new THREE.Vector3()
  transform.decompose(p, new THREE.Quaternion(), new THREE.Vector3())
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (ref.current) {
      ref.current.rotation.y = clock.getElapsedTime() * 2
    }
  })
  return (
    <mesh ref={ref} position={[p.x, p.y, p.z]}>
      <octahedronGeometry args={[0.04]} />
      <meshStandardMaterial color="#00ffff" emissive="#00ffff" emissiveIntensity={0.8} />
    </mesh>
  )
}
 
// ── Mobile base ───────────────────────────────────────────────────────────
function MobileBase() {
  return (
    <group position={[0, 0.1, 0]}>
      <mesh>
        <boxGeometry args={[0.6, 0.2, 0.5]} />
        <meshStandardMaterial color="#1e293b" metalness={0.7} roughness={0.3} />
      </mesh>
      {([0.225, -0.225] as const).map((y, i) => (
        <mesh key={i} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.1, 0.1, 0.05, 16]} />
          <meshStandardMaterial color="#0f172a" metalness={0.5} roughness={0.5} />
        </mesh>
      ))}
    </group>
  )
}
 
// ── Live arm ──────────────────────────────────────────────────────────────
const PALETTE = ['#262626', '#a3a3a3', '#525252', '#a3a3a3', '#525252', '#171717'] as const
 
function LiveArm({
  joints, colorByEnergy, jointPowers,
}: { joints: number[]; colorByEnergy: boolean; jointPowers: number[] }) {
  const transforms = useMemo(() => {
    const T: THREE.Matrix4[] = [new THREE.Matrix4().identity()]
    for (let i = 0; i < 6; i++) {
      const dh = DH_PARAMS[i]!
      const Ti = dhMatrix(dh.alpha, dh.a, dh.d, joints[i] ?? 0)
      T.push(T[i]!.clone().multiply(Ti))
    }
    return T
  }, [joints])
 
  const mount = useMemo(() => new THREE.Matrix4().makeTranslation(0, 0.21, 0), [])
 
  const getColor = (i: number): string => {
    if (!colorByEnergy) return PALETTE[i] ?? '#3b82f6'
    const p = jointPowers[i] ?? 0
    const maxP = Math.max(...jointPowers, 1)
    
    // Safety check against NaN from uninitialized ROS pipelines
    const ratio = Number.isFinite(p / maxP) ? (p / maxP) : 0
    return `hsl(${(1 - ratio) * 120}, 80%, 55%)`
  }
 
  return (
    <group>
      {DH_PARAMS.map((_, i) => {
        const Ti = transforms[i];
        if (!Ti) return null;
        const T = Ti.clone().premultiply(mount)
        return (
          <group key={i}>
            <JointSphere transform={T} radius={LINK_RADII[i] ?? 0.03} color={getColor(i)} />
            <ArmLink transform={T} length={LINK_LENGTHS[i] ?? 0.1} radius={(LINK_RADII[i] ?? 0.03) * 0.8} color={getColor(i)} />
          </group>
        )
      })}
      {transforms[6] && <EndEffectorMarker transform={transforms[6].clone().premultiply(mount)} />}
    </group>
  )
}
 
// ── Target indicator — glowing sphere at target position ──────────────────
function TargetIndicator() {
  const targetPose = useRosStore((s) => s.targetPose)
  const ref = useRef<THREE.Mesh>(null)

  useFrame(({ clock }) => {
    if (ref.current && targetPose && targetPose.length >= 3) {
      const t = clock.getElapsedTime()
      // Gentle hover + pulsing scale
      ref.current.position.set(
        targetPose[0] ?? 0, 
        (targetPose[2] ?? 0) + 0.21 + Math.sin(t * 2) * 0.015, 
        -(targetPose[1] ?? 0)
      )
      const s = 1 + Math.sin(t * 3) * 0.15
      ref.current.scale.set(s, s, s)
    }
  })

  return (
    <mesh ref={ref} position={[targetPose[0], targetPose[2] + 0.21, -targetPose[1]]}>
      <sphereGeometry args={[0.025, 16, 16]} />
      <meshStandardMaterial
        color="#00ff88"
        emissive="#00ff88"
        emissiveIntensity={2.0}
        transparent
        opacity={0.85}
      />
    </mesh>
  )
}

// ── Scene — rendered INSIDE <Canvas> ─────────────────────────────────────
function Scene({ colorByEnergy }: { colorByEnergy: boolean }) {
  const jointState    = useRosStore((s) => s.jointState)
  const energyMetrics = useRosStore((s) => s.energyMetrics)

  const joints = useMemo(() => {
    const armJoints = Array(6).fill(0);
    if (!jointState || !jointState.name) return armJoints;
    const armNames = ['joint_1', 'joint_2', 'joint_3', 'joint_4', 'joint_5', 'joint_6'];
    for (let i = 0; i < 6; i++) {
        const idx = jointState.name.indexOf(armNames[i]);
        if (idx !== -1 && idx < jointState.position.length) {
            armJoints[i] = jointState.position[idx];
        }
    }
    return armJoints;
  }, [jointState])

  const jointPowers = (energyMetrics?.joint_power_watts ?? Array(6).fill(0)) as number[]
 
  return (
    <>
      {/* 3-point lighting — no HDR/Environment dependency */}
      <ambientLight intensity={0.5} />
      <directionalLight position={[4, 6, 3]} intensity={1.4} castShadow />
      <directionalLight position={[-3, 4, -2]} intensity={0.6} color="#b3d4ff" />
      <pointLight position={[0, 2, 0]} intensity={0.5} color="#06b6d4" />
 
      <MobileBase />
      <LiveArm
        joints={joints.length >= 6 ? joints : Array(6).fill(0) as number[]}
        colorByEnergy={colorByEnergy}
        jointPowers={jointPowers.length >= 6 ? jointPowers : Array(6).fill(0) as number[]}
      />

      {/* Target position indicator */}
      <TargetIndicator />
 
      <Grid
        args={[6, 6]}
        cellSize={0.2}
        cellThickness={0.4}
        cellColor="#243046"
        sectionSize={1}
        sectionColor="#2e3d58"
        fadeDistance={8}
      />
 
      <OrbitControls makeDefault enablePan enableDamping dampingFactor={0.1} minDistance={0.5} maxDistance={6} />
    </>
  )
}
 
// ── Main export ───────────────────────────────────────────────────────────
interface RobotViewer3DProps {
  colorByEnergy?: boolean
  /**
   * Explicit height in pixels.
   *
   * WHY: WebGL (Canvas) needs a concrete pixel height.
   * "h-full" fails whenever any ancestor in the chain lacks an explicit
   * height — the canvas renders at 0×0 and shows a black screen.
   * Always pass an explicit number here rather than relying on CSS inheritance.
   *
   * Default: 360. In EngineerView use 320, in StudentView use 400.
   */
  height?: number
}

export function RobotViewer3D({ height = 360, colorByEnergy = false }: RobotViewer3DProps) {
  return (
    <div 
      className="w-full relative rounded-lg overflow-hidden border border-slate-800 bg-slate-950/50"
      style={{ height: `${height}px` }}
    >
      <Canvas 
        dpr={[1, 2]} 
        shadows
        camera={{ position: [2, 2, 2], fov: 45 }}
        gl={{ antialias: true, alpha: true }}
      >
        <Suspense fallback={null}>
          <Scene colorByEnergy={colorByEnergy} />
        </Suspense>
      </Canvas>
      
      {/* Legend / Overlay */}
      <div className="absolute bottom-4 left-4 pointer-events-none select-none">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
            <span className="text-[10px] font-semibold tracking-wider text-slate-300 uppercase">Live Telemetry</span>
          </div>
          <p className="text-[9px] text-slate-500 max-w-[140px]">
            {colorByEnergy ? 'Heatmap: Joint Power (W)' : 'Color: Joint ID'}
          </p>
        </div>
      </div>
    </div>
  )
}