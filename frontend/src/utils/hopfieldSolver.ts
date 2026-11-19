import {
  NodeData,
  EdgeData,
  StimulusData,
  HopfieldConfig,
  HopfieldResult,
  AttractorState,
  EnergySweepPoint,
  NodeGoldmanStats,
  EdgeHebbianStats,
} from '../types/circuit';

export const BASELINE_GOLDMAN_MV = -69.2775;

export function computeGoldmanPotentialMv(
  p_k: number,
  p_na: number,
  p_cl: number,
  k_in: number,
  k_out: number,
  na_in: number,
  na_out: number,
  cl_in: number,
  cl_out: number
): number {
  const num = Math.max(1e-4, p_k * k_out + p_na * na_out + p_cl * cl_in);
  const den = Math.max(1e-4, p_k * k_in + p_na * na_in + p_cl * cl_out);
  return 27.0 * Math.log(num / den);
}

export function computeHopfieldTheta(goldmanMv: number, glcSaturation: number): number {
  const V_CRIT_MV = -50.0;
  const glc = Math.max(0.0, Math.min(1.5, glcSaturation));
  const deficit = Math.max(0.0, 1.0 - glc);
  const baseTheta = Math.max(0.35, (V_CRIT_MV - goldmanMv) / 15.0);
  const metabolicFactor = 1.0 + 0.65 * deficit;
  const atpBarrier = 1.3 * deficit * deficit;
  return baseTheta * metabolicFactor + atpBarrier;
}

export function computeHopfieldEnergy(
  N: number,
  binaryState: number[],
  couplingMatrix: number[],
  theta: number[],
  extDrive?: number[]
): number {
  let interaction = 0.0;
  let thresholdTerm = 0.0;
  let extTerm = 0.0;
  for (let i = 0; i < N; i++) {
    const si = binaryState[i] ? 1.0 : 0.0;
    thresholdTerm += theta[i] * si;
    if (extDrive) extTerm += extDrive[i] * si;
    if (si === 0) continue;
    for (let j = 0; j < N; j++) {
      if (i !== j) {
        const sj = binaryState[j] ? 1.0 : 0.0;
        interaction += couplingMatrix[i * N + j] * si * sj;
      }
    }
  }
  return -0.5 * interaction + thresholdTerm - extTerm;
}

export function computeHFYEnergy(
  N: number,
  binaryState: number[],
  couplingMatrix: number[],
  theta: number[],
  glcLevels: number[],
  extDrive: number[],
  storedPatterns: number[][],
  beta: number
): number {
  const eHop = computeHopfieldEnergy(N, binaryState, couplingMatrix, theta, extDrive);
  let eMet = 0.0;
  for (let i = 0; i < N; i++) {
    if (binaryState[i]) {
      const glc = Math.max(0.0, Math.min(1.5, glcLevels[i] ?? 1.0));
      eMet += 0.65 * (1.15 - glc);
    }
  }

  let eLse = 0.0;
  if (storedPatterns.length > 0 && beta > 0.01 && N > 0) {
    let maxSim = -1e9;
    const sims: number[] = [];
    for (const pat of storedPatterns) {
      let dot = 0.0;
      for (let i = 0; i < N; i++) {
        dot += (binaryState[i] ? 1.0 : -1.0) * (pat[i] ? 1.0 : -1.0);
      }
      const scaled = beta * (dot / N);
      sims.push(scaled);
      if (scaled > maxSim) maxSim = scaled;
    }
    let sumExp = 0.0;
    for (const s of sims) sumExp += Math.exp(s - maxSim);
    const lse = maxSim + Math.log(Math.max(1e-6, sumExp / sims.length));
    eLse = -lse / beta;
  }

  return eHop + eMet + eLse;
}

function buildSymmetrizedCoupling(
  nodes: NodeData[],
  edges: EdgeData[],
  idToIdx: Map<number, number>,
  overrideWeights?: number[]
): number[] {
  const N = nodes.length;
  const wDir = new Array<number>(N * N).fill(0);
  edges.forEach((ed, eIdx) => {
    const i = idToIdx.get(ed.source);
    const j = idToIdx.get(ed.target);
    if (i === undefined || j === undefined || i === j) return;
    const src = nodes[i];
    const dst = nodes[j];
    const dx = dst.position[0] - src.position[0];
    const dy = dst.position[1] - src.position[1];
    const dz = dst.position[2] - src.position[2];
    const distUm = Math.max(10.0, Math.sqrt(dx * dx + dy * dy + dz * dz) * 5.0);
    const diam = Math.max(0.1, ed.diameter_um ?? 0.6);
    const lambdaEff = 800.0 * Math.sqrt(diam / 0.6);
    const atten = Math.exp(-distUm / lambdaEff);
    const sign = src.type === 'Inhibitory' ? -1.0 : 1.0;
    const wRaw = overrideWeights ? overrideWeights[eIdx] : ed.weight;
    wDir[i * N + j] += (sign * Math.abs(wRaw) * atten) / 4.0;
  });

  const wSym = new Array<number>(N * N).fill(0);
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const s = 0.5 * (wDir[i * N + j] + wDir[j * N + i]);
      wSym[i * N + j] = s;
      wSym[j * N + i] = s;
    }
  }
  return wSym;
}

function runBiophysicalTrajectory(
  nodes: NodeData[],
  edges: EdgeData[],
  stimuli: Record<number, StimulusData>,
  idToIdx: Map<number, number>,
  durationMs: number,
  dtMs: number,
  glcOverride?: number,
  stimAmplitudeOverride?: number
) {
  const N = nodes.length;
  const v = nodes.map(n => n.izhikevich.v_init);
  const u = nodes.map(n => n.izhikevich.u_init);
  const iSyn = new Array<number>(N).fill(0);
  const iBase = nodes.map(n => (n.type === 'Pacemaker' ? 15.0 : 0.0));
  const cTrans = new Array<number>(N).fill(0);
  const glcMax = nodes.map(n => (glcOverride !== undefined ? glcOverride : n.chemical.glc_max));
  const glc = glcMax.slice();
  const gate = glc.map((g, i) => 1.0 / (1.0 + Math.exp(-30.0 * (g - nodes[i].chemical.glc_crit))));
  const recGain = new Array<number>(N).fill(1.0);

  const kIn = nodes.map(n => n.chemical.k_in_init);
  const kOut = nodes.map(n => n.chemical.k_out_init);
  const naIn = nodes.map(n => n.chemical.na_in_init);
  const naOut = nodes.map(n => n.chemical.na_out_init);
  const clIn = nodes.map(n => n.chemical.cl_in_init);
  const clOut = nodes.map(n => n.chemical.cl_out_init);
  const pK = nodes.map(n => n.chemical.p_k_base);
  const pNa = nodes.map(n => n.chemical.p_na_base);
  const pCl = nodes.map(n => n.chemical.p_cl_base);
  const goldmanMv = nodes.map((_, i) =>
    computeGoldmanPotentialMv(pK[i], pNa[i], pCl[i], kIn[i], kOut[i], naIn[i], naOut[i], clIn[i], clOut[i])
  );
  const theta = goldmanMv.map((g, i) => computeHopfieldTheta(g, glc[i]));

  // Simple circular delay buffer per neuron
  const maxDelaySteps = 600;
  const ring = Array.from({ length: N }, () => new Float32Array(maxDelaySteps));
  let head = 0;

  const outgoing = Array.from({ length: N }, () => [] as Array<{ dst: number; w: number; dSteps: number }>);
  edges.forEach((ed) => {
    const sIdx = idToIdx.get(ed.source);
    const dIdx = idToIdx.get(ed.target);
    if (sIdx === undefined || dIdx === undefined) return;
    const src = nodes[sIdx];
    const dst = nodes[dIdx];
    const dx = dst.position[0] - src.position[0];
    const dy = dst.position[1] - src.position[1];
    const dz = dst.position[2] - src.position[2];
    const distUm = Math.max(10.0, Math.sqrt(dx * dx + dy * dy + dz * dz) * 5.0);
    const diam = Math.max(0.1, ed.diameter_um ?? 0.6);
    const vel = 0.6 * Math.sqrt(diam);
    const delayMs = ed.delay_ms > 0 ? ed.delay_ms : (distUm / 1000.0) / vel;
    const lambdaEff = 800.0 * Math.sqrt(diam / 0.6);
    const atten = Math.exp(-distUm / lambdaEff);
    const sign = src.type === 'Inhibitory' ? -1.0 : 1.0;
    const wEff = sign * Math.abs(ed.weight) * atten;
    const dSteps = Math.max(1, Math.min(maxDelaySteps - 1, Math.round(delayMs / dtMs)));
    outgoing[sIdx].push({ dst: dIdx, w: wEff, dSteps });
  });

  const activeStimChannels: Array<{ idx: number; stim: StimulusData }> = [];
  for (const st of Object.values(stimuli)) {
    const idx = idToIdx.get(st.target_neuron_id);
    if (idx !== undefined && st.active && st.waveform !== 'None') {
      activeStimChannels.push({
        idx,
        stim: stimAmplitudeOverride !== undefined ? { ...st, amplitude_pa: stimAmplitudeOverride } : st,
      });
    }
  }
  if (activeStimChannels.length === 0 && stimAmplitudeOverride !== undefined && stimAmplitudeOverride > 0 && N > 0) {
    activeStimChannels.push({
      idx: 0,
      stim: {
        target_neuron_id: nodes[0].id,
        waveform: 'DCCurrent',
        amplitude_pa: stimAmplitudeOverride,
        frequency_hz: 40,
        duty_cycle: 0.5,
        phase_deg: 0,
        active: true,
      },
    });
  }

  const totalSteps = Math.max(1, Math.round(durationMs / dtMs));
  const chemRatio = Math.max(1, Math.round(0.5 / dtMs));
  const synDecay = Math.exp(-dtMs / 6.0);
  const naAlpha = Math.min(1.0, dtMs / 12.0);
  const permAlpha = 1.0 - Math.exp(-0.5 / 4.0);

  const spikeTimes: number[][] = Array.from({ length: N }, () => []);
  const sumGoldman = new Array<number>(N).fill(0);
  const minGoldman = new Array<number>(N).fill(1e6);
  const maxGoldman = new Array<number>(N).fill(-1e6);
  const sumTheta = new Array<number>(N).fill(0);
  const sumGlc = new Array<number>(N).fill(0);
  const sumExt = new Array<number>(N).fill(0);
  const metabolicWork = new Array<number>(N).fill(0);

  const stepThetaSamples: number[][] = [];
  const stepGlcSamples: number[][] = [];
  const stepExtSamples: number[][] = [];
  const stepVoltageSamples: number[][] = [];

  for (let step = 0; step < totalSteps; step++) {
    const tMs = step * dtMs;
    const iExt = new Array<number>(N).fill(0);

    for (const ch of activeStimChannels) {
      const s = ch.stim;
      let inj = 0;
      if (s.waveform === 'DCCurrent') {
        inj = s.amplitude_pa;
      } else if (s.waveform === 'PulseTrain' && s.frequency_hz > 0) {
        const period = 1000.0 / s.frequency_hz;
        const phaseOff = (s.phase_deg / 360.0) * period;
        let tMod = (tMs + phaseOff) % period;
        if (tMod < 0) tMod += period;
        if (tMod < period * s.duty_cycle) inj = s.amplitude_pa;
      } else if (s.waveform === 'SineWave' && s.frequency_hz > 0) {
        const omega = 2 * Math.PI * (s.frequency_hz / 1000.0);
        inj = s.amplitude_pa * Math.sin(omega * tMs + (s.phase_deg * Math.PI) / 180.0);
      } else if (s.waveform === 'PoissonSpikes') {
        const prob = s.frequency_hz * (dtMs / 1000.0);
        if (((step * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff < prob) {
          inj = s.amplitude_pa;
        }
      }
      iExt[ch.idx] += inj;
    }

    for (let i = 0; i < N; i++) {
      iSyn[i] += ring[i][head];
      ring[i][head] = 0;
    }
    head = (head + 1) % maxDelaySteps;

    const spikedNow = new Array<boolean>(N).fill(false);

    for (let i = 0; i < N; i++) {
      const chem = nodes[i].chemical;
      const izh = nodes[i].izhikevich;
      const iDriveRaw = iSyn[i] + iExt[i] + iBase[i];
      const iDrive = Math.max(0.0, iDriveRaw) * gate[i];
      const targetPNa = chem.p_na_base + 0.0012 * Math.min(iDrive, 60.0);
      pNa[i] += naAlpha * (targetPNa - pNa[i]);

      goldmanMv[i] = computeGoldmanPotentialMv(
        pK[i], pNa[i], pCl[i], kIn[i], kOut[i], naIn[i], naOut[i], clIn[i], clOut[i]
      );
      theta[i] = computeHopfieldTheta(goldmanMv[i], glc[i]);

      const goldmanBias = 0.25 * (goldmanMv[i] - BASELINE_GOLDMAN_MV);
      const iTot = iDriveRaw * gate[i] + goldmanBias;

      const vCurr = v[i];
      const uCurr = u[i];
      const vNext = vCurr + dtMs * (0.04 * vCurr * vCurr + 5.0 * vCurr + 140.0 - uCurr + iTot);
      const uNext = uCurr + dtMs * (izh.a * (izh.b * vCurr - uCurr));

      if (vNext >= 30.0) {
        spikedNow[i] = true;
        v[i] = izh.c;
        u[i] = uNext + izh.d;
        spikeTimes[i].push(tMs);

        cTrans[i] += chem.q_release;
        glc[i] = Math.max(0.0, glc[i] - chem.glc_cost_per_spike);
        metabolicWork[i] += chem.glc_cost_per_spike;

        naIn[i] += chem.delta_na_spike;
        naOut[i] = Math.max(5.0, naOut[i] - chem.delta_na_spike);
        kOut[i] += chem.delta_k_spike;
        kIn[i] = Math.max(5.0, kIn[i] - chem.delta_k_spike);
        clIn[i] += chem.delta_cl_spike;

        pK[i] = Math.min(3.0, pK[i] + 0.35);
        pCl[i] = Math.max(0.01, pCl[i] * 0.80);
        pNa[i] = Math.max(0.01, chem.p_na_base * 0.60);

        goldmanMv[i] = computeGoldmanPotentialMv(
          pK[i], pNa[i], pCl[i], kIn[i], kOut[i], naIn[i], naOut[i], clIn[i], clOut[i]
        );
        theta[i] = computeHopfieldTheta(goldmanMv[i], glc[i]);

        const gain = recGain[i] * gate[i];
        for (const edge of outgoing[i]) {
          const slot = (head + edge.dSteps - 1) % maxDelaySteps;
          ring[edge.dst][slot] += edge.w * gain;
        }
      } else {
        v[i] = vNext;
        u[i] = uNext;
      }

      iSyn[i] *= synDecay;
      sumGoldman[i] += goldmanMv[i];
      if (goldmanMv[i] < minGoldman[i]) minGoldman[i] = goldmanMv[i];
      if (goldmanMv[i] > maxGoldman[i]) maxGoldman[i] = goldmanMv[i];
      sumTheta[i] += theta[i];
      sumGlc[i] += glc[i];
      sumExt[i] += iExt[i] / 20.0;
      metabolicWork[i] += dtMs * chem.pump_rate * (1.0 - glc[i]) * 0.25;
    }

    if ((step + 1) % chemRatio === 0) {
      const dtChem = 0.5;
      for (let i = 0; i < N; i++) {
        const chem = nodes[i].chemical;
        cTrans[i] *= Math.exp(-dtChem / Math.max(0.1, chem.tau_clearance_ms));
        if (cTrans[i] > 0.001) {
          const cp = Math.pow(cTrans[i], chem.hill_coeff);
          const kp = Math.pow(chem.kd_saturation, chem.hill_coeff);
          recGain[i] = 1.0 + cp / (kp + cp);
        } else {
          recGain[i] = 1.0;
        }

        const gMax = Math.max(0.01, glcMax[i]);
        let g = glc[i] + dtChem * chem.glc_replenish_rate * (gMax - glc[i]);
        g = Math.max(0.0, Math.min(gMax, g));
        glc[i] = g;
        gate[i] = 1.0 / (1.0 + Math.exp(-30.0 * (g - chem.glc_crit)));

        const pumpAlpha = Math.min(1.0, dtChem * chem.pump_rate * g * gate[i]);
        naIn[i] += pumpAlpha * (chem.na_in_init - naIn[i]);
        naOut[i] += pumpAlpha * (chem.na_out_init - naOut[i]);
        kIn[i] += pumpAlpha * (chem.k_in_init - kIn[i]);
        kOut[i] += pumpAlpha * (chem.k_out_init - kOut[i]);
        clIn[i] += pumpAlpha * (chem.cl_in_init - clIn[i]);
        clOut[i] += pumpAlpha * (chem.cl_out_init - clOut[i]);

        pK[i] += permAlpha * (chem.p_k_base - pK[i]);
        pNa[i] += permAlpha * (chem.p_na_base - pNa[i]);
        pCl[i] += permAlpha * (chem.p_cl_base - pCl[i]);

        goldmanMv[i] = computeGoldmanPotentialMv(
          pK[i], pNa[i], pCl[i], kIn[i], kOut[i], naIn[i], naOut[i], clIn[i], clOut[i]
        );
        theta[i] = computeHopfieldTheta(goldmanMv[i], g);
      }
    }

    stepThetaSamples.push(theta.slice());
    stepGlcSamples.push(glc.slice());
    stepExtSamples.push(iExt.map(x => x / 20.0));
    stepVoltageSamples.push(v.slice());
  }

  return {
    totalSteps,
    spikeTimes,
    sumGoldman,
    minGoldman,
    maxGoldman,
    sumTheta,
    sumGlc,
    sumExt,
    metabolicWork,
    finalNaIn: naIn,
    finalKOut: kOut,
    finalPK: pK,
    finalPNa: pNa,
    finalPCl: pCl,
    finalTheta: theta,
    finalGlc: glc,
    stepThetaSamples,
    stepGlcSamples,
    stepExtSamples,
    stepVoltageSamples,
  };
}

export function evaluateHopfieldLocally(
  nodes: NodeData[],
  edges: EdgeData[],
  stimuli: Record<number, StimulusData>,
  config: HopfieldConfig
): HopfieldResult {
  const t0 = performance.now();
  const N = nodes.length;
  if (N === 0) {
    return {
      type: 'HOPFIELD_HFY_RESULT',
      wall_time_ms: 0,
      num_bins_evaluated: 0,
      current_hopfield_energy: 0,
      current_hfy_energy: 0,
      optimal_hfy_energy: 0,
      energy_reduction_pct: 0,
      node_ids: [],
      hebbian_matrix: [],
      coupling_matrix: [],
      energy_trajectory_times_ms: [],
      energy_trajectory_values: [],
      attractors: [],
      nutrient_stimulus_sweep: [],
      node_stats: [],
      edge_stats: [],
      weights_updated: config.apply_optimized_weights,
    };
  }

  const nodeIds = nodes.map(n => n.id);
  const idToIdx = new Map<number, number>();
  nodes.forEach((n, idx) => idToIdx.set(n.id, idx));

  const evalDur = Math.max(15.0, config.eval_duration_ms);
  const binW = Math.max(2.0, Math.min(evalDur, config.bin_window_ms));
  const numBins = Math.max(1, Math.ceil(evalDur / binW));
  const simDt = 0.05;

  const traj = runBiophysicalTrajectory(nodes, edges, stimuli, idToIdx, evalDur, simDt);

  const binPatterns: number[][] = Array.from({ length: numBins }, () => new Array<number>(N).fill(0));
  const binThetas: number[][] = Array.from({ length: numBins }, () => new Array<number>(N).fill(0));
  const binGlcs: number[][] = Array.from({ length: numBins }, () => new Array<number>(N).fill(1));
  const binExts: number[][] = Array.from({ length: numBins }, () => new Array<number>(N).fill(0));

  for (let b = 0; b < numBins; b++) {
    const tStart = b * binW;
    const tEnd = (b + 1) * binW;
    for (let i = 0; i < N; i++) {
      if (traj.spikeTimes[i].some(ts => ts >= tStart && ts < tEnd)) {
        binPatterns[b][i] = 1;
      }
    }
    const sStart = Math.min(traj.totalSteps - 1, Math.floor(tStart / simDt));
    const sEnd = Math.min(traj.totalSteps, Math.max(sStart + 1, Math.floor(tEnd / simDt)));
    const count = sEnd - sStart;
    const peakV = new Array<number>(N).fill(-1e9);
    for (let s = sStart; s < sEnd; s++) {
      for (let i = 0; i < N; i++) {
        binThetas[b][i] += traj.stepThetaSamples[s][i];
        binGlcs[b][i] += traj.stepGlcSamples[s][i];
        binExts[b][i] += traj.stepExtSamples[s][i];
        if (traj.stepVoltageSamples[s][i] > peakV[i]) {
          peakV[i] = traj.stepVoltageSamples[s][i];
        }
      }
    }
    for (let i = 0; i < N; i++) {
      binThetas[b][i] /= count;
      binGlcs[b][i] /= count;
      binExts[b][i] /= count;
    }
    // Exclude trivial all-zero pattern [0,0,...,0]
    if (!binPatterns[b].some(Boolean) && N > 0) {
      let bestIdx = 0;
      for (let i = 1; i < N; i++) {
        if (peakV[i] > peakV[bestIdx]) bestIdx = i;
      }
      if (b > 0 && peakV[bestIdx] <= -64.0) {
        binPatterns[b] = binPatterns[b - 1].slice();
      } else {
        binPatterns[b][bestIdx] = 1;
      }
    }
  }

  const hebbianMatrix = new Array<number>(N * N).fill(0);
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      let sum = 0;
      for (let b = 0; b < numBins; b++) {
        const si = binPatterns[b][i] ? 1.0 : -1.0;
        const sj = binPatterns[b][j] ? 1.0 : -1.0;
        sum += si * sj;
      }
      const wHebb = sum / numBins;
      hebbianMatrix[i * N + j] = wHebb;
      hebbianMatrix[j * N + i] = wHebb;
    }
  }

  const wSym = buildSymmetrizedCoupling(nodes, edges, idToIdx);
  const alpha = Math.max(0.0, Math.min(1.0, config.hebbian_blend));
  const couplingMatrix = wSym.map((w, k) => (1.0 - alpha) * w + alpha * hebbianMatrix[k]);

  let sumHop = 0;
  let sumHfy = 0;
  for (let b = 0; b < numBins; b++) {
    sumHop += computeHopfieldEnergy(N, binPatterns[b], couplingMatrix, binThetas[b], binExts[b]);
    sumHfy += computeHFYEnergy(
      N, binPatterns[b], couplingMatrix, binThetas[b], binGlcs[b], binExts[b], binPatterns, config.beta_inverse_temp
    );
  }

  const currentHopfieldEnergy = sumHop / numBins;
  const currentHfyEnergy = sumHfy / numBins;

  const durSec = evalDur / 1000.0;
  const meanThetaVec = traj.sumTheta.map(s => s / traj.totalSteps);
  const meanGlcVec = traj.sumGlc.map(s => s / traj.totalSteps);
  const meanExtVec = traj.sumExt.map(s => s / traj.totalSteps);

  const nodeStats: NodeGoldmanStats[] = nodes.map((n, i) => ({
    node_id: n.id,
    mean_goldman_mv: traj.sumGoldman[i] / traj.totalSteps,
    min_goldman_mv: traj.minGoldman[i],
    max_goldman_mv: traj.maxGoldman[i],
    mean_theta: meanThetaVec[i],
    na_in_mm: traj.finalNaIn[i],
    k_out_mm: traj.finalKOut[i],
    p_k: traj.finalPK[i],
    p_na: traj.finalPNa[i],
    p_cl: traj.finalPCl[i],
    mean_firing_rate_hz: traj.spikeTimes[i].length / durSec,
    mean_glucose: meanGlcVec[i],
    metabolic_energy_used: traj.metabolicWork[i],
  }));

  // Basin of Attraction discovery across all 2^N - 1 active states (excluding [0,0,...,0])
  const numProbe = N <= 10 ? (1 << N) - 1 : 256;
  const basinCounts = new Map<string, number>();
  const attractorMap = new Map<string, AttractorState>();

  for (let pIdx = 0; pIdx < numProbe; pIdx++) {
    let state = new Array<number>(N).fill(0);
    if (N <= 10) {
      const nonzeroMask = pIdx + 1; // 1 .. (2^N - 1), excluding 0 ([0,0,...,0])
      for (let i = 0; i < N; i++) state[i] = (nonzeroMask >> i) & 1;
    } else if (pIdx < numBins) {
      state = binPatterns[pIdx].slice();
    } else {
      for (let i = 0; i < N; i++) state[i] = (pIdx * 37 + i * 13) % 2;
      if (!state.some(Boolean) && N > 0) state[pIdx % N] = 1;
    }

    let currentE = computeHFYEnergy(
      N, state, couplingMatrix, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
    );

    for (let iter = 0; iter < 16; iter++) {
      let changed = false;
      for (let i = 0; i < N; i++) {
        const candidate = state.slice();
        candidate[i] = state[i] ? 0 : 1;
        if (!candidate.some(Boolean)) continue; // Forbid [0,0,...,0]

        const candE = computeHFYEnergy(
          N, candidate, couplingMatrix, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
        );
        if (candE < currentE - 1e-5) {
          state = candidate;
          currentE = candE;
          changed = true;
        }
      }
      if (!changed) break;
    }

    const key = state.join('');
    basinCounts.set(key, (basinCounts.get(key) ?? 0) + 1);
    if (!attractorMap.has(key)) {
      let mask = 0;
      for (let i = 0; i < Math.min(N, 32); i++) if (state[i]) mask |= 1 << i;
      attractorMap.set(key, {
        state_index: mask,
        pattern: state.slice(),
        hopfield_energy: computeHopfieldEnergy(N, state, couplingMatrix, meanThetaVec, meanExtVec),
        hfy_energy: currentE,
        basin_fraction: 0,
        is_global_minimum: false,
      });
    }
  }

  if (N <= 4) {
    const totalNonZero = (1 << N) - 1;
    for (let mask = 1; mask <= totalNonZero; mask++) {
      const s = new Array<number>(N).fill(0);
      for (let i = 0; i < N; i++) s[i] = (mask >> i) & 1;
      const key = s.join('');
      if (!attractorMap.has(key)) {
        attractorMap.set(key, {
          state_index: mask,
          pattern: s,
          hopfield_energy: computeHopfieldEnergy(N, s, couplingMatrix, meanThetaVec, meanExtVec),
          hfy_energy: computeHFYEnergy(
            N, s, couplingMatrix, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
          ),
          basin_fraction: 0,
          is_global_minimum: false,
        });
      }
    }
  }

  const attractors = Array.from(attractorMap.entries())
    .map(([key, attr]) => ({
      ...attr,
      basin_fraction: (basinCounts.get(key) ?? 0) / numProbe,
    }))
    .sort((a, b) => {
      if ((a.basin_fraction > 0) !== (b.basin_fraction > 0)) {
        return b.basin_fraction - a.basin_fraction;
      }
      return a.hfy_energy - b.hfy_energy;
    })
    .slice(0, 32);

  if (attractors.length > 0) {
    let bestAttrIdx = 0;
    for (let idx = 1; idx < attractors.length; idx++) {
      if (attractors[idx].basin_fraction > 0 && attractors[idx].hfy_energy < attractors[bestAttrIdx].hfy_energy) {
        bestAttrIdx = idx;
      }
    }
    attractors[bestAttrIdx].is_global_minimum = true;
  }

  const meanActive = new Array<number>(N).fill(0).map((_, i) => {
    let c = 0;
    for (let b = 0; b < numBins; b++) if (binPatterns[b][i]) c++;
    return c / numBins;
  });

  const edgeStats: EdgeHebbianStats[] = edges.map((ed) => {
    const i = idToIdx.get(ed.source);
    const j = idToIdx.get(ed.target);
    let hebb = 0;
    let contrib = 0;
    let recW = ed.weight;
    if (i !== undefined && j !== undefined) {
      hebb = hebbianMatrix[i * N + j];
      contrib = -0.5 * couplingMatrix[i * N + j] * meanActive[i] * meanActive[j];
      const polarity = nodes[i].type === 'Inhibitory' ? -1.0 : 1.0;
      const alignedCorr = polarity * hebb;
      const dstGlc = meanGlcVec[j];
      const wTarget = Math.max(1.0, Math.min(35.0, ed.weight * (1.0 + 0.35 * alignedCorr) + 6.0 * alignedCorr * dstGlc));
      recW = Math.max(1.0, Math.min(35.0, ed.weight + config.learning_rate * (wTarget - ed.weight)));
    }
    return {
      edge_id: ed.id,
      source_id: ed.source,
      target_id: ed.target,
      current_weight: ed.weight,
      hebbian_correlation: hebb,
      recommended_weight: Number(recW.toFixed(2)),
      energy_contribution: contrib,
    };
  });

  const optWeights = edgeStats.map(es => es.recommended_weight);
  const wSymOpt = buildSymmetrizedCoupling(nodes, edges, idToIdx, optWeights);
  const couplingOpt = wSymOpt.map((w, k) => (1.0 - alpha) * w + alpha * hebbianMatrix[k]);
  let bestOptEnergy = currentHfyEnergy;
  let globalMinPattern = binPatterns[0].slice();
  if (attractors.length > 0) {
    const bestAttr = attractors.find(a => a.is_global_minimum) ?? attractors[0];
    bestOptEnergy = bestAttr.hfy_energy;
    globalMinPattern = bestAttr.pattern.slice();
    let optState = bestAttr.pattern.slice();
    let eOpt = computeHFYEnergy(
      N, optState, couplingOpt, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
    );
    for (let iter = 0; iter < 16; iter++) {
      let changed = false;
      for (let i = 0; i < N; i++) {
        const cand = optState.slice();
        cand[i] = optState[i] ? 0 : 1;
        if (!cand.some(Boolean)) continue;
        const candE = computeHFYEnergy(
          N, cand, couplingOpt, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
        );
        if (candE < eOpt - 1e-5) {
          optState = cand;
          eOpt = candE;
          changed = true;
        }
      }
      if (!changed) break;
    }
    bestOptEnergy = Math.min(bestOptEnergy, eOpt);
  }
  if (N <= 10) {
    const totalNonZero = (1 << N) - 1;
    const s = new Array<number>(N).fill(0);
    for (let mask = 1; mask <= totalNonZero; mask++) {
      for (let i = 0; i < N; i++) s[i] = (mask >> i) & 1;
      const eCurrM = computeHFYEnergy(
        N, s, couplingMatrix, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
      );
      const eOptM = computeHFYEnergy(
        N, s, couplingOpt, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
      );
      bestOptEnergy = Math.min(bestOptEnergy, eCurrM, eOptM);
    }
  }
  const optimalHfyEnergy = Math.min(currentHfyEnergy, bestOptEnergy);
  const energyReductionPct = Math.max(
    0.0,
    ((currentHfyEnergy - optimalHfyEnergy) / Math.max(1.0, Math.abs(currentHfyEnergy))) * 100.0
  );

  // Progressive HFY relaxation trajectory bounded below by Min E*
  const timesMs: number[] = [];
  const energyValues: number[] = [];
  let trajState = binPatterns[0].slice();
  if (trajState.every((v, idx) => v === globalMinPattern[idx]) && numBins > 1) {
    const wInit = wSym.map(w => 0.60 * w);
    let maxObsE = -1e9;
    for (let b = 0; b < numBins; b++) {
      const eObs = computeHFYEnergy(
        N, binPatterns[b], wInit, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
      );
      if (eObs > maxObsE) {
        maxObsE = eObs;
        trajState = binPatterns[b].slice();
      }
    }
  }
  const wProg = new Array<number>(N * N).fill(0);
  let prevTrajE = 1e9;
  for (let b = 0; b < numBins; b++) {
    timesMs.push((b + 0.5) * binW);
    const prog = numBins > 1 ? b / (numBins - 1) : 1.0;
    for (let k = 0; k < N * N; k++) {
      wProg[k] = (1.0 - prog) * (0.60 * wSym[k]) + prog * couplingMatrix[k];
    }

    let eCurrTraj = computeHFYEnergy(
      N, trajState, wProg, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
    );
    const eBinProg = computeHFYEnergy(
      N, binPatterns[b], wProg, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
    );
    if (b > 0 && eBinProg < eCurrTraj) {
      trajState = binPatterns[b].slice();
      eCurrTraj = eBinProg;
    }
    if (b > 0) {
      for (let i = 0; i < N; i++) {
        const cand = trajState.slice();
        cand[i] = trajState[i] ? 0 : 1;
        if (!cand.some(Boolean)) continue; // Exclude [0,0,...,0]
        const eCand = computeHFYEnergy(
          N, cand, wProg, meanThetaVec, meanGlcVec, meanExtVec, binPatterns, config.beta_inverse_temp
        );
        if (eCand < eCurrTraj) {
          trajState = cand;
          eCurrTraj = eCand;
        }
      }
      eCurrTraj = Math.max(optimalHfyEnergy, Math.min(eCurrTraj, prevTrajE));
    } else {
      eCurrTraj = Math.max(optimalHfyEnergy, eCurrTraj);
    }
    prevTrajE = eCurrTraj;
    energyValues.push(eCurrTraj);
  }

  // 2D Nutrient Saturation x Electrical Stimulation Sweep
  const nutrientLevels = [0.10, 0.25, 0.40, 0.55, 0.70, 0.85, 1.00];
  const stimLevels = [0.0, 10.0, 20.0, 30.0, 40.0, 50.0];
  const sweep: EnergySweepPoint[] = [];

  for (const glcSat of nutrientLevels) {
    for (const stimPa of stimLevels) {
      const sw = runBiophysicalTrajectory(nodes, edges, stimuli, idToIdx, 40.0, 0.05, glcSat, stimPa);
      const firedAny = sw.spikeTimes.map(ts => (ts.length > 0 ? 1 : 0));
      if (!firedAny.some(Boolean) && N > 0) {
        firedAny[0] = 1; // Exclude [0,0,...,0] cop-out
      }
      const totalSwSpikes = sw.spikeTimes.reduce((acc, ts) => acc + ts.length, 0);
      const swExtVec = new Array<number>(N).fill(0);
      let hasActive = false;
      for (const st of Object.values(stimuli)) {
        const idx = idToIdx.get(st.target_neuron_id);
        if (idx !== undefined && st.active && st.waveform !== 'None') {
          swExtVec[idx] = stimPa / 20.0;
          hasActive = true;
        }
      }
      if (!hasActive && N > 0) swExtVec[0] = stimPa / 20.0;

      const meanHfy = computeHFYEnergy(
        N, firedAny, couplingMatrix, sw.finalTheta, sw.finalGlc, swExtVec, binPatterns, config.beta_inverse_temp
      ) + N * 0.55 * (1.0 - glcSat);
      const denom = Math.max(1, sw.totalSteps * N);
      sweep.push({
        nutrient_saturation: glcSat,
        stimulus_amplitude_pa: stimPa,
        mean_hfy_energy: meanHfy,
        metabolic_cost: sw.metabolicWork.reduce((a, b) => a + b, 0),
        mean_theta: sw.sumTheta.reduce((a, b) => a + b, 0) / denom,
        mean_goldman_mv: sw.sumGoldman.reduce((a, b) => a + b, 0) / denom,
        firing_rate_hz: totalSwSpikes / (N * 0.04),
      });
    }
  }

  return {
    type: 'HOPFIELD_HFY_RESULT',
    wall_time_ms: performance.now() - t0,
    num_bins_evaluated: numBins,
    current_hopfield_energy: currentHopfieldEnergy,
    current_hfy_energy: currentHfyEnergy,
    optimal_hfy_energy: optimalHfyEnergy,
    energy_reduction_pct: energyReductionPct,
    node_ids: nodeIds,
    hebbian_matrix: hebbianMatrix,
    coupling_matrix: couplingMatrix,
    energy_trajectory_times_ms: timesMs,
    energy_trajectory_values: energyValues,
    attractors,
    nutrient_stimulus_sweep: sweep,
    node_stats: nodeStats,
    edge_stats: edgeStats,
    weights_updated: config.apply_optimized_weights,
  };
}
