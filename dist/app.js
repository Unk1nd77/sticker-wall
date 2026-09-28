const asset = (file) => `./assets/stickers/${file}`;

const stickers = [
  { id: 'peepo-tired', name: 'Tired Peepo', file: 'peepo-0.webp', rarity: 'common', serial: '#18 204' },
  { id: 'peepo-rage', name: 'Rage Peepo', file: 'peepo-1.webp', rarity: 'rare', serial: '#7 109' },
  { id: 'peepo-torch', name: 'Torch Peepo', file: 'peepo-2.webp', rarity: 'epic', serial: '#2 481' },
  { id: 'peepo-smile', name: 'Nervous Peepo', file: 'peepo-3.webp', rarity: 'common', serial: '#21 882' },
  { id: 'peepo-eyes', name: 'Red Eyes Peepo', file: 'peepo-4.webp', rarity: 'legendary', serial: '#438' },
  { id: 'peepo-family', name: 'Peepo Family', file: 'peepo-5.webp', rarity: 'rare', serial: '#5 771' },
  { id: 'peepo-sad', name: 'Sad Peepo', file: 'peepo-6.webp', rarity: 'common', serial: '#32 091' },
  { id: 'peepo-wall', name: 'Wall Peepo', file: 'peepo-7.webp', rarity: 'rare', serial: '#9 104' },
  { id: 'peepo-fire', name: 'Fire Peepo', file: 'peepo-8.webp', rarity: 'epic', serial: '#1 805' },
  { id: 'peepo-hype', name: 'Hype Peepo', file: 'peepo-9.webp', rarity: 'rare', serial: '#6 228' },
  { id: 'peepo-laser', name: 'Laser Peepo', file: 'peepo-10.webp', rarity: 'legendary', serial: '#207' },
  { id: 'peepo-what', name: 'What Peepo', file: 'peepo-11.webp', rarity: 'common', serial: '#29 351' },
  { id: 'doge-side', name: 'Side-eye Doge', file: 'doge-0.webp', rarity: 'rare', serial: '#4 820' },
  { id: 'doge-dance', name: 'Dancing Doge', file: 'doge-1.webp', rarity: 'epic', serial: '#916' },
  { id: 'doge-bonk', name: 'Bonk Doge', file: 'doge-2.webp', rarity: 'legendary', serial: '#142' },
  { id: 'doge-wow', name: 'WOW Doge', file: 'doge-3.webp', rarity: 'rare', serial: '#3 742' },
  { id: 'troll-laser', name: 'Laser Troll', file: 'troll-0.png', rarity: 'epic', serial: '#1 337' },
  { id: 'troll-classic', name: 'Classic Troll', file: 'troll-1.png', rarity: 'rare', serial: '#8 008' },
  { id: 'troll-gold', name: 'Golden Troll', file: 'troll-2.png', rarity: 'legendary', serial: '#77' },
  { id: 'cat-stare', name: 'Staring Cat', file: 'cat-0.png', rarity: 'common', serial: '#44 201' },
  { id: 'cat-scream', name: 'Screaming Cat', file: 'cat-1.png', rarity: 'rare', serial: '#7 707' },
  { id: 'cat-what', name: 'What Cat', file: 'cat-2.png', rarity: 'epic', serial: '#1 842' },
  { id: 'cat-love', name: 'Love Cat', file: 'nyan-0.png', rarity: 'rare', serial: '#5 218' },
  { id: 'cat-gift', name: 'Gift Cat', file: 'nyan-1.png', rarity: 'epic', serial: '#1 933' },
  { id: 'cat-party', name: 'Party Cat', file: 'nyan-2.png', rarity: 'legendary', serial: '#321' }
];

const caseTypes = [
  { id: 'starter', name: 'Стартовый кейс', cost: 99, description: 'Peepo, Doge и классические мемы', glow: '#8b43ff', filter: 'none' },
  { id: 'peepo', name: 'Peepo Universe', cost: 199, description: 'Только лягушачьи реакции', glow: '#50dc74', filter: 'hue-rotate(72deg)' },
  { id: 'doge', name: 'Much Wow', cost: 249, description: 'Doge, Bonk и другие собаки', glow: '#ffba2e', filter: 'hue-rotate(310deg)' },
  { id: 'brainrot', name: 'Brainrot Box', cost: 399, description: 'Редкие мемы без контекста', glow: '#ff4ec7', filter: 'hue-rotate(140deg)' },
  { id: 'cats', name: 'Internet Cats', cost: 299, description: 'Коты, которые видели всё', glow: '#36c6ff', filter: 'hue-rotate(210deg)' },
  { id: 'genesis', name: 'Genesis Case', cost: 777, description: 'Лимитированная первая коллекция', glow: '#ffd12e', filter: 'sepia(.8) hue-rotate(340deg)' }
];

const rarityMeta = {
  common: { label: 'Common', chance: '70%', color: '#9aa9bd' },
  rare: { label: 'Rare', chance: '20%', color: '#3fa7ff' },
  epic: { label: 'Epic', chance: '8%', color: '#c658ff' },
  legendary: { label: 'Legendary', chance: '2%', color: '#ffc42e' }
};

const fallbackPlacements = [
  { id: 1, stickerId: 'doge-side', x: 16, y: 24, size: 142, rotation: -8 },
  { id: 2, stickerId: 'peepo-eyes', x: 42, y: 31, size: 122, rotation: 6 },
  { id: 3, stickerId: 'troll-laser', x: 71, y: 23, size: 136, rotation: -4 },
  { id: 4, stickerId: 'cat-gift', x: 84, y: 50, size: 128, rotation: 7 },
  { id: 5, stickerId: 'doge-dance', x: 31, y: 67, size: 128, rotation: -5 },
  { id: 6, stickerId: 'peepo-torch', x: 59, y: 71, size: 124, rotation: 4 },
  { id: 7, stickerId: 'troll-gold', x: 14, y: 78, size: 105, rotation: 8 },
  { id: 8, stickerId: 'cat-what', x: 79, y: 78, size: 112, rotation: -7 }
];

const byId = (id) => stickers.find((sticker) => sticker.id === id);
const safeLoad = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; }
};
const safeSave = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
};

let placements = safeLoad('stickerwall-placements-v2', fallbackPlacements);
let inventory = safeLoad('stickerwall-inventory-v2', Object.fromEntries(stickers.map((item, index) => [item.id, index % 7 === 0 ? 2 : 1])));
let balance = Number(safeLoad('stickerwall-balance-v2', 1250));
let selectedStickerId = null;
let selectedPlacementId = null;
let collectionFilter = 'all';
let searchTerm = '';
let zoom = 1;
let currentCase = caseTypes[0];
let spinState = 'idle';
let winningSticker = null;
let toastTimer;
let suppressBoardClick = false;

const placedLayer = document.querySelector('#placedLayer');
const wallBoard = document.querySelector('#wallBoard');
const wallViewport = document.querySelector('#wallViewport');
const coordinates = document.querySelector('#coordinates');
const wallInstruction = document.querySelector('#wallInstruction');
const stickerEditor = document.querySelector('#stickerEditor');
const collectionGrid = document.querySelector('#collectionGrid');
const casesGrid = document.querySelector('#casesGrid');
const reelTrack = document.querySelector('#reelTrack');
const dialog = document.querySelector('#caseDialog');
const revealButton = document.querySelector('#revealButton');
const caseDescription = document.querySelector('#caseDescription');
const toast = document.querySelector('#toast');

function showToast(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('show');
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function updateStats() {
  const total = Object.values(inventory).reduce((sum, count) => sum + count, 0);
  document.querySelector('#balanceValue').textContent = balance.toLocaleString('ru-RU');
  document.querySelector('#casesBalance').textContent = balance.toLocaleString('ru-RU');
  document.querySelector('#inventoryCount').textContent = total;
  document.querySelector('#collectionTotal').textContent = total;
  document.querySelector('#placedCount').textContent = placements.length;
  document.querySelector('#stickerCount').textContent = (612373 + placements.length).toLocaleString('ru-RU');
}

function setTab(name) {
  document.body.dataset.view = name;
  document.querySelectorAll('.view').forEach((view) => view.classList.toggle('active', view.id === `view-${name}`));
  document.querySelectorAll('.nav-link[data-tab]').forEach((link) => link.classList.toggle('active', link.dataset.tab === name));
  if (name === 'collection') renderCollection();
  if (name === 'cases') renderCases();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.querySelectorAll('.tab-trigger').forEach((button) => button.addEventListener('click', () => setTab(button.dataset.tab)));
document.querySelectorAll('[data-toast]').forEach((element) => element.addEventListener('click', () => showToast(element.dataset.toast)));

function renderPlaced() {
  placedLayer.innerHTML = placements.map((item) => {
    const sticker = byId(item.stickerId);
    if (!sticker) return '';
    return `<button class="placed-sticker${item.id === selectedPlacementId ? ' selected' : ''}" data-placement-id="${item.id}" style="left:${item.x}%;top:${item.y}%;--size:${item.size}px;--rotation:${item.rotation}deg" title="${sticker.name} ${sticker.serial}" aria-label="${sticker.name}"><img src="${asset(sticker.file)}" alt=""></button>`;
  }).join('');

  placedLayer.querySelectorAll('.placed-sticker').forEach((element) => {
    element.addEventListener('pointerdown', beginDrag);
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      selectedPlacementId = Number(element.dataset.placementId);
      stickerEditor.classList.add('show');
      renderPlaced();
    });
  });
  stickerEditor.classList.toggle('show', selectedPlacementId !== null && placements.some((item) => item.id === selectedPlacementId));
  updateStats();
}

function beginDrag(event) {
  event.preventDefault();
  event.stopPropagation();
  const id = Number(event.currentTarget.dataset.placementId);
  selectedPlacementId = id;
  suppressBoardClick = true;
  const move = (pointerEvent) => {
    const rect = wallBoard.getBoundingClientRect();
    const item = placements.find((placement) => placement.id === id);
    if (!item) return;
    item.x = Math.max(4, Math.min(96, ((pointerEvent.clientX - rect.left) / rect.width) * 100));
    item.y = Math.max(7, Math.min(93, ((pointerEvent.clientY - rect.top) / rect.height) * 100));
    renderPlaced();
  };
  const end = () => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', end);
    safeSave('stickerwall-placements-v2', placements);
    setTimeout(() => { suppressBoardClick = false; }, 50);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end, { once: true });
}

wallBoard.addEventListener('click', (event) => {
  if (suppressBoardClick) return;
  if (!selectedStickerId) {
    selectedPlacementId = null;
    stickerEditor.classList.remove('show');
    renderPlaced();
    showToast('Сначала выбери стикер в коллекции');
    return;
  }
  const rect = wallBoard.getBoundingClientRect();
  const sticker = byId(selectedStickerId);
  const nextId = placements.reduce((max, item) => Math.max(max, item.id), 0) + 1;
  placements.push({
    id: nextId,
    stickerId: selectedStickerId,
    x: Math.max(5, Math.min(95, ((event.clientX - rect.left) / rect.width) * 100)),
    y: Math.max(8, Math.min(92, ((event.clientY - rect.top) / rect.height) * 100)),
    size: 118,
    rotation: Math.round(Math.random() * 12 - 6)
  });
  selectedPlacementId = nextId;
  selectedStickerId = null;
  wallInstruction.textContent = `${sticker.name} наклеен — его можно перетащить и повернуть`;
  safeSave('stickerwall-placements-v2', placements);
  renderPlaced();
  showToast(`${sticker.name} появился на стене`);
});

wallViewport.addEventListener('mousemove', (event) => {
  const rect = wallViewport.getBoundingClientRect();
  const x = Math.round(((event.clientX - rect.left) / rect.width) * 1000);
  const y = Math.round(((event.clientY - rect.top) / rect.height) * 1000);
  coordinates.innerHTML = `X: ${x}&nbsp;&nbsp;&nbsp; Y: ${y}`;
});

function editSelected(mutator) {
  const item = placements.find((placement) => placement.id === selectedPlacementId);
  if (!item) return;
  mutator(item);
  safeSave('stickerwall-placements-v2', placements);
  renderPlaced();
}

document.querySelector('#rotateSticker').addEventListener('click', () => editSelected((item) => { item.rotation = (item.rotation + 15) % 360; }));
document.querySelector('#growSticker').addEventListener('click', () => editSelected((item) => { item.size = Math.min(220, item.size + 16); }));
document.querySelector('#shrinkSticker').addEventListener('click', () => editSelected((item) => { item.size = Math.max(64, item.size - 16); }));
document.querySelector('#removeSticker').addEventListener('click', () => {
  placements = placements.filter((item) => item.id !== selectedPlacementId);
  selectedPlacementId = null;
  safeSave('stickerwall-placements-v2', placements);
  renderPlaced();
  showToast('Стикер убран со стены');
});

function setZoom(next) {
  zoom = Math.min(1.45, Math.max(1, next));
  wallBoard.style.transform = `scale(${zoom})`;
  showToast(`Масштаб ${Math.round(zoom * 100)}%`);
}
document.querySelector('#zoomIn').addEventListener('click', () => setZoom(zoom + .15));
document.querySelector('#zoomOut').addEventListener('click', () => setZoom(zoom - .15));
document.querySelector('#fullscreen').addEventListener('click', async () => {
  if (!document.fullscreenElement) await wallViewport.requestFullscreen?.();
  else await document.exitFullscreen?.();
});

function stickerCard(sticker, extraClass = '') {
  const meta = rarityMeta[sticker.rarity];
  const count = inventory[sticker.id] || 0;
  return `<button class="collection-card ${extraClass}${selectedStickerId === sticker.id ? ' selected' : ''}" data-sticker-id="${sticker.id}">
    <span class="rarity ${sticker.rarity}">${meta.label}</span><span class="copy-count">×${count}</span>
    <span class="collection-art"><img src="${asset(sticker.file)}" alt="${sticker.name}"></span>
    <h3>${sticker.name}</h3><p>${sticker.serial}</p><footer><span>Наклеить на стену</span><span>♡ ${Math.floor(120 + Math.random() * 1700)}</span></footer>
  </button>`;
}

function renderCollection() {
  const filtered = stickers.filter((sticker) => {
    const matchesFilter = collectionFilter === 'all' || sticker.rarity === collectionFilter;
    const matchesSearch = !searchTerm || sticker.name.toLowerCase().includes(searchTerm);
    return matchesFilter && matchesSearch && (inventory[sticker.id] || 0) > 0;
  });
  collectionGrid.innerHTML = filtered.length ? filtered.map((sticker) => stickerCard(sticker)).join('') : '<p class="empty-state">По этому запросу стикеров не найдено.</p>';
  collectionGrid.querySelectorAll('.collection-card').forEach((card) => card.addEventListener('click', () => {
    selectedStickerId = card.dataset.stickerId;
    const sticker = byId(selectedStickerId);
    wallInstruction.textContent = `Выбран ${sticker.name} — кликни по стене`;
    showToast(`${sticker.name} выбран для наклейки`);
    setTab('wall');
  }));
}

document.querySelectorAll('.filter').forEach((button) => button.addEventListener('click', () => {
  collectionFilter = button.dataset.filter;
  document.querySelectorAll('.filter').forEach((item) => item.classList.toggle('active', item === button));
  renderCollection();
}));

function renderSidebar() {
  const previewIds = ['peepo-tired', 'doge-side', 'peepo-torch', 'troll-gold', 'peepo-laser'];
  document.querySelector('#oddsPreview').innerHTML = previewIds.map((id) => {
    const sticker = byId(id); const meta = rarityMeta[sticker.rarity];
    return `<article><div class="sticker-img"><img src="${asset(sticker.file)}" alt="${sticker.name}"></div><span class="rarity ${sticker.rarity}">${meta.label}</span><strong>${sticker.name}</strong><small>${meta.chance}</small></article>`;
  }).join('');
  const featured = ['troll-gold', 'peepo-laser', 'doge-bonk'];
  document.querySelector('#featuredStickers').innerHTML = featured.map((id, index) => {
    const sticker = byId(id);
    return `<article class="favorite-card"><div class="favorite-art"><img src="${asset(sticker.file)}" alt="${sticker.name}"></div><h3>${sticker.name}</h3><p>${sticker.serial}</p><div><span class="gold-text">◎ ${[149999,24990,12500][index].toLocaleString('ru-RU')}</span><span>♡ ${[2300,982,421][index].toLocaleString('ru-RU')}</span></div></article>`;
  }).join('');
}

function renderCases() {
  casesGrid.innerHTML = caseTypes.map((caseType, index) => {
    const dropIds = index === 1 ? ['peepo-rage','peepo-torch','peepo-eyes'] : index === 2 ? ['doge-side','doge-dance','doge-bonk'] : index === 4 ? ['cat-stare','cat-what','cat-party'] : ['peepo-eyes','doge-bonk','troll-gold'];
    return `<article class="case-card" style="--case-glow:${caseType.glow};--case-filter:${caseType.filter}">
      <span class="eyebrow">КОЛЛЕКЦИЯ 0${index + 1}</span><h2>${caseType.name}</h2><p>${caseType.description}</p>
      <div class="case-render" aria-hidden="true"><img src="./sticker-wall-reference.png" alt=""></div>
      <div class="drop-miniatures">${dropIds.map((id) => `<img src="${asset(byId(id).file)}" alt="">`).join('')}</div>
      <div class="case-card-bottom"><span class="price"><i>◎</i> ${caseType.cost}</span><button class="primary" data-open-case="${caseType.id}">Открыть кейс</button></div>
    </article>`;
  }).join('');
  casesGrid.querySelectorAll('[data-open-case]').forEach((button) => button.addEventListener('click', () => openCase(button.dataset.openCase)));
}

function pickWeighted() {
  const roll = Math.random() * 100;
  const rarity = roll < 2 ? 'legendary' : roll < 10 ? 'epic' : roll < 30 ? 'rare' : 'common';
  const pool = stickers.filter((sticker) => sticker.rarity === rarity);
  return pool[Math.floor(Math.random() * pool.length)];
}

function buildReel() {
  winningSticker = pickWeighted();
  const reel = Array.from({ length: 29 }, () => stickers[Math.floor(Math.random() * stickers.length)]);
  reel[23] = winningSticker;
  reelTrack.style.transition = 'none';
  reelTrack.style.transform = 'translateX(0)';
  reelTrack.innerHTML = reel.map((sticker, index) => `<article class="reel-item" data-reel-index="${index}" style="--rarity-color:${rarityMeta[sticker.rarity].color}"><img src="${asset(sticker.file)}" alt=""><span>${sticker.name}</span></article>`).join('');
}

function openCase(caseId) {
  currentCase = caseTypes.find((item) => item.id === caseId) || caseTypes[0];
  spinState = 'idle';
  document.querySelector('#caseTitle').textContent = currentCase.name;
  document.querySelector('#caseCost').textContent = currentCase.cost;
  caseDescription.textContent = 'Нажми «Открыть», и лента остановится на твоём стикере.';
  revealButton.disabled = false;
  revealButton.innerHTML = `Открыть за <span id="caseCost">${currentCase.cost}</span> ◎`;
  buildReel();
  dialog.showModal();
}

document.querySelectorAll('[data-open-case]').forEach((button) => button.addEventListener('click', () => openCase(button.dataset.openCase)));
document.querySelector('#dialogClose').addEventListener('click', () => { if (spinState !== 'spinning') dialog.close(); });
dialog.addEventListener('click', (event) => { if (event.target === dialog && spinState !== 'spinning') dialog.close(); });

revealButton.addEventListener('click', () => {
  if (spinState === 'won') {
    dialog.close();
    setTab('collection');
    return;
  }
  if (spinState === 'spinning') return;
  if (balance < currentCase.cost) { showToast('Недостаточно монет'); return; }
  balance -= currentCase.cost;
  safeSave('stickerwall-balance-v2', balance);
  updateStats();
  spinState = 'spinning';
  revealButton.disabled = true;
  revealButton.textContent = 'Крутим...';
  caseDescription.textContent = 'Лента набирает скорость';
  const target = reelTrack.querySelector('[data-reel-index="23"]');
  const shell = reelTrack.parentElement;
  const destination = shell.clientWidth / 2 - (target.offsetLeft + target.offsetWidth / 2) + (Math.random() * 34 - 17);
  requestAnimationFrame(() => {
    reelTrack.style.transition = 'transform 5.2s cubic-bezier(.08,.72,.08,1)';
    reelTrack.style.transform = `translateX(${destination}px)`;
  });
  const finish = () => {
    spinState = 'won';
    inventory[winningSticker.id] = (inventory[winningSticker.id] || 0) + 1;
    safeSave('stickerwall-inventory-v2', inventory);
    const meta = rarityMeta[winningSticker.rarity];
    caseDescription.innerHTML = `<strong style="color:${meta.color}">${meta.label}: ${winningSticker.name}</strong><br>Стикер добавлен в твою коллекцию`;
    revealButton.disabled = false;
    revealButton.textContent = 'Забрать в коллекцию';
    updateStats();
    showToast(`Выпал ${winningSticker.name}!`);
  };
  reelTrack.addEventListener('transitionend', finish, { once: true });
});

document.querySelector('#searchForm').addEventListener('submit', (event) => {
  event.preventDefault();
  searchTerm = document.querySelector('#searchInput').value.trim().toLowerCase();
  if (!searchTerm) { showToast('Напиши имя мема: Doge, Peepo, Troll...'); return; }
  setTab('collection');
  renderCollection();
});

renderSidebar();
renderPlaced();
renderCollection();
renderCases();
updateStats();
