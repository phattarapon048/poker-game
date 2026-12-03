/**
 * UI Renderer — DOM updates for Lobby, Poker Table, Cards, Turn Controls,
 * Floating Emojis, Quick Chat Speech Bubbles, and Chat Drawer.
 */

import { RANK_DISPLAY, SUIT_SYMBOL, evaluateBestHand } from './hand-evaluator.js';
import { getLegalActions, MAX_PLAYERS } from './game-engine.js';
import { evaluatePokDeng } from './games/pokdeng-engine.js';
import { evaluateKaoKae } from './games/kaokae-engine.js';
import { evaluateBlackjack } from './games/blackjack-engine.js';
import { GAME_CATALOG } from './room-service.js';

const PHASE_LABEL = {
  betting: 'BETTING',
  playing: 'PLAYING',
  preflop: 'PRE-FLOP',
  flop: 'FLOP',
  turn: 'TURN',
  river: 'RIVER',
  showdown: 'SHOWDOWN'
};

const GAME_RULES_LIST = {
  poker: {
    title: "📖 อันดับไพ่ Texas Hold'em (ใหญ่ → เล็ก)",
    items: [
      ['1. Royal Flush (รอยัลฟลัช)', '10 J Q K A ดอกเดียวกัน', '10♥ J♥ Q♥ K♥ A♥', true],
      ['2. Straight Flush (สเตรทฟลัช)', 'เรียง 5 ใบ ดอกเดียวกัน', '5♠ 6♠ 7♠ 8♠ 9♠', false],
      ['3. Four of a Kind (โฟร์การ์ด)', 'เลขเหมือนกัน 4 ใบ', 'A♠ A♥ A♦ A♣ K♠', false],
      ['4. Full House (ฟูลเฮาส์)', 'ตอง 3 ใบ + คู่ 2 ใบ', 'K♠ K♥ K♦ 9♣ 9♠', false],
      ['5. Flush (ฟลัช)', 'ดอกเดียวกัน 5 ใบ (ไม่เรียง)', '2♦ 5♦ 8♦ J♦ A♦', true],
      ['6. Straight (สเตรท)', 'เลขเรียงกัน 5 ใบ (ต่างดอก)', '4♣ 5♦ 6♥ 7♠ 8♣', false],
      ['7. Three of a Kind (ตอง)', 'เลขเหมือนกัน 3 ใบ', 'Q♠ Q♥ Q♦ 7♣ 2♠', false],
      ['8. Two Pair (สองคู่)', 'ไพ่คู่ 2 ชุด', 'J♠ J♥ 8♦ 8♣ A♠', false],
      ['9. One Pair (หนึ่งคู่)', 'ไพ่เลขเหมือนกัน 2 ใบ', '10♠ 10♦ A♥ 6♣ 3♠', false],
      ['10. High Card (ไพ่สูง)', 'ไม่มีชุด วัดใบที่ใหญ่ที่สุด', 'A♠ J♦ 9♣ 6♥ 2♠', false]
    ]
  },
  pokdeng: {
    title: '📖 กติกา & อันดับไพ่ ป๊อกเด้ง (Pok Deng)',
    items: [
      ['1. ป๊อก 9 (Pok 9)', 'ไพ่ 2 ใบแรกได้ 9 แต้ม (ดอกหรือเลขเหมือนกัน = 2 เด้ง)', '4♥ 5♥', true],
      ['2. ป๊อก 8 (Pok 8)', 'ไพ่ 2 ใบแรกได้ 8 แต้ม (ดอกหรือเลขเหมือนกัน = 2 เด้ง)', 'A♠ 7♠', false],
      ['3. ตอง (5 เด้ง)', 'ไพ่ 3 ใบเลขเหมือนกัน (จ่าย 5 เท่า)', '8♠ 8♥ 8♦', false],
      ['4. สเตรทฟลัช (5 เด้ง)', 'ไพ่ 3 ใบเรียงและดอกเดียวกัน (จ่าย 5 เท่า)', '6♦ 7♦ 8♦', true],
      ['5. เรียง (3 เด้ง)', 'ไพ่ 3 ใบเลขเรียงกัน (จ่าย 3 เท่า)', '5♣ 6♦ 7♥', false],
      ['6. เซียน (3 เด้ง)', 'ไพ่ 3 ใบเป็น J, Q, K ทั้งหมด (จ่าย 3 เท่า)', 'J♠ Q♦ K♣', false],
      ['7. แต้มปกติ (0–9 แต้ม)', '2 ใบดอก/เลขเหมือน = 2 เด้ง • 3 ใบดอกเหมือน = 3 เด้ง', '3♣ 4♣ 2♣', false]
    ]
  },
  kaokae: {
    title: '📖 กติกา & อันดับไพ่ เก้าเก (Kao Kae)',
    items: [
      ['1. ตอง (Three of a Kind)', 'ไพ่ 3 ใบเลขเหมือนกัน (ตอง A ใหญ่สุด)', 'A♠ A♥ A♦', false],
      ['2. สเตรทฟลัช (Straight Flush)', 'ไพ่ 3 ใบเรียงและดอกเดียวกัน (Q-K-A ใหญ่สุด)', 'Q♥ K♥ A♥', true],
      ['3. เรียง (Straight)', 'ไพ่ 3 ใบเลขเรียงกัน (ต่างดอก)', '7♣ 8♦ 9♠', false],
      ['4. เซียน (J-Q-K)', 'ไพ่ 3 ใบเป็นฝรั่ง J, Q, K ทั้งหมด', 'J♠ Q♣ K♦', false],
      ['5. สี (Flush)', 'ไพ่ 3 ใบดอกเดียวกันทั้งหมด (วัดแต้ม)', '2♦ 3♦ 4♦', true],
      ['6. แต้มปกติ (9 → 0 แต้ม)', 'นับหลักหน่วยของผลรวม (10/J/Q/K = 0, A = 1)', '4♠ 5♣ K♥', false]
    ]
  },
  blackjack: {
    title: '📖 กติกา แบล็คแจ็ค 21 (Blackjack)',
    items: [
      ['1. Blackjack 21 (จ่าย 3:2)', 'ไพ่ 2 ใบแรกได้ A + (10/J/Q/K) = 21 แต้มทันที', 'A♠ K♥', false],
      ['2. จั่ว (Hit) / อยู่ (Stand)', 'ทำแต้มให้ใกล้ 21 ที่สุดโดยห้ามเกิน 21 (เกิน = Bust แพ้ทันที)', '9♦ 7♣ 4♠', false],
      ['3. เบิ้ล 2 เท่า (Double Down)', 'เพิ่มเดิมพัน 2 เท่า แล้วจั่วเพิ่มได้อีก 1 ใบเท่านั้น', '6♥ 5♠ + 10♣', true],
      ['4. กติกาเจ้ามือ (House)', 'เจ้ามือต้องจั่วจนกว่าแต้มจะถึง 17 ขึ้นไปจึงหยุด', '17+ Stand', false],
      ['5. ค่าไพ่', 'A = 1 หรือ 11 • J/Q/K = 10 • 2–10 = แต้มตามหน้าไพ่', 'A = 1 / 11', false]
    ]
  }
};

export function renderRulesModal(gameType = 'poker') {
  const info = GAME_RULES_LIST[gameType] || GAME_RULES_LIST.poker;
  const titleEl = document.getElementById('rankings-modal-title');
  const listEl = document.getElementById('rankings-list');
  if (titleEl) titleEl.textContent = info.title;
  if (listEl) {
    listEl.innerHTML = info.items
      .map(
        ([name, desc, sample, isRed]) => `
        <li>
          <div><strong>${escapeHtml(name)}</strong><small>${escapeHtml(desc)}</small></div>
          <span class="rank-sample${isRed ? ' red' : ''}">${escapeHtml(sample)}</span>
        </li>
      `
      )
      .join('');
  }
}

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
  const gameType = meta.gameType || 'poker';
  const gameInfo = GAME_CATALOG[gameType] || GAME_CATALOG.poker;
  const startingChips = meta.startingChips || 1000;
  const sb = meta.smallBlind || 10;
  const bb = meta.bigBlind || 20;
  const turnSec = typeof meta.turnDurationSec === 'number' ? meta.turnDurationSec : 30;

  document.getElementById('lobby-room-code').textContent = meta.code;
  document.getElementById('lobby-game-title').textContent = `${gameInfo.icon} ${gameInfo.nameTh}`;
  document.getElementById('lobby-game-desc').textContent = gameInfo.desc;
  document.getElementById('lobby-starting-chips').textContent = startingChips.toLocaleString();
  document.getElementById('lobby-blinds').textContent = `${sb} / ${bb}`;
  document.getElementById('lobby-turn-time').textContent = turnSec > 0 ? `${turnSec} วิ` : 'ไม่จำกัด';

  // Host Game Switcher Tabs
  const switcher = document.getElementById('lobby-game-switcher');
  if (isHost) {
    switcher.classList.remove('hidden');
    switcher.querySelectorAll('.game-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.game === gameType);
    });
  } else {
    switcher.classList.add('hidden');
  }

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
  const minRequired = gameInfo.minPlayers || 2;

  if (isHost) {
    startBtn.classList.remove('hidden');
    waitMsg.classList.add('hidden');
    const canStart = list.length >= minRequired;
    startBtn.disabled = !canStart;
    startBtn.textContent = canStart
      ? `🚀 เริ่มเกม ${gameInfo.nameTh} (${list.length} คน)`
      : `🚀 เริ่มเกม (ต้องมีอย่างน้อย ${minRequired} คน)`;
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
  const gameType = game.gameType || meta.gameType || 'poker';
  const gameInfo = GAME_CATALOG[gameType] || GAME_CATALOG.poker;
  const community = game.communityCards || [];
  const winners = game.winners || [];
  const winnerIds = new Set(winners.map(w => w.playerId));
  const winningBestCards = new Set(winners.flatMap(w => w.bestCards || []));

  // Header
  document.getElementById('game-room-code').textContent = meta.code;
  document.getElementById('game-type-badge').textContent = `${gameInfo.icon} ${gameInfo.name}`;
  document.getElementById('game-phase-badge').textContent = PHASE_LABEL[game.phase] || game.phase;
  document.getElementById('game-hand-info').textContent =
    gameType === 'poker'
      ? `ตาที่ ${game.handNumber || 1} • Blinds ${game.smallBlind}/${game.bigBlind}`
      : `ตาที่ ${game.handNumber || 1} • ขั้นต่ำ ${game.bigBlind || game.minBet || 20}`;

  // Host "Back to Lobby / Switch Game" button
  const backLobbyBtn = document.getElementById('btn-back-lobby');
  if (backLobbyBtn) {
    backLobbyBtn.classList.toggle('hidden', !isHost);
  }

  // Pot
  document.getElementById('pot-amount').textContent = (game.pot || 0).toLocaleString();

  // Center Area: Community Cards (Poker) vs House Dealer (Blackjack) vs Compact Table (Pok Deng / Kao Kae)
  const commContainer = document.getElementById('community-cards');
  const houseArea = document.getElementById('house-dealer-area');

  if (gameType === 'poker') {
    houseArea.classList.add('hidden');
    commContainer.classList.remove('hidden');
    let commHtml = '';
    for (let i = 0; i < 5; i++) {
      const card = community[i] || null;
      const highlight =
        game.phase === 'showdown' && !game.wonByFold && card && winningBestCards.has(card);
      commHtml += renderCardHtml(card, { highlight });
    }
    commContainer.innerHTML = commHtml;
  } else if (gameType === 'blackjack') {
    commContainer.classList.add('hidden');
    houseArea.classList.remove('hidden');
    const dealerCards = game.dealerCards || [];
    const showAllDealer = game.phase === 'showdown';
    const scoreEl = document.getElementById('house-dealer-score');
    const cardsEl = document.getElementById('house-dealer-cards');

    if (dealerCards.length === 0) {
      scoreEl.textContent = 'รอวางเดิมพัน';
      cardsEl.innerHTML = renderCardHtml(null) + renderCardHtml(null);
    } else {
      scoreEl.textContent = showAllDealer
        ? game.dealerEval?.nameTh || ''
        : `${game.dealerEval?.total || '?'} + ?`;
      cardsEl.innerHTML = dealerCards
        .map((c, idx) => renderCardHtml(c, { faceDown: !showAllDealer && idx === 1 }))
        .join('');
    }
  } else {
    // Pok Deng & Kao Kae have no community cards
    houseArea.classList.add('hidden');
    commContainer.classList.add('hidden');
  }

  // Status / Winner Banner
  const banner = document.getElementById('table-status-banner');
  if (game.phase === 'showdown' && winners.length > 0) {
    banner.classList.add('winner-banner');
    const winText = winners
      .map(w => `🏆 ${w.name} +${w.amount.toLocaleString()} (${w.handNameTh})`)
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
    const minRequired = gameInfo.minPlayers || 2;

    // Show Cards button ("โชว์ไพ่ขิงเพื่อน") for winner by fold (Poker & Kao Kae)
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

    if (playersWithChips.length >= minRequired) {
      autoDealPill.classList.remove('hidden');
    } else {
      autoDealPill.textContent = '🏆 รอเพื่อนเติมชิป หรือรอเจ้าของห้องรีเซ็ตชิป';
      autoDealPill.classList.remove('hidden');
    }

    if (isHost) {
      if (playersWithChips.length >= minRequired) {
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

    // Hole cards visibility (supports 2-card, 3-card, and multi-card Blackjack hands)
    let cardsHtml = '';
    if (gp && gp.holeCards && gp.holeCards.length > 0) {
      const reveal =
        isMe ||
        gameType === 'blackjack' ||
        (game.phase === 'showdown' && !game.wonByFold && !gp.folded) ||
        (game.phase === 'showdown' && game.wonByFold && game.revealedByWinner && isWinner) ||
        (gameType === 'pokdeng' && gp.handResult?.isPok);
      cardsHtml = `
        <div class="seat-cards-row">
          ${gp.holeCards
            .map(c =>
              renderCardHtml(c, {
                small: !isMe || gp.holeCards.length >= 3,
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
    if (gameType === 'pokdeng' && gp?.isDealer) {
      badges.push('<span class="role-chip role-dealer" title="เจ้ามือ">👑</span>');
    } else if (game.dealerSeat === data.seatIndex) {
      badges.push('<span class="role-chip role-dealer" title="Dealer">D</span>');
    }
    if (gameType === 'poker' && game.smallBlindSeat === data.seatIndex) {
      badges.push('<span class="role-chip role-sb" title="Small Blind">SB</span>');
    }
    if (gameType === 'poker' && game.bigBlindSeat === data.seatIndex) {
      badges.push('<span class="role-chip role-bb" title="Big Blind">BB</span>');
    }

    // Action tag or Showdown hand name
    let tagHtml = '';
    if (isWinner && (gameType === 'poker' || gameType === 'kaokae')) {
      const wInfo = winners.find(w => w.playerId === data.id);
      tagHtml = `<div class="seat-action-tag tag-win">🏆 +${wInfo.amount.toLocaleString()}</div>`;
    } else if (
      game.phase === 'showdown' &&
      gp &&
      !gp.folded &&
      gp.handResult &&
      !game.wonByFold &&
      (gameType === 'poker' || gameType === 'kaokae')
    ) {
      tagHtml = `<div class="seat-action-tag">${escapeHtml(gp.handResult.nameTh || gp.handResult.name)}</div>`;
    } else if (gp && gp.lastAction) {
      const extraClass =
        gp.folded || gp.busted
          ? ' tag-fold'
          : gp.allIn
          ? ' tag-allin'
          : isWinner
          ? ' tag-win'
          : '';
      tagHtml = `<div class="seat-action-tag${extraClass}">${escapeHtml(gp.lastAction)}</div>`;
    } else if (!data.inHand) {
      tagHtml = `<div class="seat-action-tag">รอตานี้จบ</div>`;
    }

    const activeBetAmount = gp ? gp.currentBet || gp.bet || 0 : 0;
    const betPill =
      activeBetAmount > 0 && game.phase !== 'showdown'
        ? `<div class="seat-bet-pill">🪙 ${activeBetAmount.toLocaleString()}</div>`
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
    let handEval = null;
    if (gameType === 'pokdeng') handEval = evaluatePokDeng(myGameP.holeCards);
    else if (gameType === 'kaokae') handEval = evaluateKaoKae(myGameP.holeCards);
    else if (gameType === 'blackjack') handEval = evaluateBlackjack(myGameP.holeCards);
    else handEval = evaluateBestHand([...myGameP.holeCards, ...community]);
    myHandEl.textContent = handEval ? handEval.nameTh : '-';
  } else if (myGameP?.folded) {
    myHandEl.textContent = 'หมอบแล้ว (Folded)';
  } else if (game.phase === 'betting') {
    myHandEl.textContent = myGameP?.isDealer ? '👑 คุณเป็นเจ้ามือ' : 'รอวางเดิมพัน';
  } else {
    myHandEl.textContent = 'รอเริ่มรอบถัดไป';
  }

  // Update Turn Action Controls
  renderTurnControls(game, myPlayerId, isHost);
}

function renderTurnControls(game, myPlayerId, isHost = false) {
  const waitBar = document.getElementById('turn-wait-bar');
  const pokerControls = document.getElementById('turn-controls');
  const simpleBetControls = document.getElementById('simple-bet-controls');
  const pokDengControls = document.getElementById('pokdeng-controls');
  const bjControls = document.getElementById('blackjack-controls');

  // Hide all mode-specific controls first
  pokerControls.classList.add('hidden');
  simpleBetControls.classList.add('hidden');
  pokDengControls.classList.add('hidden');
  bjControls.classList.add('hidden');

  const gameType = game.gameType || 'poker';

  if (game.phase === 'showdown') {
    waitBar.classList.add('hidden');
    return;
  }

  // ---- POK DENG & BLACKJACK: BETTING PHASE ----
  if ((gameType === 'pokdeng' || gameType === 'blackjack') && game.phase === 'betting') {
    const myP = game.playerStates?.[myPlayerId];
    const forceDealBtn = document.getElementById('btn-force-deal');
    if (myP && !myP.hasBet && !myP.isDealer) {
      waitBar.classList.add('hidden');
      simpleBetControls.classList.remove('hidden');
      const input = document.getElementById('simple-bet-input');
      input.max = String(myP.chips);
      if (Number(input.value) > myP.chips || Number(input.value) < 10) {
        input.value = String(Math.min(myP.chips, game.minBet || 20));
      }
      forceDealBtn.classList.toggle('hidden', !isHost);
    } else {
      simpleBetControls.classList.add('hidden');
      if (isHost) {
        // Host (or Dealer who is Host) can force deal if someone is slow
        simpleBetControls.classList.remove('hidden');
        document.querySelector('.simple-bet-presets').classList.add('hidden');
        document.getElementById('simple-bet-input').classList.add('hidden');
        document.getElementById('btn-place-bet').classList.add('hidden');
        forceDealBtn.classList.remove('hidden');
        waitBar.classList.remove('hidden');
        waitBar.textContent = '⏳ รอเพื่อนวางเดิมพัน (หรือกดแจกไพ่เลย)';
      } else {
        waitBar.classList.remove('hidden');
        waitBar.textContent = myP?.isDealer
          ? '👑 คุณเป็นเจ้ามือ — รอขาไพ่วางเดิมพัน...'
          : '✅ วางเดิมพันแล้ว — รอเพื่อนคนอื่น...';
      }
    }
    // Restore preset inputs visibility when player hasn't bet yet
    if (myP && !myP.hasBet && !myP.isDealer) {
      document.querySelector('.simple-bet-presets').classList.remove('hidden');
      document.getElementById('simple-bet-input').classList.remove('hidden');
      document.getElementById('btn-place-bet').classList.remove('hidden');
    }
    return;
  }

  // ---- POK DENG: PLAYING PHASE ----
  if (gameType === 'pokdeng') {
    if (game.currentTurnId === myPlayerId) {
      waitBar.classList.add('hidden');
      pokDengControls.classList.remove('hidden');
    } else {
      waitBar.classList.remove('hidden');
      const activeName = game.playerStates?.[game.currentTurnId]?.name || 'ผู้เล่นอื่น';
      waitBar.textContent = `⏳ กำลังรอตาของ ${activeName}...`;
    }
    return;
  }

  // ---- BLACKJACK: PLAYING PHASE ----
  if (gameType === 'blackjack') {
    if (game.currentTurnId === myPlayerId) {
      waitBar.classList.add('hidden');
      bjControls.classList.remove('hidden');
      const myP = game.playerStates?.[myPlayerId];
      const canDouble = myP && myP.holeCards?.length === 2 && myP.chips >= myP.bet;
      const doubleBtn = document.getElementById('btn-bj-double');
      doubleBtn.disabled = !canDouble;
    } else {
      waitBar.classList.remove('hidden');
      const activeName = game.playerStates?.[game.currentTurnId]?.name || 'ผู้เล่นอื่น';
      waitBar.textContent = `⏳ กำลังรอตาของ ${activeName}...`;
    }
    return;
  }

  // ---- TEXAS HOLD'EM & KAO KAE ----
  const legal = getLegalActions(game, myPlayerId);
  if (!legal) {
    waitBar.classList.remove('hidden');
    if (game.currentTurnId && game.playerStates?.[game.currentTurnId]) {
      const activeName = game.playerStates[game.currentTurnId].name;
      waitBar.textContent = `⏳ กำลังรอตาของ ${activeName}...`;
    } else {
      waitBar.textContent = 'รอเริ่มตาถัดไป...';
    }
    return;
  }

  waitBar.classList.add('hidden');
  pokerControls.classList.remove('hidden');

  const btnCheckCall = document.getElementById('btn-check-call');
  const btnBetRaise = document.getElementById('btn-bet-raise');
  const btnAllin = document.getElementById('btn-allin');
  const sliderRow = document.getElementById('bet-slider-row');
  const slider = document.getElementById('bet-slider');
  const betInput = document.getElementById('bet-input');

  // Check / Call button
  if (legal.canCheck) {
    btnCheckCall.textContent = gameType === 'kaokae' ? 'ผ่าน (Check)' : 'เช็ค (Check)';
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
