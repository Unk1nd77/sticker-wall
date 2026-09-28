const wallImage = document.querySelector('#wallImage');
const viewport = document.querySelector('#wallViewport');
const coordinates = document.querySelector('#coordinates');
const toast = document.querySelector('#toast');
const dialog = document.querySelector('#caseDialog');
const revealButton = document.querySelector('#revealButton');
const openedSticker = document.querySelector('#openedSticker');
const caseTitle = document.querySelector('#caseTitle');
const caseDescription = document.querySelector('#caseDescription');
const caseEyebrow = document.querySelector('#caseEyebrow');
const balanceValue = document.querySelector('#balanceValue');

let zoom = 1;
let toastTimer;
let isOpened = false;

const stickers = [
  { emoji: '🐱', name: 'Котик', rarity: 'COMMON', note: 'Новый стикер добавлен в коллекцию' },
  { emoji: '😎', name: 'Утка в очках', rarity: 'RARE', note: 'Редкий стикер! Отличный старт' },
  { emoji: '🐈‍⬛', name: 'Космо-кот', rarity: 'EPIC', note: 'Эпический стикер — повезло!' },
  { emoji: '🐸', name: 'Golden Pepe', rarity: 'LEGENDARY', note: 'Легендарный дроп — 1.8%!' }
];

function showToast(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('show');
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function setZoom(next) {
  zoom = Math.min(1.7, Math.max(1, next));
  wallImage.style.transform = `scale(${zoom})`;
  showToast(`Масштаб ${Math.round(zoom * 100)}%`);
}

document.querySelector('#zoomIn').addEventListener('click', () => setZoom(zoom + .18));
document.querySelector('#zoomOut').addEventListener('click', () => setZoom(zoom - .18));
document.querySelector('#fullscreen').addEventListener('click', async () => {
  if (!document.fullscreenElement) {
    await viewport.requestFullscreen?.();
  } else {
    await document.exitFullscreen?.();
  }
});

viewport.addEventListener('mousemove', (event) => {
  const rect = viewport.getBoundingClientRect();
  const x = Math.round(((event.clientX - rect.left) / rect.width) * 1000);
  const y = Math.round(((event.clientY - rect.top) / rect.height) * 1000);
  coordinates.innerHTML = `X: ${x}&nbsp;&nbsp;&nbsp; Y: ${y}`;
});

document.querySelectorAll('[data-toast]').forEach((element) => {
  element.addEventListener('click', () => showToast(element.dataset.toast));
});

document.querySelectorAll('.wall-hotspot').forEach((element) => {
  element.addEventListener('click', () => showToast(`${element.dataset.sticker} · владелец @pixelman`));
});

function resetCase() {
  isOpened = false;
  openedSticker.textContent = '?';
  openedSticker.classList.remove('revealed');
  caseEyebrow.textContent = 'СТАРТОВЫЙ КЕЙС';
  caseTitle.textContent = 'Готов открыть?';
  caseDescription.textContent = 'Внутри один случайный стикер для твоей коллекции.';
  revealButton.textContent = 'Открыть за 99';
}

document.querySelectorAll('[data-open-case]').forEach((button) => {
  button.addEventListener('click', () => {
    resetCase();
    dialog.showModal();
  });
});

document.querySelector('#dialogClose').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
});

revealButton.addEventListener('click', () => {
  if (isOpened) {
    dialog.close();
    showToast('Стикер уже в твоей коллекции');
    return;
  }
  const item = stickers[Math.floor(Math.random() * stickers.length)];
  isOpened = true;
  openedSticker.textContent = item.emoji;
  openedSticker.classList.remove('revealed');
  void openedSticker.offsetWidth;
  openedSticker.classList.add('revealed');
  caseEyebrow.textContent = item.rarity;
  caseTitle.textContent = item.name;
  caseDescription.textContent = item.note;
  revealButton.textContent = 'Забрать в коллекцию';
  balanceValue.textContent = '1 151';
});

document.querySelector('#searchForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const query = document.querySelector('#searchInput').value.trim();
  showToast(query ? `Ищем «${query}» на стене` : 'Напиши имя стикера или пользователя');
});
