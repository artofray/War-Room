import type {
  CastleSegment,
  KingdomId,
  KingdomResources,
  NpcAgent,
  NpcGoal,
  ResourceNode,
  RoomObject,
  SandboxSaveState,
} from '../types/game';

export function simulateWorldElapsed(
  world: SandboxSaveState,
  elapsedSeconds: number,
): string[] {
  const events: string[] = [];
  if (elapsedSeconds <= 0.5) return events;

  // Cap single catch-up step to 6 hours so numbers remain balanced and readable
  const simSec = Math.min(elapsedSeconds, 6 * 3600);
  const steps = Math.max(1, Math.min(60, Math.ceil(simSec / 8)));
  const dt = simSec / steps;

  for (let s = 0; s < steps; s++) {
    // 1. Replenish all 3D Resource Nodes (Stone Quarries & Timber Groves)
    for (const node of world.resourceNodes) {
      if (node.amount < node.maxAmount) {
        node.amount = Math.min(node.maxAmount, node.amount + node.regenPerSec * dt);
      }
    }

    // 2. Passive grease recovery & morale drift
    for (const k of ['aurelia', 'cinderhold'] as KingdomId[]) {
      const res = world.resources[k];
      res.pulleyGrease = Math.min(100, res.pulleyGrease + dt * 0.25);
    }

    // 3. Autonomous NPC Objectives
    for (const npc of world.npcs) {
      const k = npc.kingdom;
      const enemy: KingdomId = k === 'aurelia' ? 'cinderhold' : 'aurelia';
      const res = world.resources[k];
      const enemyRes = world.resources[enemy];

      const workshop = world.castleSegments.find(
        (c) => c.kingdom === k && c.kind === 'workshop',
      );
      const workshopPenalty = workshop && workshop.hp < workshop.maxHp * 0.35 ? 0.55 : 1.0;
      const moraleBonus = 0.75 + (res.morale / 100) * 0.5;
      const effRate = workshopPenalty * moraleBonus;

      // Advance objective progress
      npc.goalProgress += dt * 4.2 * effRate;

      // Continuous repair / gather actions
      if (npc.currentGoal === 'repair_castle') {
        const damagedCastle = world.castleSegments
          .filter((c) => c.kingdom === k && c.hp < c.maxHp)
          .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];

        if (damagedCastle && (res.stone >= 1 || res.timber >= 1)) {
          const repairAmt = Math.min(
            damagedCastle.maxHp - damagedCastle.hp,
            dt * 2.8 * effRate,
          );
          const cost = repairAmt * 0.28;
          if (res.stone >= cost) {
            res.stone -= cost;
            damagedCastle.hp += repairAmt;
          } else if (res.timber >= cost) {
            res.timber -= cost;
            damagedCastle.hp += repairAmt;
          }
          damagedCastle.scorchLevel = Math.max(0, damagedCastle.scorchLevel - dt * 0.04);
        } else {
          // Also repair damaged room-scale structures!
          const damagedRoom = world.roomObjects.find(
            (r) => r.editable && r.maxHp && (r.hp ?? r.maxHp) < r.maxHp,
          );
          if (damagedRoom && damagedRoom.maxHp && res.timber >= 1) {
            const curHp = damagedRoom.hp ?? damagedRoom.maxHp;
            const repairAmt = Math.min(damagedRoom.maxHp - curHp, dt * 2.4 * effRate);
            res.timber = Math.max(0, res.timber - repairAmt * 0.25);
            damagedRoom.hp = curHp + repairAmt;
            damagedRoom.scorchLevel = Math.max(0, (damagedRoom.scorchLevel ?? 0) - dt * 0.04);
          }
        }
      } else if (npc.currentGoal === 'haul_supplies') {
        const stoneNode = world.resourceNodes.find(
          (n) => n.kingdom === k && n.kind === 'stone_quarry' && n.amount > 1,
        );
        const timberNode = world.resourceNodes.find(
          (n) => n.kingdom === k && n.kind === 'timber_grove' && n.amount > 1,
        );
        if (stoneNode && res.stone < res.maxStone) {
          const take = Math.min(stoneNode.amount, res.maxStone - res.stone, dt * 1.9);
          stoneNode.amount -= take;
          res.stone += take;
        }
        if (timberNode && res.timber < res.maxTimber) {
          const take = Math.min(timberNode.amount, res.maxTimber - res.timber, dt * 1.7);
          timberNode.amount -= take;
          res.timber += take;
        }
      }

      // Objective Completion Consequences
      if (npc.goalProgress >= 100) {
        npc.goalProgress = 0;
        const outcome = resolveGoalCompletion(
          npc,
          res,
          enemyRes,
          world.castleSegments,
          world.roomObjects,
          world.npcs,
        );
        if (outcome && events.length < 10) {
          events.push(outcome);
        }

        // Emergent autonomous objective switching (unless locked by player)
        if (!npc.goalLockedByPlayer) {
          npc.currentGoal = chooseNextAutonomousGoal(
            npc,
            res,
            world.castleSegments,
          );
        }
      }
    }
  }

  world.totalSimulatedSeconds = (world.totalSimulatedSeconds || 0) + simSec;
  world.savedAt = Date.now();
  return events;
}

export function resolveGoalCompletion(
  npc: NpcAgent,
  ownRes: KingdomResources,
  enemyRes: KingdomResources,
  castles: CastleSegment[],
  roomObjects: RoomObject[],
  allNpcs: NpcAgent[],
): string | null {
  const now = Date.now();
  let summary = '';

  switch (npc.currentGoal) {
    case 'repair_castle': {
      const target = castles.find((c) => c.kingdom === npc.kingdom && c.hp < c.maxHp);
      if (target && ownRes.stone >= 4) {
        ownRes.stone -= 4;
        target.hp = Math.min(target.maxHp, target.hp + 12);
        summary = `${npc.name} reinforced ${target.name} (+12 HP).`;
      } else {
        const roomTarget = roomObjects.find(
          (r) => r.editable && r.maxHp && (r.hp ?? r.maxHp) < r.maxHp,
        );
        if (roomTarget && roomTarget.maxHp && ownRes.timber >= 3) {
          ownRes.timber -= 3;
          roomTarget.hp = Math.min(roomTarget.maxHp, (roomTarget.hp ?? roomTarget.maxHp) + 12);
          summary = `${npc.name} patched ${roomTarget.label} (+12 HP).`;
        }
      }
      break;
    }

    case 'haul_supplies': {
      ownRes.stone = Math.min(ownRes.maxStone, ownRes.stone + 8);
      ownRes.timber = Math.min(ownRes.maxTimber, ownRes.timber + 6);
      ownRes.pulleyGrease = Math.min(100, ownRes.pulleyGrease + 6);
      summary = `${npc.name} delivered fresh quarry stone, timber & pulley butter.`;
      break;
    }

    case 'sabotage_pulleys': {
      const guarded = allNpcs.some(
        (n) =>
          n.kingdom !== npc.kingdom &&
          (n.currentGoal === 'patrol_guard' || n.currentGoal === 'guard_princess') &&
          Math.random() < 0.38,
      );
      if (guarded) {
        npc.mood = 'panicked';
        summary = `${npc.name} was chased off by enemy guards while sneaking near the pulleys!`;
      } else {
        enemyRes.pulleyGrease = Math.max(20, enemyRes.pulleyGrease - 22);
        enemyRes.sabotagedTurns = Math.min(3, enemyRes.sabotagedTurns + 1);
        npc.mood = 'smug';
        summary = `${npc.name} sabotaged enemy pulleys (-22% tension grease)!`;
      }
      break;
    }

    case 'court_romance': {
      ownRes.morale = Math.min(100, ownRes.morale + 7);
      npc.mood = 'flirty';
      if (npc.relationships.length > 0) {
        npc.relationships[0].score = Math.min(100, npc.relationships[0].score + 6);
      }
      summary = `${npc.name} sparked a scandalous tabletop romance (+7 Morale).`;
      break;
    }

    case 'gossip_rally':
    case 'compose_poetry': {
      ownRes.morale = Math.min(100, ownRes.morale + 6);
      npc.mood = 'ecstatic';
      summary = `${npc.name} rallied citizens with ${
        npc.currentGoal === 'compose_poetry' ? 'terrible poetry' : 'juicy gossip'
      } (+6 Morale).`;
      break;
    }

    case 'taunt_enemy': {
      enemyRes.morale = Math.max(15, enemyRes.morale - 5);
      npc.mood = 'dramatic';
      summary = `${npc.name} rattled the enemy with merciless royal insults (-5 Enemy Morale).`;
      break;
    }

    case 'guard_princess':
    case 'patrol_guard': {
      ownRes.morale = Math.min(100, ownRes.morale + 3);
      summary = `${npc.name} completed a vigilant perimeter patrol.`;
      break;
    }
  }

  if (summary) {
    npc.memoryLog.unshift({
      id: `mem-${now}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: now,
      summary,
    });
    npc.memoryLog = npc.memoryLog.slice(0, 8);
  }
  return summary || null;
}

export function chooseNextAutonomousGoal(
  npc: NpcAgent,
  res: KingdomResources,
  castles: CastleSegment[],
): NpcGoal {
  const anyDamaged = castles.some((c) => c.kingdom === npc.kingdom && c.hp < c.maxHp * 0.92);

  if (npc.role === 'villager') {
    if (res.stone < 18 || res.timber < 18) return 'haul_supplies';
    if (anyDamaged) return 'repair_castle';
    return Math.random() < 0.5 ? 'haul_supplies' : 'repair_castle';
  }
  if (npc.role === 'soldier') {
    const roll = Math.random();
    if (roll < 0.35) return 'guard_princess';
    if (roll < 0.7) return 'patrol_guard';
    return 'sabotage_pulleys';
  }
  if (npc.role === 'maiden') {
    const roll = Math.random();
    if (roll < 0.4) return 'court_romance';
    if (roll < 0.75) return 'gossip_rally';
    return 'compose_poetry';
  }
  // Princess
  return Math.random() < 0.65 ? 'taunt_enemy' : 'court_romance';
}
