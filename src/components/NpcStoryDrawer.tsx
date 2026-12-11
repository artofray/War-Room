import React, { useState } from 'react';
import { Heart, MessageSquare, Sparkles, Swords, X } from 'lucide-react';
import { GOAL_LABELS } from '../data/npcs';
import type { NpcAgent, NpcGoal } from '../types/game';

interface NpcStoryDrawerProps {
  npc: NpcAgent;
  isGenerating: boolean;
  onClose: () => void;
  onChangeGoal: (npcId: string, goal: NpcGoal, lockedByPlayer?: boolean) => void;
  onInteract: (
    npc: NpcAgent,
    actionLabel: string,
    toneHint: 'insult' | 'affection' | 'story',
    customMessage?: string,
  ) => void;
}

const ALL_GOALS: NpcGoal[] = [
  'repair_castle',
  'guard_princess',
  'patrol_guard',
  'court_romance',
  'sabotage_pulleys',
  'gossip_rally',
  'compose_poetry',
  'haul_supplies',
  'taunt_enemy',
];

export const NpcStoryDrawer: React.FC<NpcStoryDrawerProps> = ({
  npc,
  isGenerating,
  onClose,
  onChangeGoal,
  onInteract,
}) => {
  const [customLine, setCustomLine] = useState('');

  const kingdomName = npc.kingdom === 'aurelia' ? 'Crown of Aurelia' : 'Duchy of Cinderhold';
  const kingdomAccent = npc.kingdom === 'aurelia' ? 'text-sky-400' : 'text-rose-400';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customLine.trim();
    if (!trimmed || isGenerating) return;
    onInteract(npc, `Player says: "${trimmed}"`, 'story', trimmed);
    setCustomLine('');
  };

  return (
    <aside
      aria-label="Character Story and Goal Inspector"
      className="fixed top-16 right-4 z-30 w-[360px] max-w-[92vw] max-h-[calc(100vh-140px)] flex flex-col bg-[#0d121b]/95 border border-white/12 rounded-xl shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-white/10">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className={kingdomAccent}>{kingdomName}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{npc.role}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{npc.mood}</span>
          </div>
          <h2 className="font-display text-lg font-semibold text-[#f3efe6] truncate mt-0.5">
            {npc.name}
          </h2>
          <p className="text-xs text-amber-300/90 truncate">{npc.title}</p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close character panel"
          className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4 text-sm">
        {/* Last Spoken Quote */}
        <div className="p-3 rounded-lg bg-white/[0.04] border border-white/8">
          <div className="text-xs text-slate-400 mb-1">Latest Spoken Remark</div>
          <p className="text-[#f3efe6] italic leading-relaxed">
            “{npc.lastLine.replace(/<[^>]+>/g, '')}”
          </p>
        </div>

        {/* Affection & Voice Metadata */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Affection Toward You</span>
            <span className="font-mono-tabular text-amber-300">{npc.affectionToPlayer} / 100</span>
          </div>
          <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{ width: `${Math.max(4, ((npc.affectionToPlayer + 100) / 200) * 100)}%` }}
            />
          </div>
          <div className="text-xs text-slate-400 pt-1">
            Voice Persona: {npc.voiceName} · {npc.actionLabel}
          </div>
        </div>

        {/* Backstory */}
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-300">Character Story</div>
          <p className="text-xs text-slate-300/90 leading-relaxed">{npc.backstory}</p>
          <p className="text-xs text-slate-400 leading-relaxed">{npc.personality}</p>
        </div>

        {/* Sandbox Objective Reassignment */}
        <div className="space-y-2 pt-2 border-t border-white/10">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="npc-goal-select" className="font-medium text-slate-300">
              Sandbox Objective (Autonomous AI)
            </label>
            <span className="font-mono-tabular text-amber-300">
              {Math.round(npc.goalProgress)}%
            </span>
          </div>
          <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-sky-400 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(3, npc.goalProgress))}%` }}
            />
          </div>
          <select
            id="npc-goal-select"
            value={npc.currentGoal}
            onChange={(e) => onChangeGoal(npc.id, e.target.value as NpcGoal, true)}
            className="w-full px-3 py-2 text-xs bg-[#141b28] text-[#f3efe6] border border-white/15 rounded-lg focus:outline-none focus:border-amber-400"
          >
            {ALL_GOALS.map((g) => (
              <option key={g} value={g}>
                {GOAL_LABELS[g]}
              </option>
            ))}
          </select>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              {npc.goalLockedByPlayer
                ? 'Locked to your assigned objective'
                : 'Auto-picks next objective on completion'}
            </span>
            <button
              type="button"
              onClick={() =>
                onChangeGoal(npc.id, npc.currentGoal, !npc.goalLockedByPlayer)
              }
              className="px-2 py-1 text-[11px] font-medium rounded-md border border-white/15 bg-white/[0.05] text-slate-200 hover:border-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              {npc.goalLockedByPlayer ? 'Allow Auto-Switch' : 'Lock Objective'}
            </button>
          </div>
        </div>

        {/* Quick Comedy Interactions (Triggers Gemini Dialogue + Realistic TTS) */}
        <div className="space-y-2 pt-2 border-t border-white/10">
          <div className="text-xs font-medium text-slate-300">Voice Interaction (Gemini TTS)</div>
          <div className="grid grid-cols-3 gap-2">
            <button
              disabled={isGenerating}
              onClick={() =>
                onInteract(npc, 'Flatter and shower them with dramatic affection', 'affection')
              }
              className="flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium rounded-lg bg-emerald-500/15 text-emerald-200 border border-emerald-500/25 hover:bg-emerald-500/25 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Heart className="w-3.5 h-3.5" />
              <span>Flirt</span>
            </button>
            <button
              disabled={isGenerating}
              onClick={() =>
                onInteract(npc, 'Mock their aim, armor, and royal dignity mercilessly', 'insult')
              }
              className="flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium rounded-lg bg-rose-500/15 text-rose-200 border border-rose-500/25 hover:bg-rose-500/25 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Swords className="w-3.5 h-3.5" />
              <span>Insult</span>
            </button>
            <button
              disabled={isGenerating}
              onClick={() =>
                onInteract(npc, 'Ask about their secret ambitions and current gossip', 'story')
              }
              className="flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium rounded-lg bg-amber-500/15 text-amber-200 border border-amber-500/25 hover:bg-amber-500/25 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Gossip</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={customLine}
              onChange={(e) => setCustomLine(e.target.value)}
              placeholder={`Say something to ${npc.name.split(' ')[0]}...`}
              className="flex-1 min-w-0 px-3 py-2 text-xs bg-[#141b28] text-white placeholder-slate-500 border border-white/15 rounded-lg focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={isGenerating || !customLine.trim()}
              className="px-3 py-2 text-xs font-medium bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>{isGenerating ? '...' : 'Talk'}</span>
            </button>
          </form>
        </div>

        {/* Memory Log */}
        <div className="space-y-1.5 pt-2 border-t border-white/10">
          <div className="text-xs font-medium text-slate-300">Living RPG Memory</div>
          <ul className="space-y-1">
            {npc.memoryLog.slice(0, 4).map((m) => (
              <li key={m.id} className="text-xs text-slate-400 leading-snug">
                • {m.summary}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </aside>
  );
};
