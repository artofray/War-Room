import 'dotenv/config';
import fs from 'node:fs/promises';
import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  createInitialCastleSegments,
  createInitialKingdomResources,
  createInitialNpcs,
  createInitialResourceNodes,
  createInitialRoomObjects,
} from './src/data/npcs.ts';
import { simulateWorldElapsed } from './src/simulation/worldSim.ts';
import type {
  CastleSegment,
  KingdomId,
  MultiplayerPlayer,
  RoomObject,
  SandboxSaveState,
} from './src/types/game.ts';

const PORT = Number(process.env.PORT || 3000);

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const aiTts = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

// Simple in-memory LRU cache for TTS WAV base64 strings
const ttsCache = new Map<string, string>();
function getCachedTts(key: string): string | undefined {
  const hit = ttsCache.get(key);
  if (hit) {
    ttsCache.delete(key);
    ttsCache.set(key, hit);
  }
  return hit;
}
function setCachedTts(key: string, val: string) {
  if (ttsCache.size >= 150) {
    const oldest = ttsCache.keys().next().value;
    if (oldest) ttsCache.delete(oldest);
  }
  ttsCache.set(key, val);
}

// Per-model rate-limit cooldown tracker (prevents hammering Gemini during 429 windows)
const ttsCooldownUntil: Record<string, number> = {};

function parseRetryAfterSec(message: string): number {
  const match =
    message.match(/retry in\s+([\d.]+)s/i) ||
    message.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (match) {
    const parsed = Math.ceil(Number(match[1]));
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(180, parsed);
    }
  }
  return 60;
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Quota exceeded');
}

// Authoritative Multiplayer Rooms
interface ServerRoom {
  roomId: string;
  turnNumber: number;
  activeKingdom: KingdomId;
  roomObjects: RoomObject[];
  castleSegments: CastleSegment[];
  clients: Map<WebSocket, MultiplayerPlayer>;
}

const rooms = new Map<string, ServerRoom>();

// Persistent Single-Player Worlds Store (disk-backed + live background simulation)
const DATA_DIR = path.resolve(process.cwd(), '.data');
const WORLDS_FILE = path.join(DATA_DIR, 'worlds.json');
const persistentWorlds = new Map<string, SandboxSaveState>();

function createFreshWorld(worldId: string): SandboxSaveState {
  return {
    version: 2,
    worldId,
    savedAt: Date.now(),
    turnNumber: 1,
    activeKingdom: 'aurelia',
    totalSimulatedSeconds: 0,
    resources: createInitialKingdomResources(),
    resourceNodes: createInitialResourceNodes(),
    roomObjects: createInitialRoomObjects(),
    castleSegments: createInitialCastleSegments(),
    npcs: createInitialNpcs(),
    chronicle: [
      'A living miniature realm was founded. Masons haul quarry stone, villagers regrow timber, and royals trade insults autonomously.',
    ],
  };
}

async function loadPersistentWorldsFromDisk() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const raw = await fs.readFile(WORLDS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, SandboxSaveState>;
    for (const [id, world] of Object.entries(parsed)) {
      if (world && Array.isArray(world.castleSegments)) {
        persistentWorlds.set(id, world);
      }
    }
  } catch {
    // No saved worlds file yet; starts cleanly
  }
}

async function savePersistentWorldsToDisk() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const obj: Record<string, SandboxSaveState> = {};
    for (const [id, world] of persistentWorlds.entries()) {
      obj[id] = world;
    }
    await fs.writeFile(WORLDS_FILE, JSON.stringify(obj), 'utf-8');
  } catch (err) {
    console.error('Failed to persist worlds to disk:', err);
  }
}

function sanitizeWorldId(rawId: string): string {
  return rawId.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'default-realm';
}

function getOrCreateRoom(roomId: string): ServerRoom {
  const cleanId = roomId.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16) || 'SIEGE1';
  let room = rooms.get(cleanId);
  if (!room) {
    room = {
      roomId: cleanId,
      turnNumber: 1,
      activeKingdom: 'aurelia',
      roomObjects: createInitialRoomObjects(),
      castleSegments: createInitialCastleSegments(),
      clients: new Map(),
    };
    rooms.set(cleanId, room);
  }
  return room;
}

function broadcastRoom(room: ServerRoom, payload: unknown, exclude?: WebSocket) {
  const msg = JSON.stringify(payload);
  for (const [client] of room.clients) {
    if (client !== exclude && client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

function getRoomSnapshot(room: ServerRoom) {
  return {
    roomId: room.roomId,
    turnNumber: room.turnNumber,
    activeKingdom: room.activeKingdom,
    players: Array.from(room.clients.values()),
    roomObjects: room.roomObjects,
    castleSegments: room.castleSegments,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasGemini: Boolean(ai), rooms: rooms.size });
  });

  // Dynamic NPC Comedy Dialogue via Gemini 4 Hydrogen
  app.post('/api/npc/dialogue', async (req, res) => {
    try {
      const {
        npc,
        eventType = 'banter',
        playerAction = '',
        context = '',
        otherNpcName = '',
      } = req.body ?? {};

      if (!npc || !npc.name) {
        res.status(400).json({ error: 'Missing NPC payload' });
        return;
      }

      if (!ai) {
        res.status(503).json({ error: 'Gemini API key not configured' });
        return;
      }

      const systemInstruction = `You are writing hilarious, punchy, laugh-out-loud spoken dialogue for a 3D miniature tabletop siege RPG character named ${npc.name} (${npc.title}, role: ${npc.role}, kingdom: ${npc.kingdom}).
Personality: ${npc.personality}
Backstory: ${npc.backstory}
Current mood: ${npc.mood}, Current goal: ${npc.currentGoal}, Affection toward player: ${npc.affectionToPlayer}/100.

Rules:
- Keep the spoken line under 24 words so it sounds snappy and hilarious in TTS!
- Be theatrical, absurd, witty, and human-like—either a stinging medieval insult, sudden comical affection/flirting, dramatic panic over flying cows/pianos/death-rays, or grumpy mason complaints.
- You may include up to ONE vocal cue like <laugh> or <gasp> naturally inside the text for expressive TTS delivery.
- Never break character or mention AI.`;

      const prompt = `Event: ${eventType}
${otherNpcName ? `Speaking to/about: ${otherNpcName}` : ''}
${playerAction ? `Player said/did: "${playerAction}"` : ''}
${context ? `Battlefield context: ${context}` : ''}
Respond in JSON.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              line: {
                type: Type.STRING,
                description: 'Funny, punchy spoken dialogue under 24 words.',
              },
              tone: {
                type: Type.STRING,
                description: 'One of: insult, affection, panic, repair, story',
              },
              affectionDelta: {
                type: Type.INTEGER,
                description: 'Change in affection toward player between -12 and +15',
              },
              newMood: {
                type: Type.STRING,
                description: 'One of: ecstatic, dramatic, grumpy, flirty, panicked, smug',
              },
              memoryNote: {
                type: Type.STRING,
                description: 'A 6-10 word RPG diary entry recording this moment.',
              },
            },
            required: ['line', 'tone', 'affectionDelta', 'newMood', 'memoryNote'],
          },
        },
      });

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to generate dialogue';
      if (isRateLimitError(err)) {
        const retryAfterSec = parseRetryAfterSec(message);
        console.warn(`Dialogue rate-limited; retry in ${retryAfterSec}s.`);
        res.status(429).json({ error: 'Rate limit reached', retryAfterSec });
        return;
      }
      console.error('Dialogue error:', message);
      res.status(500).json({ error: message });
    }
  });

  // Realistic Expressive TTS via Gemini 3.8 TTS (high-throughput lite default + flash fallback/priority)
  app.post('/api/npc/tts', async (req, res) => {
    try {
      const {
        text,
        voiceName = 'Kore',
        style = 'Theatrical medieval character with comedic timing',
        priority = false,
      } = req.body ?? {};

      if (!text || typeof text !== 'string') {
        res.status(400).json({ error: 'Missing text' });
        return;
      }

      if (!aiTts) {
        res.status(503).json({ error: 'Gemini API key not configured' });
        return;
      }

      const validVoices = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
      const safeVoice = validVoices.has(voiceName) ? voiceName : 'Kore';
      const cleanText = text.slice(0, 260);
      const cacheKey = `${safeVoice}::${style}::${cleanText}`;

      const cached = getCachedTts(cacheKey);
      if (cached) {
        res.json({ audioBase64: cached, mimeType: 'audio/wav', cached: true });
        return;
      }

      const now = Date.now();
      // Prefer high-throughput gemini-3.8-flash-lite-tts for ambient lines; allow flagship flash-tts for priority/vocal bursts
      const modelOrder =
        priority && /<(laugh|gasp|breath)>/i.test(cleanText)
          ? ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
          : ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];

      const availableModels = modelOrder.filter((m) => (ttsCooldownUntil[m] ?? 0) <= now);
      if (availableModels.length === 0) {
        const soonest = Math.min(...modelOrder.map((m) => ttsCooldownUntil[m] ?? now + 60000));
        const retryAfterSec = Math.max(5, Math.ceil((soonest - now) / 1000));
        res.json({
          audioBase64: null,
          fallback: true,
          rateLimited: true,
          retryAfterSec,
        });
        return;
      }

      let lastErr: unknown = null;
      let retryAfterSec = 60;

      for (const model of availableModels) {
        try {
          const spokenText =
            model === 'gemini-3.8-flash-lite-tts'
              ? cleanText.replace(/<[^>]+>/g, '').trim() || cleanText
              : cleanText;

          const response = await aiTts.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: spokenText,
                    speechMetadata: {
                      style: String(style).slice(0, 120),
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: safeVoice },
                },
              },
            },
          });

          const base64Audio =
            response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

          if (base64Audio) {
            setCachedTts(cacheKey, base64Audio);
            res.json({ audioBase64: base64Audio, mimeType: 'audio/wav', cached: false, model });
            return;
          }
        } catch (err: unknown) {
          lastErr = err;
          if (isRateLimitError(err)) {
            const msg = err instanceof Error ? err.message : '';
            retryAfterSec = parseRetryAfterSec(msg);
            ttsCooldownUntil[model] = Date.now() + retryAfterSec * 1000;
            console.warn(`TTS model ${model} rate-limited; cooling down for ${retryAfterSec}s.`);
            continue;
          }
          throw err;
        }
      }

      if (lastErr && isRateLimitError(lastErr)) {
        res.json({
          audioBase64: null,
          fallback: true,
          rateLimited: true,
          retryAfterSec,
        });
        return;
      }

      res.status(502).json({ error: 'No audio returned from TTS model' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'TTS generation failed';
      console.error('TTS error:', message);
      res.status(500).json({ error: message });
    }
  });

  // Persistent Single-Player Offline Progress Chronicle
  app.post('/api/sandbox/chronicle', async (req, res) => {
    try {
      const { elapsedMinutes, events } = req.body ?? {};
      if (!ai) {
        res.json({
          chronicle: `While you were away for ${elapsedMinutes}m, the masons hammered tirelessly, the princesses traded savage insults across the coffee table, and three cheese wheels mysteriously vanished.`,
        });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `The player was away from their persistent miniature tabletop kingdom for ${elapsedMinutes} minutes. Autonomous NPC events that happened: ${JSON.stringify(events)}. Summarize what happened in 2 hilarious sentences like a cheeky royal chronicler.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      res.json({
        chronicle:
          response.text?.trim() ||
          `During your ${elapsedMinutes}-minute absence, your miniature citizens argued, repaired walls, and flirted relentlessly.`,
      });
    } catch {
      res.json({
        chronicle:
          'While you stepped away, the villagers rebuilt walls, knights tripped over shields, and the princesses plotted petty vengeance.',
      });
    }
  });

  // Load Persistent World + Catch-Up Offline Simulation
  app.get('/api/world/:worldId', async (req, res) => {
    const worldId = sanitizeWorldId(req.params.worldId);
    let world = persistentWorlds.get(worldId);
    let offlineEvents: string[] = [];
    let elapsedSeconds = 0;

    if (!world) {
      world = createFreshWorld(worldId);
      persistentWorlds.set(worldId, world);
    } else {
      elapsedSeconds = Math.max(0, (Date.now() - (world.savedAt || Date.now())) / 1000);
      if (elapsedSeconds > 4) {
        offlineEvents = simulateWorldElapsed(world, elapsedSeconds);
        if (offlineEvents.length > 0) {
          world.chronicle = [...offlineEvents, ...world.chronicle].slice(0, 30);
        }
      }
    }

    await savePersistentWorldsToDisk();
    res.json({ world, elapsedSeconds, offlineEvents });
  });

  // Save Player Changes to Persistent World
  app.post('/api/world/:worldId', async (req, res) => {
    const worldId = sanitizeWorldId(req.params.worldId);
    const incoming = req.body as Partial<SandboxSaveState>;
    if (!incoming || !Array.isArray(incoming.castleSegments)) {
      res.status(400).json({ error: 'Invalid world payload' });
      return;
    }

    const existing = persistentWorlds.get(worldId) ?? createFreshWorld(worldId);
    const updated: SandboxSaveState = {
      ...existing,
      ...incoming,
      worldId,
      version: 2,
      savedAt: Date.now(),
    };
    persistentWorlds.set(worldId, updated);
    await savePersistentWorldsToDisk();
    res.json({ ok: true, savedAt: updated.savedAt });
  });

  // Reset Persistent World
  app.post('/api/world/:worldId/reset', async (req, res) => {
    const worldId = sanitizeWorldId(req.params.worldId);
    const fresh = createFreshWorld(worldId);
    persistentWorlds.set(worldId, fresh);
    await savePersistentWorldsToDisk();
    res.json({ world: fresh });
  });

  await loadPersistentWorldsFromDisk();

  // Background server simulation loop so every saved realm keeps evolving even when unviewed
  setInterval(() => {
    if (persistentWorlds.size === 0) return;
    const now = Date.now();
    for (const world of persistentWorlds.values()) {
      const dt = (now - (world.savedAt || now)) / 1000;
      if (dt >= 5) {
        const events = simulateWorldElapsed(world, dt);
        if (events.length > 0) {
          world.chronicle = [...events, ...world.chronicle].slice(0, 30);
        }
      }
    }
    savePersistentWorldsToDisk().catch(() => {});
  }, 15000);

  const server = http.createServer(app);

  // WebSocket Server for Real-Time Multiplayer
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let currentRoom: ServerRoom | null = null;
    let playerId = '';

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString());

        if (msg.type === 'room:join') {
          if (currentRoom) {
            currentRoom.clients.delete(ws);
            broadcastRoom(currentRoom, {
              type: 'room:presence',
              players: Array.from(currentRoom.clients.values()),
            });
          }

          const room = getOrCreateRoom(msg.roomId || 'SIEGE1');
          currentRoom = room;
          playerId = msg.playerId || `p-${Math.random().toString(36).slice(2, 8)}`;

          const player: MultiplayerPlayer = {
            id: playerId,
            name: String(msg.playerName || 'Commander').slice(0, 24),
            kingdom:
              msg.kingdom === 'aurelia' || msg.kingdom === 'cinderhold'
                ? msg.kingdom
                : 'spectator',
          };

          room.clients.set(ws, player);

          // Send full authoritative room state to joiner
          ws.send(
            JSON.stringify({
              type: 'room:init',
              playerId,
              snapshot: getRoomSnapshot(room),
            }),
          );

          broadcastRoom(
            room,
            {
              type: 'room:presence',
              players: Array.from(room.clients.values()),
            },
            ws,
          );
          return;
        }

        if (!currentRoom) return;

        switch (msg.type) {
          case 'mesh:upsert': {
            const obj = msg.object as RoomObject;
            if (!obj || !obj.id) return;
            const idx = currentRoom.roomObjects.findIndex((o) => o.id === obj.id);
            if (idx >= 0) {
              currentRoom.roomObjects[idx] = obj;
            } else {
              currentRoom.roomObjects.push(obj);
            }
            broadcastRoom(currentRoom, { type: 'mesh:upsert', object: obj, senderId: playerId }, ws);
            break;
          }

          case 'mesh:delete': {
            const id = String(msg.id || '');
            currentRoom.roomObjects = currentRoom.roomObjects.filter((o) => o.id !== id || o.locked);
            broadcastRoom(currentRoom, { type: 'mesh:delete', id, senderId: playerId }, ws);
            break;
          }

          case 'siege:fire': {
            broadcastRoom(
              currentRoom,
              {
                type: 'siege:fire',
                kingdom: msg.kingdom,
                aim: msg.aim,
                senderId: playerId,
              },
              ws,
            );
            break;
          }

          case 'castle:sync': {
            if (Array.isArray(msg.castleSegments)) {
              currentRoom.castleSegments = msg.castleSegments;
              broadcastRoom(
                currentRoom,
                {
                  type: 'castle:sync',
                  castleSegments: currentRoom.castleSegments,
                  senderId: playerId,
                },
                ws,
              );
            }
            break;
          }

          case 'turn:end': {
            currentRoom.turnNumber += 1;
            currentRoom.activeKingdom =
              currentRoom.activeKingdom === 'aurelia' ? 'cinderhold' : 'aurelia';
            broadcastRoom(currentRoom, {
              type: 'turn:update',
              turnNumber: currentRoom.turnNumber,
              activeKingdom: currentRoom.activeKingdom,
            });
            break;
          }

          case 'npc:banter': {
            broadcastRoom(currentRoom, { type: 'npc:banter', entry: msg.entry }, ws);
            break;
          }

          default:
            break;
        }
      } catch (e) {
        console.error('WS message parse error:', e);
      }
    });

    ws.on('close', () => {
      if (currentRoom) {
        currentRoom.clients.delete(ws);
        broadcastRoom(currentRoom, {
          type: 'room:presence',
          players: Array.from(currentRoom.clients.values()),
        });
      }
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Tabletop Siege server running at http://localhost:${PORT}`);
  });
}

startServer();
