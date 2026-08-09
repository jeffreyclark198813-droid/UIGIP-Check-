import { useState, useEffect, useRef } from 'react';
import { Play, Square, Activity, Database, Zap, Clock, MapPin, Tag, Network, Layers, Fingerprint, Map as MapIcon } from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';

// Fix Leaflet marker icon issue
const DefaultIcon = L.icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});
L.Marker.prototype.options.icon = DefaultIcon;

type Geo = { lat: number; lon: number };

type EntityState = {
  id: string;
  attributes: Record<string, any>;
  last_seen: string;
  confidence: number;
  status: string;
  geo?: Geo;
  trajectory: { timestamp: string; geo?: Geo; source: string }[];
  embedding?: number[];
  match_type?: string;
};

// --- NEW FRAMEWORK TYPES & SPEC ---
type EvidenceRecord = {
  evidenceId: string;
  observationTimestamp: string;
  sourceTimestamp: string;
  evidenceType: "DNS" | "SENSOR" | "IDENTITY" | "NETWORK" | "UNKNOWN";
  rawValue: string;
  normalizedValue: Record<string, any>;
  sourceReference: {
    tool: string;
    query: string;
    rawOutputHash: string;
  };
  verificationMethod: string;
  confidenceScore: number;
  reproducible: boolean;
  chainOfCustody: string[];
};

const SCIENTIFIC_INVESTIGATION_SPEC = {
  "@context": "https://schema.org",
  "@type": "ScientificInvestigationSpecification",
  investigationFramework: {
    title: "Deterministic Metadata, Infrastructure, and Relationship Analysis Framework",
    version: "2026.07.01-RevA",
    methodology: "Evidence-Centric Atomic Reporting",
  },
  validationRequirements: {
    sourceVerification: true,
  }
};

// --- NEW FRAMEWORK UTILS ---
function hashObject(obj: any) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj)))).slice(0, 32);
}

function detectEvidenceType(input: any) {
  if (input?.domain) return "DNS";
  if (input?.sensor_id) return "SENSOR";
  if (input?.ipAddress) return "NETWORK";
  if (input?.email) return "IDENTITY";
  return "UNKNOWN";
}

function enforceFramework(input: any) {
  const spec = SCIENTIFIC_INVESTIGATION_SPEC;
  if (!input) return null;
  const confidence = typeof input.confidence === "number" ? input.confidence : 0.5;
  return {
    ...input,
    confidenceScore: confidence,
    _framework: {
      version: spec.investigationFramework.version,
      methodology: spec.investigationFramework.methodology
    }
  };
}

function normalizeToEvidence(input: any): EvidenceRecord {
  const timestamp = new Date().toISOString();
  const enforced = enforceFramework(input);
  return {
    evidenceId: crypto.randomUUID(),
    observationTimestamp: timestamp,
    sourceTimestamp: input.timestamp || timestamp,
    evidenceType: detectEvidenceType(input),
    rawValue: JSON.stringify(input),
    normalizedValue: { ...enforced },
    sourceReference: {
      tool: "frontend-ingest",
      query: input.sensor_id || input.domain || "synthetic",
      rawOutputHash: hashObject(input)
    },
    verificationMethod: "framework-validated",
    confidenceScore: enforced?.confidenceScore ?? 0.5,
    reproducible: true,
    chainOfCustody: ["ingested", "schema-applied", "framework-enforced", "normalized"]
  };
}

type StreamEvent = {
  id: string;
  timestamp: string;
  source: string;
  data: EvidenceRecord; // Updated to use EvidenceRecord
};

// Utils
function generateEmbedding(baseSeed: number): number[] {
   return Array.from({length: 16}, (_, i) => +(Math.sin(baseSeed + i) + (Math.random() * 0.1 - 0.05)).toFixed(3));
}

export default function App() {
  const [input, setInput] = useState("");
  const [events, setEvents] = useState<StreamEvent[]>([]);
  const [entities, setEntities] = useState<EntityState[]>([]);
  const [isSimulating, setIsSimulating] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');
  const simulationRef = useRef<NodeJS.Timeout | null>(null);

  const fetchState = async () => {
    try {
      const res = await fetch('/api/state');
      if (res.ok) {
        const data = await res.json();
        setEntities(data.entities || []);
        setEvents(data.events || []);
      }
    } catch (e) {
      console.error("Failed to fetch state", e);
    }
  };

  useEffect(() => {
    fetchState();
    const interval = setInterval(fetchState, 1500);
    return () => clearInterval(interval);
  }, []);

  const ingest = async (dataPayload?: any) => {
    // If it's already an EvidenceRecord (from simulation), skip normalization
    const payload = dataPayload?.evidenceId 
        ? dataPayload 
        : normalizeToEvidence(dataPayload || safeParse(input));
    
    if (!payload || Object.keys(payload).length === 0) return;
    
    try {
      await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!dataPayload) setInput("");
      fetchState();
    } catch (e) {
      console.error("Ingest error", e);
    }
  };

  const safeParse = (v: string) => {
    try { return JSON.parse(v); } catch { return { raw: v }; }
  };

  const loadSampleEvent = () => {
    const sample = {
      sensor_id: "API_GATEWAY",
      entity_hint: "USER_8829",
      label: "mobile_device",
      embedding: generateEmbedding(Math.random() * 10),
      geo: { lat: 36.9741, lon: -122.0308 },
      confidence: 0.95,
      metadata: { browser: "Chrome", os: "Android" }
    };
    setInput(JSON.stringify(sample, null, 2));
  };

  const generateSyntheticEvent = () => {
    const sources = ["SENSOR_A", "GATEWAY_B", "EDGE_NODE_C"];
    const input = {
      sensor_id: sources[Math.floor(Math.random() * sources.length)],
      entity_hint: `GEN_ENT_${Math.floor(Math.random() * 5)}`,
      geo: {
        lat: 36.9 + Math.random() * 0.1,
        lon: -122.0 + Math.random() * 0.1
      },
      confidence: +(Math.random() * 0.2 + 0.8).toFixed(3),
      label: "atomic_observation"
    };

    return normalizeToEvidence(input);
  };

  const toggleSimulation = () => {
    if (isSimulating) {
      if (simulationRef.current) clearInterval(simulationRef.current);
      setIsSimulating(false);
    } else {
      setIsSimulating(true);
      simulationRef.current = setInterval(() => {
        ingest(generateSyntheticEvent());
      }, 1000);
    }
  };

  const exportData = () => {
    const dataToExport = {
      entities,
      events,
      exportedAt: new Date().toISOString()
    };
    const blob = new Blob([JSON.stringify(dataToExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `usgip_export_${new Date().toISOString()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    return () => {
      if (simulationRef.current) clearInterval(simulationRef.current);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-neutral-300 font-sans flex flex-col selection:bg-indigo-500/30">
      <header className="border-b border-neutral-800/80 bg-[#0a0a0a]/90 backdrop-blur-xl px-6 py-4 flex items-center justify-between sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <Layers className="w-5 h-5 text-indigo-400" />
          <h1 className="text-lg font-medium text-neutral-100 tracking-tight">USGIP v3.0 <span className="text-neutral-500 text-sm ml-2 font-mono">Universal Spatiotemporal Graph Intelligence</span></h1>
        </div>
        <div className="flex items-center gap-6">
          <div className="flex bg-neutral-800 rounded-full p-1 ring-1 ring-neutral-700">
            <button 
              onClick={() => setViewMode('map')}
              className={`px-3 py-1 rounded-full text-[10px] font-medium transition-all ${viewMode === 'map' ? 'bg-indigo-500 text-white shadow-lg' : 'text-neutral-400 hover:text-neutral-200'}`}
            >
              Map
            </button>
            <button 
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1 rounded-full text-[10px] font-medium transition-all ${viewMode === 'grid' ? 'bg-indigo-500 text-white shadow-lg' : 'text-neutral-400 hover:text-neutral-200'}`}
            >
              Grid
            </button>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="relative flex h-2 w-2">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${isSimulating ? 'bg-emerald-400' : 'bg-neutral-600'}`}></span>
              <span className={`relative inline-flex rounded-full h-2 w-2 ${isSimulating ? 'bg-emerald-500' : 'bg-neutral-600'}`}></span>
            </span>
            <span className={isSimulating ? 'text-emerald-400' : 'text-neutral-500'}>
              {isSimulating ? 'STREAM INGESTING' : 'STREAM IDLE'}
            </span>
          </div>
          <button
            onClick={exportData}
            className="flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-medium transition-all bg-neutral-800 text-neutral-300 hover:bg-neutral-700 ring-1 ring-neutral-700"
          >
            <Database className="w-3.5 h-3.5" />
            Export Data
          </button>
          <button
            onClick={toggleSimulation}
            className={`flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
              isSimulating 
                ? 'bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 ring-1 ring-rose-500/20' 
                : 'bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 ring-1 ring-indigo-500/20'
            }`}
          >
            {isSimulating ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isSimulating ? 'Halt Simulator' : 'Start Simulation'}
          </button>
        </div>
      </header>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-px bg-neutral-900 overflow-hidden">
        
        {/* Left Col: Entity Graph State */}
        <div className="lg:col-span-8 bg-[#0a0a0a] flex flex-col overflow-hidden">
          <div className="p-6 border-b border-neutral-900 flex justify-between items-center bg-[#0a0a0a]/50 backdrop-blur-sm sticky top-0 z-10">
             <h2 className="text-xs font-semibold text-neutral-400 tracking-widest uppercase flex items-center gap-2">
               {viewMode === 'map' ? <MapIcon className="w-4 h-4 text-emerald-400" /> : <Network className="w-4 h-4 text-indigo-400" />}
               {viewMode === 'map' ? 'Spatial Intelligence Layer' : 'Derived Graph Entities'}
             </h2>
             <span className="text-[10px] bg-neutral-900 text-neutral-400 px-2 py-0.5 rounded-full">{entities.length} Active Nodes</span>
          </div>
          
          <div className="flex-1 overflow-y-auto p-6">
            {viewMode === 'map' ? (
              <div className="h-full min-h-[500px] rounded-xl overflow-hidden border border-neutral-800 shadow-2xl relative">
                <MapContainer 
                  center={[36.9741, -122.0308]} 
                  zoom={12} 
                  style={{ height: '100%', width: '100%', background: '#0a0a0a' }}
                  zoomControl={false}
                >
                  <TileLayer
                    url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
                  />
                  {entities.filter(ent => ent.geo).map(ent => (
                    <Marker key={ent.id} position={[ent.geo!.lat, ent.geo!.lon]}>
                      <Popup className="custom-popup">
                        <div className="p-1 font-sans">
                          <div className="font-bold text-indigo-600 text-sm mb-1">{ent.id}</div>
                          <div className="text-[10px] text-gray-500 mb-1">Last Seen: {new Date(ent.last_seen).toLocaleTimeString()}</div>
                          <div className="flex items-center gap-1">
                            <div className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            <span className="text-[10px] font-mono font-medium text-emerald-600">{(ent.confidence * 100).toFixed(1)}% Conf</span>
                          </div>
                        </div>
                      </Popup>
                    </Marker>
                  ))}
                  <MapUpdater entities={entities} />
                </MapContainer>
                
                {/* Floating Map Controls overlay could go here */}
                <div className="absolute bottom-4 left-4 z-[1000] bg-neutral-900/90 backdrop-blur-md p-2 rounded-lg border border-neutral-800 text-[10px] font-mono text-neutral-400">
                  LAT: 36.9741 | LON: -122.0308
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {entities.length === 0 ? (
                  <div className="col-span-full text-sm text-neutral-600 font-mono py-20 text-center border border-dashed border-neutral-800 rounded-lg">
                    Graph is empty. Waiting for events...
                  </div>
                ) : (
                  entities.map(ent => (
                    <div key={ent.id} className="bg-neutral-900/40 border border-neutral-800/80 rounded-xl p-4 hover:border-neutral-700 transition-all hover:scale-[1.01] group flex flex-col justify-between">
                      <div className="flex items-start justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-lg bg-neutral-800/50 flex items-center justify-center shrink-0 border border-neutral-700/50 group-hover:border-indigo-500/30 transition-colors">
                            {ent.match_type === 'vector_similarity' ? <Fingerprint className="w-5 h-5 text-purple-400" /> : <Tag className="w-5 h-5 text-indigo-400" />}
                          </div>
                          <div>
                            <div className="text-sm font-medium text-neutral-100 flex items-center gap-2">
                              {ent.id}
                            </div>
                            <div className="text-[10px] mt-1 font-mono flex items-center gap-2">
                              <span className={`px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider ${ent.status === 'ACTIVE' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-neutral-500/10 text-neutral-400 border border-neutral-500/20'}`}>
                                {ent.status || 'ACTIVE'}
                              </span>
                              {ent.match_type === 'vector_similarity' && (
                                <span className="text-purple-400 border border-purple-500/20 bg-purple-500/10 px-1.5 py-0.5 rounded text-[9px]">VECTOR RE-ID</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] uppercase tracking-wider text-neutral-500 mb-0.5">Confidence</div>
                          <div className="text-emerald-400 text-sm font-medium font-mono">{(ent.confidence * 100).toFixed(1)}%</div>
                        </div>
                      </div>
                      
                      <div className="text-xs font-mono text-neutral-400 space-y-1.5 mb-4 bg-neutral-950 p-2.5 rounded border border-neutral-900">
                         <div className="flex items-center justify-between">
                           <span className="text-neutral-500">Last Seen:</span>
                           <span className="text-neutral-200">{new Date(ent.last_seen).toLocaleString()}</span>
                         </div>
                         <div className="flex items-center justify-between">
                           <span className="text-neutral-500">Sensor:</span>
                           <span className="text-indigo-300">{ent.trajectory?.[ent.trajectory.length - 1]?.source || 'UNKNOWN'}</span>
                         </div>
                         {ent.geo && (
                           <div className="flex items-center justify-between">
                             <span className="text-neutral-500">Location:</span>
                             <span className="text-emerald-400 flex items-center gap-1">[{ent.geo.lat.toFixed(4)}, {ent.geo.lon.toFixed(4)}] <MapPin className="w-2.5 h-2.5" /></span>
                           </div>
                         )}
                         {ent.attributes.label && (
                           <div className="flex items-center justify-between">
                             <span className="text-neutral-500">Label:</span>
                             <span className="text-neutral-200">{ent.attributes.label}</span>
                           </div>
                         )}
                      </div>
    
                      {ent.embedding && ent.embedding.length > 0 && (
                        <div>
                           <div className="flex gap-[2px] overflow-hidden h-2 rounded bg-neutral-950 p-px border border-neutral-800/50">
                             {ent.embedding.slice(0, 16).map((v, i) => (
                               <div key={i} className="flex-1 rounded-sm" style={{ backgroundColor: `rgba(99, 102, 241, ${Math.min(1, Math.abs(v) * 2)})` }} />
                             ))}
                           </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Col: Ingestion & Raw Stream */}
        <div className="lg:col-span-4 bg-[#0a0a0a] flex flex-col border-l border-neutral-900">
          <div className="p-6 border-b border-neutral-900">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xs font-semibold text-neutral-400 tracking-widest uppercase flex items-center gap-2">
                <Database className="w-4 h-4 text-emerald-400" />
                Raw Event Gateway
              </h2>
              <button onClick={loadSampleEvent} className="text-[10px] text-emerald-400/80 hover:text-emerald-300">
                Load JSON Template
              </button>
            </div>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Paste arbitrary JSON event here..."
              className="w-full h-32 bg-neutral-900/50 border border-neutral-800 rounded-lg p-3 text-xs focus:outline-none focus:border-emerald-500/50 resize-none font-mono text-neutral-300 placeholder:text-neutral-600"
            />
            <button 
              onClick={() => ingest()}
              disabled={!input.trim()}
              className="mt-3 w-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 disabled:opacity-50 font-medium py-2 rounded-lg text-xs transition-colors flex items-center justify-center gap-2"
            >
              <Zap className="w-3.5 h-3.5" /> Inject Event Payload
            </button>
          </div>

          <div className="flex-1 p-6 overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xs font-semibold text-neutral-400 tracking-widest uppercase flex items-center gap-2">
                <Activity className="w-4 h-4 text-neutral-500" />
                Stream Log
              </h2>
              <span className="text-[10px] bg-neutral-800 text-neutral-400 px-2 py-0.5 rounded-full">{events.length}</span>
            </div>
            <div className="space-y-4">
               {events.map((e) => (
                 <div key={e.id} className="text-[10px] border-b border-neutral-900 pb-4 last:border-0">
                   <div className="flex items-center justify-between mb-2 font-mono">
                     <span className="text-indigo-400 font-semibold">{e.source}</span>
                     <span className="text-neutral-600">{new Date(e.timestamp).toLocaleTimeString()}</span>
                   </div>
                   <pre className="text-neutral-400 bg-neutral-900/50 p-2 rounded border border-neutral-800/50 overflow-x-auto whitespace-pre-wrap leading-relaxed">
                     {JSON.stringify(e.data, null, 2)}
                   </pre>
                 </div>
               ))}
            </div>
          </div>
        </div>
        
      </div>
    </div>
  );
}

function MapUpdater({ entities }: { entities: EntityState[] }) {
  const map = useMap();
  
  useEffect(() => {
    if (entities.length > 0) {
      const geos = entities.filter(e => e.geo).map(e => [e.geo!.lat, e.geo!.lon] as [number, number]);
      if (geos.length > 0) {
        const bounds = L.latLngBounds(geos);
        map.fitBounds(bounds, { padding: [50, 50], maxZoom: 14 });
      }
    }
  }, [entities, map]);
  
  return null;
}

