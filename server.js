const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const START_CARDS = 3;   // cards dealt at the start
const KEEP_CARDS = 3;    // with an empty deck you may discard down to this
const MAX_UNDO = 100;
const rooms = new Map();

/* ---------- game logic ---------- */

function newDeck() {
  const cards = [];
  for (const s of ['♠', '♥', '♦', '♣'])
    for (const r of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'])
      cards.push({ r, s });
  return shuffle(cards);
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Cards get a random id, so an id never reveals which card it is.
const tag = c => ({ r: c.r, s: c.s, id: crypto.randomBytes(5).toString('hex') });
const clamp = (v, min, max) => Math.min(max, Math.max(min, Number(v) || 0));

function deal(room) {
  const deck = newDeck().map(tag);
  const hands = {};
  for (const p of room.players) hands[p.id] = deck.splice(0, START_CARDS);
  const pile = [{ ...deck.pop(), x: 0.5, y: 0.5, rot: 0, down: false }];
  room.game = { deck, hands, pile, discards: [] };
  room.history = [];
}

function log(room, text) {
  room.log.push(text);
  if (room.log.length > 30) room.log.shift();
}

// Each action checks first, then saves an undo snapshot, then changes the state.
function act(room, me, msg) {
  if (msg.type === 'start') {
    if (room.game && !msg.confirm) throw 'La partida ja ha començat.';
    if (room.players.length > 17) throw 'Hi ha massa jugadors.';
    deal(room);
    log(room, `${me.name} ha repartit una nova ronda.`);
    return;
  }
  const g = room.game;
  if (!g) throw 'La partida encara no ha començat.';

  if (msg.type === 'undo') {
    // The version check stops two people from undoing twice by accident.
    if (msg.version !== room.version) throw 'La taula ha canviat. Torna-ho a provar.';
    const last = room.history.pop();
    if (!last) throw 'No hi ha res per desfer.';
    room.game = last.game;
    log(room, `${me.name} ha desfet: «${last.text}»`);
    return;
  }

  const hand = g.hands[me.id];
  const snapshot = structuredClone(g);
  let text;
  const takeFromHand = () => {
    const i = hand.findIndex(c => c.id === msg.card);
    if (i < 0) throw 'No tens aquesta carta.';
    return hand.splice(i, 1)[0];
  };

  if (msg.type === 'play') {
    const card = takeFromHand();
    const down = msg.down === true;
    g.pile.push({ ...card, down, x: clamp(msg.x, 0, 1), y: clamp(msg.y, 0, 1), rot: clamp(msg.rot, -180, 180) });
    text = `${me.name} ha jugat ${down ? 'una carta de cara avall' : card.r + card.s}.`;
  } else if (msg.type === 'draw') {
    if (!g.deck.length) throw 'La baralla és buida.';
    hand.push(g.deck.pop());
    text = `${me.name} ha robat una carta.`;
  } else if (msg.type === 'penalty') {
    const target = room.players.find(p => p.id === msg.target);
    if (!target) throw 'Jugador desconegut.';
    if (!g.deck.length) throw 'La baralla és buida: no es pot donar cap carta.';
    g.hands[target.id].push(g.deck.pop());
    text = target === me
      ? `${me.name} s'ha penalitzat.`
      : `${me.name} ha penalitzat ${target.name}.`;
  } else if (msg.type === 'discard') {
    if (g.deck.length) throw 'Només pots descartar quan la baralla és buida.';
    if (hand.length <= KEEP_CARDS) throw `No pots quedar-te amb menys de ${KEEP_CARDS} cartes descartant.`;
    g.discards.push(takeFromHand());
    text = `${me.name} ha descartat una carta.`;
  } else if (msg.type === 'reshuffle') {
    if (g.deck.length) throw 'La baralla encara té cartes.';
    const cards = [...g.discards, ...g.pile.slice(0, -1)];
    if (!cards.length) throw 'No hi ha cartes per barrejar.';
    g.deck = shuffle(cards.map(tag));
    g.discards = [];
    g.pile = g.pile.slice(-1);
    text = `${me.name} ha tornat a barrejar la baralla.`;
  } else {
    throw 'Acció desconeguda.';
  }

  room.history.push({ game: snapshot, text });
  if (room.history.length > MAX_UNDO) room.history.shift();
  log(room, text);
}

// What ONE player is allowed to see.
function view(room, me) {
  const g = room.game;
  return {
    code: room.code,
    version: room.version,
    me: me.id,
    started: !!g,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      online: p.streams.size > 0,
      cards: g ? g.hands[p.id].length : 0,
    })),
    hand: g ? g.hands[me.id] : [],
    deck: g ? g.deck.length : 0,
    pile: g ? g.pile.slice(-20).map(c => ({
      x: c.x, y: c.y, rot: c.rot, down: c.down,
      ...(c.down ? {} : { r: c.r, s: c.s }),
    })) : [],
    canUndo: room.history.length > 0,
    keep: KEEP_CARDS,
    log: room.log,
  };
}

function broadcast(room) {
  room.version++;
  room.touched = Date.now();
  for (const p of room.players) {
    const data = `data: ${JSON.stringify(view(room, p))}\n\n`;
    for (const res of p.streams) res.write(data);
  }
}

function join({ code, name, token }) {
  name = String(name || '').trim().slice(0, 20);
  if (!name) throw 'Escriu el teu nom.';
  code = String(code || '').trim().toUpperCase();
  let room;
  if (code) {
    room = rooms.get(code);
    if (!room) throw 'Aquesta sala no existeix.';
  }
  const existing = room?.players.find(p => p.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (existing.token !== token) throw 'Aquest nom ja està agafat.';
    return { code, token };
  }
  if (!room) {
    do code = crypto.randomBytes(3).toString('hex').toUpperCase(); while (rooms.has(code));
    room = { code, players: [], game: null, history: [], log: [], version: 0, touched: Date.now() };
    rooms.set(code, room);
  }
  if (room.players.length >= 17) throw 'La sala és plena.';
  const player = { id: crypto.randomBytes(4).toString('hex'), token: crypto.randomBytes(16).toString('hex'), name, streams: new Set() };
  room.players.push(player);
  if (room.game) {
    room.game.hands[player.id] = room.game.deck.splice(0, START_CARDS);
    room.history = []; // old snapshots don't include the new player
  }
  log(room, `${name} ha entrat a la sala.`);
  broadcast(room);
  return { code, token: player.token };
}

function find(code, token) {
  const room = rooms.get(code);
  const me = room?.players.find(p => p.token === token);
  if (!me) throw 'La sessió ha caducat. Torna a entrar.';
  return { room, me };
}

/* ---------- web server ---------- */

const FILES = {
  '/': ['index.html', 'text/html'],
  '/cards.js': ['cards.js', 'text/javascript'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
};

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && FILES[url.pathname]) {
    const [file, type] = FILES[url.pathname];
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
    return fs.createReadStream(path.join(__dirname, 'public', file)).pipe(res);
  }

  // Live updates (Server-Sent Events)
  if (req.method === 'GET' && url.pathname === '/events') {
    let found;
    try { found = find(url.searchParams.get('code'), url.searchParams.get('token')); }
    catch (e) { return send(res, 403, { error: e }); }
    const { room, me } = found;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    me.streams.add(res);
    const beat = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(beat); me.streams.delete(res); broadcast(room); });
    return broadcast(room);
  }

  if (req.method === 'POST' && ['/join', '/action', '/ping'].includes(url.pathname)) {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      try {
        const msg = JSON.parse(body || '{}');
        if (url.pathname === '/join') return send(res, 200, join(msg));
        const { room, me } = find(msg.code, msg.token);
        room.touched = Date.now();
        if (url.pathname === '/action') { act(room, me, msg); broadcast(room); }
        send(res, 200, { ok: true });
      } catch (e) {
        if (typeof e !== 'string') console.error(e);
        send(res, 400, { error: typeof e === 'string' ? e : 'Hi ha hagut un error.' });
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('No trobat');
}).listen(PORT, () => console.log(`Mao en marxa a http://localhost:${PORT}`));

// Remove rooms unused for 6 hours
setInterval(() => {
  for (const [code, room] of rooms)
    if (Date.now() - room.touched > 6 * 3600e3) rooms.delete(code);
}, 600e3);
