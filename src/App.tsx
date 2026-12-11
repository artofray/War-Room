import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, ScrollText, X } from 'lucide-react';
import { soundEngine, type VoiceMode } from './audio/soundEngine';
import { KingdomHUD } from './components/KingdomHUD';
import { MultiplayerModal } from './components/MultiplayerModal';
import { NpcStoryDrawer } from './components/NpcStoryDrawer';
import {
  INSTANT_QUIPS,
  createInitialCastleSegments,
  createInitialKingdomResources,
  createInitialNpcs,
  createInitialResourceNodes,
  createInitialRoomObjects,
} from './data/npcs';
import {
  KingdomEngine,
  type CameraPreset,
  type GizmoMode,
  type ScreenSpeechBubble,
} from './scene/KingdomEngine';
import type {
  BanterEntry,
  CastleSegment,
  GameMode,
  KingdomId,
  KingdomResources,
  MultiplayerPlayer,
  NpcAgent,
  NpcGoal,
  ProjectileType,
  ResourceNode,
  RoomObject,
  RoomObjectKind,
  SandboxSaveState,
  SiegeAimState,
  SiegeWeaponType,
} from './types/game';

const SANDBOX_STORAGE_KEY = 'tabletop-siege-sandbox-v2';
const WORLD_ID_STORAGE_KEY = 'tabletop-siege-world-id';

function sanitizeWorldId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'aurelia-realm-1';
}

function getOrCreateWorldId(): string {
  try {
    const existing = localStorage.getItem(WORLD_ID_STORAGE_KEY);
    if (existing) return sanitizeWorldId(existing);
    const created = `realm-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(WORLD_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return 'aurelia-realm-1';
  }
}

function loadSavedSandbox(worldId: string): SandboxSaveState | null {
  try {
    const raw = localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SandboxSaveState;
    if (
      parsed &&
      parsed.worldId === worldId &&
      Array.isArray(parsed.castleSegments) &&
      Array.isArray(parsed.npcs) &&
      Array.isArray(parsed.roomObjects) &&
      parsed.resources &&
      Array.isArray(parsed.resourceNodes)
    ) {
      return parsed;
    }
  } catch {
    // Ignore corrupt local storage
  }
  return null;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const engineRef = useRef<KingdomEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const myPlayerIdRef = useRef<string>(`p-${Math.random().toString(36).slice(2, 8)}`);

  const [mode, setMode] = useState<GameMode>('sandbox');
  const [turnNumber, setTurnNumber] = useState(1);
  const [activeKingdom, setActiveKingdom] = useState<KingdomId>('aurelia');
  const [myKingdom, setMyKingdom] = useState<KingdomId | 'spectator'>('aurelia');
  const [spectateAI, setSpectateAI] = useState(false);

  const [xrActive, setXrActive] = useState(false);
  const [webcamActive, setWebcamActive] = useState(false);
  const [spatialWireframe, setSpatialWireframe] = useState(true);
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('gemini');
  const [xrNotice, setXrNotice] = useState<string | null>(null);

  const [aim, setAim] = useState<SiegeAimState>({
    weapon: 'trebuchet',
    projectile: 'flying_cow',
    azimuthDeg: 0,
    elevationDeg: 45,
    pulleyTension: 78,
  });

  const [worldId, setWorldId] = useState<string>(() => getOrCreateWorldId());
  const [realmInput, setRealmInput] = useState<string>(() => getOrCreateWorldId());
  const [totalSimulatedSeconds, setTotalSimulatedSeconds] = useState<number>(0);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);

  const [castles, setCastles] = useState<CastleSegment[]>(() => createInitialCastleSegments());
  const [npcs, setNpcs] = useState<NpcAgent[]>(() => createInitialNpcs());
  const [roomObjects, setRoomObjects] = useState<RoomObject[]>(() => createInitialRoomObjects());
  const [resources, setResources] = useState<Record<KingdomId, KingdomResources>>(() =>
    createInitialKingdomResources(),
  );
  const [resourceNodes, setResourceNodes] = useState<ResourceNode[]>(() =>
    createInitialResourceNodes(),
  );

  const [selectedNpcId, setSelectedNpcId] = useState<string | null>(null);
  const [selectedRoomObjId, setSelectedRoomObjId] = useState<string | null>(null);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('translate');
  const [speechBubbles, setSpeechBubbles] = useState<ScreenSpeechBubble[]>([]);
  const [banterLog, setBanterLog] = useState<BanterEntry[]>([]);
  const [chronicle, setChronicle] = useState<string[]>([
    'Welcome to Tabletop Siege! Both kingdoms live continuously—click any villager, maiden, knight, or princess to inspect their story or reassign their objective.',
  ]);

  const [isGeneratingDialogue, setIsGeneratingDialogue] = useState(false);
  const [multiplayerOpen, setMultiplayerOpen] = useState(false);
  const [chronicleOpen, setChronicleOpen] = useState(false);
  const [roomId, setRoomId] = useState('SIEGE1');
  const [players, setPlayers] = useState<MultiplayerPlayer[]>([]);
  const [wsConnected, setWsConnected] = useState(false);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const worldIdRef = useRef(worldId);
  worldIdRef.current = worldId;
  const totalSimRef = useRef(totalSimulatedSeconds);
  totalSimRef.current = totalSimulatedSeconds;

  const pushBanter = useCallback(
    (entry: BanterEntry, speakPriority = false) => {
      setBanterLog((prev) => [entry, ...prev].slice(0, 30));
      soundEngine.speakNpcLine(entry.text, entry.voiceName, entry.voiceStyle, speakPriority);

      if (modeRef.current === 'multiplayer' && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'npc:banter', entry }));
      }
    },
    [],
  );

  // Trigger contextual comedy banter (calls Gemini 4 Hydrogen in background or instant quip)
  const triggerNpcBanter = useCallback(
    async (
      npc: NpcAgent,
      tone: 'insult' | 'affection' | 'panic' | 'repair' | 'story',
      context: string,
      otherNpcName?: string,
      priority = false,
      playerAction?: string,
    ) => {
      // Instant responsive local quip while Gemini crafts bespoke comedy if needed
      const fallbackPool = INSTANT_QUIPS[tone === 'story' ? 'affection' : tone];
      const instantLine = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];

      // Try live Gemini 4 Hydrogen comedy generation for interactive or key battlefield moments
      if (priority || Math.random() < 0.45) {
        try {
          if (priority) setIsGeneratingDialogue(true);
          const res = await fetch('/api/npc/dialogue', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              npc,
              eventType: tone,
              context,
              otherNpcName,
              playerAction,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            const line = data.line || instantLine;
            engineRef.current?.applyNpcDialogueResult(
              npc.id,
              line,
              Number(data.affectionDelta || 0),
              data.newMood,
              data.memoryNote,
            );
            pushBanter(
              {
                id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                npcId: npc.id,
                npcName: npc.name,
                role: npc.role,
                kingdom: npc.kingdom,
                text: line,
                tone: data.tone || tone,
                timestamp: Date.now(),
                voiceName: npc.voiceName,
                voiceStyle: npc.voiceStyle,
              },
              priority,
            );
            return;
          }
        } catch {
          // Fall back cleanly to instant quip below
        } finally {
          if (priority) setIsGeneratingDialogue(false);
        }
      }

      engineRef.current?.applyNpcDialogueResult(npc.id, instantLine, 0);
      pushBanter(
        {
          id: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          npcId: npc.id,
          npcName: npc.name,
          role: npc.role,
          kingdom: npc.kingdom,
          text: instantLine,
          tone,
          timestamp: Date.now(),
          voiceName: npc.voiceName,
          voiceStyle: npc.voiceStyle,
        },
        priority,
      );
    },
    [pushBanter],
  );

  const applyServerWorldState = useCallback(
    (world: SandboxSaveState, elapsedSeconds = 0, offlineEvents: string[] = []) => {
      setTurnNumber(world.turnNumber || 1);
      setActiveKingdom(world.activeKingdom || 'aurelia');
      setCastles(world.castleSegments);
      setNpcs(world.npcs);
      setRoomObjects(world.roomObjects);
      setResources(world.resources);
      setResourceNodes(world.resourceNodes);
      setTotalSimulatedSeconds(world.totalSimulatedSeconds || 0);
      if (Array.isArray(world.chronicle)) {
        setChronicle(world.chronicle);
      }

      if (engineRef.current) {
        engineRef.current.hydratePersistentWorld(
          world.castleSegments,
          world.npcs,
          world.roomObjects,
          world.resources,
          world.resourceNodes,
        );
        engineRef.current.setActiveKingdom(world.activeKingdom || 'aurelia');
      }

      if (elapsedSeconds > 12 && offlineEvents.length > 0) {
        const mins = Math.max(1, Math.round(elapsedSeconds / 60));
        setOfflineNotice(
          `While you were away (${Math.round(elapsedSeconds)}s), ${offlineEvents.length} autonomous kingdom events occurred: ${offlineEvents[0]}`,
        );
        fetch('/api/sandbox/chronicle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ elapsedMinutes: mins, events: offlineEvents }),
        })
          .then((r) => r.json())
          .then((d) => {
            if (d.chronicle) {
              setChronicle((prev) => [d.chronicle, ...prev].slice(0, 30));
            }
          })
          .catch(() => {});
      }
    },
    [],
  );

  // Initialize Three.js KingdomEngine once & hydrate persistent world from server
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const activeWorldId = worldIdRef.current;
    const saved = loadSavedSandbox(activeWorldId);
    const initCastles = saved ? saved.castleSegments : createInitialCastleSegments();
    const initNpcs = saved ? saved.npcs : createInitialNpcs();
    const initObjects = saved ? saved.roomObjects : createInitialRoomObjects();
    const initResources = saved ? saved.resources : createInitialKingdomResources();
    const initNodes = saved ? saved.resourceNodes : createInitialResourceNodes();

    if (saved) {
      setTurnNumber(saved.turnNumber || 1);
      setActiveKingdom(saved.activeKingdom || 'aurelia');
      setCastles(initCastles);
      setNpcs(initNpcs);
      setRoomObjects(initObjects);
      setResources(initResources);
      setResourceNodes(initNodes);
      setTotalSimulatedSeconds(saved.totalSimulatedSeconds || 0);
      if (Array.isArray(saved.chronicle)) {
        setChronicle(saved.chronicle);
      }
    }

    const engine = new KingdomEngine(
      mount,
      initCastles,
      initNpcs,
      initObjects,
      initResources,
      initNodes,
      {
        onCastlesUpdated: (nextCastles) => {
          setCastles(nextCastles);
          if (modeRef.current === 'multiplayer' && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({ type: 'castle:sync', castleSegments: nextCastles }),
            );
          }
        },
        onNpcsUpdated: (nextNpcs) => setNpcs(nextNpcs),
        onResourcesUpdated: (nextRes, nextNodes) => {
          setResources(nextRes);
          setResourceNodes(nextNodes);
        },
        onWorldEvent: (summary) => {
          setChronicle((prev) => [summary, ...prev].slice(0, 30));
        },
        onNpcSelected: (id) => setSelectedNpcId(id),
        onRoomObjectSelected: (id) => setSelectedRoomObjId(id),
        onRoomObjectUpdated: (obj) => {
          setRoomObjects((prev) => prev.map((o) => (o.id === obj.id ? obj : o)));
          if (modeRef.current === 'multiplayer' && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'mesh:upsert', object: obj }));
          }
        },
        onRoomObjectsUpdated: (objs) => setRoomObjects(objs),
        onBanterTriggered: (npc, tone, context, otherNpcName) => {
          triggerNpcBanter(npc, tone, context, otherNpcName, false);
        },
        onSpeechBubblesUpdated: (bubbles) => setSpeechBubbles(bubbles),
        onShotResolved: (_shooter, summary) => {
          setChronicle((prev) => [summary, ...prev].slice(0, 30));
        },
        onXrStateChanged: (active) => setXrActive(active),
      },
    );

    engineRef.current = engine;

    // Fetch authoritative persistent world from server (includes continuous background & catch-up progress)
    let cancelled = false;
    fetch(`/api/world/${encodeURIComponent(activeWorldId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.world || modeRef.current !== 'sandbox') return;
        applyServerWorldState(
          data.world as SandboxSaveState,
          Number(data.elapsedSeconds || 0),
          Array.isArray(data.offlineEvents) ? data.offlineEvents : [],
        );
      })
      .catch(() => {});

    // Check URL ?room= parameter
    const urlParams = new URLSearchParams(window.location.search);
    const roomParam = urlParams.get('room');
    if (roomParam) {
      setRoomId(roomParam.toUpperCase());
      setMultiplayerOpen(true);
    }

    return () => {
      cancelled = true;
      engine.dispose();
      engineRef.current = null;
    };
  }, [applyServerWorldState, triggerNpcBanter]);

  // Continuous Persistent Sandbox Sync (localStorage + Server Disk Persistence)
  useEffect(() => {
    const buildPayload = (): SandboxSaveState | null => {
      if (modeRef.current !== 'sandbox' || !engineRef.current) return null;
      return {
        version: 2,
        worldId: worldIdRef.current,
        savedAt: Date.now(),
        turnNumber,
        activeKingdom,
        totalSimulatedSeconds: totalSimRef.current,
        resources: engineRef.current.resources,
        resourceNodes: engineRef.current.resourceNodes,
        roomObjects: engineRef.current.roomObjects,
        castleSegments: engineRef.current.castles,
        npcs: engineRef.current.npcs,
        chronicle,
      };
    };

    const saveNow = () => {
      const payload = buildPayload();
      if (!payload) return;
      try {
        localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota issues
      }
      fetch(`/api/world/${encodeURIComponent(payload.worldId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {});
    };

    const saveOnUnload = () => {
      const payload = buildPayload();
      if (!payload) return;
      try {
        localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore
      }
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      navigator.sendBeacon?.(`/api/world/${encodeURIComponent(payload.worldId)}`, blob);
    };

    const timer = window.setInterval(() => {
      setTotalSimulatedSeconds((s) => s + 5);
      saveNow();
    }, 5000);
    window.addEventListener('beforeunload', saveOnUnload);
    return () => {
      clearInterval(timer);
      window.removeEventListener('beforeunload', saveOnUnload);
    };
  }, [turnNumber, activeKingdom, chronicle]);

  // Keyboard shortcuts for Gizmo (G/R/S)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'g' || e.key === 'G') {
        setGizmoMode('translate');
        engineRef.current?.setGizmoMode('translate');
      } else if (e.key === 'r' || e.key === 'R') {
        setGizmoMode('rotate');
        engineRef.current?.setGizmoMode('rotate');
      } else if (e.key === 's' || e.key === 'S') {
        setGizmoMode('scale');
        engineRef.current?.setGizmoMode('scale');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Autonomous AI Siege Turn (in Sandbox when Cinderhold's turn, or in Watch AI mode)
  useEffect(() => {
    if (mode !== 'sandbox') return;
    const isAiTurn = spectateAI || activeKingdom === 'cinderhold';
    if (!isAiTurn) return;

    const timer = window.setTimeout(() => {
      if (!engineRef.current) return;
      const weapons: SiegeWeaponType[] = ['trebuchet', 'deathray', 'ballista'];
      const projectiles: ProjectileType[] = [
        'flying_cow',
        'cheese_wheel',
        'royal_piano',
        'flaming_boulder',
        'bouncing_anvil',
        'slime_barrel',
      ];
      const aiAim: SiegeAimState = {
        weapon: weapons[Math.floor(Math.random() * weapons.length)],
        projectile: projectiles[Math.floor(Math.random() * projectiles.length)],
        azimuthDeg: Math.round((Math.random() - 0.5) * 34),
        elevationDeg: 38 + Math.round(Math.random() * 20),
        pulleyTension: 68 + Math.round(Math.random() * 28),
      };
      engineRef.current.fireSiegeWeapon(activeKingdom, aiAim);
      engineRef.current.consumeTurnEffects(activeKingdom);

      const nextK: KingdomId = activeKingdom === 'aurelia' ? 'cinderhold' : 'aurelia';
      setActiveKingdom(nextK);
      setTurnNumber((t) => t + 1);
      engineRef.current.setActiveKingdom(nextK);
    }, 3600);

    return () => clearTimeout(timer);
  }, [mode, activeKingdom, spectateAI, turnNumber]);

  const handleAimChange = (next: SiegeAimState) => {
    setAim(next);
    soundEngine.playPulleyCreak();
    engineRef.current?.setSiegeAim(next);
  };

  const handleFireWeapon = () => {
    engineRef.current?.fireSiegeWeapon(activeKingdom, aim);
    if (mode === 'multiplayer' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'siege:fire', kingdom: activeKingdom, aim }),
      );
    }
  };

  const handleEndTurn = () => {
    if (mode === 'multiplayer' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'turn:end' }));
      return;
    }
    engineRef.current?.consumeTurnEffects(activeKingdom);
    const next: KingdomId = activeKingdom === 'aurelia' ? 'cinderhold' : 'aurelia';
    setActiveKingdom(next);
    setTurnNumber((t) => t + 1);
    engineRef.current?.setActiveKingdom(next);
  };

  const handleSpawnRoomObject = (kind: RoomObjectKind) => {
    const labels: Record<RoomObjectKind, string> = {
      table_arena: 'Table',
      ramp: 'Living-Room Ramp',
      barricade: 'Cushion Barricade',
      mirror_pillar: 'Archimedes Mirror Prism',
      bridge: 'Timber Span Bridge',
      ottoman_block: 'Room Block',
      xr_mesh: 'XR Mesh',
    };
    const colors: Record<RoomObjectKind, string> = {
      table_arena: '#5a3d28',
      ramp: '#4b6884',
      barricade: '#735f52',
      mirror_pillar: '#9ee7ff',
      bridge: '#9c784c',
      ottoman_block: '#64748b',
      xr_mesh: '#38bdf8',
    };
    const scales: Record<RoomObjectKind, { x: number; y: number; z: number }> = {
      table_arena: { x: 2, y: 0.3, z: 2 },
      ramp: { x: 1.5, y: 0.45, z: 1.2 },
      barricade: { x: 0.7, y: 1.1, z: 1.5 },
      mirror_pillar: { x: 0.85, y: 1.55, z: 0.24 },
      bridge: { x: 2.0, y: 0.16, z: 0.85 },
      ottoman_block: { x: 1.0, y: 0.85, z: 1.0 },
      xr_mesh: { x: 1, y: 1, z: 1 },
    };

    const obj: RoomObject = {
      id: `room-${kind}-${Date.now()}`,
      kind,
      label: labels[kind],
      position: {
        x: (Math.random() - 0.5) * 1.8,
        y: 0.175,
        z: (Math.random() - 0.5) * 2.4,
      },
      rotation: {
        x: 0,
        y: (Math.random() - 0.5) * 0.6,
        z: kind === 'ramp' ? 0.28 : 0,
      },
      scale: scales[kind],
      color: colors[kind],
      editable: true,
      isReflective: kind === 'mirror_pillar',
      hp: 85,
      maxHp: 85,
      scorchLevel: 0,
    };

    engineRef.current?.upsertRoomObject(obj);
    engineRef.current?.selectRoomObject(obj.id);
    setRoomObjects((prev) => [...prev, obj]);

    if (mode === 'multiplayer' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'mesh:upsert', object: obj }));
    }
  };

  const handleDeleteSelectedRoomObj = () => {
    if (!selectedRoomObjId) return;
    engineRef.current?.deleteRoomObject(selectedRoomObjId);
    setRoomObjects((prev) => prev.filter((o) => o.id !== selectedRoomObjId || o.locked));
    if (mode === 'multiplayer' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'mesh:delete', id: selectedRoomObjId }));
    }
  };

  const handleEnterXR = async () => {
    if (!engineRef.current) return;
    const res = await engineRef.current.enterWebXR();
    if (!res.ok && res.reason) {
      setXrNotice(res.reason);
    }
  };

  const handleToggleWebcam = async () => {
    if (webcamActive) {
      const stream = videoRef.current?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((t) => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
      setWebcamActive(false);
      engineRef.current?.setPassthroughBackdropMode(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setWebcamActive(true);
      engineRef.current?.setPassthroughBackdropMode(true);
    } catch {
      setXrNotice('Camera access was blocked or unavailable. Continuing in Room-Scale Spatial Mesh mode.');
    }
  };

  const handleJoinMultiplayerRoom = (
    targetRoom: string,
    playerName: string,
    kingdom: KingdomId | 'spectator',
  ) => {
    wsRef.current?.close();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    setMode('multiplayer');
    setRoomId(targetRoom);
    setMyKingdom(kingdom);
    setSpectateAI(false);

    ws.onopen = () => {
      setWsConnected(true);
      ws.send(
        JSON.stringify({
          type: 'room:join',
          roomId: targetRoom,
          playerId: myPlayerIdRef.current,
          playerName,
          kingdom,
        }),
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'room:init') {
          const snap = msg.snapshot;
          setTurnNumber(snap.turnNumber);
          setActiveKingdom(snap.activeKingdom);
          setPlayers(snap.players);
          setCastles(snap.castleSegments);
          setRoomObjects(snap.roomObjects);
          if (engineRef.current) {
            engineRef.current.roomObjects = snap.roomObjects;
            engineRef.current.rebuildRoomObjects();
            engineRef.current.syncCastlesExternal(snap.castleSegments);
            engineRef.current.setActiveKingdom(snap.activeKingdom);
          }
        } else if (msg.type === 'room:presence') {
          setPlayers(msg.players || []);
        } else if (msg.type === 'mesh:upsert' && msg.object) {
          engineRef.current?.upsertRoomObject(msg.object);
          setRoomObjects((prev) => {
            const exists = prev.some((o) => o.id === msg.object.id);
            return exists
              ? prev.map((o) => (o.id === msg.object.id ? msg.object : o))
              : [...prev, msg.object];
          });
        } else if (msg.type === 'mesh:delete' && msg.id) {
          engineRef.current?.deleteRoomObject(msg.id);
          setRoomObjects((prev) => prev.filter((o) => o.id !== msg.id || o.locked));
        } else if (msg.type === 'siege:fire') {
          engineRef.current?.fireSiegeWeapon(msg.kingdom, msg.aim);
        } else if (msg.type === 'castle:sync' && Array.isArray(msg.castleSegments)) {
          setCastles(msg.castleSegments);
          engineRef.current?.syncCastlesExternal(msg.castleSegments);
        } else if (msg.type === 'turn:update') {
          setTurnNumber(msg.turnNumber);
          setActiveKingdom(msg.activeKingdom);
          engineRef.current?.setActiveKingdom(msg.activeKingdom);
        } else if (msg.type === 'npc:banter' && msg.entry) {
          setBanterLog((prev) => [msg.entry, ...prev].slice(0, 30));
          soundEngine.speakNpcLine(
            msg.entry.text,
            msg.entry.voiceName,
            msg.entry.voiceStyle,
            false,
          );
        }
      } catch {
        // Ignore malformed socket message
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
    };
  };

  const handleSwitchWorldRealm = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = sanitizeWorldId(realmInput);
    setWorldId(targetId);
    setRealmInput(targetId);
    try {
      localStorage.setItem(WORLD_ID_STORAGE_KEY, targetId);
    } catch {
      // Ignore
    }
    try {
      const res = await fetch(`/api/world/${encodeURIComponent(targetId)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.world) {
          applyServerWorldState(
            data.world as SandboxSaveState,
            Number(data.elapsedSeconds || 0),
            Array.isArray(data.offlineEvents) ? data.offlineEvents : [],
          );
        }
      }
    } catch {
      // Ignore offline fetch failure
    }
  };

  const handleResetSandbox = async () => {
    localStorage.removeItem(SANDBOX_STORAGE_KEY);
    try {
      const res = await fetch(`/api/world/${encodeURIComponent(worldId)}/reset`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.world) {
          applyServerWorldState(data.world as SandboxSaveState, 0, []);
          setOfflineNotice(null);
          setChronicleOpen(false);
          return;
        }
      }
    } catch {
      // Fall back to local reset
    }

    const freshCastles = createInitialCastleSegments();
    const freshNpcs = createInitialNpcs();
    const freshObjects = createInitialRoomObjects();
    const freshResources = createInitialKingdomResources();
    const freshNodes = createInitialResourceNodes();
    setCastles(freshCastles);
    setNpcs(freshNpcs);
    setRoomObjects(freshObjects);
    setResources(freshResources);
    setResourceNodes(freshNodes);
    setTotalSimulatedSeconds(0);
    setTurnNumber(1);
    setActiveKingdom('aurelia');
    setChronicle(['A fresh tabletop campaign has begun across both kingdoms!']);
    if (engineRef.current) {
      engineRef.current.hydratePersistentWorld(
        freshCastles,
        freshNpcs,
        freshObjects,
        freshResources,
        freshNodes,
      );
      engineRef.current.setActiveKingdom('aurelia');
    }
    setChronicleOpen(false);
  };

  const selectedNpc = npcs.find((n) => n.id === selectedNpcId) ?? null;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b0e14]">
      {/* Optional Desktop Camera Passthrough Layer */}
      <video
        ref={videoRef}
        playsInline
        muted
        className={`fixed inset-0 w-full h-full object-cover z-0 ${
          webcamActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* Dedicated WebGL Mount Container */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full z-10" />

      {/* Main HUD Overlay */}
      <KingdomHUD
        mode={mode}
        turnNumber={turnNumber}
        activeKingdom={activeKingdom}
        myKingdom={myKingdom}
        spectateAI={spectateAI}
        xrActive={xrActive}
        webcamActive={webcamActive}
        spatialWireframe={spatialWireframe}
        voiceMode={voiceMode}
        aim={aim}
        castles={castles}
        npcs={npcs}
        resources={resources}
        resourceNodes={resourceNodes}
        selectedRoomObjId={selectedRoomObjId}
        roomObjects={roomObjects}
        gizmoMode={gizmoMode}
        speechBubbles={speechBubbles}
        latestBanter={banterLog[0] ?? null}
        xrNotice={xrNotice}
        offlineNotice={offlineNotice}
        onDismissXrNotice={() => setXrNotice(null)}
        onDismissOfflineNotice={() => setOfflineNotice(null)}
        onEnterXR={handleEnterXR}
        onToggleWebcam={handleToggleWebcam}
        onToggleSpatialWireframe={() => {
          const next = !spatialWireframe;
          setSpatialWireframe(next);
          engineRef.current?.setShowSpatialWireframe(next);
        }}
        onCycleVoiceMode={() => {
          const next: VoiceMode =
            voiceMode === 'gemini' ? 'browser' : voiceMode === 'browser' ? 'muted' : 'gemini';
          setVoiceMode(next);
          soundEngine.setVoiceMode(next);
        }}
        onOpenMultiplayer={() => setMultiplayerOpen(true)}
        onOpenChronicle={() => setChronicleOpen(true)}
        onAimChange={handleAimChange}
        onFireWeapon={handleFireWeapon}
        onEndTurn={handleEndTurn}
        onToggleSpectateAI={() => setSpectateAI((s) => !s)}
        onSpawnRoomObject={handleSpawnRoomObject}
        onSetGizmoMode={(m) => {
          setGizmoMode(m);
          engineRef.current?.setGizmoMode(m);
        }}
        onDeleteSelectedRoomObj={handleDeleteSelectedRoomObj}
        onSelectNpc={(id) => engineRef.current?.selectNpc(id)}
        onCameraPreset={(p: CameraPreset) => engineRef.current?.setCameraPreset(p)}
      />

      {/* Dismissible NPC RPG Story & Goal Reassignment Drawer */}
      {selectedNpc && (
        <NpcStoryDrawer
          npc={selectedNpc}
          isGenerating={isGeneratingDialogue}
          onClose={() => engineRef.current?.selectNpc(null)}
          onChangeGoal={(npcId, goal: NpcGoal, lockedByPlayer = true) => {
            engineRef.current?.setNpcGoal(npcId, goal, lockedByPlayer);
          }}
          onInteract={(npc, actionLabel, toneHint, customMessage) => {
            triggerNpcBanter(
              npc,
              toneHint,
              actionLabel,
              undefined,
              true,
              customMessage,
            );
          }}
        />
      )}

      {/* Multiplayer & Game Mode Modal */}
      <MultiplayerModal
        isOpen={multiplayerOpen}
        mode={mode}
        roomId={roomId}
        myKingdom={myKingdom}
        players={players}
        wsConnected={wsConnected}
        onClose={() => setMultiplayerOpen(false)}
        onSwitchSinglePlayer={(nextMode) => {
          wsRef.current?.close();
          setWsConnected(false);
          setMode(nextMode);
          setMyKingdom('aurelia');
        }}
        onJoinRoom={handleJoinMultiplayerRoom}
      />

      {/* Royal Chronicle & Banter History Modal */}
      {chronicleOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Kingdom Chronicle and Banter Log"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4"
        >
          <div className="w-full max-w-lg max-h-[80vh] flex flex-col bg-[#0d121b] border border-white/15 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <ScrollText className="w-4 h-4 text-amber-400" />
                <h2 className="font-display text-lg font-semibold text-[#f3efe6]">
                  Kingdom Chronicle & Gossip
                </h2>
              </div>
              <button
                onClick={() => setChronicleOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
              {/* Persistent World Realm Selector & Resource Stockpiles */}
              <div className="p-3.5 rounded-lg bg-white/[0.03] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">
                    Persistent World: <span className="text-amber-300">{worldId}</span>
                  </span>
                  <span className="font-mono-tabular text-slate-400">
                    Elapsed {Math.round(totalSimulatedSeconds)}s
                  </span>
                </div>
                <form onSubmit={handleSwitchWorldRealm} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={realmInput}
                    onChange={(e) => setRealmInput(e.target.value)}
                    placeholder="Realm name (e.g. my-living-room)"
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#141b28] text-white border border-white/15 rounded-lg focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-xs font-medium bg-white/10 text-slate-100 border border-white/15 rounded-lg hover:border-amber-400 transition-colors whitespace-nowrap"
                  >
                    Load / Switch Realm
                  </button>
                </form>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300 font-mono-tabular pt-1">
                  <div>
                    <span className="text-sky-300 font-sans font-medium">Aurelia:</span>{' '}
                    Stone {Math.round(resources.aurelia.stone)} · Timber {Math.round(resources.aurelia.timber)} · Grease {Math.round(resources.aurelia.pulleyGrease)}%
                  </div>
                  <div>
                    <span className="text-rose-300 font-sans font-medium">Cinderhold:</span>{' '}
                    Stone {Math.round(resources.cinderhold.stone)} · Timber {Math.round(resources.cinderhold.timber)} · Grease {Math.round(resources.cinderhold.pulleyGrease)}%
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-amber-300">
                  Persistent Sandbox Events
                </div>
                <ul className="space-y-1.5">
                  {chronicle.map((entry, idx) => (
                    <li key={idx} className="text-xs text-slate-300 leading-relaxed">
                      • {entry}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 pt-4 border-t border-white/10">
                <div className="text-xs font-medium text-sky-300">
                  Recent Spoken Insults & Affection
                </div>
                {banterLog.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No banter recorded yet—fire a cow or click a villager!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {banterLog.slice(0, 10).map((b) => (
                      <div key={b.id} className="text-xs bg-white/[0.03] p-2.5 rounded-lg border border-white/8">
                        <span className={b.kingdom === 'aurelia' ? 'text-sky-400 font-medium' : 'text-rose-400 font-medium'}>
                          {b.npcName}
                        </span>
                        <span className="text-slate-500"> ({b.tone})</span>
                        <div className="text-slate-200 mt-0.5">
                          “{b.text.replace(/<[^>]+>/g, '')}”
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between px-5 py-3 border-t border-white/10 bg-white/[0.02]">
              <button
                onClick={handleResetSandbox}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-300 hover:text-rose-200 rounded-lg border border-rose-500/25 hover:bg-rose-500/15 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Sandbox World</span>
              </button>
              <button
                onClick={() => setChronicleOpen(false)}
                className="px-4 py-1.5 text-xs font-medium bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
