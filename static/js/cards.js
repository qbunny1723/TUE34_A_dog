// 汪汪出牌｜卡面使用 A 組同學手繪原圖（static/cards/）；形狀／骨頭／腳印等小圖示仍供場景使用
export const COLOR_HEX = { 紅: '#ef8f86', 黃: '#f0cc45', 藍: '#5cc3ee', 綠: '#3f8f3f', 黑: '#3a3236' };   // 取自同學卡面色帶
export const COLOR_SHAPE = { 紅: 'heart', 黃: 'star', 藍: 'drop', 綠: 'leaf' };
export const COLOR_NAME = { 紅: '紅・愛心', 黃: '黃・星星', 藍: '藍・水滴', 綠: '綠・葉子' };
export const KIND_NAME = { num: '數字', skip: '禁止', reverse: '迴轉', draw2: '+2', wild: '變色', wild4: '+4' };

export function shapePath(g, shape, cx, cy, s) {
  g.beginPath();
  if (shape === 'heart') {
    g.moveTo(cx, cy + s * 0.9);
    g.bezierCurveTo(cx - s * 1.4, cy - s * 0.1, cx - s * 0.6, cy - s * 1.2, cx, cy - s * 0.45);
    g.bezierCurveTo(cx + s * 0.6, cy - s * 1.2, cx + s * 1.4, cy - s * 0.1, cx, cy + s * 0.9);
  } else if (shape === 'star') {
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? s * 0.45 : s; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  } else if (shape === 'drop') {
    g.moveTo(cx, cy - s); g.bezierCurveTo(cx + s * 0.2, cy - s * 0.5, cx + s * 0.85, cy, cx + s * 0.7, cy + s * 0.45);
    g.arc(cx, cy + s * 0.35, s * 0.7, 0.15, Math.PI - 0.15); g.bezierCurveTo(cx - s * 0.85, cy, cx - s * 0.2, cy - s * 0.5, cx, cy - s);
  } else {
    g.moveTo(cx, cy - s); g.quadraticCurveTo(cx + s * 1.1, cy - s * 0.2, cx, cy + s); g.quadraticCurveTo(cx - s * 1.1, cy - s * 0.2, cx, cy - s);
  }
  g.closePath();
}

export function paw(g, cx, cy, s, colors) {
  const c = i => Array.isArray(colors) ? colors[i % colors.length] : colors;
  g.fillStyle = c(4 % (Array.isArray(colors) ? colors.length : 1));
  g.beginPath(); g.ellipse(cx, cy + s * 0.35, s * 0.62, s * 0.5, 0, 0, Math.PI * 2); g.fill();
  [[-0.62, -0.25], [-0.22, -0.62], [0.22, -0.62], [0.62, -0.25]].forEach(([dx, dy], i) => {
    g.fillStyle = c(i); g.beginPath(); g.ellipse(cx + dx * s, cy + dy * s, s * 0.22, s * 0.28, dx * 0.6, 0, Math.PI * 2); g.fill();
  });
}

export function bone(g, cx, cy, len, th, rot, fill) {
  g.save(); g.translate(cx, cy); g.rotate(rot); g.fillStyle = fill;
  g.fillRect(-len / 2, -th / 2, len, th);
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([sx, sy]) => { g.beginPath(); g.arc(sx * len / 2, sy * th * 0.55, th * 0.62, 0, Math.PI * 2); g.fill(); });
  g.restore();
}

// ── 卡面：直接使用 A 組在「汪汪_UNO_3D.html」裡畫的 57 張原圖（static/cards/）
const ART_W = 224, ART_H = 340, K = 2;          // 原圖尺寸；畫布放大 2 倍讓 3D 貼圖較清楚
export const CARD_ASPECT = ART_W / ART_H;
const C_KEY = { 紅: 'r', 黃: 'y', 藍: 'b', 綠: 'g', 黑: 'k' };
const V_KEY = { 禁止: 'skip', 迴轉: 'rev', '+2': 'd2', 變色: 'wild', '+4': 'd4' };
const artKey = c => `${C_KEY[c.color]}_${V_KEY[c.value] || c.value}`;
const ART = new Map();
function loadImg(name) {
  return new Promise((ok) => {
    const im = new Image();
    im.onload = () => { ART.set(name, im); ok(); };
    im.onerror = () => { console.warn('卡面載入失敗', name); ok(); };
    im.src = `/static/cards/${name}.webp`;
  });
}
{
  const names = ['back'];
  for (const c of ['r', 'y', 'b', 'g']) for (const v of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', 'd2']) names.push(`${c}_${v}`);
  names.push('k_wild', 'k_d4');
  await Promise.all(names.map(loadImg));   // 模組頂層等待：卡圖都載好，遊戲才開始
}

const cache = new Map();

export function drawFace(card) {
  const key = card ? `${card.color}${card.value}` : 'back';
  if (cache.has(key)) return cache.get(key);
  const cv = document.createElement('canvas'); cv.width = ART_W * K; cv.height = ART_H * K;
  const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
  const im = ART.get(card ? artKey(card) : 'back');
  if (im) g.drawImage(im, 0, 0, cv.width, cv.height);
  cache.set(key, cv);
  return cv;
}

const urlCache = new Map();
export function faceURL(card) {
  const key = `${card.color}${card.value}`;
  if (!urlCache.has(key)) urlCache.set(key, drawFace(card).toDataURL());
  return urlCache.get(key);
}

export function cardName(c) {
  return c.color === '黑' ? c.value : c.color + c.value;
}
