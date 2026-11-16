import React, { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Html } from '@react-three/drei';
import * as THREE from 'three';
import { useCircuitStore, CIRCUIT_DEMOS } from '../store/circuitStore';
import { NodeData, EdgeData, EdgeHebbianStats, NodeGoldmanStats } from '../types/circuit';

const NeuronNode: React.FC<{
  node: NodeData;
  isSelected: boolean;
  isWireSource: boolean;
  isSpiking: boolean;
  goldmanStat?: NodeGoldmanStats;
  showHopfield: boolean;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}> = ({ node, isSelected, isWireSource, isSpiking, goldmanStat, showHopfield, onClick }) => {
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const heatRef = useRef(0);

  const baseColorHex = useMemo(() => {
    if (node.type === 'Inhibitory') return '#e11d48';
    if (node.type === 'Pacemaker') return '#9333ea';
    return '#2563eb';
  }, [node.type]);

  const baseColor = useMemo(() => new THREE.Color(baseColorHex), [baseColorHex]);
  const activeColor = useMemo(() => new THREE.Color('#38bdf8'), []);

  useFrame((_, delta) => {
    if (isSpiking) {
      heatRef.current = Math.min(1.0, heatRef.current + 0.35);
    } else {
      heatRef.current = Math.max(0.0, heatRef.current - delta * 2.2);
    }

    if (matRef.current) {
      matRef.current.color.lerpColors(baseColor, activeColor, heatRef.current * 0.45);
      const baseEmissive = isSelected ? 0.55 : 0.15;
      matRef.current.emissiveIntensity = baseEmissive + heatRef.current * 0.45;
    }
  });

  return (
    <group position={node.position}>
      {/* Node Soma Sphere */}
      <mesh onClick={onClick}>
        <sphereGeometry args={[4.5, 28, 28]} />
        <meshStandardMaterial
          ref={matRef}
          color={baseColorHex}
          emissive={isSelected ? '#0ea5e9' : baseColorHex}
          emissiveIntensity={0.2}
          roughness={0.4}
          metalness={0.15}
        />
      </mesh>

      {/* Selection / Wire Source Halo */}
      {(isSelected || isWireSource) && (
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[5.6, 6.3, 32]} />
          <meshBasicMaterial
            color={isWireSource ? '#10b981' : '#38bdf8'}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Node Label & Goldman Potential / Hopfield Threshold Overlay */}
      <Html position={[0, 7.2, 0]} center distanceFactor={85}>
        <div
          className={`px-2 py-0.5 rounded text-[10px] font-mono whitespace-nowrap pointer-events-none transition-colors ${
            isSelected
              ? 'bg-sky-950/90 text-sky-200 border border-sky-500/80 shadow'
              : 'bg-[#0b0e14]/85 text-slate-300 border border-[#212836]'
          }`}
        >
          <span>#{node.id} ({node.type[0]})</span>
          {showHopfield && goldmanStat && (
            <span className="ml-1.5 text-purple-300 font-semibold">
              θ={goldmanStat.mean_theta.toFixed(2)} • {goldmanStat.mean_goldman_mv.toFixed(1)}mV
            </span>
          )}
        </div>
      </Html>
    </group>
  );
};

const AxonEdge: React.FC<{
  edge: EdgeData;
  sourceNode?: NodeData;
  targetNode?: NodeData;
  hasReverseEdge: boolean;
  isSelected: boolean;
  isSourceSpiking: boolean;
  hebbianStat?: EdgeHebbianStats;
  showHopfield: boolean;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}> = ({ edge, sourceNode, targetNode, hasReverseEdge, isSelected, isSourceSpiking, hebbianStat, showHopfield, onClick }) => {
  const pulseRef = useRef<THREE.Mesh>(null);
  const progressRef = useRef(0);

  const isExcitatory = sourceNode?.type !== 'Inhibitory';

  const {
    curve,
    mid,
    strokeColor,
    opacity,
    tipArrowPos,
    tipArrowQuat,
    midArrowPos,
    midArrowQuat,
  } = useMemo(() => {
    if (!sourceNode || !targetNode) {
      return {
        curve: null,
        mid: new THREE.Vector3(),
        strokeColor: '#38bdf8',
        opacity: 0.7,
        tipArrowPos: new THREE.Vector3(),
        tipArrowQuat: new THREE.Quaternion(),
        midArrowPos: new THREE.Vector3(),
        midArrowQuat: new THREE.Quaternion(),
      };
    }
    const start = new THREE.Vector3(...sourceNode.position);
    const end = new THREE.Vector3(...targetNode.position);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = Math.max(1e-3, dir.length());
    const perpXZ = new THREE.Vector3(-dir.z / len, 0, dir.x / len);

    const m = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    m.y += 6.2;
    if (hasReverseEdge) {
      m.addScaledVector(perpXZ, 7.5);
    }

    const c = new THREE.QuadraticBezierCurve3(start, m, end);

    // Color based on Hebbian correlation w_ij if overlay is active, otherwise E/I type
    let col = isExcitatory ? '#38bdf8' : '#fb7185';
    let op = 0.78;
    if (showHopfield && hebbianStat) {
      const corr = hebbianStat.hebbian_correlation;
      op = 0.55 + 0.45 * Math.min(1.0, Math.abs(corr));
      if (corr >= 0.45) col = '#34d399';       // Strong cooperative Hebbian coupling
      else if (corr >= 0.0) col = '#fbbf24';   // Moderate positive coupling
      else col = '#f43f5e';                    // Inhibitory / anti-correlated coupling
    }
    if (isSelected) {
      col = '#22d3ee';
      op = 1.0;
    }

    const up = new THREE.Vector3(0, 1, 0);
    const tipT = Math.max(0.62, Math.min(0.87, 1.0 - 6.2 / len));
    const tPos = c.getPoint(tipT);
    const tTan = c.getTangent(tipT).normalize();
    const tQuat = new THREE.Quaternion().setFromUnitVectors(up, tTan);

    const midT = 0.36;
    const mPos = c.getPoint(midT);
    const mTan = c.getTangent(midT).normalize();
    const mQuat = new THREE.Quaternion().setFromUnitVectors(up, mTan);

    return {
      curve: c,
      mid: m,
      strokeColor: col,
      opacity: op,
      tipArrowPos: tPos,
      tipArrowQuat: tQuat,
      midArrowPos: mPos,
      midArrowQuat: mQuat,
    };
  }, [
    sourceNode?.position[0], sourceNode?.position[1], sourceNode?.position[2],
    targetNode?.position[0], targetNode?.position[1], targetNode?.position[2],
    hasReverseEdge, isExcitatory, isSelected, showHopfield, hebbianStat?.hebbian_correlation
  ]);

  useFrame((_, delta) => {
    if (!curve || !pulseRef.current) return;

    if (isSourceSpiking && progressRef.current === 0) {
      progressRef.current = 0.01;
      pulseRef.current.visible = true;
    }

    if (progressRef.current > 0) {
      const speed = Math.max(0.6, 1.8 / Math.max(0.5, edge.delay_ms));
      progressRef.current += delta * speed;
      if (progressRef.current >= 1.0) {
        progressRef.current = 0;
        pulseRef.current.visible = false;
      } else {
        const pt = curve.getPoint(progressRef.current);
        pulseRef.current.position.copy(pt);
      }
    }
  });

  if (!sourceNode || !targetNode || !curve) return null;

  const hebbStr = hebbianStat
    ? (hebbianStat.hebbian_correlation >= 0 ? `+${hebbianStat.hebbian_correlation.toFixed(2)}` : hebbianStat.hebbian_correlation.toFixed(2))
    : null;

  return (
    <group>
      {/* 3D Axon Cable Tube */}
      <mesh onClick={onClick}>
        <tubeGeometry args={[curve, 24, isSelected ? 0.42 : 0.25, 8, false]} />
        <meshStandardMaterial
          color={strokeColor}
          emissive={strokeColor}
          emissiveIntensity={isSelected ? 0.45 : 0.15}
          transparent
          opacity={opacity}
        />
      </mesh>

      {/* Directional Arrowhead near target soma */}
      <mesh position={tipArrowPos} quaternion={tipArrowQuat} onClick={onClick}>
        <coneGeometry args={[1.45, 3.6, 16]} />
        <meshStandardMaterial
          color={strokeColor}
          emissive={strokeColor}
          emissiveIntensity={0.45}
        />
      </mesh>

      {/* Secondary Mid-Axon Directional Chevron */}
      <mesh position={midArrowPos} quaternion={midArrowQuat} onClick={onClick}>
        <coneGeometry args={[0.95, 2.3, 14]} />
        <meshStandardMaterial
          color={strokeColor}
          emissive={strokeColor}
          emissiveIntensity={0.35}
          transparent
          opacity={0.9}
        />
      </mesh>

      {/* Smooth Signal Pulse */}
      <mesh ref={pulseRef} visible={false}>
        <sphereGeometry args={[1.25, 12, 12]} />
        <meshBasicMaterial color={isExcitatory ? '#7dd3fc' : '#fda4af'} transparent opacity={0.95} />
      </mesh>

      {/* Midpoint Badge: Direction + Weight + Hebbian Coupling w_ij */}
      <Html position={[mid.x, mid.y + 1.4, mid.z]} center distanceFactor={95}>
        <div
          onClick={onClick as any}
          className={`px-1.5 py-0.5 rounded text-[9px] font-mono cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap ${
            isSelected
              ? 'bg-cyan-950 text-cyan-200 border border-cyan-400'
              : 'bg-[#111620]/90 text-slate-300 border border-[#212836] hover:text-white'
          }`}
        >
          <span className={isExcitatory ? 'text-sky-300' : 'text-rose-300'}>
            #{edge.source}{isExcitatory ? '→' : '⊣'}#{edge.target}
          </span>
          <span className="text-slate-400">w:{edge.weight.toFixed(0)}</span>
          {showHopfield && hebbStr !== null && (
            <span
              className={`px-1 rounded font-bold ${
                hebbianStat!.hebbian_correlation >= 0.45
                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60'
                  : hebbianStat!.hebbian_correlation >= 0.0
                  ? 'bg-amber-950 text-amber-300 border border-amber-700/60'
                  : 'bg-rose-950 text-rose-300 border border-rose-700/60'
              }`}
              title="Pairwise Hebbian Correlation w_ij"
            >
              w_ij={hebbStr}
            </span>
          )}
        </div>
      </Html>
    </group>
  );
};

export const Viewport3D: React.FC = () => {
  const {
    nodes,
    edges,
    activeDemoId,
    selectedNodeId,
    selectedEdgeId,
    toolMode,
    wireSourceNodeId,
    selectNode,
    selectEdge,
    setWireSource,
    addNode,
    addEdge,
    latestTelemetry,
    hopfieldResult,
    showHopfieldOverlay,
    setShowHopfieldOverlay,
  } = useCircuitStore();

  const [showDemoGuide, setShowDemoGuide] = useState(true);
  const activeDemo = CIRCUIT_DEMOS.find(d => d.id === activeDemoId) ?? CIRCUIT_DEMOS[0];

  const handlePlaneClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (toolMode === 'place_excitatory') {
      addNode('Excitatory', [e.point.x, 0, e.point.z]);
    } else if (toolMode === 'place_inhibitory') {
      addNode('Inhibitory', [e.point.x, 0, e.point.z]);
    } else if (toolMode === 'place_pacemaker') {
      addNode('Pacemaker', [e.point.x, 0, e.point.z]);
    } else if (toolMode === 'select') {
      selectNode(null);
      selectEdge(null);
    }
  };

  const handleNodeClick = (id: number, e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (toolMode === 'wire') {
      if (wireSourceNodeId === null) {
        setWireSource(id);
      } else {
        if (wireSourceNodeId !== id) {
          addEdge(wireSourceNodeId, id, 18.0, 1.5);
        }
        setWireSource(null);
      }
    } else {
      selectNode(id);
    }
  };

  const handleEdgeClick = (id: number, e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    selectEdge(id);
  };

  const spikedSet = useMemo(() => new Set(latestTelemetry?.spiked_indices ?? []), [latestTelemetry]);

  const edgeStatsMap = useMemo(() => {
    const map = new Map<number, EdgeHebbianStats>();
    if (hopfieldResult) {
      for (const es of hopfieldResult.edge_stats) {
        map.set(es.edge_id, es);
      }
    }
    return map;
  }, [hopfieldResult]);

  const nodeStatsMap = useMemo(() => {
    const map = new Map<number, NodeGoldmanStats>();
    if (hopfieldResult) {
      for (const ns of hopfieldResult.node_stats) {
        map.set(ns.node_id, ns);
      }
    }
    return map;
  }, [hopfieldResult]);

  return (
    <div className="w-full h-full relative bg-[#07090e]">
      <Canvas
        camera={{ position: [0, 85, 115], fov: 45 }}
        className="w-full h-full cursor-crosshair"
      >
        <ambientLight intensity={0.65} />
        <directionalLight position={[40, 90, 40]} intensity={0.9} />
        <pointLight position={[-50, -30, -50]} intensity={0.35} />

        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.08}
          maxPolarAngle={Math.PI / 2 - 0.05}
          minDistance={15}
          maxDistance={320}
        />

        {/* 3D Grid Floor */}
        <gridHelper args={[240, 48, '#1e2636', '#101520']} position={[0, -0.1, 0]} />

        {/* Invisible Click Plane */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
          onClick={handlePlaneClick}
        >
          <planeGeometry args={[500, 500]} />
          <meshBasicMaterial visible={false} />
        </mesh>

        {/* Axon Synapse Edges */}
        {edges.map((edge) => {
          const src = nodes.find(n => n.id === edge.source);
          const dst = nodes.find(n => n.id === edge.target);
          const hasReverse = edges.some(
            other => other.id !== edge.id && other.source === edge.target && other.target === edge.source
          );
          return (
            <AxonEdge
              key={edge.id}
              edge={edge}
              sourceNode={src}
              targetNode={dst}
              hasReverseEdge={hasReverse}
              isSelected={selectedEdgeId === edge.id}
              isSourceSpiking={src ? spikedSet.has(src.id) : false}
              hebbianStat={edgeStatsMap.get(edge.id)}
              showHopfield={showHopfieldOverlay && !!hopfieldResult}
              onClick={(e) => handleEdgeClick(edge.id, e)}
            />
          );
        })}

        {/* Neuron Nodes */}
        {nodes.map((node) => (
          <NeuronNode
            key={node.id}
            node={node}
            isSelected={selectedNodeId === node.id}
            isWireSource={wireSourceNodeId === node.id}
            isSpiking={spikedSet.has(node.id)}
            goldmanStat={nodeStatsMap.get(node.id)}
            showHopfield={showHopfieldOverlay && !!hopfieldResult}
            onClick={(e) => handleNodeClick(node.id, e)}
          />
        ))}
      </Canvas>

      {/* Top-Left Hopfield / HFY Overlay Toggle Badge */}
      {hopfieldResult && (
        <div className="absolute top-3 left-3 flex items-center gap-2 bg-[#0b0e14]/90 backdrop-blur border border-[#212836] px-3 py-1.5 rounded-lg text-xs font-mono">
          <span className="text-emerald-400 font-semibold">
            Hopfield / HFY (E* = {hopfieldResult.optimal_hfy_energy.toFixed(2)})
          </span>
          <button
            onClick={() => setShowHopfieldOverlay(!showHopfieldOverlay)}
            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
              showHopfieldOverlay
                ? 'bg-emerald-600 text-white'
                : 'bg-[#161b22] text-slate-400 border border-[#212836]'
            }`}
          >
            {showHopfieldOverlay ? 'Overlay ON' : 'Overlay OFF'}
          </button>
        </div>
      )}

      {/* Bottom Floating Canvas Instructions */}
      <div className="absolute bottom-3 left-3 bg-[#0b0e14]/90 backdrop-blur border border-[#212836] px-3 py-1.5 rounded-lg text-xs font-mono text-slate-400 pointer-events-none">
        {toolMode === 'wire' && wireSourceNodeId === null && (
          <span className="text-emerald-400">Click a source neuron to start wire...</span>
        )}
        {toolMode === 'wire' && wireSourceNodeId !== null && (
          <span className="text-emerald-400 font-bold">Source #{wireSourceNodeId} selected. Click target neuron to complete wire!</span>
        )}
        {toolMode.startsWith('place_') && (
          <span className="text-cyan-400">Click anywhere on the 3D grid to place neuron.</span>
        )}
        {toolMode === 'select' && (
          <span>Left-drag: Orbit | Right-drag: Pan | Scroll: Zoom | Arrows show axon direction.</span>
        )}
      </div>

      {/* Bottom-Right Guided Circuit Demo Card */}
      <div className="absolute bottom-3 right-3 max-w-xs bg-[#0b0e14]/92 backdrop-blur border border-[#212836] rounded-lg text-[10.5px] shadow-xl">
        <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-[#1c2331] gap-3">
          <span className="font-mono font-bold text-cyan-300 truncate">
            Demo: {activeDemo.shortLabel}
          </span>
          <button
            onClick={() => setShowDemoGuide(!showDemoGuide)}
            className="text-[10px] font-mono text-slate-400 hover:text-white px-1.5 py-0.5 rounded bg-[#161b22]"
          >
            {showDemoGuide ? 'Hide' : 'Guide'}
          </button>
        </div>
        {showDemoGuide && (
          <div className="p-2.5 space-y-1.5 text-slate-300 leading-snug">
            <div className="flex flex-wrap gap-2 text-[9.5px] font-mono pb-1 border-b border-[#1c2331]">
              <span className="flex items-center gap-1 text-blue-300">
                <span className="w-2 h-2 rounded-full bg-blue-500 inline-block" /> Exc (→)
              </span>
              <span className="flex items-center gap-1 text-rose-300">
                <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" /> Inh (⊣)
              </span>
              <span className="flex items-center gap-1 text-purple-300">
                <span className="w-2 h-2 rounded-full bg-purple-500 inline-block" /> Tonic
              </span>
            </div>
            {activeDemo.howItWorks.map((line, idx) => (
              <p key={idx} className="text-[10px] text-slate-300">{line}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
