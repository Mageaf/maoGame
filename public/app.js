const $ = id => document.getElementById(id);
let session = null, state = null, selected = null, stream = null;

// Storage can be unavailable (private windows), so never let it break the game.
const save = (store, k, v) => { try { window[store].setItem(k, v); } catch {} };
const load = (store, k) => { try { return window[store].getItem(k); } catch { return null; } };

let errorTimer;
function showError(text) {
  $('error').textContent = text;
  $('error').hidden = false;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => ($('error').hidden = true), 3500);
}

async function post(url, body) {
  try {
    const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) { showError(data.error); return null; }
    return data;
  } catch {
    showError('No es pot connectar amb el servidor.');
    return null;
  }
}
const action = (type, extra = {}) => post('/action', { ...session, type, ...extra });

/* ---------- entering a room ---------- */

async function enter() {
  const name = $('name').value.trim();
  const code = $('code').value.trim().toUpperCase();
  const key = c => `mao:${c}:${name.toLowerCase()}`;
  const data = await post('/join', { name, code, token: load('localStorage', key(code)) });
  if (!data) return;
  save('localStorage', key(data.code), data.token);
  save('sessionStorage', 'mao', JSON.stringify(data));
  connect(data);
}

function connect(data) {
  session = data;
  history.replaceState(null, '', `?sala=${data.code}`);
  stream = new EventSource(`/events?code=${data.code}&token=${data.token}`);
  stream.onmessage = e => { state = JSON.parse(e.data); render(); };
  stream.onerror = () => {
    if (stream.readyState === EventSource.CLOSED) {
      save('sessionStorage', 'mao', '');
      $('game').hidden = true;
      $('login').hidden = false;
      showError('La sessió ha caducat. Torna a entrar.');
    } else showError('Connexió perduda. Reconnectant…');
  };
  $('login').hidden = true;
  $('game').hidden = false;
}

/* ---------- drawing the screen ---------- */

function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (className) e.className = className;
  return e;
}

function render() {
  const s = state;
  if (!s.hand.some(c => c.id === selected)) selected = null;
  $('room').textContent = s.code;
  $('start').textContent = s.started ? 'Nova ronda' : 'Comença la partida';
  $('undo').disabled = !s.canUndo;

  renderSeats();

  const out = s.started ? s.players.filter(p => p.cards === 0).map(p => p.name) : [];
  $('banner').hidden = !out.length;
  $('banner').textContent = `Sense cartes: ${out.join(', ')}`;

  $('table').replaceChildren(...s.pile.map(c => {
    const e = cardEl(c);
    e.style.left = `${c.x * 100}%`;
    e.style.top = `${c.y * 100}%`;
    e.style.setProperty('--rot', `${c.rot}deg`);
    return e;
  }));

  $('count').textContent = s.started ? s.deck : 52;
  $('draw').disabled = !s.started || !s.deck;
  const empty = s.started && !s.deck;
  $('reshuffle').hidden = !empty;
  $('discard').hidden = !(empty && s.hand.length > s.keep);
  $('discard').disabled = !selected;
  $('log').replaceChildren(...[...s.log].reverse().map(t => el('li', t)));
  renderHand();
  renderPreview();
}

// Players sit around the table in joining order, clockwise. You are always at the bottom.
function renderSeats() {
  const s = state, n = s.players.length;
  const mine = s.players.findIndex(p => p.id === s.me);
  $('arena').classList.toggle('crowded', n > 7);
  $('players').replaceChildren(...s.players.map((_, i) => {
    const p = s.players[(mine + i) % n];
    const angle = Math.PI / 2 + (i * 2 * Math.PI) / n;
    const li = el('li', undefined, 'seat' + (p.online ? '' : ' offline') + (i === 0 ? ' mine' : ''));
    li.style.left = `${50 + 38 * Math.cos(angle)}%`;
    li.style.top = `${50 + 42 * Math.sin(angle)}%`;
    const fan = el('div', undefined, 'fan');
    // Your own cards are shown below the table, so only the others get card backs.
    if (i > 0) for (let k = 0; k < Math.min(p.cards, 8); k++) fan.append(el('span', undefined, 'card back'));
    li.append(fan, el('span', i === 0 ? `${p.name} (tu)` : p.name, 'name'));
    if (s.started) li.append(el('span', `${p.cards} ${p.cards === 1 ? 'carta' : 'cartes'}`, 'num'));
    if (!p.online) li.append(el('span', 'desconnectat', 'num'));
    if (s.started) {
      const b = el('button', 'Penalitza');
      b.onclick = () => action('penalty', { target: p.id });
      li.append(b);
    }
    return li;
  }));
}

function renderHand() {
  $('hand').replaceChildren(...state.hand.map(c => {
    const e = cardEl(c);
    if (c.id === selected) e.classList.add('selected');
    e.onpointerdown = ev => startDrag(ev, c);
    return e;
  }));
}

function renderPreview() {
  const rot = $('rot').value;
  $('rotv').textContent = `${rot}°`;
  const card = state?.hand.find(c => c.id === selected);
  if (!card) return $('preview').replaceChildren();
  const e = cardEl({ ...card, down: $('down').checked });
  e.style.transform = `rotate(${rot}deg)`;
  $('preview').replaceChildren(e);
}

/* ---------- playing a card ---------- */

function playAt(card, clientX, clientY) {
  const r = $('table').getBoundingClientRect();
  const x = (clientX - r.left) / r.width, y = (clientY - r.top) / r.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  action('play', { card, x, y, rot: Number($('rot').value), down: $('down').checked });
  selected = null;
  $('rot').value = 0;
  $('down').checked = false;
  render();
}

function startDrag(ev, card) {
  ev.preventDefault();
  const sx = ev.clientX, sy = ev.clientY;
  let ghost = null;
  const move = e => {
    if (!ghost && Math.hypot(e.clientX - sx, e.clientY - sy) < 8) return;
    if (!ghost) {
      ghost = cardEl({ ...card, down: $('down').checked });
      ghost.classList.add('ghost');
      document.body.append(ghost);
    }
    ghost.style.left = `${e.clientX}px`;
    ghost.style.top = `${e.clientY}px`;
    ghost.style.transform = `translate(-50%, -50%) rotate(${$('rot').value}deg)`;
  };
  const end = e => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
    ghost?.remove();
    if (e.type === 'pointercancel') return;
    if (ghost) return playAt(card.id, e.clientX, e.clientY);
    selected = selected === card.id ? null : card.id;
    render();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
}

/* ---------- buttons ---------- */

$('enter').onclick = enter;
$('login').onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') enter(); };
$('table').onclick = e => { if (selected) playAt(selected, e.clientX, e.clientY); };
$('draw').onclick = () => action('draw');
$('undo').onclick = () => action('undo', { version: state.version });
$('reshuffle').onclick = () => action('reshuffle');
$('discard').onclick = () => action('discard', { card: selected });
$('start').onclick = () => {
  if (state.started && !confirm('Segur que vols començar una nova ronda?')) return;
  action('start', { confirm: state.started });
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(location.href); $('copy').textContent = 'Copiat!'; }
  catch { prompt("Copia l'enllaç:", location.href); }
  setTimeout(() => ($('copy').textContent = "Copia l'enllaç"), 1500);
};
$('rot').oninput = renderPreview;
$('down').onchange = renderPreview;

// Regular request so a free host does not fall asleep during a long discussion.
setInterval(() => { if (session) post('/ping', session); }, 5 * 60e3);

$('code').value = new URLSearchParams(location.search).get('sala') || '';
const previous = load('sessionStorage', 'mao');
if (previous) {
  const data = JSON.parse(previous);
  if (!$('code').value || $('code').value === data.code) connect(data);
}
