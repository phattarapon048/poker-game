/**
 * Kao Kae (เก้าเก) Game Engine — 2 to 6 players
 * 3-card Thai betting poker: Ante -> Betting Round (Fold/Check/Call/Bet/Raise/All-in) -> Showdown (with Side Pots)
 */

import {
  createDeck,
  shuffleDeck,
  DEFAULT_BIG_BLIND,
  DEFAULT_TURN_SECONDS,
  MIN_PLAYERS
} from '../game-engine.js';
import { RANK_VALUE } from '../hand-evaluator.js';

const SUIT_ORDER = { C: 1, D: 2, H: 3, S: 4 };

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function pushLog(game, msg) {
  if (!game.actionLog) game.actionLog = [];
  game.actionLog.push(msg);
  if (game.actionLog.length > 6) game.actionLog = game.actionLog.slice(-6);
}

function kaoKaePoints(card) {
  const r = card[0];
  if (r === 'A') return 1;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 0;
  return Number(r) || 0;
}

function isFaceCard(card) {
  return card[0] === 'J' || card[0] === 'Q' || card[0] === 'K';
}

function getStraightHigh(cards3) {
  const vals = cards3.map(c => RANK_VALUE[c[0]]).sort((a, b) => a - b);
  if (vals[2] - vals[1] === 1 && vals[1] - vals[0] === 1) {
    return vals[2]; // Q-K-A = 14 (highest)
  }
  // A-2-3 wheel
  if (vals[0] === 2 && vals[1] === 3 && vals[2] === 14) {
    return 3;
  }
  return 0;
}

function highestCardTieBreaker(cards3) {
  let best = 0;
  for (const c of cards3) {
    const val = RANK_VALUE[c[0]] * 10 + (SUIT_ORDER[c[1]] || 0);
    if (val > best) best = val;
  }
  return best;
}

/**
 * Evaluate a 3-card Kao Kae hand.
 * Ranking hierarchy (highest to lowest):
 *  5 = ตอง (Three of a Kind)
 *  4 = สเตรทฟลัช (Straight Flush)
 *  3 = เรียง (Straight)
 *  2 = เซียน (Three Face Cards J/Q/K)
 *  1 = สี (Flush — same suit)
 *  0 = แต้มปกติ (9 down to 0)
 */
export function evaluateKaoKae(cards3) {
  if (!cards3 || cards3.length !== 3) return null;

  const points = cards3.reduce((s, c) => s + kaoKaePoints(c), 0) % 10;
  const ranks = cards3.map(c => c[0]);
  const suits = cards3.map(c => c[1]);
  const allSameRank = ranks.every(r => r === ranks[0]);
  const allSameSuit = suits.every(s => s === suits[0]);
  const straightHigh = getStraightHigh(cards3);
  const kicker = highestCardTieBreaker(cards3);

  let category = 0;
  let primary = points;
  let name = `${points} Points`;
  let nameTh = `${points} แต้ม`;

  if (allSameRank) {
    category = 5;
    primary = RANK_VALUE[ranks[0]];
    name = 'Three of a Kind';
    nameTh = `ตอง ${ranks[0]}!`;
  } else if (straightHigh > 0 && allSameSuit) {
    category = 4;
    primary = straightHigh;
    name = 'Straight Flush';
    nameTh = 'สเตรทฟลัช!';
  } else if (straightHigh > 0) {
    category = 3;
    primary = straightHigh;
    name = 'Straight';
    nameTh = 'เรียง!';
  } else if (cards3.every(isFaceCard)) {
    category = 2;
    primary = 0;
    name = 'Three Face Cards';
    nameTh = 'เซียน (J-Q-K)!';
  } else if (allSameSuit) {
    category = 1;
    primary = points;
    name = `Flush (${points} pts)`;
    nameTh = `สี (${points} แต้ม)`;
  }

  const score = category * 1000000 + primary * 1000 + kicker;
  return {
    category,
    points,
    score,
    name,
    nameTh,
    bestCards: [...cards3]
  };
}

function findNextPlayerId(game, startIdx, predicate) {
  const order = game.turnOrder || [];
  const n = order.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (startIdx + offset) % n;
    const pid = order[idx];
    const ps = game.playerStates[pid];
    if (ps && predicate(ps)) return pid;
  }
  return null;
}

/**
 * Start a new Kao Kae hand (everyone posts Ante and gets 3 cards).
 */
export function startKaoKaeHand(playersMap, prevGame = null, options = {}) {
  const ante = options.bigBlind || DEFAULT_BIG_BLIND;
  const turnDurationSec =
    typeof options.turnDurationSec === 'number'
      ? options.turnDurationSec
      : DEFAULT_TURN_SECONDS;

  const eligible = Object.values(playersMap || {})
    .filter(p => p && p.chips > 0)
    .sort((a, b) => a.seatIndex - b.seatIndex);

  if (eligible.length < MIN_PLAYERS) {
    throw new Error('เก้าเกต้องมีผู้เล่นที่มีชิปอย่างน้อย 2 คน');
  }

  let dealerIdx = 0;
  if (prevGame && typeof prevGame.dealerSeat === 'number') {
    const nextIdx = eligible.findIndex(p => p.seatIndex > prevGame.dealerSeat);
    dealerIdx = nextIdx !== -1 ? nextIdx : 0;
  }

  const turnOrder = eligible.map(p => p.id);
  const deck = shuffleDeck(createDeck());
  const playerStates = {};
  let pot = 0;

  for (const p of eligible) {
    const paid = Math.min(p.chips, ante);
    const remaining = p.chips - paid;
    pot += paid;
    playerStates[p.id] = {
      id: p.id,
      name: p.name,
      seatIndex: p.seatIndex,
      chips: remaining,
      holeCards: [deck.pop(), deck.pop(), deck.pop()],
      currentBet: 0,
      totalContribution: paid,
      folded: false,
      allIn: remaining === 0,
      hasActed: false,
      lastAction: `ลงต๋ง ${paid}`
    };
  }

  const game = {
    gameType: 'kaokae',
    handNumber: (prevGame?.handNumber || 0) + 1,
    phase: 'betting',
    ante,
    smallBlind: Math.floor(ante / 2),
    bigBlind: ante,
    turnDurationSec,
    turnDeadline: null,
    showdownAt: null,
    deck,
    communityCards: [],
    dealerSeat: eligible[dealerIdx].seatIndex,
    turnOrder,
    playerStates,
    pot,
    currentBet: 0,
    minRaise: ante,
    currentTurnId: null,
    winners: [],
    wonByFold: false,
    revealedByWinner: false,
    lastActionType: 'deal',
    actionLog: [`เก้าเก ตาที่ ${(prevGame?.handNumber || 0) + 1} • ลงต๋งคนละ ${ante} ชิป`],
    updatedAt: Date.now()
  };

  const canAct = turnOrder.filter(id => !playerStates[id].allIn);
  if (canAct.length <= 1) {
    resolveKaoKaeShowdown(game);
  } else {
    game.currentTurnId = findNextPlayerId(game, dealerIdx, ps => !ps.folded && !ps.allIn);
    game.turnDeadline =
      turnDurationSec > 0 ? Date.now() + turnDurationSec * 1000 : null;
  }

  return game;
}

function resetOtherHasActed(game, actorId) {
  for (const id of game.turnOrder) {
    if (id !== actorId) {
      const other = game.playerStates[id];
      if (other && !other.folded && !other.allIn) other.hasActed = false;
    }
  }
}

export function applyKaoKaeAction(prevGame, playerId, action, targetTotalBet = 0) {
  const game = clone(prevGame);
  if (!game.actionLog) game.actionLog = [];
  if (game.phase === 'showdown') throw new Error('ตานี้จบลงแล้ว');
  if (game.currentTurnId !== playerId) throw new Error('ยังไม่ถึงตาของคุณ');

  const p = game.playerStates[playerId];
  if (!p || p.folded || p.allIn) throw new Error('ไม่สามารถดำเนินการได้');

  const toCall = Math.max(0, game.currentBet - p.currentBet);

  if (action === 'fold') {
    p.folded = true;
    p.hasActed = true;
    p.lastAction = 'หมอบ';
    game.lastActionType = 'fold';
    pushLog(game, `${p.name} หมอบ (Fold)`);
  } else if (action === 'check') {
    if (toCall > 0) throw new Error('ไม่สามารถเช็คได้ ต้องตามหรือหมอบ');
    p.hasActed = true;
    p.lastAction = 'ผ่าน';
    game.lastActionType = 'check';
    pushLog(game, `${p.name} ผ่าน (Check)`);
  } else if (action === 'call') {
    const added = Math.min(p.chips, toCall);
    p.chips -= added;
    p.currentBet += added;
    p.totalContribution += added;
    game.pot += added;
    p.hasActed = true;
    game.lastActionType = 'chip';
    if (p.chips === 0) {
      p.allIn = true;
      p.lastAction = `All-in (${p.currentBet})`;
      pushLog(game, `${p.name} เทหมดหน้าตัก All-in!`);
    } else {
      p.lastAction = `ตาม ${added}`;
      pushLog(game, `${p.name} ตาม ${added} ชิป`);
    }
  } else if (action === 'allin') {
    const added = p.chips;
    const newTotal = p.currentBet + added;
    p.chips = 0;
    p.currentBet = newTotal;
    p.totalContribution += added;
    game.pot += added;
    p.allIn = true;
    p.hasActed = true;
    game.lastActionType = 'chip';
    if (newTotal > game.currentBet) {
      const diff = newTotal - game.currentBet;
      if (diff >= game.minRaise) game.minRaise = diff;
      game.currentBet = newTotal;
      resetOtherHasActed(game, playerId);
    }
    p.lastAction = `All-in (${newTotal})`;
    pushLog(game, `${p.name} เทหมดหน้าตัก All-in (${newTotal})!`);
  } else if (action === 'bet' || action === 'raise') {
    const maxTotal = p.currentBet + p.chips;
    const minInc = Math.max(game.minRaise || game.bigBlind, game.bigBlind);
    const minTotal =
      game.currentBet === 0
        ? Math.min(maxTotal, game.bigBlind)
        : Math.min(maxTotal, game.currentBet + minInc);

    let desired = Math.floor(Number(targetTotalBet) || 0);
    if (desired < minTotal) desired = minTotal;
    if (desired > maxTotal) desired = maxTotal;

    const added = desired - p.currentBet;
    if (added <= 0) throw new Error('จำนวนชิปไม่ถูกต้อง');

    const wasBet = game.currentBet === 0;
    p.chips -= added;
    p.currentBet = desired;
    p.totalContribution += added;
    game.pot += added;
    p.hasActed = true;
    game.lastActionType = 'chip';

    if (desired > game.currentBet) {
      const diff = desired - game.currentBet;
      if (diff >= game.minRaise) game.minRaise = diff;
      game.currentBet = desired;
      resetOtherHasActed(game, playerId);
    }

    if (p.chips === 0) {
      p.allIn = true;
      p.lastAction = `All-in (${desired})`;
      pushLog(game, `${p.name} เทหมดหน้าตัก All-in (${desired})!`);
    } else {
      const label = wasBet ? 'เก' : 'เกเพิ่ม';
      p.lastAction = `${label} ${desired}`;
      pushLog(game, `${p.name} ${label}เป็น ${desired} ชิป`);
    }
  } else {
    throw new Error(`Unknown Kao Kae action: ${action}`);
  }

  game.updatedAt = Date.now();
  advanceKaoKaeState(game, playerId);
  return game;
}

function advanceKaoKaeState(game, lastActorId) {
  const nonFolded = game.turnOrder.filter(id => !game.playerStates[id].folded);
  if (nonFolded.length === 1) {
    const winnerId = nonFolded[0];
    const winner = game.playerStates[winnerId];
    const wonAmount = game.pot;
    winner.chips += wonAmount;
    game.phase = 'showdown';
    game.currentTurnId = null;
    game.turnDeadline = null;
    game.showdownAt = Date.now();
    game.wonByFold = true;
    game.revealedByWinner = false;
    game.lastActionType = 'win';
    game.winners = [
      {
        playerId: winnerId,
        name: winner.name,
        amount: wonAmount,
        handName: 'Won by Fold',
        handNameTh: 'ชนะเพราะทุกคนหมอบ',
        bestCards: []
      }
    ];
    pushLog(game, `🏆 ${winner.name} ชนะกองกลาง ${wonAmount} ชิป (ทุกคนหมอบ)`);
    return;
  }

  const activeBetting = nonFolded.filter(id => !game.playerStates[id].allIn);
  const roundComplete = activeBetting.every(id => {
    const ps = game.playerStates[id];
    return ps.hasActed && ps.currentBet === game.currentBet;
  });

  if (!roundComplete) {
    const lastIdx = game.turnOrder.indexOf(lastActorId);
    game.currentTurnId = findNextPlayerId(game, lastIdx, ps => !ps.folded && !ps.allIn);
    game.turnDeadline =
      game.turnDurationSec > 0 ? Date.now() + game.turnDurationSec * 1000 : null;
    return;
  }

  resolveKaoKaeShowdown(game);
}

function resolveKaoKaeShowdown(game) {
  const allPlayers = game.turnOrder.map(id => game.playerStates[id]);
  const contenders = allPlayers.filter(p => !p.folded);

  const handResults = {};
  for (const p of contenders) {
    const res = evaluateKaoKae(p.holeCards);
    handResults[p.id] = res;
    p.handResult = res;
  }

  // Side-pot slices for exact chip conservation
  const levels = [
    ...new Set(allPlayers.map(p => p.totalContribution).filter(v => v > 0))
  ].sort((a, b) => a - b);

  const winningsByPlayer = {};
  let prevLevel = 0;

  for (const level of levels) {
    let slicePot = 0;
    for (const p of allPlayers) {
      slicePot += Math.max(0, Math.min(p.totalContribution, level) - prevLevel);
    }
    prevLevel = level;
    if (slicePot <= 0) continue;

    const eligible = contenders.filter(p => p.totalContribution >= level);
    if (eligible.length === 0) continue;

    let bestScore = -1;
    let sliceWinners = [];
    for (const p of eligible) {
      const score = handResults[p.id].score;
      if (score > bestScore) {
        bestScore = score;
        sliceWinners = [p];
      } else if (score === bestScore) {
        sliceWinners.push(p);
      }
    }

    const share = Math.floor(slicePot / sliceWinners.length);
    let rem = slicePot % sliceWinners.length;
    for (const w of sliceWinners) {
      const extra = rem > 0 ? 1 : 0;
      if (rem > 0) rem--;
      winningsByPlayer[w.id] = (winningsByPlayer[w.id] || 0) + share + extra;
    }
  }

  const winnersList = [];
  for (const [pid, amount] of Object.entries(winningsByPlayer)) {
    const p = game.playerStates[pid];
    p.chips += amount;
    const hr = handResults[pid];
    winnersList.push({
      playerId: pid,
      name: p.name,
      amount,
      handName: hr.name,
      handNameTh: hr.nameTh,
      bestCards: hr.bestCards
    });
  }

  game.phase = 'showdown';
  game.currentTurnId = null;
  game.turnDeadline = null;
  game.showdownAt = Date.now();
  game.wonByFold = false;
  game.lastActionType = 'win';
  game.winners = winnersList;

  const summary = winnersList
    .map(w => `${w.name} (+${w.amount} ชิป • ${w.handNameTh})`)
    .join(', ');
  pushLog(game, `🏆 เปิดไพ่เก้าเก! ผู้ชนะ: ${summary}`);
}

export function applyKaoKaeTimeout(prevGame, expectedTurnId) {
  if (!prevGame || prevGame.phase === 'showdown') return prevGame;
  if (prevGame.currentTurnId !== expectedTurnId) return prevGame;
  const p = prevGame.playerStates?.[expectedTurnId];
  if (!p || p.folded || p.allIn) return prevGame;

  const toCall = Math.max(0, prevGame.currentBet - p.currentBet);
  const autoAction = toCall === 0 ? 'check' : 'fold';
  const next = applyKaoKaeAction(prevGame, expectedTurnId, autoAction);
  if (next.playerStates?.[expectedTurnId]) {
    next.playerStates[expectedTurnId].lastAction =
      autoAction === 'check' ? 'หมดเวลา (ผ่าน)' : 'หมดเวลา (หมอบ)';
  }
  return next;
}
