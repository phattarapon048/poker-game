/**
 * Main Application Controller
 * Connects Home/Lobby, Real-time Firebase Room Sync, Turn Actions, Chat, and Reactions.
 */

import { isFirebaseConfigured } from './firebase-config.js';
import { getLegalActions, AUTO_NEXT_HAND_SECONDS } from './game-engine.js';
import { sound } from './sound.js';
import {
  GAME_CATALOG,
  generatePlayerId,
  createRoom,
  joinRoom,
  leaveRoom,
  updateRoomSettings,
  returnToLobby,
  kickPlayer,
  dealHand,
  resetAllChips,
  rebuyPlayer,
  submitAction,
  submitTimeoutAction,
  revealWinnerCards,
  sendChatMessage,
  sendReaction,
  subscribeToRoom
} from './room-service.js';
import {
  showToast,
  switchView,
  renderLobby,
  renderGameTable,
  renderRulesModal,
  showSeatReaction,
  appendChatMessage,
  clearChatMessages,
  updateChatBadge,
  updateTurnTimerDisplay,
  updateAutoDealDisplay
} from './ui.js';

const myPlayerId = generatePlayerId();
let selectedHomeGame = 'poker';
let currentRoomCode = null;
let currentRoomState = null;
let unsubscribeRoom = null;

let isChatOpen = false;
let unreadChatCount = 0;
let chatInitializedAt = 0;
let lastReactionSentAt = 0;
let isSubmittingAction = false;

// Live timer & sound tracking state
let timerInterval = null;
let lastGameUpdatedAt = 0;
let lastTurnId = null;
let lastTickSecond = -1;
let timeoutSubmittedForDeadline = null;
let autoDealTriggeredForHand = null;

// =========================================================================
// Initialization
// =========================================================================
function init() {
  // Show warning banner if Firebase config is still placeholder
  if (!isFirebaseConfigured()) {
    document.getElementById('firebase-warning').classList.remove('hidden');
  }

  // Restore saved player name
  const savedName = localStorage.getItem('poker_player_name');
  if (savedName) {
    document.getElementById('input-player-name').value = savedName;
  }

  // Check URL query ?room=1234 for convenient friend invite links
  const params = new URLSearchParams(window.location.search);
  const roomFromUrl = params.get('room');
  if (roomFromUrl && /^\d{4}$/.test(roomFromUrl)) {
    document.getElementById('input-room-code').value = roomFromUrl;
  }

  // Sync mute button icon
  updateSoundButtonUI();

  bindEvents();
  startLiveTicker();
}

function updateSoundButtonUI() {
  const btn = document.getElementById('btn-toggle-sound');
  if (!btn) return;
  const muted = sound.isMuted();
  btn.textContent = muted ? '🔇' : '🔊';
  btn.title = muted ? 'เสียงปิดอยู่ (คลิกเพื่อเปิด)' : 'เสียงเปิดอยู่ (คลิกเพื่อปิด)';
}

function playGameSounds(game) {
  if (!game || !game.updatedAt || game.updatedAt === lastGameUpdatedAt) return;
  const isFirstSnapshot = lastGameUpdatedAt === 0;
  lastGameUpdatedAt = game.updatedAt;
  if (isFirstSnapshot) {
    lastTurnId = game.currentTurnId || null;
    return;
  }

  switch (game.lastActionType) {
    case 'deal':
      sound.playDeal();
      break;
    case 'chip':
      sound.playChip();
      break;
    case 'check':
      sound.playCheck();
      break;
    case 'fold':
      sound.playFold();
      break;
    case 'win':
      sound.playWin();
      break;
  }

  if (game.currentTurnId === myPlayerId && lastTurnId !== myPlayerId && game.phase !== 'showdown') {
    setTimeout(() => sound.playTurnNotify(), 140);
  }
  lastTurnId = game.currentTurnId || null;
}

/**
 * 250ms ticker for Turn Countdown Bar, Urgent Tick Sound, Auto-Check/Auto-Fold,
 * and Auto Next Hand Countdown at Showdown.
 */
function startLiveTicker() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(async () => {
    if (!currentRoomCode || !currentRoomState?.game || !currentRoomState?.meta) return;
    const { meta, players, game } = currentRoomState;
    const isHost = meta.hostId === myPlayerId;

    // 1. Active Turn Timer
    if (game.phase !== 'showdown' && game.currentTurnId && game.turnDeadline && game.turnDurationSec > 0) {
      const remainingSec = updateTurnTimerDisplay(game);

      // Gentle tick sound in last 5 seconds on MY turn
      if (
        game.currentTurnId === myPlayerId &&
        remainingSec !== null &&
        remainingSec > 0 &&
        remainingSec <= 5 &&
        remainingSec !== lastTickSecond
      ) {
        lastTickSecond = remainingSec;
        sound.playTick();
      } else if (remainingSec > 5) {
        lastTickSecond = -1;
      }

      const now = Date.now();
      const isMyTurnExpired = game.currentTurnId === myPlayerId && now >= game.turnDeadline;
      const isOtherTurnExpiredForHost =
        isHost && game.currentTurnId !== myPlayerId && now >= game.turnDeadline + 2500;

      if (
        (isMyTurnExpired || isOtherTurnExpiredForHost) &&
        timeoutSubmittedForDeadline !== game.turnDeadline
      ) {
        timeoutSubmittedForDeadline = game.turnDeadline;
        try {
          await submitTimeoutAction(currentRoomCode, game.currentTurnId);
        } catch (err) {
          console.warn('Auto timeout action failed:', err);
        }
      }
    }

    // 2. Auto Next Hand Countdown at Showdown
    if (game.phase === 'showdown' && game.showdownAt) {
      const gType = game.gameType || meta.gameType || 'poker';
      const minRequired = GAME_CATALOG[gType]?.minPlayers || 2;
      const playersWithChips = Object.values(players || {}).filter(p => p && p.chips > 0);
      if (playersWithChips.length >= minRequired) {
        const deadline = game.showdownAt + AUTO_NEXT_HAND_SECONDS * 1000;
        const remainingSec = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        updateAutoDealDisplay(remainingSec);

        if (isHost && remainingSec === 0 && autoDealTriggeredForHand !== game.handNumber) {
          autoDealTriggeredForHand = game.handNumber;
          try {
            await dealHand(currentRoomCode);
          } catch (err) {
            console.warn('Auto next hand failed:', err);
          }
        }
      }
    }
  }, 250);
}

function getPlayerNameInput() {
  const name = document.getElementById('input-player-name').value.trim();
  if (name) localStorage.setItem('poker_player_name', name);
  return name;
}

// =========================================================================
// Room Subscription Lifecycle
// =========================================================================
function enterRoom(roomCode) {
  if (unsubscribeRoom) {
    unsubscribeRoom();
    unsubscribeRoom = null;
  }

  currentRoomCode = roomCode;
  currentRoomState = null;
  unreadChatCount = 0;
  chatInitializedAt = Date.now() + 800; // avoid counting initial chat history as unread
  lastGameUpdatedAt = 0;
  lastTurnId = null;
  lastTickSecond = -1;
  timeoutSubmittedForDeadline = null;
  autoDealTriggeredForHand = null;
  clearChatMessages();
  updateChatBadge(0);

  // Update URL without reloading for easy sharing
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomCode);
  window.history.replaceState({}, '', url);

  unsubscribeRoom = subscribeToRoom(roomCode, {
    onRoomUpdate: state => {
      currentRoomState = state;
      if (!state.meta) {
        // Room was closed/deleted
        handleExitToHome('ห้องถูกปิดแล้ว');
        return;
      }

      if (state.meta.status === 'playing' && state.game) {
        switchView('game');
        renderGameTable(state, myPlayerId);
        updateTurnTimerDisplay(state.game);
        playGameSounds(state.game);
      } else {
        switchView('lobby');
        renderLobby(state, myPlayerId);
      }
    },
    onChatMessage: msg => {
      appendChatMessage(msg, myPlayerId);
      const isRecent = Date.now() > chatInitializedAt;
      if (!isChatOpen && isRecent && msg.senderId !== myPlayerId) {
        unreadChatCount++;
        updateChatBadge(unreadChatCount);
      }
    },
    onReaction: reaction => {
      showSeatReaction(reaction.senderId, reaction.type, reaction.content);
      sound.playReaction();
    }
  });
}

async function handleExitToHome(notice = null) {
  const code = currentRoomCode;
  if (unsubscribeRoom) {
    unsubscribeRoom();
    unsubscribeRoom = null;
  }
  currentRoomCode = null;
  currentRoomState = null;
  closeChatDrawer();

  const url = new URL(window.location.href);
  url.searchParams.delete('room');
  window.history.replaceState({}, '', url);

  switchView('home');
  if (code) {
    await leaveRoom(code, myPlayerId);
  }
  if (notice) showToast(notice);
}

// =========================================================================
// Chat Drawer Helpers
// =========================================================================
function openChatDrawer() {
  isChatOpen = true;
  unreadChatCount = 0;
  updateChatBadge(0);
  document.getElementById('chat-drawer').classList.add('open');
  document.getElementById('chat-drawer').setAttribute('aria-hidden', 'false');
  document.getElementById('chat-backdrop').classList.remove('hidden');
  setTimeout(() => document.getElementById('chat-input').focus(), 200);
}

function closeChatDrawer() {
  isChatOpen = false;
  document.getElementById('chat-drawer').classList.remove('open');
  document.getElementById('chat-drawer').setAttribute('aria-hidden', 'true');
  document.getElementById('chat-backdrop').classList.add('hidden');
}

function toggleChatDrawer() {
  if (isChatOpen) closeChatDrawer();
  else openChatDrawer();
}

// =========================================================================
// Event Listeners
// =========================================================================
function bindEvents() {
  // Home Game Picker
  document.querySelectorAll('#home-game-picker .game-pick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedHomeGame = btn.dataset.game || 'poker';
      document.querySelectorAll('#home-game-picker .game-pick-btn').forEach(b => {
        b.classList.toggle('active', b === btn);
      });
    });
  });

  // Create Room
  document.getElementById('btn-create-room').addEventListener('click', async () => {
    const name = getPlayerNameInput();
    if (!name) return showToast('กรุณากรอกชื่อผู้เล่นก่อน', true);
    const btn = document.getElementById('btn-create-room');
    btn.disabled = true;
    try {
      const code = await createRoom(myPlayerId, name, selectedHomeGame);
      enterRoom(code);
      showToast(`สร้างห้อง ${code} สำเร็จ! ส่งรหัสให้เพื่อนได้เลย`);
    } catch (err) {
      showToast(err.message || 'สร้างห้องไม่สำเร็จ', true);
    } finally {
      btn.disabled = false;
    }
  });

  // Join Room
  document.getElementById('btn-join-room').addEventListener('click', async () => {
    const name = getPlayerNameInput();
    const code = document.getElementById('input-room-code').value.trim();
    if (!name) return showToast('กรุณากรอกชื่อผู้เล่นก่อน', true);
    if (!/^\d{4}$/.test(code)) return showToast('กรุณากรอกรหัสห้อง 4 หลัก', true);

    const btn = document.getElementById('btn-join-room');
    btn.disabled = true;
    try {
      await joinRoom(code, myPlayerId, name);
      enterRoom(code);
      showToast(`เข้าห้อง ${code} สำเร็จ!`);
    } catch (err) {
      showToast(err.message || 'เข้าห้องไม่สำเร็จ', true);
    } finally {
      btn.disabled = false;
    }
  });

  // Copy room code (Lobby & Game topbar)
  const copyRoomCode = async () => {
    if (!currentRoomCode) return;
    try {
      await navigator.clipboard.writeText(currentRoomCode);
      showToast(`คัดลอกรหัสห้อง ${currentRoomCode} แล้ว!`);
    } catch {
      showToast(`รหัสห้องของคุณคือ ${currentRoomCode}`);
    }
  };
  document.getElementById('btn-copy-code').addEventListener('click', copyRoomCode);
  document.getElementById('btn-game-code').addEventListener('click', copyRoomCode);

  // Leave Room
  document.getElementById('btn-leave-lobby').addEventListener('click', () => handleExitToHome('ออกจากห้องแล้ว'));
  document.getElementById('btn-leave-game').addEventListener('click', () => {
    if (confirm('ต้องการออกจากโต๊ะโป๊กเกอร์หรือไม่?')) {
      handleExitToHome('ออกจากห้องแล้ว');
    }
  });

  // Start Game (Host)
  document.getElementById('btn-start-game').addEventListener('click', async () => {
    if (!currentRoomCode) return;
    try {
      await dealHand(currentRoomCode);
    } catch (err) {
      showToast(err.message || 'ไม่สามารถเริ่มเกมได้', true);
    }
  });

  // Next Hand / Show Cards / Rebuy / Reset Chips (Showdown)
  document.getElementById('btn-show-cards').addEventListener('click', async () => {
    if (!currentRoomCode) return;
    try {
      await revealWinnerCards(currentRoomCode, myPlayerId);
      sound.playDeal();
    } catch (err) {
      showToast(err.message || 'ไม่สามารถโชว์ไพ่ได้', true);
    }
  });

  document.getElementById('btn-next-hand').addEventListener('click', async () => {
    if (!currentRoomCode) return;
    if (currentRoomState?.game) {
      autoDealTriggeredForHand = currentRoomState.game.handNumber;
    }
    try {
      await dealHand(currentRoomCode);
    } catch (err) {
      showToast(err.message || 'ไม่สามารถแจกไพ่รอบถัดไปได้', true);
    }
  });

  // Host Switch Game in Lobby
  document.querySelectorAll('#lobby-game-switcher .game-tab-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!currentRoomCode) return;
      const gType = btn.dataset.game;
      try {
        await updateRoomSettings(currentRoomCode, { gameType: gType });
        showToast(`เปลี่ยนเกมเป็น ${GAME_CATALOG[gType]?.nameTh || gType}`);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  // Host Back to Lobby (Switch Game from Table)
  document.getElementById('btn-back-lobby').addEventListener('click', async () => {
    if (!currentRoomCode) return;
    if (!confirm('กลับไปหน้า Lobby เพื่อเปลี่ยนเกมหรือไม่? (เพื่อนทุกคนยังอยู่ในห้องเดิม)')) return;
    try {
      await returnToLobby(currentRoomCode);
      showToast('กลับหน้า Lobby แล้ว เลือกเปลี่ยนเกมได้เลย');
    } catch (err) {
      showToast(err.message || 'ไม่สามารถกลับหน้า Lobby ได้', true);
    }
  });

  // Host Room Settings in Lobby
  document.getElementById('select-starting-chips').addEventListener('change', async e => {
    if (!currentRoomCode) return;
    try {
      await updateRoomSettings(currentRoomCode, { startingChips: Number(e.target.value) });
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('select-blinds').addEventListener('change', async e => {
    if (!currentRoomCode) return;
    const [sb, bb] = e.target.value.split(',').map(Number);
    try {
      await updateRoomSettings(currentRoomCode, { smallBlind: sb, bigBlind: bb });
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('select-turn-time').addEventListener('change', async e => {
    if (!currentRoomCode) return;
    try {
      await updateRoomSettings(currentRoomCode, { turnDurationSec: Number(e.target.value) });
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Host Kick Offline Player in Lobby
  document.getElementById('lobby-player-list').addEventListener('click', async e => {
    const btn = e.target.closest('.btn-kick');
    if (!btn || !currentRoomCode) return;
    const targetId = btn.dataset.kickId;
    if (!targetId) return;
    try {
      await kickPlayer(currentRoomCode, targetId);
      showToast('เตะผู้เล่นที่หลุดออกจากห้องแล้ว');
    } catch (err) {
      showToast(err.message || 'ไม่สามารถเตะผู้เล่นได้', true);
    }
  });

  // Sound Mute/Unmute Toggle
  document.getElementById('btn-toggle-sound').addEventListener('click', () => {
    sound.toggleMute();
    updateSoundButtonUI();
  });

  // Hand Rankings / Game Rules Cheat Sheet Modal
  const rankingsModal = document.getElementById('rankings-modal');
  const closeRankings = () => rankingsModal.classList.add('hidden');
  document.getElementById('btn-open-rankings').addEventListener('click', () => {
    const gType = currentRoomState?.game?.gameType || currentRoomState?.meta?.gameType || 'poker';
    renderRulesModal(gType);
    rankingsModal.classList.remove('hidden');
  });
  document.getElementById('btn-close-rankings').addEventListener('click', closeRankings);
  rankingsModal.addEventListener('click', e => {
    if (e.target === rankingsModal) closeRankings();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !rankingsModal.classList.contains('hidden')) {
      closeRankings();
    }
  });

  document.getElementById('btn-rebuy').addEventListener('click', async () => {
    if (!currentRoomCode) return;
    try {
      await rebuyPlayer(currentRoomCode, myPlayerId);
      showToast('เติมชิปฟรี 1,000 ชิปเรียบร้อย!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('btn-reset-chips').addEventListener('click', async () => {
    if (!currentRoomCode) return;
    try {
      await resetAllChips(currentRoomCode);
      await dealHand(currentRoomCode);
      showToast('รีเซ็ตชิปทุกคนเป็น 1,000 และเริ่มรอบใหม่แล้ว!');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Bet Slider & Number Input Sync
  const slider = document.getElementById('bet-slider');
  const betInput = document.getElementById('bet-input');
  const btnBetRaise = document.getElementById('btn-bet-raise');

  const syncBetAmount = val => {
    const min = Number(slider.min);
    const max = Number(slider.max);
    let clamped = Math.floor(Number(val) || min);
    if (clamped < min) clamped = min;
    if (clamped > max) clamped = max;
    slider.value = String(clamped);
    betInput.value = String(clamped);
    const isRaise = btnBetRaise.dataset.action === 'raise';
    btnBetRaise.textContent = `${isRaise ? 'เกเพิ่ม (Raise' : 'เก (Bet'} ${clamped.toLocaleString()})`;
  };

  slider.addEventListener('input', e => syncBetAmount(e.target.value));
  betInput.addEventListener('change', e => syncBetAmount(e.target.value));

  document.querySelectorAll('.qbet-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!currentRoomState?.game) return;
      const legal = getLegalActions(currentRoomState.game, myPlayerId);
      if (!legal) return;
      const pot = currentRoomState.game.pot || 0;
      const preset = btn.dataset.preset;
      if (preset === 'min') syncBetAmount(legal.minBetTotal);
      else if (preset === 'half') syncBetAmount(Math.max(legal.minBetTotal, Math.floor(pot / 2)));
      else if (preset === 'pot') syncBetAmount(Math.max(legal.minBetTotal, pot));
    });
  });

  // Turn Action Buttons
  const runAction = async (action, amount = 0) => {
    if (!currentRoomCode || isSubmittingAction) return;
    isSubmittingAction = true;
    try {
      await submitAction(currentRoomCode, myPlayerId, action, amount);
    } catch (err) {
      showToast(err.message || 'ไม่สามารถดำเนินการได้', true);
    } finally {
      isSubmittingAction = false;
    }
  };

  document.getElementById('btn-fold').addEventListener('click', () => runAction('fold'));
  document.getElementById('btn-check-call').addEventListener('click', e => {
    runAction(e.currentTarget.dataset.action || 'check');
  });
  btnBetRaise.addEventListener('click', () => {
    runAction(btnBetRaise.dataset.action || 'bet', Number(betInput.value));
  });
  document.getElementById('btn-allin').addEventListener('click', () => runAction('allin'));

  // Simple Bet Presets & Submit (Pok Deng & Blackjack)
  document.querySelectorAll('.sbet-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const myChips = currentRoomState?.game?.playerStates?.[myPlayerId]?.chips || 1000;
      const input = document.getElementById('simple-bet-input');
      if (btn.dataset.amount === 'allin') {
        input.value = String(myChips);
      } else {
        input.value = String(Math.min(myChips, Number(btn.dataset.amount)));
      }
    });
  });

  document.getElementById('btn-place-bet').addEventListener('click', () => {
    const amt = Number(document.getElementById('simple-bet-input').value) || 20;
    runAction('bet', amt);
  });
  document.getElementById('btn-force-deal').addEventListener('click', () => runAction('force_deal'));

  // Pok Deng Actions
  document.getElementById('btn-pok-draw').addEventListener('click', () => runAction('draw'));
  document.getElementById('btn-pok-stand').addEventListener('click', () => runAction('stand'));

  // Blackjack Actions
  document.getElementById('btn-bj-hit').addEventListener('click', () => runAction('hit'));
  document.getElementById('btn-bj-stand').addEventListener('click', () => runAction('stand'));
  document.getElementById('btn-bj-double').addEventListener('click', () => runAction('double'));

  // Emoji Reactions
  document.querySelectorAll('.emoji-btn').forEach(btn => {
    btn.addEventListener('click', () => triggerReaction('emoji', btn.dataset.emoji));
  });

  // Quick Chat Taunts
  document.querySelectorAll('.quickchat-btn').forEach(btn => {
    btn.addEventListener('click', () => triggerReaction('quickchat', btn.dataset.text));
  });

  // Chat Drawer Toggle
  document.querySelectorAll('.btn-toggle-chat').forEach(btn => {
    btn.addEventListener('click', toggleChatDrawer);
  });
  document.getElementById('btn-close-chat').addEventListener('click', closeChatDrawer);
  document.getElementById('chat-backdrop').addEventListener('click', closeChatDrawer);

  // Chat Submit
  document.getElementById('chat-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!currentRoomCode) return;
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    const senderName = currentRoomState?.players?.[myPlayerId]?.name || getPlayerNameInput() || 'ผู้เล่น';
    try {
      await sendChatMessage(currentRoomCode, myPlayerId, senderName, text);
    } catch (err) {
      showToast(err.message || 'ส่งข้อความไม่สำเร็จ', true);
    }
  });
}

async function triggerReaction(type, content) {
  if (!currentRoomCode) return;
  const now = Date.now();
  if (now - lastReactionSentAt < 650) return; // gentle anti-spam cooldown
  lastReactionSentAt = now;

  const senderName = currentRoomState?.players?.[myPlayerId]?.name || 'ผู้เล่น';
  try {
    await sendReaction(currentRoomCode, myPlayerId, senderName, type, content);
  } catch (err) {
    showToast(err.message || 'ส่งรีแอคชันไม่สำเร็จ', true);
  }
}

init();
