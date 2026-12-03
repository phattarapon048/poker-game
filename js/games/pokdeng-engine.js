/**
 * Pok Deng (ป๊อกเด้ง) Game Engine — 2 to 6 players
 * Phases: 'betting' -> 'playing' -> 'showdown'
 */

import {
  createDeck,
  shuffleDeck,
  DEFAULT_BIG_BLIND,
  DEFAULT_TURN_SECONDS,
  MIN_PLAYERS
} from '../game-engine.js';
import { RANK_VALUE } from '../hand-evaluator.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function pushLog(game, msg) {
  if (!game.actionLog) game.actionLog = [];
  game.actionLog.push(msg);
  if (game.actionLog.length > 6) game.actionLog = game.actionLog.slice(-6);
}

function pokCardPoints(card) {
  const r = card[0];
  if (r === 'A') return 1;
  if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') return 0;
  return Number(r) || 0;
}

function isThreeCardStraight(cards) {
  if (cards.length !== 3) return false;
  const vals = cards.map(c => RANK_VALUE[c[0]]).sort((a, b) => a - b);
  if (vals[2] - vals[1] === 1 && vals[1] - vals[0] === 1) return true;
  // A-2-3 wheel
  if (vals[0] === 2 && vals[1] === 3 && vals[2] === 14) return true;
  return false;
}

function isFaceCard(card) {
  return card[0] === 'J' || card[0] === 'Q' || card[0] === 'K';
}

/**
 * Evaluate a 2-card or 3-card Pok Deng hand.
 * Ranking tiers (category):
 *  6 = ป๊อก 9 (Pok 9)
 *  5 = ป๊อก 8 (Pok 8)
 *  4 = ตอง (Three of a Kind, 5x)
 *  3 = สเตรทฟลัช (Straight Flush, 5x)
 *  2 = เรียง (Straight, 3x)
 *  1 = เซียน (Three Face Cards J/Q/K, 3x)
 *  0 = แต้มปกติ (0-9 points)
 */
export function evaluatePokDeng(cards) {
  if (!cards || cards.length < 2) return null;

  const points = cards.reduce((s, c) => s + pokCardPoints(c), 0) % 10;
  const suits = cards.map(c => c[1]);
  const ranks = cards.map(c => c[0]);
  const allSameSuit = suits.every(s => s === suits[0]);
  const allSameRank = ranks.every(r => r === ranks[0]);

  // 2-card Pok 9 / Pok 8
  if (cards.length === 2 && (points === 9 || points === 8)) {
    const mult = allSameSuit || allSameRank ? 2 : 1;
    const dengText = mult === 2 ? ' สองเด้ง!' : '';
    const category = points === 9 ? 6 : 5;
    return {
      category,
      points,
      multiplier: mult,
      isPok: true,
      score: category * 100 + points,
      name: `Pok ${points}${mult === 2 ? ' (2x)' : ''}`,
      nameTh: `ป๊อก ${points}${dengText}`
    };
  }

  // 3-card special hands
  if (cards.length === 3) {
    if (allSameRank) {
      return {
        category: 4,
        points,
        multiplier: 5,
        isPok: false,
        score: 400 + RANK_VALUE[ranks[0]],
        name: 'Three of a Kind (5x)',
        nameTh: 'ตอง! (5 เด้ง)'
      };
    }
    const straight = isThreeCardStraight(cards);
    if (straight && allSameSuit) {
      return {
        category: 3,
        points,
        multiplier: 5,
        isPok: false,
        score: 300 + Math.max(...cards.map(c => RANK_VALUE[c[0]])),
        name: 'Straight Flush (5x)',
        nameTh: 'สเตรทฟลัช! (5 เด้ง)'
      };
    }
    if (straight) {
      return {
        category: 2,
        points,
        multiplier: 3,
        isPok: false,
        score: 200 + Math.max(...cards.map(c => RANK_VALUE[c[0]])),
        name: 'Straight (3x)',
        nameTh: 'เรียง! (3 เด้ง)'
      };
    }
    if (cards.every(isFaceCard)) {
      return {
        category: 1,
        points,
        multiplier: 3,
        isPok: false,
        score: 100,
        name: 'Three Face Cards (3x)',
        nameTh: 'เซียน! (3 เด้ง)'
      };
    }
  }

  // Normal points (0-9)
  let mult = 1;
  let dengLabel = '';
  if (cards.length === 2 && (allSameSuit || allSameRank)) {
    mult = 2;
    dengLabel = ' สองเด้ง';
  } else if (cards.length === 3 && allSameSuit) {
    mult = 3;
    dengLabel = ' สามเด้ง';
  }

  return {
    category: 0,
    points,
    multiplier: mult,
    isPok: false,
    score: points,
    name: `${points} pts${mult > 1 ? ` (${mult}x)` : ''}`,
    nameTh: `${points} แต้ม${dengLabel}`
  };
}

/**
 * Start a new Pok Deng round (enters 'betting' phase).
 */
export function startPokDengHand(playersMap, prevGame = null, options = {}) {
  const minBet = options.bigBlind || DEFAULT_BIG_BLIND;
  const turnDurationSec =
    typeof options.turnDurationSec === 'number'
      ? options.turnDurationSec
      : DEFAULT_TURN_SECONDS;

  const eligible = Object.values(playersMap || {})
    .filter(p => p && p.chips > 0)
    .sort((a, b) => a.seatIndex - b.seatIndex);

  if (eligible.length < MIN_PLAYERS) {
    throw new Error('ป๊อกเด้งต้องมีผู้เล่นที่มีชิปอย่างน้อย 2 คน');
  }

  // Rotate dealer clockwise
  let dealerIdx = 0;
  if (prevGame && typeof prevGame.dealerSeat === 'number') {
    const nextIdx = eligible.findIndex(p => p.seatIndex > prevGame.dealerSeat);
    dealerIdx = nextIdx !== -1 ? nextIdx : 0;
  }

  const dealer = eligible[dealerIdx];
  const turnOrder = eligible.map(p => p.id);
  const deck = shuffleDeck(createDeck());
  const playerStates = {};

  for (const p of eligible) {
    const isDealer = p.id === dealer.id;
    playerStates[p.id] = {
      id: p.id,
      name: p.name,
      seatIndex: p.seatIndex,
      chips: p.chips,
      isDealer,
      holeCards: [],
      bet: 0,
      hasBet: isDealer, // dealer does not place a bet
      stood: false,
      lastAction: isDealer ? '👑 เจ้ามือ' : 'รอวางเดิมพัน',
      netChange: 0
    };
  }

  return {
    gameType: 'pokdeng',
    handNumber: (prevGame?.handNumber || 0) + 1,
    phase: 'betting',
    minBet,
    smallBlind: Math.floor(minBet / 2),
    bigBlind: minBet,
    turnDurationSec,
    turnDeadline: null,
    showdownAt: null,
    deck,
    communityCards: [],
    dealerSeat: dealer.seatIndex,
    dealerId: dealer.id,
    turnOrder,
    playerStates,
    pot: 0,
    currentTurnId: null,
    winners: [],
    lastActionType: 'deal',
    actionLog: [`ป๊อกเด้ง ตาที่ ${(prevGame?.handNumber || 0) + 1} • เจ้ามือ: ${dealer.name}`],
    updatedAt: Date.now()
  };
}

function dealPokDengCards(game) {
  for (const pid of game.turnOrder) {
    const ps = game.playerStates[pid];
    // Auto-bet minimum if someone didn't bet before forced deal
    if (!ps.isDealer && !ps.hasBet) {
      const autoBet = Math.min(ps.chips, game.minBet);
      ps.bet = autoBet;
      ps.hasBet = true;
      ps.lastAction = `แทง ${autoBet}`;
    }
    ps.holeCards = [game.deck.pop(), game.deck.pop()];
    ps.handResult = evaluatePokDeng(ps.holeCards);
    if (ps.handResult.isPok) {
      ps.stood = true;
      ps.lastAction = ps.handResult.nameTh;
    } else if (!ps.isDealer) {
      ps.lastAction = `แทง ${ps.bet}`;
    }
  }

  game.pot = game.turnOrder.reduce((s, id) => s + (game.playerStates[id].bet || 0), 0);
  game.lastActionType = 'deal';

  const dealer = game.playerStates[game.dealerId];
  // If Dealer gets Pok 8 or Pok 9 -> instant showdown!
  if (dealer.handResult.isPok) {
    pushLog(game, `👑 เจ้ามือ ${dealer.name} ได้ ${dealer.handResult.nameTh}! เปิดไพ่ทันที`);
    resolvePokDengShowdown(game);
    return;
  }

  game.phase = 'playing';
  pushLog(game, 'แจกไพ่ครบทุกคนแล้ว • เลือกจั่วใบที่ 3 หรืออยู่');
  advancePokDengTurn(game, null);
}

function advancePokDengTurn(game, lastActorId) {
  // Non-dealers act clockwise starting left of dealer; dealer acts LAST
  const dealerIdx = game.turnOrder.indexOf(game.dealerId);
  const ordered = [];
  for (let offset = 1; offset < game.turnOrder.length; offset++) {
    ordered.push(game.turnOrder[(dealerIdx + offset) % game.turnOrder.length]);
  }
  ordered.push(game.dealerId);

  const startPos = lastActorId ? ordered.indexOf(lastActorId) + 1 : 0;
  for (let i = startPos; i < ordered.length; i++) {
    const pid = ordered[i];
    const ps = game.playerStates[pid];
    if (ps && !ps.stood) {
      game.currentTurnId = pid;
      game.turnDeadline =
        game.turnDurationSec > 0 ? Date.now() + game.turnDurationSec * 1000 : null;
      return;
    }
  }

  resolvePokDengShowdown(game);
}

function resolvePokDengShowdown(game) {
  const dealer = game.playerStates[game.dealerId];
  dealer.handResult = evaluatePokDeng(dealer.holeCards);

  const winners = [];
  let dealerNet = 0;

  for (const pid of game.turnOrder) {
    if (pid === game.dealerId) continue;
    const p = game.playerStates[pid];
    p.handResult = evaluatePokDeng(p.holeCards);

    if (p.handResult.score > dealer.handResult.score) {
      const owed = p.bet * p.handResult.multiplier;
      const actual = Math.min(dealer.chips, owed);
      dealer.chips -= actual;
      p.chips += actual;
      p.netChange = actual;
      dealerNet -= actual;
      p.lastAction = `ชนะ +${actual} (${p.handResult.nameTh})`;
      winners.push({
        playerId: pid,
        name: p.name,
        amount: actual,
        handName: p.handResult.name,
        handNameTh: p.handResult.nameTh,
        bestCards: []
      });
    } else if (p.handResult.score < dealer.handResult.score) {
      const owed = p.bet * dealer.handResult.multiplier;
      const actual = Math.min(p.chips, owed);
      p.chips -= actual;
      dealer.chips += actual;
      p.netChange = -actual;
      dealerNet += actual;
      p.lastAction = `แพ้ -${actual} (${p.handResult.nameTh})`;
    } else {
      p.netChange = 0;
      p.lastAction = `เสมอ (${p.handResult.nameTh})`;
    }
  }

  dealer.netChange = dealerNet;
  dealer.lastAction =
    dealerNet > 0
      ? `เจ้ามือได้ +${dealerNet} (${dealer.handResult.nameTh})`
      : dealerNet < 0
      ? `เจ้ามือเสีย ${dealerNet} (${dealer.handResult.nameTh})`
      : `เจ้ามือเสมอ (${dealer.handResult.nameTh})`;

  if (dealerNet > 0) {
    winners.unshift({
      playerId: dealer.id,
      name: `👑 ${dealer.name}`,
      amount: dealerNet,
      handName: dealer.handResult.name,
      handNameTh: dealer.handResult.nameTh,
      bestCards: []
    });
  }

  game.phase = 'showdown';
  game.currentTurnId = null;
  game.turnDeadline = null;
  game.showdownAt = Date.now();
  game.lastActionType = 'win';
  game.winners = winners;

  const summary =
    winners.length > 0
      ? winners.map(w => `${w.name} (+${w.amount})`).join(', ')
      : 'เสมอทุกขา!';
  pushLog(game, `🏆 เปิดไพ่ป๊อกเด้ง! ${summary}`);
}

/**
 * Apply player action in Pok Deng:
 * - 'bet' (during betting phase)
 * - 'force_deal' (host starts dealing during betting phase)
 * - 'draw' (draw 3rd card during playing phase)
 * - 'stand' (keep 2 cards during playing phase)
 */
export function applyPokDengAction(prevGame, playerId, action, amount = 0) {
  const game = clone(prevGame);
  if (!game.actionLog) game.actionLog = [];

  if (game.phase === 'betting') {
    if (action === 'force_deal') {
      dealPokDengCards(game);
      game.updatedAt = Date.now();
      return game;
    }
    if (action !== 'bet') throw new Error('กรุณาวางเดิมพันก่อน');
    const p = game.playerStates[playerId];
    if (!p || p.isDealer) throw new Error('เจ้ามือไม่ต้องวางเดิมพัน');

    let bet = Math.floor(Number(amount) || game.minBet);
    if (bet < 10) bet = Math.min(p.chips, 10);
    if (bet > p.chips) bet = p.chips;

    p.bet = bet;
    p.hasBet = true;
    p.lastAction = `แทง ${bet}`;
    game.pot = game.turnOrder.reduce((s, id) => s + (game.playerStates[id].bet || 0), 0);
    game.lastActionType = 'chip';
    pushLog(game, `${p.name} วางเดิมพัน ${bet} ชิป`);

    const allBet = game.turnOrder.every(id => game.playerStates[id].hasBet);
    if (allBet) {
      dealPokDengCards(game);
    }
    game.updatedAt = Date.now();
    return game;
  }

  if (game.phase === 'playing') {
    if (game.currentTurnId !== playerId) throw new Error('ยังไม่ถึงตาของคุณ');
    const p = game.playerStates[playerId];
    if (!p || p.stood) throw new Error('คุณจบตาแล้ว');

    if (action === 'draw') {
      if (p.holeCards.length >= 3) throw new Error('จั่วครบ 3 ใบแล้ว');
      p.holeCards.push(game.deck.pop());
      p.handResult = evaluatePokDeng(p.holeCards);
      p.stood = true;
      p.lastAction = 'จั่ว 1 ใบ';
      game.lastActionType = 'deal';
      pushLog(game, `${p.name} จั่วใบที่ 3`);
    } else if (action === 'stand') {
      p.stood = true;
      p.lastAction = 'อยู่ (ไม่จั่ว)';
      game.lastActionType = 'check';
      pushLog(game, `${p.name} อยู่ (ไม่จั่ว)`);
    } else {
      throw new Error(`Unknown Pok Deng action: ${action}`);
    }

    game.updatedAt = Date.now();
    advancePokDengTurn(game, playerId);
    return game;
  }

  throw new Error('ตานี้จบลงแล้ว');
}

export function applyPokDengTimeout(prevGame, expectedTurnId) {
  if (!prevGame || prevGame.phase !== 'playing') return prevGame;
  if (prevGame.currentTurnId !== expectedTurnId) return prevGame;
  const next = applyPokDengAction(prevGame, expectedTurnId, 'stand');
  if (next.playerStates?.[expectedTurnId]) {
    next.playerStates[expectedTurnId].lastAction = 'หมดเวลา (อยู่)';
  }
  return next;
}
