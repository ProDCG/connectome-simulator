import React, { useMemo, useRef } from 'react';
import { Canvas, useFrame, ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Html } from '@react-three/drei';
import * as THREE from 'three';
import { useCircuitStore } from '../store/circuitStore';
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
  isSelected: boolean;
  isSourceSpiking: boolean;
  hebbianStat?: EdgeHebbianStats;
  showHopfield: boolean;
  onClick: (e: ThreeEvent<MouseEvent>) => void;
}> = ({ edge, sourceNode, targetNode, isSelected, isSourceSpiking, hebbianStat, showHopfield, onClick }) => {
  const pulseRef = useRef<THREE.Mesh>(null);
  const progressRef = useRef(0);

  const isExcitatory = sourceNode?.type !== 'Inhibitory';

  const { curve, mid, lineObj } = useMemo(() => {
    if (!sourceNode || !targetNode) {
      return { curve: null, mid: new THREE.Vector3(), lineObj: null };
    }
    const start = new THREE.Vector3(...sourceNode.position);
    const end = new THREE.Vector3(...targetNode.position);
    const m = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    m.y += 5.5;

    const c = new THREE.QuadraticBezierCurve3(start, m, end);
    const pts = c.getPoints(28);
    const geom = new THREE.BufferGeometry().setFromPoints(pts);

    // Color based on Hebbian correlation w_ij if overlay is active, otherwise E/I type
    let strokeColor = isExcitatory ? '#38bdf8' : '#fb7185';
    let opacity = 0.65;
    if (showHopfield && hebbianStat) {
      const corr = hebbianStat.hebbian_correlation;
      opacity = 0.35 + 0.65 * Math.min(1.0, Math.abs(corr));
      if (corr >= 0.45) strokeColor = '#34d399';       // Strong cooperative Hebbian coupling
      else if (corr >= 0.0) strokeColor = '#fbbf24';   // Moderate positive coupling
      else strokeColor = '#f43f5e';                    // Inhibitory / anti-correlated coupling
    }
    if (isSelected) {
      strokeColor = '#22d3ee';
      opacity = 1.0;
    }

    const mat = new THREE.LineBasicMaterial({
      color: strokeColor,
      transparent: true,
      opacity,
    });

    return { curve: c, mid: m, lineObj: new THREE.Line(geom, mat) };
  }, [
    sourceNode?.position[0], sourceNode?.position[1], sourceNode?.position[2],
    targetNode?.position[0], targetNode?.position[1], targetNode?.position[2],
    isExcitatory, isSelected, showHopfield, hebbianStat?.hebbian_correlation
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

  if (!sourceNode || !targetNode || !lineObj) return null;

  const hebbStr = hebbianStat
    ? (hebbianStat.hebbian_correlation >= 0 ? `+${hebbianStat.hebbian_correlation.toFixed(2)}` : hebbianStat.hebbian_correlation.toFixed(2))
    : null;

  return (
    <group>
      {/* Memoized Axon Wire */}
      <primitive object={lineObj} onClick={onClick} />

      {/* Smooth Signal Pulse */}
      <mesh ref={pulseRef} visible={false}>
        <sphereGeometry args={[1.1, 12, 12]} />
        <meshBasicMaterial color={isExcitatory ? '#7dd3fc' : '#fda4af'} transparent opacity={0.85} />
      </mesh>

      {/* Midpoint Badge: Weight + Hebbian Coupling w_ij */}
      <Html position={[mid.x, mid.y + 1.2, mid.z]} center distanceFactor={95}>
        <div
          onClick={onClick as any}
          className={`px-1.5 py-0.5 rounded text-[9px] font-mono cursor-pointer transition-colors flex items-center gap-1.5 ${
            isSelected
              ? 'bg-cyan-950 text-cyan-200 border border-cyan-400'
              : 'bg-[#111620]/90 text-slate-400 border border-[#212836] hover:text-slate-200'
          }`}
        >
          <span>w:{edge.weight.toFixed(1)}</span>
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
          return (
            <AxonEdge
              key={edge.id}
              edge={edge}
              sourceNode={src}
              targetNode={dst}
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
          <span>Left-drag: Orbit | Right-drag: Pan | Scroll: Zoom | Click elements to inspect.</span>
        )}
      </div>
    </div>
  );
};
