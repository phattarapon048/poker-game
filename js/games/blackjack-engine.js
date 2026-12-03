/**
 * Blackjack 21 (แบล็คแจ็ค) Game Engine — 1 to 6 players vs House AI Dealer
 * Phases: 'betting' -> 'playing' -> 'showdown'
 */

import {
  createDeck,
  shuffleDeck,
  DEFAULT_BIG_BLIND,
  DEFAULT_TURN_SECONDS
} from '../game-engine.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function pushLog(game, msg) {
  if (!game.actionLog) game.actionLog = [];
  game.actionLog.push(msg);
  if (game.actionLog.length > 6) game.actionLog = game.actionLog.slice(-6);
}

/**
 * Evaluate a Blackjack hand (A counts as 11 or 1).
 */
export function evaluateBlackjack(cards) {
  if (!cards || cards.length === 0) {
    return { total: 0, isSoft: false, isBlackjack: false, isBust: false, nameTh: '0 แต้ม', name: '0' };
  }
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const r = c[0];
    if (r === 'A') {
      total += 11;
      aces++;
    } else if (r === 'T' || r === 'J' || r === 'Q' || r === 'K') {
      total += 10;
    } else {
      total += Number(r) || 0;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  const isBlackjack = cards.length === 2 && total === 21;
  const isBust = total > 21;
  let nameTh = `${total} แต้ม`;
  if (isBlackjack) nameTh = 'Blackjack 21! (3:2)';
  else if (isBust) nameTh = `แต้มเกิน ${total} (Bust!)`;

  return {
    total,
    isSoft: aces > 0,
    isBlackjack,
    isBust,
    name: isBlackjack ? 'Blackjack!' : isBust ? `Bust (${total})` : `${total}`,
    nameTh
  };
}

/**
 * Start a new Blackjack round (enters 'betting' phase; supports 1–6 players).
 */
export function startBlackjackHand(playersMap, prevGame = null, options = {}) {
  const minBet = options.bigBlind || DEFAULT_BIG_BLIND;
  const turnDurationSec =
    typeof options.turnDurationSec === 'number'
      ? options.turnDurationSec
      : DEFAULT_TURN_SECONDS;

  const eligible = Object.values(playersMap || {})
    .filter(p => p && p.chips > 0)
    .sort((a, b) => a.seatIndex - b.seatIndex);

  if (eligible.length < 1) {
    throw new Error('ต้องมีผู้เล่นที่มีชิปอย่างน้อย 1 คน');
  }

  // Use 2 shuffled decks combined for rich multiplayer play
  const deck = shuffleDeck([...createDeck(), ...createDeck()]);
  const turnOrder = eligible.map(p => p.id);
  const playerStates = {};

  for (const p of eligible) {
    playerStates[p.id] = {
      id: p.id,
      name: p.name,
      seatIndex: p.seatIndex,
      chips: p.chips,
      holeCards: [],
      bet: 0,
      hasBet: false,
      stood: false,
      busted: false,
      doubled: false,
      lastAction: 'รอวางเดิมพัน',
      netChange: 0
    };
  }

  return {
    gameType: 'blackjack',
    handNumber: (prevGame?.handNumber || 0) + 1,
    phase: 'betting',
    minBet,
    smallBlind: Math.floor(minBet / 2),
    bigBlind: minBet,
    turnDurationSec,
    turnDeadline: null,
    showdownAt: null,
    deck,
    dealerCards: [],
    dealerEval: null,
    communityCards: [],
    dealerSeat: -1,
    turnOrder,
    playerStates,
    pot: 0,
    currentTurnId: null,
    winners: [],
    lastActionType: 'deal',
    actionLog: [`แบล็คแจ็ค 21 ตาที่ ${(prevGame?.handNumber || 0) + 1} • วางเดิมพันสู้กับเจ้ามือ`],
    updatedAt: Date.now()
  };
}

function dealBlackjackCards(game) {
  for (const pid of game.turnOrder) {
    const p = game.playerStates[pid];
    if (!p.hasBet) {
      const autoBet = Math.min(p.chips, game.minBet);
      p.chips -= autoBet;
      p.bet = autoBet;
      p.hasBet = true;
    }
    p.holeCards = [game.deck.pop(), game.deck.pop()];
    p.handResult = evaluateBlackjack(p.holeCards);
    if (p.handResult.isBlackjack) {
      p.stood = true;
      p.lastAction = 'Blackjack 21!';
    } else {
      p.lastAction = `แทง ${p.bet}`;
    }
  }

  game.dealerCards = [game.deck.pop(), game.deck.pop()];
  game.dealerEval = evaluateBlackjack([game.dealerCards[0]]); // visible up-card only during play
  game.pot = game.turnOrder.reduce((s, id) => s + (game.playerStates[id].bet || 0), 0);
  game.phase = 'playing';
  game.lastActionType = 'deal';
  pushLog(game, 'แจกไพ่ครบทุกคนแล้ว • เลือก จั่ว (Hit) / อยู่ (Stand) / เบิ้ล (Double)');

  advanceBlackjackTurn(game, null);
}

function advanceBlackjackTurn(game, lastActorId) {
  const startPos = lastActorId ? game.turnOrder.indexOf(lastActorId) + 1 : 0;
  for (let i = startPos; i < game.turnOrder.length; i++) {
    const pid = game.turnOrder[i];
    const p = game.playerStates[pid];
    if (p && !p.stood && !p.busted) {
      game.currentTurnId = pid;
      game.turnDeadline =
        game.turnDurationSec > 0 ? Date.now() + game.turnDurationSec * 1000 : null;
      return;
    }
  }

  resolveBlackjackShowdown(game);
}

function resolveBlackjackShowdown(game) {
  // House dealer reveals hole card and hits until 17+
  let dealerEval = evaluateBlackjack(game.dealerCards);
  const anyAlivePlayer = game.turnOrder.some(
    id => !game.playerStates[id].busted && !game.playerStates[id].handResult?.isBlackjack
  );

  while (anyAlivePlayer && dealerEval.total < 17 && game.deck.length > 0) {
    game.dealerCards.push(game.deck.pop());
    dealerEval = evaluateBlackjack(game.dealerCards);
  }
  game.dealerEval = dealerEval;

  const winners = [];
  for (const pid of game.turnOrder) {
    const p = game.playerStates[pid];
    const pe = evaluateBlackjack(p.holeCards);
    p.handResult = pe;

    if (pe.isBust) {
      p.netChange = -p.bet;
      p.lastAction = `Bust -${p.bet}`;
    } else if (pe.isBlackjack && !dealerEval.isBlackjack) {
      const profit = Math.floor(p.bet * 1.5);
      p.chips += p.bet + profit;
      p.netChange = profit;
      p.lastAction = `Blackjack! +${profit}`;
      winners.push({
        playerId: pid,
        name: p.name,
        amount: profit,
        handName: 'Blackjack 3:2',
        handNameTh: 'Blackjack 21! (จ่าย 3:2)',
        bestCards: []
      });
    } else if (dealerEval.isBlackjack && !pe.isBlackjack) {
      p.netChange = -p.bet;
      p.lastAction = `แพ้เจ้ามือ BJ -${p.bet}`;
    } else if (dealerEval.isBust || pe.total > dealerEval.total) {
      const profit = p.bet;
      p.chips += p.bet + profit;
      p.netChange = profit;
      p.lastAction = `ชนะ +${profit} (${pe.total} แต้ม)`;
      winners.push({
        playerId: pid,
        name: p.name,
        amount: profit,
        handName: `${pe.total} pts`,
        handNameTh: `${pe.total} แต้ม`,
        bestCards: []
      });
    } else if (pe.total === dealerEval.total) {
      p.chips += p.bet; // return original bet
      p.netChange = 0;
      p.lastAction = `เสมอ (${pe.total} แต้ม)`;
    } else {
      p.netChange = -p.bet;
      p.lastAction = `แพ้ -${p.bet} (${pe.total} แต้ม)`;
    }
  }

  game.phase = 'showdown';
  game.currentTurnId = null;
  game.turnDeadline = null;
  game.showdownAt = Date.now();
  game.lastActionType = 'win';
  game.winners = winners;

  const dealerText = dealerEval.isBust
    ? `เจ้ามือแต้มเกิน (${dealerEval.total})!`
    : `เจ้ามือได้ ${dealerEval.total} แต้ม`;
  const winSummary =
    winners.length > 0
      ? `ผู้ชนะ: ${winners.map(w => `${w.name} (+${w.amount})`).join(', ')}`
      : 'เจ้ามือกินเรียบ!';
  pushLog(game, `🏆 ${dealerText} • ${winSummary}`);
}

/**
 * Apply player action in Blackjack:
 * - 'bet' / 'force_deal' (during betting phase)
 * - 'hit' / 'stand' / 'double' (during playing phase)
 */
export function applyBlackjackAction(prevGame, playerId, action, amount = 0) {
  const game = clone(prevGame);
  if (!game.actionLog) game.actionLog = [];

  if (game.phase === 'betting') {
    if (action === 'force_deal') {
      dealBlackjackCards(game);
      game.updatedAt = Date.now();
      return game;
    }
    if (action !== 'bet') throw new Error('กรุณาวางเดิมพันก่อน');
    const p = game.playerStates[playerId];
    if (!p || p.hasBet) throw new Error('วางเดิมพันแล้ว');

    let bet = Math.floor(Number(amount) || game.minBet);
    if (bet < 10) bet = Math.min(p.chips, 10);
    if (bet > p.chips) bet = p.chips;

    p.chips -= bet;
    p.bet = bet;
    p.hasBet = true;
    p.lastAction = `แทง ${bet}`;
    game.pot = game.turnOrder.reduce((s, id) => s + (game.playerStates[id].bet || 0), 0);
    game.lastActionType = 'chip';
    pushLog(game, `${p.name} วางเดิมพัน ${bet} ชิป`);

    const allBet = game.turnOrder.every(id => game.playerStates[id].hasBet);
    if (allBet) {
      dealBlackjackCards(game);
    }
    game.updatedAt = Date.now();
    return game;
  }

  if (game.phase === 'playing') {
    if (game.currentTurnId !== playerId) throw new Error('ยังไม่ถึงตาของคุณ');
    const p = game.playerStates[playerId];
    if (!p || p.stood || p.busted) throw new Error('คุณจบตาแล้ว');

    if (action === 'hit') {
      p.holeCards.push(game.deck.pop());
      p.handResult = evaluateBlackjack(p.holeCards);
      game.lastActionType = 'deal';
      if (p.handResult.isBust) {
        p.busted = true;
        p.stood = true;
        p.lastAction = `Bust (${p.handResult.total})`;
        pushLog(game, `${p.name} จั่วได้ ${p.handResult.total} แต้ม (Bust!)`);
        game.updatedAt = Date.now();
        advanceBlackjackTurn(game, playerId);
        return game;
      } else if (p.handResult.total === 21) {
        p.stood = true;
        p.lastAction = '21 แต้ม!';
        pushLog(game, `${p.name} จั่วครบ 21 แต้ม!`);
        game.updatedAt = Date.now();
        advanceBlackjackTurn(game, playerId);
        return game;
      } else {
        p.lastAction = `จั่ว (${p.handResult.total} แต้ม)`;
        pushLog(game, `${p.name} จั่วไพ่ (${p.handResult.total} แต้ม)`);
        // Reset turn deadline for next Hit/Stand decision
        game.turnDeadline =
          game.turnDurationSec > 0 ? Date.now() + game.turnDurationSec * 1000 : null;
        game.updatedAt = Date.now();
        return game;
      }
    } else if (action === 'stand') {
      p.stood = true;
      p.handResult = evaluateBlackjack(p.holeCards);
      p.lastAction = `อยู่ (${p.handResult.total} แต้ม)`;
      game.lastActionType = 'check';
      pushLog(game, `${p.name} อยู่ (${p.handResult.total} แต้ม)`);
      game.updatedAt = Date.now();
      advanceBlackjackTurn(game, playerId);
      return game;
    } else if (action === 'double') {
      if (p.holeCards.length !== 2) throw new Error('Double Down ใช้ได้เฉพาะตอนมีไพ่ 2 ใบ');
      if (p.chips < p.bet) throw new Error('ชิปไม่พอสำหรับ Double Down');
      p.chips -= p.bet;
      p.bet *= 2;
      p.doubled = true;
      p.holeCards.push(game.deck.pop());
      p.handResult = evaluateBlackjack(p.holeCards);
      p.stood = true;
      if (p.handResult.isBust) p.busted = true;
      game.pot = game.turnOrder.reduce((s, id) => s + (game.playerStates[id].bet || 0), 0);
      game.lastActionType = 'chip';
      p.lastAction = p.busted ? `Double Bust (${p.handResult.total})` : `Double (${p.handResult.total})`;
      pushLog(game, `${p.name} เบิ้ล 2 เท่า! (${p.handResult.total} แต้ม)`);
      game.updatedAt = Date.now();
      advanceBlackjackTurn(game, playerId);
      return game;
    } else {
      throw new Error(`Unknown Blackjack action: ${action}`);
    }
  }

  throw new Error('ตานี้จบลงแล้ว');
}

export function applyBlackjackTimeout(prevGame, expectedTurnId) {
  if (!prevGame || prevGame.phase !== 'playing') return prevGame;
  if (prevGame.currentTurnId !== expectedTurnId) return prevGame;
  const next = applyBlackjackAction(prevGame, expectedTurnId, 'stand');
  if (next.playerStates?.[expectedTurnId]) {
    next.playerStates[expectedTurnId].lastAction = 'หมดเวลา (อยู่)';
  }
  return next;
}
