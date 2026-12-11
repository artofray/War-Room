import React, { useEffect, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Flame,
  Glasses,
  Move,
  RotateCw,
  Scale,
  ScrollText,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PROJECTILE_CATALOG, WEAPON_CATALOG } from '../data/npcs';
import type { VoiceMode } from '../audio/soundEngine';
import type { CameraPreset, GizmoMode, ScreenSpeechBubble } from '../scene/KingdomEngine';
import type {
  BanterEntry,
  CastleSegment,
  GameMode,
  KingdomId,
  KingdomResources,
  NpcAgent,
  ProjectileType,
  ResourceNode,
  RoomObject,
  RoomObjectKind,
  SiegeAimState,
  SiegeWeaponType,
} from '../types/game';

interface KingdomHUDProps {
  mode: GameMode;
  turnNumber: number;
  activeKingdom: KingdomId;
  myKingdom: KingdomId | 'spectator';
  spectateAI: boolean;
  xrActive: boolean;
  webcamActive: boolean;
  spatialWireframe: boolean;
  voiceMode: VoiceMode;
  aim: SiegeAimState;
  castles: CastleSegment[];
  npcs: NpcAgent[];
  resources: Record<KingdomId, KingdomResources>;
  resourceNodes: ResourceNode[];
  selectedRoomObjId: string | null;
  roomObjects: RoomObject[];
  gizmoMode: GizmoMode;
  speechBubbles: ScreenSpeechBubble[];
  latestBanter: BanterEntry | null;
  xrNotice: string | null;
  offlineNotice: string | null;
  onDismissXrNotice: () => void;
  onDismissOfflineNotice: () => void;
  onEnterXR: () => void;
  onToggleWebcam: () => void;
  onToggleSpatialWireframe: () => void;
  onCycleVoiceMode: () => void;
  onOpenMultiplayer: () => void;
  onOpenChronicle: () => void;
  onAimChange: (next: SiegeAimState) => void;
  onFireWeapon: () => void;
  onEndTurn: () => void;
  onToggleSpectateAI: () => void;
  onSpawnRoomObject: (kind: RoomObjectKind) => void;
  onSetGizmoMode: (mode: GizmoMode) => void;
  onDeleteSelectedRoomObj: () => void;
  onSelectNpc: (npcId: string) => void;
  onCameraPreset: (preset: CameraPreset) => void;
}

type DockTab = 'siege' | 'mesh' | 'cast' | 'camera';

export const KingdomHUD: React.FC<KingdomHUDProps> = ({
  mode,
  turnNumber,
  activeKingdom,
  myKingdom,
  spectateAI,
  xrActive,
  webcamActive,
  spatialWireframe,
  voiceMode,
  aim,
  castles,
  npcs,
  resources,
  resourceNodes,
  selectedRoomObjId,
  roomObjects,
  gizmoMode,
  speechBubbles,
  latestBanter,
  xrNotice,
  offlineNotice,
  onDismissXrNotice,
  onDismissOfflineNotice,
  onEnterXR,
  onToggleWebcam,
  onToggleSpatialWireframe,
  onCycleVoiceMode,
  onOpenMultiplayer,
  onOpenChronicle,
  onAimChange,
  onFireWeapon,
  onEndTurn,
  onToggleSpectateAI,
  onSpawnRoomObject,
  onSetGizmoMode,
  onDeleteSelectedRoomObj,
  onSelectNpc,
  onCameraPreset,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('siege');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((c) => !c);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const aurSegments = castles.filter((c) => c.kingdom === 'aurelia');
  const cinSegments = castles.filter((c) => c.kingdom === 'cinderhold');
  const aurHp = Math.round(aurSegments.reduce((s, c) => s + c.hp, 0));
  const aurMax = Math.max(1, Math.round(aurSegments.reduce((s, c) => s + c.maxHp, 0)));
  const cinHp = Math.round(cinSegments.reduce((s, c) => s + c.hp, 0));
  const cinMax = Math.max(1, Math.round(cinSegments.reduce((s, c) => s + c.maxHp, 0)));

  const canControlActiveTurn =
    mode !== 'multiplayer' || myKingdom === activeKingdom;

  const selectedRoomObj = roomObjects.find((o) => o.id === selectedRoomObjId);
  const aurRes = resources.aurelia;
  const cinRes = resources.cinderhold;
  const activeRes = resources[activeKingdom];
  const aurNodesPct = Math.round(
    (resourceNodes
      .filter((n) => n.kingdom === 'aurelia')
      .reduce((s, n) => s + n.amount, 0) /
      Math.max(
        1,
        resourceNodes
          .filter((n) => n.kingdom === 'aurelia')
          .reduce((s, n) => s + n.maxAmount, 0),
      )) *
      100,
  );
  const cinNodesPct = Math.round(
    (resourceNodes
      .filter((n) => n.kingdom === 'cinderhold')
      .reduce((s, n) => s + n.amount, 0) /
      Math.max(
        1,
        resourceNodes
          .filter((n) => n.kingdom === 'cinderhold')
          .reduce((s, n) => s + n.maxAmount, 0),
      )) *
      100,
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
      {/* Floating 3D-Projected NPC Speech Bubbles */}
      {speechBubbles.map((b) => (
        <button
          key={b.npcId}
          onClick={() => onSelectNpc(b.npcId)}
          style={{
            transform: `translate3d(${Math.round(b.x)}px, ${Math.round(b.y)}px, 0) translate(-50%, -100%)`,
          }}
          className="pointer-events-auto fixed top-0 left-0 max-w-[230px] px-3 py-2 rounded-lg bg-[#0d121b]/92 border border-white/18 text-left shadow-lg hover:border-amber-400 transition-colors"
        >
          <div className="text-[11px] font-semibold text-amber-300 truncate">{b.npcName}</div>
          <div className="text-xs text-[#f3efe6] leading-snug line-clamp-3">“{b.text}”</div>
        </button>
      ))}

      {/* Top Minimal Bar */}
      <header className="pointer-events-auto flex items-center justify-between gap-4 px-5 py-3 bg-[#0c1018]/90 border-b border-white/10">
        {/* Zone 1: Wordmark */}
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="font-display text-lg font-semibold tracking-tight text-[#f3efe6] whitespace-nowrap shrink-0">
            Tabletop Siege
          </h1>
          <span className="hidden sm:inline text-xs text-slate-400 whitespace-nowrap">
            {mode === 'sandbox'
              ? 'Persistent Sandbox'
              : mode === 'pvp_local'
                ? 'Local PvP'
                : 'Online Multiplayer'}
            {' · '}Turn {turnNumber}
          </span>
        </div>

        {/* Zone 2: Kingdom Integrity & Resource Readout */}
        <div className="hidden md:flex items-center gap-4 text-xs">
          <div className="flex flex-col items-end gap-0.5">
            <div className="flex items-center gap-2">
              <span
                className={`font-medium whitespace-nowrap ${
                  activeKingdom === 'aurelia' ? 'text-sky-300' : 'text-slate-300'
                }`}
              >
                Aurelia
              </span>
              <div className="w-20 h-2 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-all duration-300"
                  style={{ width: `${(aurHp / aurMax) * 100}%` }}
                />
              </div>
              <span className="font-mono-tabular text-slate-200">{aurHp}</span>
            </div>
            <div className="hidden xl:flex items-center gap-1.5 text-[10px] text-slate-400 font-mono-tabular whitespace-nowrap">
              <span>St {Math.round(aurRes.stone)}</span>
              <span aria-hidden="true">·</span>
              <span>Tm {Math.round(aurRes.timber)}</span>
              <span aria-hidden="true">·</span>
              <span>Mor {Math.round(aurRes.morale)}%</span>
              <span aria-hidden="true">·</span>
              <span>Nodes {aurNodesPct}%</span>
            </div>
          </div>

          <span className="text-slate-600">/</span>

          <div className="flex flex-col items-start gap-0.5">
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-slate-200">{cinHp}</span>
              <div className="w-20 h-2 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-rose-500 transition-all duration-300"
                  style={{ width: `${(cinHp / cinMax) * 100}%` }}
                />
              </div>
              <span
                className={`font-medium whitespace-nowrap ${
                  activeKingdom === 'cinderhold' ? 'text-rose-300' : 'text-slate-300'
                }`}
              >
                Cinderhold
              </span>
            </div>
            <div className="hidden xl:flex items-center gap-1.5 text-[10px] text-slate-400 font-mono-tabular whitespace-nowrap">
              <span>St {Math.round(cinRes.stone)}</span>
              <span aria-hidden="true">·</span>
              <span>Tm {Math.round(cinRes.timber)}</span>
              <span aria-hidden="true">·</span>
              <span>Mor {Math.round(cinRes.morale)}%</span>
              <span aria-hidden="true">·</span>
              <span>Nodes {cinNodesPct}%</span>
            </div>
          </div>
        </div>

        {/* Zone 3: Primary Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onCycleVoiceMode}
            title="Toggle Realistic Gemini TTS Voice Mode"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] text-slate-200 border border-white/10 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            {voiceMode === 'muted' ? (
              <VolumeX className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span className="hidden sm:inline">
              {voiceMode === 'gemini'
                ? 'Gemini TTS'
                : voiceMode === 'browser'
                  ? 'Fast Voice'
                  : 'Muted'}
            </span>
          </button>

          <button
            onClick={onOpenChronicle}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] text-slate-200 border border-white/10 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            <ScrollText className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden lg:inline">Chronicle</span>
          </button>

          <button
            onClick={onOpenMultiplayer}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] text-slate-200 border border-white/10 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
          >
            <Users className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden sm:inline">Mode & PvP</span>
          </button>

          <button
            onClick={onEnterXR}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
          >
            <Glasses className="w-3.5 h-3.5" />
            <span>{xrActive ? 'AR Active' : 'Quest 3S AR'}</span>
          </button>
        </div>
      </header>

      {/* Top-Left Compact Banter Callout + XR & Offline Catch-Up Notices */}
      <div className="pointer-events-none px-4 pt-3 flex flex-col items-start gap-2">
        {xrNotice && (
          <div className="pointer-events-auto max-w-sm px-3.5 py-2.5 rounded-lg bg-[#0d121b]/95 border border-amber-400/40 text-xs text-slate-200 flex items-start justify-between gap-3 shadow-lg">
            <span>{xrNotice}</span>
            <button
              onClick={onDismissXrNotice}
              className="text-amber-300 hover:text-white font-medium shrink-0"
            >
              OK
            </button>
          </div>
        )}

        {offlineNotice && (
          <div className="pointer-events-auto max-w-sm px-3.5 py-2.5 rounded-lg bg-[#0d121b]/95 border border-emerald-400/35 text-xs text-slate-200 flex items-start justify-between gap-3 shadow-lg">
            <span>{offlineNotice}</span>
            <button
              onClick={onDismissOfflineNotice}
              className="text-emerald-300 hover:text-white font-medium shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {latestBanter && (
          <button
            onClick={() => onSelectNpc(latestBanter.npcId)}
            className="pointer-events-auto max-w-xs px-3.5 py-2.5 rounded-lg bg-[#0d121b]/88 border border-white/12 text-left hover:border-amber-400/60 transition-colors shadow-lg"
          >
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <span
                className={
                  latestBanter.kingdom === 'aurelia' ? 'text-sky-400 font-medium' : 'text-rose-400 font-medium'
                }
              >
                {latestBanter.npcName}
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{latestBanter.tone}</span>
            </div>
            <p className="text-xs text-[#f3efe6] mt-0.5 leading-snug">
              “{latestBanter.text.replace(/<[^>]+>/g, '')}”
            </p>
          </button>
        )}
      </div>

      {/* Collapsible Bottom Control Dock (Zero Center Occlusion) */}
      <div className="pointer-events-none flex flex-col items-center pb-4 px-3">
        <div
          className="pointer-events-auto w-full max-w-[940px] transition-transform duration-200 ease-out"
          style={{
            transform: dockCollapsed ? 'translateY(calc(100% - 34px))' : 'translateY(0)',
          }}
        >
          {/* Collapse / Expand Tab */}
          <div className="flex justify-center">
            <button
              onClick={() => setDockCollapsed((c) => !c)}
              className="flex items-center gap-1.5 px-4 py-1 text-xs font-medium text-slate-200 bg-[#0d121b]/95 border border-b-0 border-white/15 rounded-t-lg hover:text-amber-300 transition-colors"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Show Controls (H)</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Hide Controls (H)</span>
                </>
              )}
            </button>
          </div>

          {/* Dock Container */}
          <div className="bg-[#0d121b]/94 border border-white/15 rounded-xl shadow-2xl p-3 space-y-3">
            {/* Tab Bar + Active Turn Indicator */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
              <div className="flex items-center gap-1 bg-white/[0.04] p-1 rounded-lg">
                {(
                  [
                    ['siege', 'Siege & Pulleys'],
                    ['mesh', 'Room-Scale Mesh'],
                    ['cast', 'Villagers & Royals'],
                    ['camera', 'Camera'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => setActiveTab(id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === id
                        ? 'bg-amber-400 text-slate-950'
                        : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 text-xs">
                <span className="text-slate-400">
                  Active:{' '}
                  <strong
                    className={
                      activeKingdom === 'aurelia' ? 'text-sky-300' : 'text-rose-300'
                    }
                  >
                    {activeKingdom === 'aurelia' ? 'Crown of Aurelia' : 'Duchy of Cinderhold'}
                  </strong>
                </span>
                {(activeRes.sabotagedTurns > 0 || activeRes.pulleyGrease < 60) && (
                  <span className="text-amber-300 font-medium whitespace-nowrap">
                    {activeRes.sabotagedTurns > 0
                      ? `Pulleys Sabotaged (${activeRes.sabotagedTurns}t)`
                      : `Low Grease (${Math.round(activeRes.pulleyGrease)}%)`}
                  </span>
                )}
                <button
                  onClick={onToggleSpectateAI}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                    spectateAI
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/[0.05] border-white/10 text-slate-300 hover:text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{spectateAI ? 'Auto-Battle On' : 'Watch AI Play'}</span>
                </button>
              </div>
            </div>

            {/* TAB 1: SIEGE & PULLEYS */}
            {activeTab === 'siege' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                {/* Weapon & Cargo */}
                <div className="lg:col-span-5 space-y-2">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['trebuchet', 'deathray', 'ballista'] as SiegeWeaponType[]).map((w) => (
                      <button
                        key={w}
                        onClick={() => onAimChange({ ...aim, weapon: w })}
                        className={`px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors truncate ${
                          aim.weapon === w
                            ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                            : 'bg-white/[0.04] border-white/10 text-slate-300 hover:bg-white/[0.08]'
                        }`}
                      >
                        {w === 'trebuchet'
                          ? 'Trebuchet'
                          : w === 'deathray'
                            ? 'Death Ray'
                            : 'Ballista'}
                      </button>
                    ))}
                  </div>

                  {aim.weapon !== 'deathray' ? (
                    <select
                      aria-label="Select Siege Projectile"
                      value={aim.projectile}
                      onChange={(e) =>
                        onAimChange({ ...aim, projectile: e.target.value as ProjectileType })
                      }
                      className="w-full px-3 py-1.5 text-xs bg-[#141b28] text-[#f3efe6] border border-white/15 rounded-lg focus:outline-none focus:border-amber-400"
                    >
                      {(Object.keys(PROJECTILE_CATALOG) as ProjectileType[]).map((key) => (
                        <option key={key} value={key}>
                          {PROJECTILE_CATALOG[key].label} — {PROJECTILE_CATALOG[key].comedyTag}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="px-3 py-1.5 text-xs text-sky-200 bg-sky-500/10 border border-sky-400/25 rounded-lg truncate">
                      {WEAPON_CATALOG.deathray.summary}
                    </div>
                  )}
                </div>

                {/* Aim & Pulley Tension Sliders */}
                <div className="lg:col-span-4 grid grid-cols-3 gap-2.5 text-xs">
                  <label className="space-y-1">
                    <div className="flex justify-between text-slate-400">
                      <span>Aim</span>
                      <span className="font-mono-tabular text-slate-200">{aim.azimuthDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={-55}
                      max={55}
                      value={aim.azimuthDeg}
                      onChange={(e) =>
                        onAimChange({ ...aim, azimuthDeg: Number(e.target.value) })
                      }
                      className="w-full accent-amber-400"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between text-slate-400">
                      <span>Angle</span>
                      <span className="font-mono-tabular text-slate-200">{aim.elevationDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={18}
                      max={75}
                      value={aim.elevationDeg}
                      onChange={(e) =>
                        onAimChange({ ...aim, elevationDeg: Number(e.target.value) })
                      }
                      className="w-full accent-amber-400"
                    />
                  </label>

                  <label className="space-y-1">
                    <div className="flex justify-between text-slate-400">
                      <span>Pulley</span>
                      <span className="font-mono-tabular text-slate-200">{aim.pulleyTension}%</span>
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={100}
                      value={aim.pulleyTension}
                      onChange={(e) =>
                        onAimChange({ ...aim, pulleyTension: Number(e.target.value) })
                      }
                      className="w-full accent-amber-400"
                    />
                  </label>
                </div>

                {/* Launch & End Turn */}
                <div className="lg:col-span-3 flex items-center gap-2">
                  <button
                    disabled={!canControlActiveTurn}
                    onClick={onFireWeapon}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    {aim.weapon === 'deathray' ? (
                      <>
                        <Flame className="w-3.5 h-3.5" />
                        <span>Fire Death Ray</span>
                      </>
                    ) : (
                      <>
                        <Crosshair className="w-3.5 h-3.5" />
                        <span>Launch Shot</span>
                      </>
                    )}
                  </button>
                  <button
                    disabled={!canControlActiveTurn}
                    onClick={onEndTurn}
                    className="py-2.5 px-3 text-xs font-medium bg-white/[0.08] text-slate-200 border border-white/15 rounded-lg hover:bg-white/15 disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    Next Turn
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2: ROOM-SCALE MESH EDITOR */}
            {activeTab === 'mesh' && (
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-400 mr-1">Add 3D Object:</span>
                  {(
                    [
                      ['ramp', 'Ramp'],
                      ['barricade', 'Barricade'],
                      ['mirror_pillar', 'Mirror Prism'],
                      ['bridge', 'Bridge'],
                      ['ottoman_block', 'Room Block'],
                    ] as [RoomObjectKind, string][]
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      onClick={() => onSpawnRoomObject(kind)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] text-slate-200 border border-white/12 hover:border-sky-400 transition-colors whitespace-nowrap"
                    >
                      + {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedRoomObj ? (
                    <>
                      <span className="text-xs text-sky-300 mr-1 truncate max-w-[180px]">
                        {selectedRoomObj.label}
                        {selectedRoomObj.maxHp
                          ? ` · ${Math.round(selectedRoomObj.hp ?? selectedRoomObj.maxHp)}/${selectedRoomObj.maxHp} HP`
                          : ''}
                      </span>
                      <button
                        onClick={() => onSetGizmoMode('translate')}
                        className={`p-1.5 rounded-md border ${
                          gizmoMode === 'translate'
                            ? 'bg-sky-500/25 border-sky-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                        title="Move (G)"
                      >
                        <Move className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onSetGizmoMode('rotate')}
                        className={`p-1.5 rounded-md border ${
                          gizmoMode === 'rotate'
                            ? 'bg-sky-500/25 border-sky-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                        title="Rotate (R)"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onSetGizmoMode('scale')}
                        className={`p-1.5 rounded-md border ${
                          gizmoMode === 'scale'
                            ? 'bg-sky-500/25 border-sky-400 text-white'
                            : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                        title="Scale (S)"
                      >
                        <Scale className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={onDeleteSelectedRoomObj}
                        className="p-1.5 rounded-md bg-rose-500/20 border border-rose-400/40 text-rose-200 hover:bg-rose-500/35"
                        title="Delete Selected"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400">
                      Click any block, ramp, or mirror in 3D to edit
                    </span>
                  )}

                  <button
                    onClick={onToggleSpatialWireframe}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      spatialWireframe
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-white/[0.04] border-white/10 text-slate-400'
                    }`}
                  >
                    Room Mesh Grid
                  </button>
                  <button
                    onClick={onToggleWebcam}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      webcamActive
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                        : 'bg-white/[0.04] border-white/10 text-slate-300'
                    }`}
                  >
                    {webcamActive ? 'Camera Passthrough On' : 'Desktop Camera AR'}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: VILLAGERS & ROYALS */}
            {activeTab === 'cast' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-1.5 max-h-28 overflow-y-auto pr-1">
                {npcs.map((npc) => (
                  <button
                    key={npc.id}
                    onClick={() => onSelectNpc(npc.id)}
                    className="px-2.5 py-1.5 text-left rounded-lg bg-white/[0.04] border border-white/10 hover:border-amber-400 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-medium truncate ${
                          npc.kingdom === 'aurelia' ? 'text-sky-300' : 'text-rose-300'
                        }`}
                      >
                        {npc.name}
                      </span>
                      <span className="text-[10px] font-mono-tabular text-amber-300 shrink-0">
                        {Math.round(npc.goalProgress)}%
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {npc.carryingResource && npc.carriedResourceType
                        ? `Carrying ${npc.carriedResourceType}`
                        : npc.actionLabel}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* TAB 4: CAMERA PRESETS */}
            {activeTab === 'camera' && (
              <div className="flex flex-wrap items-center gap-2">
                <Camera className="w-4 h-4 text-slate-400" />
                {(
                  [
                    ['overview', 'Tabletop Overview'],
                    ['aurelia', 'Aurelia Keep'],
                    ['cinderhold', 'Cinderhold'],
                    ['siege', 'Over-the-Trebuchet'],
                    ['center', 'No-Man’s Land'],
                  ] as [CameraPreset, string][]
                ).map(([preset, label]) => (
                  <button
                    key={preset}
                    onClick={() => onCameraPreset(preset)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.06] text-slate-200 border border-white/12 hover:border-amber-400 transition-colors whitespace-nowrap"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
