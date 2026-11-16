# Neuro Circuit Studio

An industrial-grade, greenfield simulation suite and interactive 3D workbench for designing, wiring, stimulating, and evaluating biological spiking neural circuits with **local neurochemical and metabolic micro-domain dynamics**.

---

## 1. System Architecture

```text
neuro-circuit-studio/
├── backend/                  # Pure C++20 Simulation Core & Daemon
│   ├── CMakeLists.txt        # Modern CMake (AVX2/AVX-512, OpenMP, FetchContent)
│   ├── include/neuro/        # Clean modular headers (SoA design, strong types)
│   │   ├── types.hpp         # AlignedAllocators, strong IDs, Vec3f, enums
│   │   ├── neurons.hpp       # SoA Izhikevich solver & local chemical micro-domain
│   │   ├── synapses.hpp      # Forward-star CSR table & delay ring buffers
│   │   ├── stimulus.hpp      # Waveform generator (DC, Pulse, Poisson, Sine)
│   │   ├── evaluator.hpp     # Output rate/count decoder & digital logic state
│   │   ├── hopfield_hfy.hpp  # Hopfield / HFY energy, attractors & Hebbian optimizer
│   │   ├── engine.hpp        # Dual-timescale simulation coordinator
│   │   ├── session.hpp       # Thread-safe mutation queue & circuit topology
│   │   ├── schema.hpp        # JSON Circuit Serializer (.circuit.json)
│   │   └── ws_server.hpp     # Embedded IXWebSocket daemon (60 FPS telemetry)
│   ├── src/                  # Implementation files
│   └── tests/                # Comprehensive unit & integration tests
│
└── frontend/                 # Interactive 3D Web Studio (React + Three.js + TS)
    ├── package.json          # Vite + React + Three.js + R3F + Tailwind + Zustand
    ├── src/
    │   ├── App.tsx           # Studio root layout
    │   ├── types/            # TypeScript interfaces
    │   ├── services/         # WebSocket client connecting to ws://127.0.0.1:8080
    │   ├── store/            # Zustand state store
    │   ├── utils/            # Biophysical & HFY fallback solver
    │   └── components/
    │       ├── Viewport3D.tsx    # 3D Canvas (pick, place, wire, HFY/Goldman overlay)
    │       ├── ControlBar.tsx    # Play/Pause, Step, Speed, Import/Export
    │       ├── InspectorPanel.tsx# Parameter sliders (Izhikevich, Goldman ions, weights)
    │       ├── HopfieldPanel.tsx # HFY energy landscape, Nutrient×Stim & Hebbian optimizer
    │       ├── StimulusPanel.tsx # Input waveform generator panel
    │       ├── OutputPanel.tsx   # Output decoding & truth table verification
    │       └── Oscilloscope.tsx  # Live rolling v(t) & dynamic Goldman E_rest(t) chart
```

---

## 2. Core Features & Biophysical Formulation

### A. Fast Electrical Dynamics (Izhikevich Model)
For each neuron $i$:
$$\frac{dv_i}{dt} = 0.04 v_i^2 + 5 v_i + 140 - u_i + (I_i^{\text{syn}} + I_i^{\text{ext}} + I_i^{\text{base}}) \cdot \text{Gate}_i^{\text{metabolic}}$$
$$\frac{du_i}{dt} = a_i (b_i v_i - u_i)$$
$$\text{If } v_i \ge 30\text{ mV} \implies v_i \leftarrow c_i, \quad u_i \leftarrow u_i + d_i, \quad \text{Emit Spike}$$

- **Unconstrained Axon Routing**: Axons can freely cross other axons or neurons with arbitrary continuous conduction delays $\tau_{\text{delay}}$. Arriving spikes are queued in a constant-time circular ring buffer without heap allocations.

### B. Local Chemical Micro-Domain Dynamics (Per Neuron)
Chemicals operate locally per neuron to understand activation kinetics and scalability without cross-neuron spatial runoff:
1. **Local Transmitter Clearance & Release**:
   $$\frac{dC_i^{\text{trans}}}{dt} = -\frac{C_i^{\text{trans}}}{\tau_{\text{clearance}}} + Q_{\text{release}} \cdot \sum_k \delta(t - t_i^k)$$
2. **Receptor Saturation Gain (Hill Equation)**:
   $$\text{Gain}_i^{\text{receptor}} = 1.0 + \frac{(C_i^{\text{trans}})^n}{K_d^n + (C_i^{\text{trans}})^n}$$
3. **Local Glucose Depletion & Recovery**:
   $$\frac{dC_i^{\text{glc}}}{dt} = k_{\text{replenish}} \cdot (1.0 - C_i^{\text{glc}}) - \kappa_{\text{cost}} \cdot \sum_k \delta(t - t_i^k)$$
4. **Metabolic Exhaustion Gating**:
   $$\text{Gate}_i^{\text{metabolic}} = \frac{1}{1 + \exp\left(-30 \cdot (C_i^{\text{glc}} - C_i^{\text{crit}})\right)}$$
   *(If a neuron fires too rapidly without sufficient replenishment, it starves of ATP and enters depolarization block).*

### C. Goldman-Hodgkin-Katz (GHK) Dynamic Ion & Permeability Thresholds
Each neuron tracks intracellular/extracellular concentrations of $\text{K}^+$, $\text{Na}^+$, and $\text{Cl}^-$ along with membrane permeabilities ($P_K, P_{Na}, P_{Cl}$):
- Action potential firing triggers $\text{Na}^+$ influx, $\text{K}^+$ efflux, and transient post-spike permeability shifts ($P_K \uparrow, P_{Cl} \downarrow, P_{Na} \downarrow$).
- Electrical drive opens voltage-gated $\text{Na}^+$ channels, while a glucose/ATP-dependent $\text{Na}^+/\text{K}^+$-ATPase pump restores ionic gradients.
- Live resting/threshold potential $E_{\text{rest},i}$ and dynamic Hopfield threshold $\theta_i$ are evaluated continuously via:
  $$E_{\text{rest}, i} = 27\text{ mV} \cdot \ln\left(\frac{P_{K,i}[K^+]_{\text{out},i} + P_{Na,i}[Na^+]_{\text{out},i} + P_{Cl,i}[Cl^-]_{\text{in},i}}{P_{K,i}[K^+]_{\text{in},i} + P_{Na,i}[Na^+]_{\text{in},i} + P_{Cl,i}[Cl^-]_{\text{out},i}}\right)$$
  $$\theta_i = \frac{V_{\text{crit}} - E_{\text{rest}, i}}{15\text{ mV}} \cdot \left(1 + 0.5(1 - C_i^{\text{glc}})\right)$$

### D. Hopfield / Hopfield-Fenchel-Young (HFY) Energy Minimization
Across binned firing patterns $\sigma^{(p)} \in \{0, 1\}^N$, the HFY analyzer computes pairwise Hebbian correlations $w_{ij}^{\text{Hebb}} = \frac{1}{P}\sum_{p=1}^P (2\sigma_i^{(p)}-1)(2\sigma_j^{(p)}-1)$, evaluates the Hopfield & Fenchel-Young energy landscape:
$$E_{\text{Hopfield}}(\sigma) = -\frac{1}{2}\sum_{i \neq j} W_{ij}^{\text{eff}}\sigma_i\sigma_j + \sum_i \theta_i \sigma_i - \sum_i h_i \sigma_i$$
maps $2^N$ attractor basins, sweeps Nutrient Saturation ($C_{\text{glc}}$) vs. Electrical Stimulation ($I_{\text{ext}}$), and optimizes synaptic weights toward energy-minimal circuits.

---

## 3. Quickstart & Running the Suite

### Prerequisites
- C++20 compatible compiler (`g++ >= 11`, `clang++ >= 14`, or MSVC 2022)
- `CMake >= 3.24`
- `Node.js >= 18` and `npm`

### Step 1: Build & Run the C++ Simulation Daemon
```bash
cd backend
cmake -B build -S .
cmake --build build -j$(nproc)

# Run test suite
./build/test_core

# Start the simulation daemon on port 8080
./build/neuro_daemon --port 8080
```

### Step 2: Start the Interactive Web Studio
In a separate terminal:
```bash
cd frontend
npm install
npm run dev
```
Open **`http://localhost:3000`** in your browser.

---

## 4. Interactive Studio Controls

| Tool | Action | Description |
| :--- | :--- | :--- |
| **Select** | Click node / axon | Inspect and adjust Izhikevich, chemical, or synaptic parameters |
| **+ Excitatory** | Click 3D Grid | Spawn a blue glutamatergic neuron |
| **+ Inhibitory** | Click 3D Grid | Spawn a red GABAergic neuron |
| **+ Pacemaker** | Click 3D Grid | Spawn a purple tonic oscillator neuron |
| **Wire Axon** | Click Src $\to$ Click Dst | Draw an axon connection with custom weight and travel delay |
| **Stimulus Panel** | Select Input Node | Inject DC current, Pulse Trains, Poisson spikes, or Sine waves |
| **Output Panel** | Select Output Node | Decode spike trains (Count / Rate / Latency) into Digital Logic `1` or `0` |
| **Oscilloscope** | Real-time Canvas | Live scrolling waveform $v(t)$ for selected neurons |
| **Export / Import** | Header buttons | Save and load `.circuit.json` schematic files |

---

## 5. Circuit File Format (`.circuit.json`)

```json
{
  "version": "1.0.0",
  "name": "Oscillator Circuit",
  "nodes": [
    {
      "id": 1,
      "type": "Excitatory",
      "position": [-30.0, 0.0, 0.0],
      "izhikevich": { "a": 0.02, "b": 0.2, "c": -65.0, "d": 8.0, "v_init": -65.0, "u_init": -13.0 },
      "chemical": { "tau_clearance_ms": 3.0, "q_release": 1.0, "kd_saturation": 2.0, "glc_replenish_rate": 0.05, "glc_cost_per_spike": 0.06 }
    }
  ],
  "edges": [
    {
      "id": 1,
      "source": 1,
      "target": 2,
      "weight": 4.0,
      "delay_ms": 2.0
    }
  ]
}
```
