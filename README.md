# Neuro Circuit Studio

Biophysical connectome simulator for a capstone class.

## 1. Quickstart & Running the Suite

### Prerequisites
- C++20 compatible compiler (`g++ >= 11`, `clang++ >= 14`, or MSVC 2022)
- `CMake >= 3.24`
- `Node.js >= 18` and `npm`

### Step 1: Running the Simulation Daemon
```bash
cd backend
cmake -B build -S .
cmake --build build -j$(nproc)

# Run test suite
./build/test_core

# Start the simulation daemon on port 8080
./build/neuro_daemon --port 8080
```

### Step 2: Starting Web Playground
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
