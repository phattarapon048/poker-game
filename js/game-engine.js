/**
 * Texas Hold'em Game Engine (Pure State Machine)
 * Handles deck shuffling, blinds, betting rounds, all-in & side pots, and showdown.
 */

import { RANKS, SUITS, evaluateBestHand } from './hand-evaluator.js';

export const STARTING_CHIPS = 1000;
export const DEFAULT_SMALL_BLIND = 10;
export const DEFAULT_BIG_BLIND = 20;
export const DEFAULT_TURN_SECONDS = 30;
export const AUTO_NEXT_HAND_SECONDS = 7;
export const MAX_PLAYERS = 6;
export const MIN_PLAYERS = 2;

export function createDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push(`${r}${s}`);
    }
  }
  return deck;
}

export function shuffleDeck(deck) {
  const arr = [...deck];
  for (let i = arr.length - 1; i > 0; i--) {
    let j;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const rand = new Uint32Array(1);
      crypto.getRandomValues(rand);
      j = rand[0] % (i + 1);
    } else {
      j = Math.floor(Math.random() * (i + 1));
    }
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function pushLog(game, msg) {
  if (!game.actionLog) game.actionLog = [];
  game.actionLog.push(msg);
  if (game.actionLog.length > 6) {
    game.actionLog = game.actionLog.slice(-6);
  }
}

/**
 * Find next player in turnOrder clockwise starting after `startIdx`
 * who satisfies `predicate(playerState)`.
 */
function findNextPlayerId(game, startIdx, predicate) {
  const order = game.turnOrder || [];
  const n = order.length;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (startIdx + offset) % n;
    const pid = order[idx];
    const ps = game.playerStates[pid];
    if (ps && predicate(ps)) {
      return pid;
    }
  }
  return null;
}

/**
 * Start a brand new hand of Texas Hold'em.
 * @param {Object} playersMap - room.players map { [id]: { id, name, seatIndex, chips } }
 * @param {Object|null} prevGame - previous game state (for rotating dealer & handNumber)
 * @param {Object} options - { smallBlind, bigBlind }
 */
export function startNewHand(playersMap, prevGame = null, options = {}) {
  const smallBlind = options.smallBlind || DEFAULT_SMALL_BLIND;
  const bigBlind = options.bigBlind || DEFAULT_BIG_BLIND;
  const turnDurationSec =
    typeof options.turnDurationSec === 'number'
      ? options.turnDurationSec
      : DEFAULT_TURN_SECONDS;

  const eligiblePlayers = Object.values(playersMap || {})
    .filter(p => p && p.chips > 0)
    .sort((a, b) => a.seatIndex - b.seatIndex);

  if (eligiblePlayers.length < MIN_PLAYERS) {
    throw new Error('ต้องมีผู้เล่นที่มีชิปอย่างน้อย 2 คนเพื่อเริ่มเกม');
  }

  const n = eligiblePlayers.length;
  const turnOrder = eligiblePlayers.map(p => p.id);

  // Rotate dealer button clockwise
  let dealerIdx = 0;
  if (prevGame && typeof prevGame.dealerSeat === 'number') {
    const nextIdx = eligiblePlayers.findIndex(p => p.seatIndex > prevGame.dealerSeat);
    dealerIdx = nextIdx !== -1 ? nextIdx : 0;
  }

  // Heads-up vs 3+ players blinds positioning
  const sbIdx = n === 2 ? dealerIdx : (dealerIdx + 1) % n;
  const bbIdx = n === 2 ? (dealerIdx + 1) % n : (dealerIdx + 2) % n;

  const deck = shuffleDeck(createDeck());
  const playerStates = {};

  for (const p of eligiblePlayers) {
    const c1 = deck.pop();
    const c2 = deck.pop();
    playerStates[p.id] = {
      id: p.id,
      name: p.name,
      seatIndex: p.seatIndex,
      chips: p.chips,
      holeCards: [c1, c2],
      currentBet: 0,
      totalContribution: 0,
      folded: false,
      allIn: false,
      hasActed: false,
      lastAction: ''
    };
  }

  const sbPlayer = playerStates[turnOrder[sbIdx]];
  const bbPlayer = playerStates[turnOrder[bbIdx]];

  const sbAmount = Math.min(sbPlayer.chips, smallBlind);
  sbPlayer.chips -= sbAmount;
  sbPlayer.currentBet = sbAmount;
  sbPlayer.totalContribution = sbAmount;
  sbPlayer.lastAction = `SB ${sbAmount}`;
  if (sbPlayer.chips === 0) sbPlayer.allIn = true;

  const bbAmount = Math.min(bbPlayer.chips, bigBlind);
  bbPlayer.chips -= bbAmount;
  bbPlayer.currentBet = bbAmount;
  bbPlayer.totalContribution = bbAmount;
  bbPlayer.lastAction = `BB ${bbAmount}`;
  if (bbPlayer.chips === 0) bbPlayer.allIn = true;

  const game = {
    handNumber: (prevGame?.handNumber || 0) + 1,
    phase: 'preflop',
    smallBlind,
    bigBlind,
    turnDurationSec,
    turnDeadline: null,
    showdownAt: null,
    deck,
    communityCards: [],
    dealerSeat: eligiblePlayers[dealerIdx].seatIndex,
    smallBlindSeat: sbPlayer.seatIndex,
    bigBlindSeat: bbPlayer.seatIndex,
    turnOrder,
    playerStates,
    pot: sbAmount + bbAmount,
    currentBet: Math.max(sbAmount, bbAmount),
    minRaise: bigBlind,
    currentTurnId: null,
    winners: [],
    wonByFold: false,
    revealedByWinner: false,
    lastActionType: 'deal',
    actionLog: [`เริ่มตาที่ ${(prevGame?.handNumber || 0) + 1} • Blinds ${smallBlind}/${bigBlind}`],
    updatedAt: Date.now()
  };

  // Determine first player to act pre-flop (left of BB; in heads-up, SB/Dealer acts first)
  const canActPlayers = turnOrder.filter(id => !playerStates[id].folded && !playerStates[id].allIn);
  if (canActPlayers.length <= 1) {
    // Everyone or all-but-one is already all-in from blinds -> run out board
    runOutToShowdown(game);
  } else {
    game.currentTurnId = findNextPlayerId(game, bbIdx, ps => !ps.folded && !ps.allIn);
    game.turnDeadline =
      turnDurationSec > 0 ? Date.now() + turnDurationSec * 1000 : null;
  }

  return game;
}

/**
 * Compute legal action limits for a player on their turn.
 */
export function getLegalActions(game, playerId) {
  if (!game || game.phase === 'showdown' || game.currentTurnId !== playerId) {
    return null;
  }
  const p = game.playerStates?.[playerId];
  if (!p || p.folded || p.allIn) return null;

  const toCall = Math.max(0, game.currentBet - p.currentBet);
  const canCheck = toCall === 0;
  const maxTotalBet = p.currentBet + p.chips;
  const callAmount = Math.min(p.chips, toCall);

  const minRaiseIncrement = Math.max(game.minRaise || game.bigBlind, game.bigBlind);
  const minRaiseTotal = game.currentBet === 0
    ? Math.min(maxTotalBet, game.bigBlind)
    : Math.min(maxTotalBet, game.currentBet + minRaiseIncrement);

  const canBetOrRaise = p.chips > toCall;

  return {
    canCheck,
    toCall,
    callAmount,
    canBetOrRaise,
    isRaise: game.currentBet > 0,
    minBetTotal: minRaiseTotal,
    maxBetTotal: maxTotalBet,
    playerChips: p.chips,
    playerCurrentBet: p.currentBet
  };
}

/**
 * Apply a player's turn action and return the next game state.
 * @param {Object} prevGame
 * @param {string} playerId
 * @param {'fold'|'check'|'call'|'bet'|'raise'|'allin'} action
 * @param {number} [targetTotalBet] - Total street bet when action is 'bet' or 'raise'
 */
export function applyPlayerAction(prevGame, playerId, action, targetTotalBet = 0) {
  const game = clone(prevGame);
  if (!game.communityCards) game.communityCards = [];
  if (!game.actionLog) game.actionLog = [];

  if (game.phase === 'showdown') {
    throw new Error('ตานี้จบลงแล้ว');
  }
  if (game.currentTurnId !== playerId) {
    throw new Error('ยังไม่ถึงตาของคุณ');
  }

  const p = game.playerStates[playerId];
  if (!p || p.folded || p.allIn) {
    throw new Error('ไม่สามารถดำเนินการได้');
  }

  const toCall = Math.max(0, game.currentBet - p.currentBet);

  if (action === 'fold') {
    p.folded = true;
    p.hasActed = true;
    p.lastAction = 'หมอบ';
    game.lastActionType = 'fold';
    pushLog(game, `${p.name} หมอบ (Fold)`);
  } else if (action === 'check') {
    if (toCall > 0) {
      throw new Error('ไม่สามารถเช็คได้ ต้องตามหรือหมอบ');
    }
    p.hasActed = true;
    p.lastAction = 'เช็ค';
    game.lastActionType = 'check';
    pushLog(game, `${p.name} เช็ค (Check)`);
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
      const raiseDiff = newTotal - game.currentBet;
      if (raiseDiff >= game.minRaise) {
        game.minRaise = raiseDiff;
      }
      game.currentBet = newTotal;
      resetOtherHasActed(game, playerId);
    }

    p.lastAction = `All-in (${newTotal})`;
    pushLog(game, `${p.name} เทหมดหน้าตัก All-in (${newTotal})!`);
  } else if (action === 'bet' || action === 'raise') {
    const maxTotal = p.currentBet + p.chips;
    const minRaiseInc = Math.max(game.minRaise || game.bigBlind, game.bigBlind);
    const minTotal = game.currentBet === 0
      ? Math.min(maxTotal, game.bigBlind)
      : Math.min(maxTotal, game.currentBet + minRaiseInc);

    let desired = Math.floor(Number(targetTotalBet) || 0);
    if (desired < minTotal) desired = minTotal;
    if (desired > maxTotal) desired = maxTotal;

    const added = desired - p.currentBet;
    if (added <= 0) {
      throw new Error('จำนวนชิปไม่ถูกต้อง');
    }

    const wasBet = game.currentBet === 0;
    p.chips -= added;
    p.currentBet = desired;
    p.totalContribution += added;
    game.pot += added;
    p.hasActed = true;
    game.lastActionType = 'chip';

    if (desired > game.currentBet) {
      const raiseDiff = desired - game.currentBet;
      if (raiseDiff >= game.minRaise) {
        game.minRaise = raiseDiff;
      }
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
    throw new Error(`Unknown action: ${action}`);
  }

  game.updatedAt = Date.now();
  advanceGameState(game, playerId);
  return game;
}

function resetOtherHasActed(game, actorId) {
  for (const id of game.turnOrder) {
    if (id !== actorId) {
      const other = game.playerStates[id];
      if (other && !other.folded && !other.allIn) {
        other.hasActed = false;
      }
    }
  }
}

function advanceGameState(game, lastActorId) {
  const nonFoldedIds = game.turnOrder.filter(id => !game.playerStates[id].folded);

  // 1. Only one player remaining -> wins pot by fold
  if (nonFoldedIds.length === 1) {
    const winnerId = nonFoldedIds[0];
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

  // 2. Check if current betting round is complete
  const activeBettingIds = nonFoldedIds.filter(id => !game.playerStates[id].allIn);
  const roundComplete = activeBettingIds.every(id => {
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

  // 3. Betting round is complete -> move to next street or showdown
  if (game.phase === 'river') {
    resolveShowdown(game);
    return;
  }

  // If <= 1 player can still bet (all others are all-in), run out remaining community cards
  if (activeBettingIds.length <= 1) {
    runOutToShowdown(game);
    return;
  }

  dealNextStreet(game);
}

function dealNextStreet(game) {
  if (!game.communityCards) game.communityCards = [];

  if (game.phase === 'preflop') {
    game.phase = 'flop';
    game.communityCards.push(game.deck.pop(), game.deck.pop(), game.deck.pop());
    pushLog(game, 'เปิดไพ่กองกลาง Flop (3 ใบ)');
  } else if (game.phase === 'flop') {
    game.phase = 'turn';
    game.communityCards.push(game.deck.pop());
    pushLog(game, 'เปิดไพ่กองกลาง Turn (ใบที่ 4)');
  } else if (game.phase === 'turn') {
    game.phase = 'river';
    game.communityCards.push(game.deck.pop());
    pushLog(game, 'เปิดไพ่กองกลาง River (ใบที่ 5)');
  }

  game.currentBet = 0;
  game.minRaise = game.bigBlind;

  for (const id of game.turnOrder) {
    const ps = game.playerStates[id];
    ps.currentBet = 0;
    ps.hasActed = false;
    if (!ps.folded && !ps.allIn) {
      ps.lastAction = '';
    }
  }

  // First to act post-flop is first active player clockwise after dealer
  const dealerIdx = game.turnOrder.findIndex(
    id => game.playerStates[id].seatIndex === game.dealerSeat
  );
  const startIdx = dealerIdx !== -1 ? dealerIdx : 0;
  game.currentTurnId = findNextPlayerId(game, startIdx, ps => !ps.folded && !ps.allIn);
  game.turnDeadline =
    game.turnDurationSec > 0 ? Date.now() + game.turnDurationSec * 1000 : null;
  game.lastActionType = 'deal';
}

function runOutToShowdown(game) {
  if (!game.communityCards) game.communityCards = [];
  while (game.communityCards.length < 5 && game.deck.length > 0) {
    game.communityCards.push(game.deck.pop());
  }
  resolveShowdown(game);
}

/**
 * Evaluate all non-folded hands, distribute main & side pots accurately.
 */
export function resolveShowdown(game) {
  const community = game.communityCards || [];
  const allPlayers = game.turnOrder.map(id => game.playerStates[id]);
  const contenders = allPlayers.filter(p => !p.folded);

  // Evaluate each contender's best 5-card hand
  const handResults = {};
  for (const p of contenders) {
    const evalRes = evaluateBestHand([...(p.holeCards || []), ...community]);
    handResults[p.id] = evalRes;
    p.handResult = evalRes;
  }

  // Build side-pot slices from unique positive totalContribution levels
  const levels = [
    ...new Set(allPlayers.map(p => p.totalContribution).filter(v => v > 0))
  ].sort((a, b) => a - b);

  // Determine clockwise order starting left of dealer for odd-chip distribution
  const dealerIdx = game.turnOrder.findIndex(
    id => game.playerStates[id].seatIndex === game.dealerSeat
  );
  const clockwiseFromLeftOfDealer = [];
  for (let offset = 1; offset <= game.turnOrder.length; offset++) {
    clockwiseFromLeftOfDealer.push(
      game.turnOrder[(dealerIdx + offset + game.turnOrder.length) % game.turnOrder.length]
    );
  }

  const winningsByPlayer = {};
  let prevLevel = 0;

  for (const level of levels) {
    let slicePot = 0;
    for (const p of allPlayers) {
      const contrib = Math.max(0, Math.min(p.totalContribution, level) - prevLevel);
      slicePot += contrib;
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

    // Sort slice winners clockwise from left of dealer for odd chip
    sliceWinners.sort(
      (a, b) => clockwiseFromLeftOfDealer.indexOf(a.id) - clockwiseFromLeftOfDealer.indexOf(b.id)
    );

    const share = Math.floor(slicePot / sliceWinners.length);
    let remainder = slicePot % sliceWinners.length;

    for (const w of sliceWinners) {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder--;
      const gain = share + extra;
      winningsByPlayer[w.id] = (winningsByPlayer[w.id] || 0) + gain;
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
  pushLog(game, `🏆 Showdown! ผู้ชนะ: ${summary}`);
}

/**
 * Apply automatic Check (if allowed) or Fold when a player's turn timer expires.
 */
export function applyTimeoutAction(prevGame, expectedTurnId) {
  if (!prevGame || prevGame.phase === 'showdown') return prevGame;
  if (prevGame.currentTurnId !== expectedTurnId) return prevGame;
  const p = prevGame.playerStates?.[expectedTurnId];
  if (!p || p.folded || p.allIn) return prevGame;

  const toCall = Math.max(0, prevGame.currentBet - p.currentBet);
  const autoAction = toCall === 0 ? 'check' : 'fold';
  const next = applyPlayerAction(prevGame, expectedTurnId, autoAction);
  if (next.playerStates?.[expectedTurnId]) {
    next.playerStates[expectedTurnId].lastAction =
      autoAction === 'check' ? 'หมดเวลา (เช็ค)' : 'หมดเวลา (หมอบ)';
  }
  pushLog(
    next,
    `⏱️ ${p.name} หมดเวลา — ${autoAction === 'check' ? 'เช็คอัตโนมัติ' : 'หมอบอัตโนมัติ'}`
  );
  return next;
}

/**
 * Force-fold a disconnected or leaving player if it's currently their turn.
 */
export function foldPlayerIfInHand(prevGame, playerId) {
  if (!prevGame || prevGame.phase === 'showdown') return prevGame;
  const ps = prevGame.playerStates?.[playerId];
  if (!ps || ps.folded) return prevGame;

  if (prevGame.currentTurnId === playerId) {
    return applyPlayerAction(prevGame, playerId, 'fold');
  }

  const game = clone(prevGame);
  game.playerStates[playerId].folded = true;
  game.playerStates[playerId].hasActed = true;
  game.playerStates[playerId].lastAction = 'ออกจากห้อง';
  pushLog(game, `${game.playerStates[playerId].name} ออกจากห้อง (หมอบอัตโนมัติ)`);

  const nonFoldedIds = game.turnOrder.filter(id => !game.playerStates[id].folded);
  if (nonFoldedIds.length === 1) {
    advanceGameState(game, playerId);
  }
  game.updatedAt = Date.now();
  return game;
}
