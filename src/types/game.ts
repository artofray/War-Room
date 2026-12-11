export type KingdomId = 'aurelia' | 'cinderhold';

export type GameMode = 'sandbox' | 'pvp_local' | 'multiplayer';

export type SiegeWeaponType = 'trebuchet' | 'deathray' | 'ballista';

export type ProjectileType =
  | 'flaming_boulder'
  | 'flying_cow'
  | 'cheese_wheel'
  | 'royal_piano'
  | 'slime_barrel'
  | 'bouncing_anvil';

export type RoomObjectKind =
  | 'table_arena'
  | 'ramp'
  | 'barricade'
  | 'mirror_pillar'
  | 'bridge'
  | 'ottoman_block'
  | 'xr_mesh';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RoomObject {
  id: string;
  kind: RoomObjectKind;
  label: string;
  position: Vec3;
  rotation: Vec3; // Euler radians
  scale: Vec3;
  color: string;
  editable: boolean;
  isReflective?: boolean;
  locked?: boolean;
  hp?: number;
  maxHp?: number;
  scorchLevel?: number;
}

export type ResourceNodeKind = 'stone_quarry' | 'timber_grove';

export interface ResourceNode {
  id: string;
  kingdom: KingdomId;
  kind: ResourceNodeKind;
  name: string;
  amount: number;
  maxAmount: number;
  regenPerSec: number;
  position: Vec3;
}

export interface KingdomResources {
  stone: number;
  maxStone: number;
  timber: number;
  maxTimber: number;
  morale: number; // 0..100
  pulleyGrease: number; // 0..100
  sabotagedTurns: number;
}

export type CastleSegmentKind =
  | 'keep'
  | 'tower_north'
  | 'tower_south'
  | 'gatehouse'
  | 'workshop';

export interface CastleSegment {
  id: string;
  kingdom: KingdomId;
  name: string;
  kind: CastleSegmentKind;
  hp: number;
  maxHp: number;
  position: Vec3;
  size: Vec3;
  scorchLevel: number; // 0..1
  beingRepairedBy?: string | null;
}

export type NpcRole = 'princess' | 'soldier' | 'maiden' | 'villager';

export type NpcGoal =
  | 'repair_castle'
  | 'patrol_guard'
  | 'court_romance'
  | 'gossip_rally'
  | 'sabotage_pulleys'
  | 'compose_poetry'
  | 'haul_supplies'
  | 'taunt_enemy'
  | 'guard_princess';

export type GeminiVoiceName = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

export interface NpcRelationship {
  targetId: string;
  targetName: string;
  sentiment: 'affection' | 'rivalry' | 'awkward' | 'loyal';
  score: number; // -100 to 100
}

export interface NpcMemoryEntry {
  id: string;
  timestamp: number;
  summary: string;
}

export interface NpcAgent {
  id: string;
  name: string;
  title: string;
  role: NpcRole;
  kingdom: KingdomId;
  personality: string;
  backstory: string;
  voiceName: GeminiVoiceName;
  voiceStyle: string;
  currentGoal: NpcGoal;
  goalProgress: number; // 0..100
  mood: 'ecstatic' | 'dramatic' | 'grumpy' | 'flirty' | 'panicked' | 'smug';
  affectionToPlayer: number; // -100 to 100
  position: Vec3;
  targetPos: Vec3;
  facingAngle: number;
  actionLabel: string;
  relationships: NpcRelationship[];
  memoryLog: NpcMemoryEntry[];
  lastLine: string;
  lastSpokenAt: number;
  carryingResource: boolean;
  carriedResourceType?: 'stone' | 'timber' | null;
  goalLockedByPlayer?: boolean;
  ragdollTimer: number;
  ragdollVel: Vec3;
}

export interface BanterEntry {
  id: string;
  npcId: string;
  npcName: string;
  role: NpcRole;
  kingdom: KingdomId;
  text: string;
  tone: 'insult' | 'affection' | 'panic' | 'repair' | 'story';
  timestamp: number;
  voiceName: GeminiVoiceName;
  voiceStyle: string;
}

export interface SiegeAimState {
  weapon: SiegeWeaponType;
  projectile: ProjectileType;
  azimuthDeg: number; // -65 to 65 relative to facing enemy
  elevationDeg: number; // 18 to 78
  pulleyTension: number; // 35 to 100%
}

export interface SandboxSaveState {
  version: number;
  worldId: string;
  savedAt: number;
  turnNumber: number;
  activeKingdom: KingdomId;
  totalSimulatedSeconds: number;
  resources: Record<KingdomId, KingdomResources>;
  resourceNodes: ResourceNode[];
  roomObjects: RoomObject[];
  castleSegments: CastleSegment[];
  npcs: NpcAgent[];
  chronicle: string[];
}

export interface MultiplayerPlayer {
  id: string;
  name: string;
  kingdom: KingdomId | 'spectator';
}

export interface MultiplayerRoomSnapshot {
  roomId: string;
  turnNumber: number;
  activeKingdom: KingdomId;
  players: MultiplayerPlayer[];
  roomObjects: RoomObject[];
  castleSegments: CastleSegment[];
}
