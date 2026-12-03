/**
 * Room Service — Firebase Realtime Database Layer
 * Handles room creation/joining, player seats, game state transactions, chat, and reactions.
 */

import {
  db,
  isFirebaseConfigured,
  ref,
  set,
  get,
  update,
  remove,
  push,
  onValue,
  onChildAdded,
  onDisconnect,
  runTransaction,
  serverTimestamp,
  query,
  limitToLast
} from './firebase-config.js';
import {
  STARTING_CHIPS,
  MAX_PLAYERS,
  DEFAULT_SMALL_BLIND,
  DEFAULT_BIG_BLIND,
  DEFAULT_TURN_SECONDS,
  startNewHand,
  applyPlayerAction,
  applyTimeoutAction,
  foldPlayerIfInHand
} from './game-engine.js';
import {
  startPokDengHand,
  applyPokDengAction,
  applyPokDengTimeout
} from './games/pokdeng-engine.js';
import {
  startKaoKaeHand,
  applyKaoKaeAction,
  applyKaoKaeTimeout
} from './games/kaokae-engine.js';
import {
  startBlackjackHand,
  applyBlackjackAction,
  applyBlackjackTimeout
} from './games/blackjack-engine.js';

export const GAME_CATALOG = {
  poker: {
    id: 'poker',
    icon: '♠️',
    name: "Texas Hold'em",
    nameTh: "โป๊กเกอร์ (Texas Hold'em)",
    minPlayers: 2,
    desc: 'ไพ่ 2 ใบ + กองกลาง 5 ใบ • เก/ตาม/หมอบ/All-in'
  },
  pokdeng: {
    id: 'pokdeng',
    icon: '🎴',
    name: 'Pok Deng',
    nameTh: 'ป๊อกเด้ง',
    minPlayers: 2,
    desc: 'เจ้ามือหมุนเวียน • ลุ้นป๊อก 8/9 จั่วใบที่ 3 คูณเด้ง'
  },
  kaokae: {
    id: 'kaokae',
    icon: '🔥',
    name: 'Kao Kae',
    nameTh: 'เก้าเก',
    minPlayers: 2,
    desc: 'ไพ่ 3 ใบ • ลงต๋งแล้วเก/ลักไก่ วัดตอง-เรียง-เซียน-สี'
  },
  blackjack: {
    id: 'blackjack',
    icon: '🃏',
    name: 'Blackjack 21',
    nameTh: 'แบล็คแจ็ค 21',
    minPlayers: 1,
    desc: 'แข่งกับเจ้ามือ AI • จั่ว/อยู่/เบิ้ล 2 เท่า จ่าย 3:2'
  }
};

function assertFirebase() {
  if (!isFirebaseConfigured() || !db) {
    throw new Error(
      'ยังไม่ได้ตั้งค่า Firebase! กรุณาเปิดไฟล์ js/firebase-config.js แล้วใส่ค่า firebaseConfig ของคุณก่อนใช้งาน'
    );
  }
}

export function generatePlayerId() {
  const stored = sessionStorage.getItem('poker_player_id');
  if (stored) return stored;
  const id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  sessionStorage.setItem('poker_player_id', id);
  return id;
}

function random4DigitCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function findAvailableSeat(playersMap) {
  const taken = new Set(Object.values(playersMap || {}).map(p => p.seatIndex));
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (!taken.has(i)) return i;
  }
  return -1;
}

/**
 * Create a new 4-digit room and join as Host.
 */
export async function createRoom(playerId, playerName, gameType = 'poker') {
  assertFirebase();
  const cleanName = playerName.trim().slice(0, 16);
  if (!cleanName) throw new Error('กรุณากรอกชื่อผู้เล่น');
  const validGame = GAME_CATALOG[gameType] ? gameType : 'poker';

  let code = random4DigitCode();
  for (let attempt = 0; attempt < 8; attempt++) {
    const snap = await get(ref(db, `rooms/${code}/meta`));
    if (!snap.exists()) break;
    code = random4DigitCode();
  }

  const roomData = {
    meta: {
      code,
      hostId: playerId,
      gameType: validGame,
      status: 'lobby',
      startingChips: STARTING_CHIPS,
      smallBlind: DEFAULT_SMALL_BLIND,
      bigBlind: DEFAULT_BIG_BLIND,
      turnDurationSec: DEFAULT_TURN_SECONDS,
      createdAt: Date.now()
    },
    players: {
      [playerId]: {
        id: playerId,
        name: cleanName,
        seatIndex: 0,
        chips: STARTING_CHIPS,
        connected: true,
        joinedAt: Date.now()
      }
    }
  };

  await set(ref(db, `rooms/${code}`), roomData);
  setupDisconnectHandler(code, playerId);
  return code;
}

/**
 * Join an existing 4-digit room.
 */
export async function joinRoom(roomCode, playerId, playerName) {
  assertFirebase();
  const code = String(roomCode).trim();
  const cleanName = playerName.trim().slice(0, 16);
  if (!cleanName) throw new Error('กรุณากรอกชื่อผู้เล่น');
  if (!/^\d{4}$/.test(code)) throw new Error('รหัสห้องต้องเป็นตัวเลข 4 หลัก');

  const roomSnap = await get(ref(db, `rooms/${code}`));
  if (!roomSnap.exists()) {
    throw new Error(`ไม่พบห้องรหัส ${code}`);
  }

  const room = roomSnap.val();
  const players = room.players || {};

  // Re-joining if already in the room
  if (players[playerId]) {
    await update(ref(db, `rooms/${code}/players/${playerId}`), {
      name: cleanName,
      connected: true
    });
    setupDisconnectHandler(code, playerId);
    return code;
  }

  const playerCount = Object.keys(players).length;
  if (playerCount >= MAX_PLAYERS) {
    throw new Error(`ห้องเต็มแล้ว (สูงสุด ${MAX_PLAYERS} คน)`);
  }

  const seatIndex = findAvailableSeat(players);
  if (seatIndex === -1) {
    throw new Error('ไม่มีที่นั่งว่างในห้องนี้');
  }

  const startingChips = room.meta?.startingChips || STARTING_CHIPS;
  await set(ref(db, `rooms/${code}/players/${playerId}`), {
    id: playerId,
    name: cleanName,
    seatIndex,
    chips: startingChips,
    connected: true,
    joinedAt: Date.now()
  });

  setupDisconnectHandler(code, playerId);
  return code;
}

function setupDisconnectHandler(roomCode, playerId) {
  try {
    const connRef = ref(db, `rooms/${roomCode}/players/${playerId}/connected`);
    onDisconnect(connRef).set(false);
  } catch (err) {
    console.warn('onDisconnect setup failed:', err);
  }
}

/**
 * Leave room cleanly, transfer host if needed, and auto-fold if in an active hand.
 */
export async function leaveRoom(roomCode, playerId) {
  if (!db || !roomCode || !playerId) return;

  try {
    const roomSnap = await get(ref(db, `rooms/${roomCode}`));
    if (!roomSnap.exists()) return;
    const room = roomSnap.val();

    // Auto-fold if currently in an active Texas Hold'em hand
    if (
      room.game &&
      (!room.game.gameType || room.game.gameType === 'poker') &&
      room.game.phase !== 'showdown' &&
      room.game.playerStates?.[playerId]
    ) {
      const nextGame = foldPlayerIfInHand(room.game, playerId);
      await set(ref(db, `rooms/${roomCode}/game`), nextGame);
      await syncPlayerChipsFromGame(roomCode, nextGame);
    }

    await remove(ref(db, `rooms/${roomCode}/players/${playerId}`));

    const remaining = Object.values(room.players || {}).filter(p => p.id !== playerId);
    if (remaining.length === 0) {
      await remove(ref(db, `rooms/${roomCode}`));
    } else if (room.meta?.hostId === playerId) {
      remaining.sort((a, b) => a.seatIndex - b.seatIndex);
      await update(ref(db, `rooms/${roomCode}/meta`), { hostId: remaining[0].id });
    }
  } catch (err) {
    console.error('Error leaving room:', err);
  }
}

/**
 * Sync updated chips from game.playerStates back to rooms/{code}/players
 */
async function syncPlayerChipsFromGame(roomCode, game) {
  if (!game || !game.playerStates) return;
  const updates = {};
  for (const [pid, ps] of Object.entries(game.playerStates)) {
    updates[`rooms/${roomCode}/players/${pid}/chips`] = ps.chips;
  }
  if (Object.keys(updates).length > 0) {
    await update(ref(db), updates);
  }
}

/**
 * Host updates room settings while in Lobby (gameType, startingChips, blinds, turnDurationSec).
 */
export async function updateRoomSettings(
  roomCode,
  { gameType, startingChips, smallBlind, bigBlind, turnDurationSec }
) {
  assertFirebase();
  const updates = {};
  if (gameType && GAME_CATALOG[gameType]) {
    updates[`rooms/${roomCode}/meta/gameType`] = gameType;
  }
  if (typeof startingChips === 'number') {
    updates[`rooms/${roomCode}/meta/startingChips`] = startingChips;
    const snap = await get(ref(db, `rooms/${roomCode}/players`));
    if (snap.exists()) {
      for (const pid of Object.keys(snap.val())) {
        updates[`rooms/${roomCode}/players/${pid}/chips`] = startingChips;
      }
    }
  }
  if (typeof smallBlind === 'number') {
    updates[`rooms/${roomCode}/meta/smallBlind`] = smallBlind;
  }
  if (typeof bigBlind === 'number') {
    updates[`rooms/${roomCode}/meta/bigBlind`] = bigBlind;
  }
  if (typeof turnDurationSec === 'number') {
    updates[`rooms/${roomCode}/meta/turnDurationSec`] = turnDurationSec;
  }
  if (Object.keys(updates).length > 0) {
    await update(ref(db), updates);
  }
}

/**
 * Host returns the room to Lobby so they can switch games without kicking friends out.
 */
export async function returnToLobby(roomCode) {
  assertFirebase();
  await update(ref(db), {
    [`rooms/${roomCode}/meta/status`]: 'lobby',
    [`rooms/${roomCode}/game`]: null
  });
}

/**
 * Host kicks an offline/AFK player from the room.
 */
export async function kickPlayer(roomCode, targetPlayerId) {
  assertFirebase();
  await leaveRoom(roomCode, targetPlayerId);
}

/**
 * Host starts the game or deals the next hand (dispatches by meta.gameType).
 */
export async function dealHand(roomCode) {
  assertFirebase();
  const roomSnap = await get(ref(db, `rooms/${roomCode}`));
  if (!roomSnap.exists()) throw new Error('ไม่พบห้อง');
  const room = roomSnap.val();

  const players = room.players || {};
  const gameType = room.meta?.gameType || 'poker';
  const prevGame = room.game && (room.game.gameType || 'poker') === gameType ? room.game : null;
  const opts = {
    smallBlind: room.meta?.smallBlind || DEFAULT_SMALL_BLIND,
    bigBlind: room.meta?.bigBlind || DEFAULT_BIG_BLIND,
    turnDurationSec:
      typeof room.meta?.turnDurationSec === 'number'
        ? room.meta.turnDurationSec
        : DEFAULT_TURN_SECONDS
  };

  let newGame;
  if (gameType === 'pokdeng') {
    newGame = startPokDengHand(players, prevGame, opts);
  } else if (gameType === 'kaokae') {
    newGame = startKaoKaeHand(players, prevGame, opts);
  } else if (gameType === 'blackjack') {
    newGame = startBlackjackHand(players, prevGame, opts);
  } else {
    newGame = startNewHand(players, prevGame, opts);
    newGame.gameType = 'poker';
  }

  const updates = {
    [`rooms/${roomCode}/meta/status`]: 'playing',
    [`rooms/${roomCode}/game`]: newGame
  };
  for (const [pid, ps] of Object.entries(newGame.playerStates)) {
    updates[`rooms/${roomCode}/players/${pid}/chips`] = ps.chips;
  }

  await update(ref(db), updates);
}

/**
 * Reset all players' chips to room's startingChips and start fresh.
 */
export async function resetAllChips(roomCode) {
  assertFirebase();
  const roomSnap = await get(ref(db, `rooms/${roomCode}`));
  if (!roomSnap.exists()) return;
  const room = roomSnap.val();
  const players = room.players || {};
  const startingChips = room.meta?.startingChips || STARTING_CHIPS;
  const updates = {};
  for (const pid of Object.keys(players)) {
    updates[`rooms/${roomCode}/players/${pid}/chips`] = startingChips;
  }
  await update(ref(db), updates);
}

/**
 * Rebuy startingChips for a single busted player.
 */
export async function rebuyPlayer(roomCode, playerId) {
  assertFirebase();
  const metaSnap = await get(ref(db, `rooms/${roomCode}/meta/startingChips`));
  const startingChips = metaSnap.exists() ? metaSnap.val() : STARTING_CHIPS;
  await update(ref(db, `rooms/${roomCode}/players/${playerId}`), {
    chips: startingChips
  });
}

/**
 * Submit a turn action atomically using Firebase runTransaction.
 */
export async function submitAction(roomCode, playerId, action, targetTotalBet = 0) {
  assertFirebase();
  const gameRef = ref(db, `rooms/${roomCode}/game`);
  let finalGame = null;
  let actionError = null;

  await runTransaction(gameRef, currentGame => {
    if (!currentGame) return currentGame;
    try {
      const gType = currentGame.gameType || 'poker';
      let next;
      if (gType === 'pokdeng') {
        next = applyPokDengAction(currentGame, playerId, action, targetTotalBet);
      } else if (gType === 'kaokae') {
        next = applyKaoKaeAction(currentGame, playerId, action, targetTotalBet);
      } else if (gType === 'blackjack') {
        next = applyBlackjackAction(currentGame, playerId, action, targetTotalBet);
      } else {
        next = applyPlayerAction(currentGame, playerId, action, targetTotalBet);
      }
      finalGame = next;
      return next;
    } catch (err) {
      actionError = err;
      return undefined; // Abort transaction
    }
  });

  if (actionError) throw actionError;

  if (finalGame) {
    await syncPlayerChipsFromGame(roomCode, finalGame);
  }
}

/**
 * Atomically apply timeout auto-action when a player's turn timer expires.
 */
export async function submitTimeoutAction(roomCode, expectedTurnId) {
  assertFirebase();
  const gameRef = ref(db, `rooms/${roomCode}/game`);
  let finalGame = null;

  await runTransaction(gameRef, currentGame => {
    if (!currentGame || currentGame.phase === 'showdown') return undefined;
    if (currentGame.currentTurnId !== expectedTurnId) return undefined;
    if (!currentGame.turnDeadline || Date.now() < currentGame.turnDeadline - 400) {
      return undefined;
    }
    const gType = currentGame.gameType || 'poker';
    let next;
    if (gType === 'pokdeng') {
      next = applyPokDengTimeout(currentGame, expectedTurnId);
    } else if (gType === 'kaokae') {
      next = applyKaoKaeTimeout(currentGame, expectedTurnId);
    } else if (gType === 'blackjack') {
      next = applyBlackjackTimeout(currentGame, expectedTurnId);
    } else {
      next = applyTimeoutAction(currentGame, expectedTurnId);
    }
    finalGame = next;
    return next;
  });

  if (finalGame) {
    await syncPlayerChipsFromGame(roomCode, finalGame);
  }
}

/**
 * Winner reveals their hole cards after winning by fold ("โชว์ไพ่ขิงเพื่อน").
 */
export async function revealWinnerCards(roomCode, playerId) {
  assertFirebase();
  const gameRef = ref(db, `rooms/${roomCode}/game`);
  await runTransaction(gameRef, currentGame => {
    if (!currentGame || currentGame.phase !== 'showdown' || !currentGame.wonByFold) {
      return undefined;
    }
    const isWinner = (currentGame.winners || []).some(w => w.playerId === playerId);
    if (!isWinner || currentGame.revealedByWinner) return undefined;

    const winnerName = currentGame.playerStates?.[playerId]?.name || 'ผู้ชนะ';
    const log = [...(currentGame.actionLog || []), `👁️ ${winnerName} โชว์ไพ่ขิงเพื่อน!`].slice(-6);
    return {
      ...currentGame,
      revealedByWinner: true,
      actionLog: log,
      updatedAt: Date.now()
    };
  });
}

/**
 * Send a real-time chat message.
 */
export async function sendChatMessage(roomCode, senderId, senderName, text) {
  assertFirebase();
  const clean = text.trim().slice(0, 200);
  if (!clean) return;
  const chatRef = push(ref(db, `rooms/${roomCode}/chat`));
  await set(chatRef, {
    senderId,
    senderName,
    text: clean,
    timestamp: serverTimestamp()
  });
}

/**
 * Send an emoji reaction or quick chat taunt.
 * @param {'emoji'|'quickchat'} type
 */
export async function sendReaction(roomCode, senderId, senderName, type, content) {
  assertFirebase();
  const reactRef = push(ref(db, `rooms/${roomCode}/reactions`));
  await set(reactRef, {
    senderId,
    senderName,
    type,
    content,
    timestamp: Date.now()
  });
}

/**
 * Subscribe to room state (meta, players, game), chat messages, and live reactions.
 * Returns an unsubscribe function.
 */
export function subscribeToRoom(roomCode, { onRoomUpdate, onChatMessage, onReaction }) {
  assertFirebase();
  const unsubs = [];

  const metaRef = ref(db, `rooms/${roomCode}/meta`);
  const playersRef = ref(db, `rooms/${roomCode}/players`);
  const gameRef = ref(db, `rooms/${roomCode}/game`);

  const state = { meta: null, players: {}, game: null };

  unsubs.push(
    onValue(metaRef, snap => {
      state.meta = snap.val();
      onRoomUpdate({ ...state });
    })
  );
  unsubs.push(
    onValue(playersRef, snap => {
      state.players = snap.val() || {};
      onRoomUpdate({ ...state });
    })
  );
  unsubs.push(
    onValue(gameRef, snap => {
      state.game = snap.val();
      onRoomUpdate({ ...state });
    })
  );

  // Chat messages (last 60)
  const chatQuery = query(ref(db, `rooms/${roomCode}/chat`), limitToLast(60));
  unsubs.push(
    onChildAdded(chatQuery, snap => {
      const msg = snap.val();
      if (msg) onChatMessage({ id: snap.key, ...msg });
    })
  );

  // Live reactions (only fire for recent ones within last 5 seconds so old ones don't replay on join)
  const joinedAt = Date.now() - 2000;
  const reactQuery = query(ref(db, `rooms/${roomCode}/reactions`), limitToLast(15));
  unsubs.push(
    onChildAdded(reactQuery, snap => {
      const reaction = snap.val();
      if (reaction && reaction.timestamp >= joinedAt) {
        onReaction({ id: snap.key, ...reaction });
      }
    })
  );

  return () => {
    unsubs.forEach(fn => {
      try {
        fn();
      } catch (_) {}
    });
  };
}
