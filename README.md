# Neuro Circuit Studio

Biophysical connectome simulator.

--

## 1. Quickstart & Running the Suite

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

## 2. Interactive Studio Controls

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

## 3. Circuit File Format (`.circuit.json`)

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
