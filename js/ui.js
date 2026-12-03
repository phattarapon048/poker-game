/**
 * UI Renderer — DOM updates for Lobby, Poker Table, Cards, Turn Controls,
 * Floating Emojis, Quick Chat Speech Bubbles, and Chat Drawer.
 */

import { RANK_DISPLAY, SUIT_SYMBOL, evaluateBestHand } from './hand-evaluator.js';
import { getLegalActions, MAX_PLAYERS } from './game-engine.js';

const PHASE_LABEL = {
  preflop: 'PRE-FLOP',
  flop: 'FLOP',
  turn: 'TURN',
  river: 'RIVER',
  showdown: 'SHOWDOWN'
};

// Map of playerId -> visual seat position (0..5) for targeting reactions
const playerSeatPosMap = new Map();

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function showToast(message, isError = false) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast${isError ? ' toast-error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3000);
}

export function switchView(viewName) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add('active');
}

/**
 * Render playing card HTML string.
 */
function renderCardHtml(cardStr, { small = false, faceDown = false, highlight = false } = {}) {
  const sizeClass = small ? ' card-sm' : '';
  if (faceDown) {
    return `<div class="playing-card card-back${sizeClass}"></div>`;
  }
  if (!cardStr) {
    return `<div class="playing-card card-placeholder${sizeClass}"></div>`;
  }
  const rank = RANK_DISPLAY[cardStr[0]] || cardStr[0];
  const suit = cardStr[1];
  const symbol = SUIT_SYMBOL[suit] || suit;
  const isRed = suit === 'H' || suit === 'D';
  const hiClass = highlight ? ' card-highlight' : '';
  return `
    <div class="playing-card${sizeClass}${isRed ? ' red' : ''}${hiClass}">
      <span class="card-rank">${rank}</span>
      <span class="card-suit-center">${symbol}</span>
    </div>
  `;
}

/**
 * Render Lobby Screen
 */
export function renderLobby(roomState, myPlayerId) {
  const { meta, players } = roomState;
  if (!meta) return;

  const isHost = meta.hostId === myPlayerId;
  const startingChips = meta.startingChips || 1000;
  const sb = meta.smallBlind || 10;
  const bb = meta.bigBlind || 20;
  const turnSec = typeof meta.turnDurationSec === 'number' ? meta.turnDurationSec : 30;

  document.getElementById('lobby-room-code').textContent = meta.code;
  document.getElementById('lobby-starting-chips').textContent = startingChips.toLocaleString();
  document.getElementById('lobby-blinds').textContent = `${sb} / ${bb}`;
  document.getElementById('lobby-turn-time').textContent = turnSec > 0 ? `${turnSec} วิ` : 'ไม่จำกัด';

  // Host Room Settings Panel
  const settingsPanel = document.getElementById('lobby-settings');
  if (isHost) {
    settingsPanel.classList.remove('hidden');
    const chipsSel = document.getElementById('select-starting-chips');
    const blindsSel = document.getElementById('select-blinds');
    const turnSel = document.getElementById('select-turn-time');
    if (document.activeElement !== chipsSel) chipsSel.value = String(startingChips);
    if (document.activeElement !== blindsSel) blindsSel.value = `${sb},${bb}`;
    if (document.activeElement !== turnSel) turnSel.value = String(turnSec);
  } else {
    settingsPanel.classList.add('hidden');
  }

  const list = Object.values(players || {}).sort((a, b) => a.seatIndex - b.seatIndex);
  document.getElementById('lobby-player-count').textContent = `${list.length}/${MAX_PLAYERS}`;

  const ul = document.getElementById('lobby-player-list');
  ul.innerHTML = list
    .map(p => {
      const pIsHost = p.id === meta.hostId;
      const isMe = p.id === myPlayerId;
      const isOffline = p.connected === false;
      const onlineClass = isOffline ? ' offline' : '';
      const kickBtn =
        isHost && !isMe && isOffline
          ? `<button class="btn-kick" data-kick-id="${escapeHtml(p.id)}" title="เตะผู้เล่นที่หลุดออก">เตะออก</button>`
          : '';
      return `
        <li class="player-list-item">
          <div class="player-list-left">
            <span class="status-dot${onlineClass}"></span>
            <strong>${escapeHtml(p.name)}</strong>
            ${pIsHost ? '<span class="host-tag">👑 Host</span>' : ''}
            ${isMe ? '<span class="me-tag">คุณ</span>' : ''}
          </div>
          <div class="player-list-right">
            <span class="seat-chips">🪙 ${p.chips.toLocaleString()}</span>
            ${kickBtn}
          </div>
        </li>
      `;
    })
    .join('');

  const startBtn = document.getElementById('btn-start-game');
  const waitMsg = document.getElementById('lobby-wait-msg');

  if (isHost) {
    startBtn.classList.remove('hidden');
    waitMsg.classList.add('hidden');
    const canStart = list.length >= 2;
    startBtn.disabled = !canStart;
    startBtn.textContent = canStart
      ? `🚀 เริ่มเกม (${list.length} คน)`
      : '🚀 เริ่มเกม (ต้องมีอย่างน้อย 2 คน)';
  } else {
    startBtn.classList.add('hidden');
    waitMsg.classList.remove('hidden');
  }
}

/**
 * Ensure each seat element has dedicated .seat-content and .seat-fx-layer children
 * so animations survive game state re-renders.
 */
function ensureSeatStructure(seatEl) {
  let content = seatEl.querySelector('.seat-content');
  let fx = seatEl.querySelector('.seat-fx-layer');
  if (!content) {
    content = document.createElement('div');
    content.className = 'seat-content';
    seatEl.appendChild(content);
  }
  if (!fx) {
    fx = document.createElement('div');
    fx.className = 'seat-fx-layer';
    seatEl.appendChild(fx);
  }
  return { content, fx };
}

/**
 * Render Game Table Screen
 */
export function renderGameTable(roomState, myPlayerId) {
  const { meta, players, game } = roomState;
  if (!meta || !game) return;

  const isHost = meta.hostId === myPlayerId;
  const community = game.communityCards || [];
  const winners = game.winners || [];
  const winnerIds = new Set(winners.map(w => w.playerId));
  const winningBestCards = new Set(winners.flatMap(w => w.bestCards || []));

  // Header
  document.getElementById('game-room-code').textContent = meta.code;
  document.getElementById('game-phase-badge').textContent = PHASE_LABEL[game.phase] || game.phase;
  document.getElementById('game-hand-info').textContent =
    `ตาที่ ${game.handNumber || 1} • Blinds ${game.smallBlind}/${game.bigBlind}`;

  // Pot
  document.getElementById('pot-amount').textContent = (game.pot || 0).toLocaleString();

  // Community Cards (5 slots)
  const commContainer = document.getElementById('community-cards');
  let commHtml = '';
  for (let i = 0; i < 5; i++) {
    const card = community[i] || null;
    const highlight = game.phase === 'showdown' && !game.wonByFold && card && winningBestCards.has(card);
    commHtml += renderCardHtml(card, { highlight });
  }
  commContainer.innerHTML = commHtml;

  // Status / Winner Banner
  const banner = document.getElementById('table-status-banner');
  if (game.phase === 'showdown' && winners.length > 0) {
    banner.classList.add('winner-banner');
    const winText = winners
      .map(w => `🏆 ${w.name} ชนะ +${w.amount.toLocaleString()} ชิป (${w.handNameTh})`)
      .join(' • ');
    banner.textContent = winText;
  } else {
    banner.classList.remove('winner-banner');
    const logs = game.actionLog || [];
    banner.textContent = logs.length > 0 ? logs[logs.length - 1] : 'กำลังเล่น...';
  }

  // Showdown Controls (Show Cards / Next Hand / Rebuy / Reset Chips)
  const showdownControls = document.getElementById('showdown-controls');
  const showCardsBtn = document.getElementById('btn-show-cards');
  const nextHandBtn = document.getElementById('btn-next-hand');
  const rebuyBtn = document.getElementById('btn-rebuy');
  const resetBtn = document.getElementById('btn-reset-chips');
  const autoDealPill = document.getElementById('auto-deal-countdown');

  if (game.phase === 'showdown') {
    showdownControls.classList.remove('hidden');
    const myRoomPlayer = players?.[myPlayerId];
    const playersWithChips = Object.values(players || {}).filter(p => p && p.chips > 0);
    const startingChips = meta.startingChips || 1000;

    // Show Cards button ("โชว์ไพ่ขิงเพื่อน") for winner by fold
    if (game.wonByFold && !game.revealedByWinner && winnerIds.has(myPlayerId)) {
      showCardsBtn.classList.remove('hidden');
    } else {
      showCardsBtn.classList.add('hidden');
    }

    // Busted player can rebuy startingChips
    if (myRoomPlayer && myRoomPlayer.chips <= 0) {
      rebuyBtn.textContent = `🪙 เติมชิปฟรี ${startingChips.toLocaleString()}`;
      rebuyBtn.classList.remove('hidden');
    } else {
      rebuyBtn.classList.add('hidden');
    }

    if (playersWithChips.length >= 2) {
      autoDealPill.classList.remove('hidden');
    } else {
      autoDealPill.textContent = '🏆 รอเพื่อนเติมชิป หรือรอเจ้าของห้องรีเซ็ตชิป';
      autoDealPill.classList.remove('hidden');
    }

    if (isHost) {
      if (playersWithChips.length >= 2) {
        nextHandBtn.classList.remove('hidden');
        resetBtn.classList.add('hidden');
      } else {
        nextHandBtn.classList.add('hidden');
        resetBtn.classList.remove('hidden');
      }
    } else {
      nextHandBtn.classList.add('hidden');
      resetBtn.classList.add('hidden');
    }
  } else {
    showdownControls.classList.add('hidden');
    autoDealPill.classList.add('hidden');
    showCardsBtn.classList.add('hidden');
  }

  // Determine local player's seatIndex so local player is always rendered at pos-0 (bottom center)
  const mySeatIndex = players?.[myPlayerId]?.seatIndex ?? game.playerStates?.[myPlayerId]?.seatIndex ?? 0;

  // Build map visualPos -> player object (merging room.players & game.playerStates)
  playerSeatPosMap.clear();
  const seatAssignments = new Array(MAX_PLAYERS).fill(null);
  const allPlayerIds = new Set([
    ...Object.keys(players || {}),
    ...Object.keys(game.playerStates || {})
  ]);

  for (const pid of allPlayerIds) {
    const roomP = players?.[pid];
    const gameP = game.playerStates?.[pid];
    if (!roomP && !gameP) continue;
    const seatIndex = roomP?.seatIndex ?? gameP?.seatIndex ?? 0;
    const visualPos = (seatIndex - mySeatIndex + MAX_PLAYERS) % MAX_PLAYERS;
    playerSeatPosMap.set(pid, visualPos);
    seatAssignments[visualPos] = {
      id: pid,
      name: roomP?.name || gameP?.name || 'ผู้เล่น',
      seatIndex,
      chips: gameP ? gameP.chips : (roomP?.chips ?? 0),
      connected: roomP ? roomP.connected !== false : false,
      inHand: Boolean(gameP),
      gameP
    };
  }

  // Render all 6 seats
  for (let pos = 0; pos < MAX_PLAYERS; pos++) {
    const seatEl = document.querySelector(`.seat[data-pos="${pos}"]`);
    if (!seatEl) continue;
    const { content } = ensureSeatStructure(seatEl);
    const data = seatAssignments[pos];

    if (!data) {
      seatEl.className = `seat pos-${pos}`;
      content.innerHTML = '';
      continue;
    }

    const gp = data.gameP;
    const isMe = data.id === myPlayerId;
    const isTurn = game.phase !== 'showdown' && game.currentTurnId === data.id;
    const isWinner = game.phase === 'showdown' && winnerIds.has(data.id);
    const isFolded = gp ? gp.folded : true;

    seatEl.className = [
      'seat',
      `pos-${pos}`,
      isTurn ? 'is-turn' : '',
      isWinner ? 'is-winner' : '',
      isFolded && data.inHand ? 'is-folded' : ''
    ]
      .filter(Boolean)
      .join(' ');

    // Hole cards visibility (show own, showdown non-folded, or winner who clicked "โชว์ไพ่ขิงเพื่อน")
    let cardsHtml = '';
    if (gp && gp.holeCards && gp.holeCards.length === 2) {
      const reveal =
        isMe ||
        (game.phase === 'showdown' && !game.wonByFold && !gp.folded) ||
        (game.phase === 'showdown' && game.wonByFold && game.revealedByWinner && isWinner);
      cardsHtml = `
        <div class="seat-cards-row">
          ${gp.holeCards
            .map(c =>
              renderCardHtml(c, {
                small: !isMe,
                faceDown: !reveal,
                highlight: reveal && isWinner && winningBestCards.has(c)
              })
            )
            .join('')}
        </div>
      `;
    }

    // Dealer / SB / BB badges
    const badges = [];
    if (game.dealerSeat === data.seatIndex) badges.push('<span class="role-chip role-dealer" title="Dealer">D</span>');
    if (game.smallBlindSeat === data.seatIndex) badges.push('<span class="role-chip role-sb" title="Small Blind">SB</span>');
    if (game.bigBlindSeat === data.seatIndex) badges.push('<span class="role-chip role-bb" title="Big Blind">BB</span>');

    // Action tag or Showdown hand name
    let tagHtml = '';
    if (isWinner) {
      const wInfo = winners.find(w => w.playerId === data.id);
      tagHtml = `<div class="seat-action-tag tag-win">🏆 +${wInfo.amount.toLocaleString()}</div>`;
    } else if (game.phase === 'showdown' && gp && !gp.folded && gp.handResult && !game.wonByFold) {
      tagHtml = `<div class="seat-action-tag">${escapeHtml(gp.handResult.name)}</div>`;
    } else if (gp && gp.lastAction) {
      const extraClass = gp.folded ? ' tag-fold' : gp.allIn ? ' tag-allin' : '';
      tagHtml = `<div class="seat-action-tag${extraClass}">${escapeHtml(gp.lastAction)}</div>`;
    } else if (!data.inHand) {
      tagHtml = `<div class="seat-action-tag">รอตานี้จบ</div>`;
    }

    const betPill =
      gp && gp.currentBet > 0 && game.phase !== 'showdown'
        ? `<div class="seat-bet-pill">🪙 ${gp.currentBet.toLocaleString()}</div>`
        : '';

    const timerHtml =
      isTurn && game.turnDeadline && game.turnDurationSec > 0
        ? `
          <div class="seat-timer-wrap" data-timer-seat="${pos}">
            <div class="seat-timer-track"><div class="seat-timer-fill"></div></div>
            <span class="seat-timer-text">${game.turnDurationSec}s</span>
          </div>
        `
        : '';

    content.innerHTML = `
      ${cardsHtml}
      <div class="seat-card">
        ${badges.length ? `<div class="seat-badges">${badges.join('')}</div>` : ''}
        <div class="seat-name-row">
          ${!data.connected ? '<span title="หลุดการเชื่อมต่อ">⚠️</span>' : ''}
          <span>${escapeHtml(data.name)}${isMe ? ' (คุณ)' : ''}</span>
        </div>
        <div class="seat-chips">🪙 ${data.chips.toLocaleString()}</div>
        ${tagHtml}
        ${timerHtml}
      </div>
      ${betPill}
    `;
  }

  // Update Local Player's Current Hand Rank Display
  const myHandEl = document.getElementById('my-hand-rank');
  const myGameP = game.playerStates?.[myPlayerId];
  if (myGameP && !myGameP.folded && myGameP.holeCards?.length) {
    const handEval = evaluateBestHand([...myGameP.holeCards, ...community]);
    myHandEl.textContent = handEval ? handEval.nameTh : '-';
  } else if (myGameP?.folded) {
    myHandEl.textContent = 'หมอบแล้ว (Folded)';
  } else {
    myHandEl.textContent = 'รอเริ่มรอบถัดไป';
  }

  // Update Turn Action Controls
  renderTurnControls(game, myPlayerId);
}

function renderTurnControls(game, myPlayerId) {
  const waitBar = document.getElementById('turn-wait-bar');
  const controls = document.getElementById('turn-controls');
  const legal = getLegalActions(game, myPlayerId);

  if (!legal) {
    controls.classList.add('hidden');
    if (game.phase === 'showdown') {
      // Showdown controls are displayed in the bottom action panel instead of waitBar
      waitBar.classList.add('hidden');
    } else {
      waitBar.classList.remove('hidden');
      if (game.currentTurnId && game.playerStates?.[game.currentTurnId]) {
        const activeName = game.playerStates[game.currentTurnId].name;
        waitBar.textContent = `⏳ กำลังรอตาของ ${activeName}...`;
      } else {
        waitBar.textContent = 'รอเริ่มตาถัดไป...';
      }
    }
    return;
  }

  waitBar.classList.add('hidden');
  controls.classList.remove('hidden');

  const btnCheckCall = document.getElementById('btn-check-call');
  const btnBetRaise = document.getElementById('btn-bet-raise');
  const btnAllin = document.getElementById('btn-allin');
  const sliderRow = document.getElementById('bet-slider-row');
  const slider = document.getElementById('bet-slider');
  const betInput = document.getElementById('bet-input');

  // Check / Call button
  if (legal.canCheck) {
    btnCheckCall.textContent = 'เช็ค (Check)';
    btnCheckCall.dataset.action = 'check';
  } else {
    btnCheckCall.textContent = `ตาม (Call ${legal.callAmount.toLocaleString()})`;
    btnCheckCall.dataset.action = 'call';
  }

  // Bet / Raise controls
  if (legal.canBetOrRaise) {
    sliderRow.classList.remove('hidden');
    btnBetRaise.classList.remove('hidden');
    slider.min = String(legal.minBetTotal);
    slider.max = String(legal.maxBetTotal);
    slider.step = String(Math.max(1, game.smallBlind || 10));

    // Only reset slider value if out of range or new turn
    const currentVal = Number(slider.value);
    const initialVal =
      currentVal >= legal.minBetTotal && currentVal <= legal.maxBetTotal
        ? currentVal
        : legal.minBetTotal;

    slider.value = String(initialVal);
    betInput.min = String(legal.minBetTotal);
    betInput.max = String(legal.maxBetTotal);
    betInput.value = String(initialVal);

    const actionWord = legal.isRaise ? 'เกเพิ่ม (Raise' : 'เก (Bet';
    btnBetRaise.textContent = `${actionWord} ${initialVal.toLocaleString()})`;
    btnBetRaise.dataset.action = legal.isRaise ? 'raise' : 'bet';
  } else {
    sliderRow.classList.add('hidden');
    btnBetRaise.classList.add('hidden');
  }

  btnAllin.textContent = `All-in (${legal.playerChips.toLocaleString()})`;
}

/**
 * Spawn Floating Emoji or 3-second Speech Bubble above a player's seat.
 */
export function showSeatReaction(senderId, type, content) {
  const pos = playerSeatPosMap.get(senderId);
  if (pos === undefined) return;

  const seatEl = document.querySelector(`.seat[data-pos="${pos}"]`);
  if (!seatEl) return;
  const { fx } = ensureSeatStructure(seatEl);

  if (type === 'emoji') {
    const el = document.createElement('div');
    el.className = 'floating-emoji';
    el.textContent = content;
    const sway = (Math.random() > 0.5 ? 1 : -1) * (8 + Math.floor(Math.random() * 14));
    el.style.setProperty('--sway', `${sway}px`);
    fx.appendChild(el);
    setTimeout(() => el.remove(), 2250);
  } else if (type === 'quickchat') {
    // Replace any existing speech bubble on this seat so they don't overlap messily
    fx.querySelectorAll('.speech-bubble').forEach(b => b.remove());
    const el = document.createElement('div');
    el.className = 'speech-bubble';
    el.textContent = content;
    fx.appendChild(el);
    setTimeout(() => el.remove(), 3050);
  }
}

/**
 * Append a message to the Chat Drawer
 */
export function appendChatMessage(msg, myPlayerId) {
  const container = document.getElementById('chat-messages');
  const empty = container.querySelector('.chat-empty');
  if (empty) empty.remove();

  const isMine = msg.senderId === myPlayerId;
  const div = document.createElement('div');
  div.className = `chat-msg${isMine ? ' mine' : ''}`;
  div.innerHTML = `
    ${!isMine ? `<div class="chat-msg-sender">${escapeHtml(msg.senderName)}</div>` : ''}
    <div>${escapeHtml(msg.text)}</div>
  `;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

export function clearChatMessages() {
  const container = document.getElementById('chat-messages');
  container.innerHTML = '<div class="chat-empty">ยังไม่มีข้อความ ทักทายเพื่อนในห้องได้เลย!</div>';
}

export function updateChatBadge(unreadCount) {
  document.querySelectorAll('.chat-badge').forEach(badge => {
    if (unreadCount > 0) {
      badge.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  });
}

/**
 * Smoothly update the active player's countdown bar & text without re-rendering the table.
 */
export function updateTurnTimerDisplay(game) {
  const wrap = document.querySelector('.seat-timer-wrap');
  if (!wrap || !game || !game.turnDeadline || !game.turnDurationSec) return null;

  const remainingMs = Math.max(0, game.turnDeadline - Date.now());
  const remainingSec = Math.ceil(remainingMs / 1000);
  const pct = Math.max(0, Math.min(100, (remainingMs / (game.turnDurationSec * 1000)) * 100));
  const isUrgent = remainingSec <= 5;

  const fill = wrap.querySelector('.seat-timer-fill');
  const text = wrap.querySelector('.seat-timer-text');
  if (fill) {
    fill.style.width = `${pct}%`;
    fill.classList.toggle('urgent', isUrgent);
  }
  if (text) {
    text.textContent = `${remainingSec}s`;
    text.classList.toggle('urgent', isUrgent);
  }
  return remainingSec;
}

/**
 * Update Auto Next Hand countdown text at Showdown.
 */
export function updateAutoDealDisplay(remainingSec) {
  const pill = document.getElementById('auto-deal-countdown');
  if (!pill) return;
  if (remainingSec > 0) {
    pill.textContent = `⏳ แจกตาต่อไปใน ${remainingSec} วิ`;
  } else {
    pill.textContent = '🃏 กำลังแจกไพ่...';
  }
}
