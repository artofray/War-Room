import React, { useState } from 'react';
import { Copy, Users, X } from 'lucide-react';
import type { GameMode, KingdomId, MultiplayerPlayer } from '../types/game';

interface MultiplayerModalProps {
  isOpen: boolean;
  mode: GameMode;
  roomId: string;
  myKingdom: KingdomId | 'spectator';
  players: MultiplayerPlayer[];
  wsConnected: boolean;
  onClose: () => void;
  onSwitchSinglePlayer: (mode: 'sandbox' | 'pvp_local') => void;
  onJoinRoom: (roomId: string, playerName: string, kingdom: KingdomId | 'spectator') => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  isOpen,
  mode,
  roomId,
  myKingdom,
  players,
  wsConnected,
  onClose,
  onSwitchSinglePlayer,
  onJoinRoom,
}) => {
  const [draftRoom, setDraftRoom] = useState(roomId || 'SIEGE1');
  const [playerName, setPlayerName] = useState('Lord Commander');
  const [selectedSide, setSelectedSide] = useState<KingdomId | 'spectator'>(myKingdom);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopy = () => {
    const url = `${window.location.origin}?room=${encodeURIComponent(draftRoom.toUpperCase())}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Game Mode and Multiplayer Room"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4"
    >
      <div className="w-full max-w-md bg-[#0d121b] border border-white/15 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Users className="w-4 h-4 text-amber-400" />
            <h2 className="font-display text-lg font-semibold text-[#f3efe6]">
              Game Mode & Multiplayer
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-sm">
          {/* Single Player / Local PvP */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-300">Single-Player & Local Play</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  onSwitchSinglePlayer('sandbox');
                  onClose();
                }}
                className={`py-2.5 px-3 text-xs font-medium rounded-lg border transition-colors text-left ${
                  mode === 'sandbox'
                    ? 'bg-amber-400/15 border-amber-400 text-amber-200'
                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                <div className="font-semibold">Persistent Sandbox</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  AI NPCs live & repair continuously
                </div>
              </button>
              <button
                onClick={() => {
                  onSwitchSinglePlayer('pvp_local');
                  onClose();
                }}
                className={`py-2.5 px-3 text-xs font-medium rounded-lg border transition-colors text-left ${
                  mode === 'pvp_local'
                    ? 'bg-amber-400/15 border-amber-400 text-amber-200'
                    : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                <div className="font-semibold">Pass & Play PvP</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Alternating turns on one screen
                </div>
              </button>
            </div>
          </div>

          {/* Real-Time WebSocket Multiplayer */}
          <div className="space-y-3 pt-4 border-t border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">
                Online WebSocket Multiplayer
              </span>
              <span className="text-xs text-slate-400">
                {mode === 'multiplayer' && wsConnected ? 'Connected' : 'Ready to connect'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Your Name</label>
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#141b28] text-white border border-white/15 rounded-lg focus:outline-none focus:border-amber-400"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Room Code</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={draftRoom}
                    onChange={(e) => setDraftRoom(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-xs font-mono-tabular bg-[#141b28] text-white border border-white/15 rounded-lg focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={handleCopy}
                    title="Copy Invite Link"
                    className="px-2.5 py-2 bg-white/5 border border-white/15 rounded-lg text-slate-300 hover:text-white"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                {copied && <div className="text-[11px] text-emerald-400 mt-1">Invite link copied</div>}
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Choose Kingdom</label>
              <div className="grid grid-cols-3 gap-2">
                {(['aurelia', 'cinderhold', 'spectator'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => setSelectedSide(side)}
                    className={`py-2 px-2 text-xs font-medium rounded-lg border capitalize transition-colors ${
                      selectedSide === side
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    {side === 'aurelia' ? 'Aurelia' : side === 'cinderhold' ? 'Cinderhold' : 'Spectator'}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onJoinRoom(draftRoom.trim() || 'SIEGE1', playerName.trim() || 'Commander', selectedSide);
                onClose();
              }}
              className="w-full py-2.5 px-4 text-xs font-semibold bg-amber-400 text-slate-950 rounded-lg hover:bg-amber-300 transition-colors"
            >
              Join Multiplayer Room
            </button>

            {mode === 'multiplayer' && players.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1">
                <div className="text-[11px] text-slate-400">
                  Players in Room {roomId} ({players.length})
                </div>
                <div className="space-y-1">
                  {players.map((p) => (
                    <div key={p.id} className="flex items-center justify-between text-xs text-slate-300">
                      <span>{p.name}</span>
                      <span className="text-slate-400 capitalize">{p.kingdom}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
