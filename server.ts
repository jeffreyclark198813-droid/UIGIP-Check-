import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import crypto from 'crypto';

const PORT = 3000;

// --- TYPES ---
type Geo = { lat: number; lon: number };

type EventData = {
  entity_hint?: string;
  label?: string;
  confidence?: number;
  embedding?: number[];
  geo?: Geo;
  [key: string]: any;
};

type StreamEvent = {
  id: string;
  timestamp: string;
  source: string;
  data: EventData;
};

type EntityState = {
  id: string;
  attributes: Record<string, any>;
  last_seen: string;
  confidence: number;
  status: 'ACTIVE' | 'STALE' | 'UNKNOWN';
  geo?: Geo;
  trajectory: { timestamp: string; geo?: Geo; source: string }[];
  embedding?: number[];
  match_type?: string;
};

// --- GRAPH MEMORY STORE ---
class GraphMemoryStore {
  private entities = new Map<string, EntityState>();
  private events: StreamEvent[] = [];

  // Cosine similarity
  private cosineSimilarity(a: number[], b: number[]): number {
    let dot = 0, normA = 0, normB = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  public ingest(event: StreamEvent) {
    this.events.unshift(event);
    if (this.events.length > 500) this.events.pop(); // Rolling buffer

    let matchedId = event.data.entity_hint || event.data.entity_id;
    let matchType = 'new';

    // Vector Similarity Search
    if (!matchedId && event.data.embedding && event.data.embedding.length > 0) {
      let bestScore = -1;
      let bestId = null;
      for (const [id, ent] of this.entities.entries()) {
        if (ent.embedding && ent.embedding.length > 0) {
          const score = this.cosineSimilarity(event.data.embedding, ent.embedding);
          if (score > 0.88 && score > bestScore) {
            bestScore = score;
            bestId = id;
          }
        }
      }
      if (bestId) {
        matchedId = bestId;
        matchType = 'vector_similarity';
      }
    } else if (matchedId) {
      matchType = 'id';
    }

    if (!matchedId) {
      matchedId = `ENT_${crypto.randomUUID().substring(0, 8).toUpperCase()}`;
      matchType = 'new';
    }

    const prev = this.entities.get(matchedId);
    
    // Probabilistic updates
    const conf = event.data.confidence ?? 0.5;
    const newConf = prev ? (prev.confidence * 0.7) + (conf * 0.3) : conf; // Simple decay/fusion

    this.entities.set(matchedId, {
      id: matchedId,
      attributes: { ...prev?.attributes, ...event.data },
      last_seen: event.timestamp,
      confidence: newConf,
      status: 'ACTIVE',
      geo: event.data.geo || prev?.geo,
      trajectory: prev ? [...prev.trajectory, { timestamp: event.timestamp, geo: event.data.geo, source: event.source }] : [{ timestamp: event.timestamp, geo: event.data.geo, source: event.source }],
      embedding: event.data.embedding || prev?.embedding,
      match_type: matchType
    });

    return matchedId;
  }

  public getEntities() {
    // Sort by most recently seen and calculate status
    const now = new Date().getTime();
    return Array.from(this.entities.values()).map(ent => {
      const lastSeenTime = new Date(ent.last_seen).getTime();
      const status = (now - lastSeenTime > 10000) ? 'STALE' : 'ACTIVE';
      return { ...ent, status };
    }).sort((a, b) => new Date(b.last_seen).getTime() - new Date(a.last_seen).getTime());
  }

  public getEvents() {
    return this.events;
  }
}

const db = new GraphMemoryStore();

// --- EXPRESS APP ---
async function startServer() {
  const app = express();
  app.use(express.json());

  // API ROUTES
  app.post('/api/events', (req, res) => {
    try {
      let data = req.body;
      if (typeof data === 'string') {
        data = JSON.parse(data);
      }
      
      const event: StreamEvent = {
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        source: data.sensor_id || 'API',
        data: data
      };
      
      const entityId = db.ingest(event);
      res.json({ success: true, event_id: event.id, matched_entity: entityId });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  app.get('/api/state', (req, res) => {
    res.json({
      entities: db.getEntities(),
      events: db.getEvents()
    });
  });

  // VITE MIDDLEWARE
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Universal Streaming Engine running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
