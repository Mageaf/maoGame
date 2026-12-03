// Classic French-suited cards, drawn as SVG. All artwork is defined here.
const SUITS = {
  '♥': 'M10 18C4 13 1 10 1 6.500C1 3.500 3.300 2 5.500 2C7.500 2 9.200 3.200 10 5C10.800 3.200 12.500 2 14.500 2C16.700 2 19 3.500 19 6.500C19 10 16 13 10 18Z',
  '♦': 'M10 1L17 10L10 19L3 10Z',
  '♠': 'M10 1C13 6 19 8 19 12.500C19 17 13.500 17.500 11 14.500L13 19H7L9 14.500C6.500 17.500 1 17 1 12.500C1 8 7 6 10 1Z',
  '♣': 'M10 1a4.3 4.3 0 0 1 3.200 7.200a4.300 4.300 0 1 1-2.400 6.300L13 19H7l2.200-4.500a4.300 4.300 0 1 1-2.400-6.300A4.300 4.300 0 0 1 10 1Z',
};

// Where the pips go on each number card: [x, y] on a 100 x 140 card.
const L = 34, M = 50, R = 66;
const sides = ys => ys.flatMap(y => [[L, y], [R, y]]);
const PIPS = {
  A: [[M, 70]],
  2: [[M, 30], [M, 110]],
  3: [[M, 30], [M, 70], [M, 110]],
  4: sides([30, 110]),
  5: [...sides([30, 110]), [M, 70]],
  6: sides([30, 70, 110]),
  7: [...sides([30, 70, 110]), [M, 50]],
  8: [...sides([30, 70, 110]), [M, 50], [M, 90]],
  9: [...sides([30, 57, 83, 110]), [M, 70]],
  10: [...sides([30, 57, 83, 110]), [M, 43], [M, 97]],
};

function pip(suit, x, y, size) {
  const flip = y > 70 ? ` rotate(180 ${x} ${y})` : '';
  return `<path d="${SUITS[suit]}" transform="${flip} translate(${x - size / 2} ${y - size / 2}) scale(${size / 20})"/>`;
}

// Court cards: a framed half figure, repeated upside down.
function court(rank, suit, ink) {
  const hat = {
    K: '<path d="M37 37V24l6 6 7-10 7 10 6-6v13Z" fill="#e8b923"/>',
    Q: '<path d="M38 37q2-12 12-12t12 12Z" fill="#e8b923"/><circle cx="50" cy="23" r="3" fill="#e8b923"/>',
    J: '<path d="M37 37q0-13 17-12l11-5-3 17Z" fill="#2f5d9b"/>',
  }[rank];
  const face = {
    K: '<path d="M41 47q9 20 18 0l-9 5Z" fill="#8a5a2b"/>',
    Q: '<path d="M39 38q-6 14 0 20l5-8ZM61 38q6 14 0 20l-5-8Z" fill="#8a5a2b"/>',
    J: '<path d="M40 38h5l-4 14ZM60 38h-5l4 14Z" fill="#c98f3d"/>',
  }[rank];
  const half = `<path d="M23 70V66q5-12 27-12t27 12v4Z" fill="${ink}" stroke="none"/>
    <path d="M43 57l7 13 7-13Z" fill="#e8b923"/>
    <circle cx="50" cy="43" r="10" fill="#f6d3b0"/>
    <path d="M46 42h.1M54 42h.1M47 48h6" stroke="#222" stroke-width="2" stroke-linecap="round"/>
    ${face}${hat}<g fill="${ink}">${pip(suit, 30, 27, 11)}</g>`;
  return `<rect x="21" y="14" width="58" height="112" fill="#fbeec2" stroke="#2f5d9b" stroke-width="2"/>
    ${half}<g transform="rotate(180 50 70)">${half}</g>
    <path d="M22 70H78" stroke="#2f5d9b" stroke-width="2"/>`;
}

function cardSvg(rank, suit) {
  const ink = suit === '♥' || suit === '♦' ? '#c4202a' : '#161616';
  const corner = `<text x="11" y="19" text-anchor="middle" font-family="Georgia, serif" font-size="${rank === '10' ? 15 : 18}" font-weight="bold">${rank}</text>${pip(suit, 11, 29, 12)}`;
  let body;
  if (rank in PIPS) body = PIPS[rank].map(([x, y]) => pip(suit, x, y, rank === 'A' ? 44 : 18)).join('');
  else body = court(rank, suit, ink);
  return `<svg viewBox="0 0 100 140" role="img" aria-label="${rank}${suit}" fill="${ink}">${body}${corner}<g transform="rotate(180 50 70)">${corner}</g></svg>`;
}

function cardEl(c) {
  const e = document.createElement('div');
  e.className = c.down ? 'card back' : 'card';
  if (!c.down) e.innerHTML = cardSvg(c.r, c.s); // r and s only come from our server's deck
  return e;
}
