import {
  NodeData,
  EdgeData,
  StimulusData,
  OutputRuleData,
  TelemetryFrame,
  HopfieldConfig,
  HopfieldResult
} from '../types/circuit';

type TelemetryCallback = (frame: TelemetryFrame) => void;
type StatusCallback = (connected: boolean) => void;
type ExportCallback = (jsonStr: string) => void;
type HopfieldCallback = (result: HopfieldResult) => void;

class SimClient {
  private ws: WebSocket | null = null;
  private urls: string[];
  private urlIndex: number = 0;
  private url: string;
  private telemetryCallbacks: Set<TelemetryCallback> = new Set();
  private statusCallbacks: Set<StatusCallback> = new Set();
  private exportCallbacks: Set<ExportCallback> = new Set();
  private hopfieldCallbacks: Set<HopfieldCallback> = new Set();
  private reconnectTimer: number | null = null;

  constructor() {
    this.urls = this.getDefaultUrls();
    this.url = this.urls[0];
    this.connect();
  }

  private getDefaultUrls(): string[] {
    if (typeof window === 'undefined') {
      return ['ws://127.0.0.1:8080'];
    }
    const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const hostname = window.location.hostname || '127.0.0.1';
    return [
      `${wsProto}//${host}/ws`,
      `${wsProto}//${hostname}:8080`,
    ];
  }

  public getUrl(): string {
    return this.url;
  }

  public connect(url?: string) {
    if (url) {
      this.url = url;
    } else {
      this.url = this.urls[this.urlIndex % this.urls.length];
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      this.ws = new WebSocket(this.url);

      this.ws.onopen = () => {
        console.log('[SimClient] Connected to C++ simulation daemon at', this.url);
        this.notifyStatus(true);
      };

      this.ws.onclose = () => {
        this.notifyStatus(false);
        this.urlIndex = (this.urlIndex + 1) % this.urls.length;
        this.scheduleReconnect();
      };

      this.ws.onerror = (err) => {
        console.warn('[SimClient] WebSocket error:', err);
        this.ws?.close();
      };

      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'TELEMETRY') {
            for (const cb of this.telemetryCallbacks) {
              cb(data as TelemetryFrame);
            }
          } else if (data.type === 'CIRCUIT_EXPORTED') {
            for (const cb of this.exportCallbacks) {
              cb(data.circuit_json);
            }
          } else if (data.type === 'HOPFIELD_HFY_RESULT') {
            for (const cb of this.hopfieldCallbacks) {
              cb(data as HopfieldResult);
            }
          }
        } catch (e) {
          console.error('[SimClient] Failed to parse message:', e);
        }
      };
    } catch (e) {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 2000);
  }

  public onTelemetry(cb: TelemetryCallback): () => void {
    this.telemetryCallbacks.add(cb);
    return () => this.telemetryCallbacks.delete(cb);
  }

  public onStatus(cb: StatusCallback): () => void {
    this.statusCallbacks.add(cb);
    cb(this.isConnected());
    return () => this.statusCallbacks.delete(cb);
  }

  public onExport(cb: ExportCallback): () => void {
    this.exportCallbacks.add(cb);
    return () => this.exportCallbacks.delete(cb);
  }

  public onHopfield(cb: HopfieldCallback): () => void {
    this.hopfieldCallbacks.add(cb);
    return () => this.hopfieldCallbacks.delete(cb);
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private send(msg: any) {
    if (this.isConnected()) {
      this.ws?.send(JSON.stringify(msg));
    }
  }

  private notifyStatus(connected: boolean) {
    for (const cb of this.statusCallbacks) {
      cb(connected);
    }
  }

  // Commands
  public placeNeuron(node: NodeData) {
    this.send({ type: 'PLACE_NEURON', node });
  }

  public removeNeuron(id: number) {
    this.send({ type: 'REMOVE_NEURON', id });
  }

  public updateNeuron(id: number, neuronType: string, izhikevich: any, chemical: any) {
    this.send({ type: 'UPDATE_NEURON', id, neuron_type: neuronType, izhikevich, chemical });
  }

  public connectEdge(edge: EdgeData) {
    this.send({ type: 'CONNECT_EDGE', edge });
  }

  public disconnectEdge(id: number) {
    this.send({ type: 'DISCONNECT_EDGE', id });
  }

  public updateEdge(id: number, weight: number, delay_ms: number, diameter_um?: number) {
    this.send({ type: 'UPDATE_EDGE', id, weight, delay_ms, diameter_um });
  }

  public setTimestep(dt_ms: number) {
    this.send({ type: 'SET_TIMESTEP', dt_ms });
  }

  public setStimulus(stim: StimulusData) {
    this.send({ type: 'SET_STIMULUS', ...stim });
  }

  public setOutputRule(rule: OutputRuleData) {
    this.send({ type: 'SET_OUTPUT_RULE', ...rule });
  }

  public simControl(action: 'PLAY' | 'PAUSE' | 'STEP' | 'RESET' | 'CLEAR_ALL', speed: number = 1.0, step_count: number = 1) {
    this.send({ type: 'SIM_CONTROL', action, speed, step_count });
  }

  public runHopfieldHFY(config: HopfieldConfig) {
    this.send({ type: 'RUN_HOPFIELD_HFY', ...config });
  }

  public exportCircuit() {
    this.send({ type: 'EXPORT_CIRCUIT' });
  }

  public importCircuit(circuitJson: string) {
    this.send({ type: 'IMPORT_CIRCUIT', circuit_json: circuitJson });
  }
}

export const simClient = new SimClient();
