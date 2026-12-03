/**
 * Texas Hold'em Poker Hand Evaluator
 * Supports 2 to 7 cards (exact evaluation for 5-7 cards, partial preview for 2-4 cards).
 * Card format: "<RANK><SUIT>" where
 *   RANK in ['2','3','4','5','6','7','8','9','T','J','Q','K','A']
 *   SUIT in ['S','H','D','C'] (Spades, Hearts, Diamonds, Clubs)
 */

export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const SUITS = ['S', 'H', 'D', 'C'];

export const RANK_VALUE = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8,
  '9': 9, 'T': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14
};

export const RANK_DISPLAY = {
  '2': '2', '3': '3', '4': '4', '5': '5', '6': '6', '7': '7', '8': '8',
  '9': '9', 'T': '10', 'J': 'J', 'Q': 'Q', 'K': 'K', 'A': 'A'
};

export const SUIT_SYMBOL = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣'
};

export const HAND_NAMES = [
  { en: 'High Card', th: 'ไพ่สูง (High Card)' },
  { en: 'One Pair', th: 'หนึ่งคู่ (One Pair)' },
  { en: 'Two Pair', th: 'สองคู่ (Two Pair)' },
  { en: 'Three of a Kind', th: 'ตอง (Three of a Kind)' },
  { en: 'Straight', th: 'สเตรท (Straight)' },
  { en: 'Flush', th: 'ฟลัช (Flush)' },
  { en: 'Full House', th: 'ฟูลเฮาส์ (Full House)' },
  { en: 'Four of a Kind', th: 'โฟร์การ์ด (Four of a Kind)' },
  { en: 'Straight Flush', th: 'สเตรทฟลัช (Straight Flush)' },
  { en: 'Royal Flush', th: 'รอยัลฟลัช (Royal Flush)' }
];

function computeScore(category, tieBreakers) {
  let score = category;
  for (let i = 0; i < 5; i++) {
    score = score * 15 + (tieBreakers[i] || 0);
  }
  return score;
}

/**
 * Evaluate an exact 5-card poker hand.
 * @param {string[]} cards5 - Array of 5 card strings
 */
export function evaluate5Cards(cards5) {
  const parsed = cards5.map(c => ({
    card: c,
    rank: RANK_VALUE[c[0]],
    suit: c[1]
  }));

  parsed.sort((a, b) => b.rank - a.rank);

  const ranks = parsed.map(c => c.rank);
  const isFlush = parsed.every(c => c.suit === parsed[0].suit);

  // Check Straight (including Ace-low wheel: A-5-4-3-2)
  let isStraight = false;
  let straightHigh = 0;

  const uniqueRanks = [...new Set(ranks)];
  if (uniqueRanks.length === 5) {
    if (uniqueRanks[0] - uniqueRanks[4] === 4) {
      isStraight = true;
      straightHigh = uniqueRanks[0];
    } else if (
      uniqueRanks[0] === 14 &&
      uniqueRanks[1] === 5 &&
      uniqueRanks[2] === 4 &&
      uniqueRanks[3] === 3 &&
      uniqueRanks[4] === 2
    ) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  // Count rank frequencies
  const freqMap = new Map();
  for (const r of ranks) {
    freqMap.set(r, (freqMap.get(r) || 0) + 1);
  }
  // Sort groups by (count desc, rank desc)
  const groups = [...freqMap.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  let category = 0;
  let tieBreakers = [];

  if (isFlush && isStraight) {
    category = straightHigh === 14 ? 9 : 8;
    tieBreakers = [straightHigh];
  } else if (groups[0][1] === 4) {
    category = 7;
    tieBreakers = [groups[0][0], groups[1][0]];
  } else if (groups[0][1] === 3 && groups[1][1] === 2) {
    category = 6;
    tieBreakers = [groups[0][0], groups[1][0]];
  } else if (isFlush) {
    category = 5;
    tieBreakers = ranks;
  } else if (isStraight) {
    category = 4;
    tieBreakers = [straightHigh];
  } else if (groups[0][1] === 3) {
    category = 3;
    tieBreakers = [groups[0][0], groups[1][0], groups[2][0]];
  } else if (groups[0][1] === 2 && groups[1][1] === 2) {
    category = 2;
    tieBreakers = [groups[0][0], groups[1][0], groups[2][0]];
  } else if (groups[0][1] === 2) {
    category = 1;
    tieBreakers = [groups[0][0], groups[1][0], groups[2][0], groups[3][0]];
  } else {
    category = 0;
    tieBreakers = ranks;
  }

  return {
    category,
    name: HAND_NAMES[category].en,
    nameTh: HAND_NAMES[category].th,
    tieBreakers,
    score: computeScore(category, tieBreakers),
    bestCards: parsed.map(c => c.card)
  };
}

/**
 * Evaluate best poker hand from 2 to 7 cards.
 * - For 5-7 cards: evaluates all C(n, 5) combinations and picks the highest score.
 * - For 2-4 cards (e.g. Pre-Flop preview): identifies Pair / Trips / High Card.
 * @param {string[]} cards
 */
export function evaluateBestHand(cards) {
  if (!cards || cards.length === 0) return null;

  // Partial evaluation for < 5 cards (Pre-Flop UI display)
  if (cards.length < 5) {
    const parsed = cards
      .map(c => ({ card: c, rank: RANK_VALUE[c[0]], suit: c[1] }))
      .sort((a, b) => b.rank - a.rank);

    const freqMap = new Map();
    for (const c of parsed) {
      freqMap.set(c.rank, (freqMap.get(c.rank) || 0) + 1);
    }
    const groups = [...freqMap.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

    let category = 0;
    let tieBreakers = parsed.map(c => c.rank);

    if (groups[0][1] === 4) {
      category = 7;
      tieBreakers = [groups[0][0]];
    } else if (groups[0][1] === 3) {
      category = 3;
      tieBreakers = groups.map(g => g[0]);
    } else if (groups[0][1] === 2 && groups[1] && groups[1][1] === 2) {
      category = 2;
      tieBreakers = groups.map(g => g[0]);
    } else if (groups[0][1] === 2) {
      category = 1;
      tieBreakers = groups.map(g => g[0]);
    }

    return {
      category,
      name: HAND_NAMES[category].en,
      nameTh: HAND_NAMES[category].th,
      tieBreakers,
      score: computeScore(category, tieBreakers),
      bestCards: parsed.map(c => c.card)
    };
  }

  // Exact evaluation for 5 to 7 cards
  let best = null;
  const n = cards.length;

  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const res = evaluate5Cards([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || res.score > best.score) {
              best = res;
            }
          }
        }
      }
    }
  }

  return best;
}

/**
 * Compare two evaluated hand results.
 * Returns > 0 if handA wins, < 0 if handB wins, 0 if tie.
 */
export function compareHands(handA, handB) {
  return handA.score - handB.score;
}
