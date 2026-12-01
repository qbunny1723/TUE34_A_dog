// 汪汪出牌｜Three.js 場景：寵物遊樂場、矮牌桌、四隻犬偶、吠叫鈴、冠軍台（全部程序化原創模型）
import * as THREE from 'three';
import { drawFace, CARD_ASPECT, COLOR_HEX, COLOR_SHAPE, shapePath, paw, bone } from './cards.js';

export const SEAT_COLORS = ['#e8823c', '#3f8ecf', '#9a62c9', '#36a37f'];
export const SEAT_MARKS = ['●', '▲', '■', '◆'];
// 小狗配色參考 A 組網頁：白色圓臉＋不同顏色的垂耳，衣服顏色＝座位色
const PUP = [
  { fur: '#fffaf3', ear: '#c4876a', spot: '#e2b49c' },
  { fur: '#fffaf3', ear: '#8f96b8', spot: '#c3c8de' },
  { fur: '#fffaf3', ear: '#d9a35f', spot: '#ebc896' },
  { fur: '#fff6ea', ear: '#9a6a4f', spot: '#cfa58a' },
];
const PILE_K = 1.5;   // 中央棄牌放大，從座位上也看得清楚
const SEAT_R = 3.75, FAN_R = 2.85, ME_FAN_R = 3.2, TABLE_R = 3.3, TABLE_Y = 0.62;   // 大圓桌：小狗坐在桌邊，牌放在各自面前
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);

export function seatAngle(i) { return Math.PI / 2 + i * Math.PI / 2; }
function seatPos(i, r) { const a = seatAngle(i); return new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r); }

function canvasTex(w, h, fn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function noiseTex(base, spots, n, size = 256, rep = 1) {
  const t = canvasTex(size, size, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < n; i++) { g.fillStyle = spots[i % spots.length]; g.globalAlpha = 0.25 + Math.random() * 0.4; const r = 1 + Math.random() * 3; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, r, 0, 7); g.fill(); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); return t;
}

let LABEL_K = 1;   // 窄視窗時縮小螢幕尺寸標籤，避免超出畫面
function labelSprite(text, opts = {}) {
  const { bg = 'rgba(255,248,235,.94)', fg = '#4a3324', border = '#5b4636', px = 34, h = 0.055 } = opts;
  const c = document.createElement('canvas'); const g = c.getContext('2d');
  g.font = `900 ${px}px "Microsoft JhengHei","Noto Sans TC",sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + px * 1.2; c.width = w; c.height = px * 1.7;
  g.font = `900 ${px}px "Microsoft JhengHei","Noto Sans TC",sans-serif`;
  g.fillStyle = bg; g.strokeStyle = border; g.lineWidth = 4;
  const r = c.height / 2 - 3; g.beginPath(); g.roundRect(2, 2, w - 4, c.height - 4, r); g.fill(); g.stroke();
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, transparent: true });
  const s = new THREE.Sprite(m); s.userData.base = [h * w / c.height, h]; s.scale.set(h * w / c.height * LABEL_K, h * LABEL_K, 1); s.renderOrder = 10; s.userData.text = text;
  return s;
}
function iconSprite(draw, size = 0.09) {
  const tex = canvasTex(128, 128, draw);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, transparent: true }));
  s.userData.base = [size, size]; s.scale.set(size * LABEL_K, size * LABEL_K, 1); s.renderOrder = 11; return s;
}

const texCache = new Map();
function faceTex(card) {
  const key = card ? card.color + card.value : 'back';
  if (!texCache.has(key)) { const t = new THREE.CanvasTexture(drawFace(card)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; texCache.set(key, t); }
  return texCache.get(key);
}
const CARD_W = 0.62, CARD_H = CARD_W / CARD_ASPECT, CARD_T = 0.014;   // 依同學卡圖比例 224×340
const cardGeo = new THREE.BoxGeometry(CARD_W, CARD_H, CARD_T);
const edgeMat = new THREE.MeshStandardMaterial({ color: '#f2e4c8', roughness: 0.8 });
function cardMesh(card) {
  // alphaTest：保留同學卡圖的圓角（角落透明）
  // 卡面用 Basic 材質：不受燈光影響，顏色和同學原圖一模一樣
  const back = new THREE.MeshBasicMaterial({ map: faceTex(null), alphaTest: 0.5 });
  const front = new THREE.MeshBasicMaterial({ map: card ? faceTex(card) : faceTex(null), alphaTest: 0.5 });
  const m = new THREE.Mesh(cardGeo, [edgeMat, edgeMat, edgeMat, edgeMat, front, back]);
  m.castShadow = true; m.userData.card = card || null; return m;
}
function setCardFace(m, card) { m.material[4].map = faceTex(card); m.material[4].needsUpdate = true; m.userData.card = card; }

function std(color, o = {}) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75 }, o)); }
function shadowAll(o) { o.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } }); }

// ---- 依使用者提供的 GIF（static/dogs/src/）做的 3D 品種狗：坐在木板凳上、會左右張望、搖尾巴 ----
// ref/frames/dur 只給設定畫面的參考小圖用
const BREEDS = {
  shiba: { name: '柴犬', file: 'dog3.png', frames: 9, dur: 0.18, fur: '#ee9d4e', light: '#fbe5c3', ear: 'prick', tail: 'curl', eyes: 'happy', paw: '#fbe5c3', cheeks: true },
  dalmatian: { name: '大麥町', file: 'dog2.png', frames: 9, dur: 0.18, fur: '#fbfaf5', light: '#ffffff', earCol: '#2b2b2e', ear: 'floppy', tail: 'thin', spots: '#2b2b2e', collar: '#c9302c', tag: 'paw', paw: '#fbfaf5' },
  collie: { name: '邊境牧羊犬', file: 'dog4.png', frames: 9, dur: 0.18, fur: '#28282d', light: '#f6f3ec', ear: 'semi', tail: 'plume', tailTip: '#f6f3ec', blaze: true, ruff: true, paw: '#f6f3ec' },
  golden: { name: '黃金獵犬', file: 'dog5.png', frames: 9, dur: 0.18, fur: '#e3a64f', light: '#f2c983', earCol: '#d08f3b', ear: 'floppy', tail: 'plume', collar: '#8a2a2a', tag: 'bone', paw: '#e3a64f', fluffy: true },
  flower: { name: '花花小狗', file: 'dog7.png', frames: 6, dur: 0.14, fur: '#fff7ec', light: '#ffffff', earCol: '#d6874a', patch: '#d6874a', ear: 'floppy', tail: 'thin', tailCol: '#d6874a', collar: '#d7372f', tag: 'bone', paw: '#fff7ec', blush: true, tuft: true },
};
export const DOG_CHOICES = Object.entries(BREEDS).map(([id, b]) => ({ id, name: b.name, file: b.file, frames: b.frames, dur: b.dur }));

// 在橢球表面貼斑點（大麥町）
const spotGeo = new THREE.SphereGeometry(1, 12, 8);
function spots(parent, c, r, n, mat, seed) {
  let sd = seed; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const Z = new THREE.Vector3(0, 0, 1);
  for (let k = 0; k < n; k++) {
    const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, q = Math.sqrt(1 - u * u);
    const d = new THREE.Vector3(q * Math.cos(th), u, q * Math.sin(th));
    const nrm = new THREE.Vector3(d.x / r.x, d.y / r.y, d.z / r.z).normalize();
    const m = new THREE.Mesh(spotGeo, mat), size = 0.035 + rnd() * 0.035;
    m.position.set(c.x + d.x * r.x * 0.985, c.y + d.y * r.y * 0.985, c.z + d.z * r.z * 0.985);
    m.scale.set(size, size * (0.8 + rnd() * 0.4), size * 0.3);
    m.quaternion.setFromUnitVectors(Z, nrm); parent.add(m);
  }
}

function makeBreedDog(key, i) {
  const B = BREEDS[key];
  const root = new THREE.Group(), model = new THREE.Group(); root.add(model);
  const M = (c, r = 0.85) => std(c, { roughness: r });
  const fur = M(B.fur), light = M(B.light), pawM = M(B.paw), earM = M(B.earCol || B.fur);
  const dark = std('#1d1612', { roughness: 0.35 }), mouth = M('#5a2323', 0.6), pink = M('#f07f86', 0.55), gold = std('#f2c230', { metalness: 0.6, roughness: 0.3 });
  const sph = (parent, r, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 18), mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); parent.add(m); return m; };
  // 木板凳（和參考圖一樣：圓座面、四支微微外八的腳、一圈橫桿）
  const wood = M('#b9783f', 0.7), woodD = M('#8f5a2c', 0.7);
  const stoolParts = [];
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.4, 0.09, 32), wood); seat.position.y = 0.58; model.add(seat); stoolParts.push(seat);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4, leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.048, 0.56, 10), woodD);
    leg.position.set(Math.cos(a) * 0.29, 0.28, Math.sin(a) * 0.29); leg.rotation.set(-Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12); model.add(leg); stoolParts.push(leg);
  }
  const rung = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.018, 6, 28), woodD); rung.rotation.x = Math.PI / 2; rung.position.y = 0.22; model.add(rung); stoolParts.push(rung);
  // 身體（坐姿）：屁股、直立的胸、淺色胸毛、後腿
  const body = new THREE.Group(); body.position.y = 0.62; model.add(body);
  sph(body, 0.34, fur, 0, 0.2, -0.06, 1.08, 0.75, 1.05);
  sph(body, 0.29, fur, 0, 0.5, 0.02, 1, 1.3, 0.92);
  sph(body, 0.2, light, 0, 0.45, 0.2, 1, 1.35, 0.6);
  if (B.ruff) sph(body, 0.25, light, 0, 0.6, 0.15, 1.12, 1.05, 0.78);   // 邊境牧羊犬：白色胸前鬃毛和胸毛連在一起
  [-1, 1].forEach(sx => { sph(body, 0.19, fur, sx * 0.27, 0.16, 0.04, 0.75, 1, 1.35); sph(body, 0.09, pawM, sx * 0.28, 0.03, 0.3, 1, 0.65, 1.4); });
  if (B.patch) { const pm = M(B.patch); sph(body, 0.2, pm, 0.1, 0.56, -0.12, 1, 0.9, 0.6); sph(body, 0.16, pm, -0.27, 0.24, -0.04, 0.45, 0.9, 0.9); }
  if (B.spots) {
    const sm = M(B.spots, 0.6);
    spots(body, new THREE.Vector3(0, 0.5, 0.02), new THREE.Vector3(0.29, 0.377, 0.267), 18, sm, 11 + i);
    spots(body, new THREE.Vector3(0, 0.2, -0.06), new THREE.Vector3(0.367, 0.255, 0.357), 12, sm, 29 + i);
  }
  // 前腳：從肩膀直直放到板凳前緣；外層不動，內層 legs[] 給抬爪／伸爪動畫
  const legs = [], paws = [];
  [-1, 1].forEach(sx => {
    const pivot = new THREE.Group(); pivot.position.set(sx * 0.15, 1.24, 0.21); model.add(pivot);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.4, 6, 12), fur); leg.position.y = -0.27; pivot.add(leg);
    if (B.paw !== B.fur) sph(pivot, 0.093, pawM, 0, -0.47, 0.005, 1, 1.5, 1);
    const pw = sph(pivot, 0.11, pawM, 0, -0.58, 0.03, 1, 0.75, 1.3);
    if (B.spots) spots(pivot, new THREE.Vector3(0, -0.28, 0), new THREE.Vector3(0.076, 0.28, 0.076), 3, M(B.spots, 0.6), 41 + i * 3 + sx);
    legs.push(pivot); paws.push(pw);
  });
  legs.push(new THREE.Group(), new THREE.Group());
  // 頭
  const head = new THREE.Group(); head.position.set(0, 1.64, 0.1); head.scale.setScalar(1.12); model.add(head);
  sph(head, 0.3, fur, 0, 0, 0, 1.08, 0.95, 0.98);
  if (B.cheeks) [-1, 1].forEach(sx => sph(head, 0.14, light, sx * 0.15, -0.1, 0.15, 1, 0.85, 0.8));
  if (B.fluffy) [-1, 1].forEach(sx => sph(head, 0.13, fur, sx * 0.2, -0.13, 0.06, 0.9, 1, 0.9));   // 黃金獵犬蓬蓬的臉頰毛
  if (B.patch) sph(head, 0.11, M(B.patch), -0.12, 0.05, 0.19, 1, 1.05, 0.6);
  if (B.blaze) { const bz = sph(head, 0.07, light, 0, 0.1, 0.272, 0.55, 1.7, 0.3); bz.rotation.x = -0.55; }   // 額頭中間的白線，貼著頭頂弧度
  if (B.spots) spots(head, new THREE.Vector3(0, 0.05, -0.05), new THREE.Vector3(0.3, 0.26, 0.26), 6, M(B.spots, 0.6), 53 + i);
  sph(head, 0.135, light, 0, -0.09, 0.24, 1.2, 0.82, 1);
  sph(head, 0.05, dark, 0, -0.04, 0.37, 1.3, 0.85, 0.9);
  sph(head, 0.07, mouth, 0, -0.17, 0.29, 1.1, 0.5, 0.6);
  sph(head, 0.06, pink, 0, -0.2, 0.31, 1, 0.55, 0.7);
  [-1, 1].forEach(sx => {
    if (B.eyes === 'happy') {   // 柴犬：瞇眼笑（∩ 形）
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.013, 6, 14, Math.PI), dark); arc.position.set(sx * 0.12, 0.03, 0.27); head.add(arc);
    } else {
      sph(head, 0.048, dark, sx * 0.12, 0.04, 0.255, 1, 1.15, 0.6);
      sph(head, 0.015, std('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.5 }), sx * 0.12 + 0.015, 0.065, 0.285);
    }
    if (B.blush || B.cheeks) sph(head, 0.05, M('#f4a7a0', 0.9), sx * 0.21, -0.08, 0.23, 1, 0.6, 0.35);
  });
  if (B.tuft) { sph(head, 0.06, fur, 0, 0.3, 0.05, 0.8, 1.4, 0.8); sph(head, 0.05, fur, 0.06, 0.29, 0.02, 0.8, 1.2, 0.8); }
  const ears = [];
  [-1, 1].forEach(sx => {
    const pe = new THREE.Group(); head.add(pe);
    if (B.ear === 'prick' || B.ear === 'semi') {
      pe.position.set(sx * 0.17, 0.22, -0.02); pe.rotation.z = -sx * 0.32;
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.24, 4), earM); c.rotation.y = Math.PI / 4; c.position.y = 0.09; c.scale.z = 0.55; pe.add(c);
      if (B.ear === 'prick') { const inner = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 4), light); inner.rotation.y = Math.PI / 4; inner.position.set(0, 0.07, 0.03); inner.scale.z = 0.4; pe.add(inner); }
      else c.rotation.x = 0.55;   // 邊境牧羊犬：耳尖往前折
    } else {
      pe.position.set(sx * 0.27, 0.13, -0.02); pe.rotation.z = sx * 0.2;
      sph(pe, 0.13, earM, sx * 0.05, -0.15, 0, 0.5, 1.35, 0.9);
    }
    ears.push(pe);
  });
  // 項圈＋吊牌
  if (B.collar) {
    const col = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 8, 26), M(B.collar, 0.5)); col.position.set(0, 1.37, 0.07); col.rotation.x = Math.PI / 2 - 0.25; model.add(col);
    const tag = new THREE.Group(); tag.position.set(0, 1.27, 0.33); model.add(tag);
    if (B.tag === 'bone') { const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.06, 4, 8), gold); bar.rotation.z = Math.PI / 2; tag.add(bar); [-1, 1].forEach(sx => [-1, 1].forEach(sy => sph(tag, 0.022, gold, sx * 0.05, sy * 0.018, 0))); }
    else { const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.014, 16), gold); disc.rotation.x = Math.PI / 2; tag.add(disc); }
  }
  // 尾巴
  const tailP = new THREE.Group(); tailP.position.set(0, 0.86, -0.38); model.add(tailP);
  if (B.tail === 'curl') {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.07, 10, 20, Math.PI * 1.6), fur); t.rotation.set(0, Math.PI / 2, 0.4); t.position.set(0, 0.14, -0.04); tailP.add(t);
    sph(tailP, 0.075, light, 0, 0.26, 0.02, 1, 0.9, 1);
  } else {
    const thick = B.tail === 'plume' ? 0.085 : 0.045, len = B.tail === 'plume' ? 0.42 : 0.38;
    const t = new THREE.Mesh(new THREE.CapsuleGeometry(thick, len, 6, 10), M(B.tailCol || B.fur)); t.rotation.x = -0.9; t.position.set(0, 0.16, -0.12); tailP.add(t);
    if (B.tailTip) sph(tailP, thick * 1.05, M(B.tailTip), 0, 0.33, -0.25);
  }
  shadowAll(root);
  root.userData = { stool: stoolParts, medalAt: new THREE.Vector3(0, 1.13, 0.37), look0: true, model, breed: key, legs, paws, head, ears, tailP, body, floppy: B.ear === 'floppy', phase: i * 1.7, raise: 0, jump: 0, excite: 0, atHome: true, reach: [0, 0], look: true, headZ: 0.1 };
  return root;
}

function makeDog(i) {
  // 坐在小板凳上的卡通小狗：大圓頭、垂耳、穿座位色衣服，前爪搭在桌邊
  const f = PUP[i];
  const root = new THREE.Group(), model = new THREE.Group(); root.add(model);   // model＝3D 小狗本體（換成圖片狗狗時隱藏）
  const fur = std(f.fur, { roughness: 0.85 }), ear = std(f.ear, { roughness: 0.85 }), spot = std(f.spot, { roughness: 0.85 });
  const shirt = std(SEAT_COLORS[i], { roughness: 0.8 }), dark = std('#3b2a22', { roughness: 0.35 }), pink = std('#f4a7a0', { roughness: 0.9 });
  const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.6, 24), std('#c99a63', { roughness: 0.7 })); stool.position.y = 0.3; model.add(stool); const stoolParts = [stool];
  const body = new THREE.Group(); body.position.y = 0.6; model.add(body);
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.34, 28, 20), shirt); torso.scale.set(1.05, 1.12, 0.9); torso.position.y = 0.34; body.add(torso);
  // 下半身（和品種狗一樣的坐姿）：圓圓的屁股、兩側摺起來的後腿、前面露出的後腳掌（含粉紅肉球）
  const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.36, 26, 18), fur); haunch.scale.set(1.1, 0.62, 1.08); haunch.position.set(0, 0.14, -0.08); body.add(haunch);
  [-1, 1].forEach(s => {
    const thigh = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), fur); thigh.scale.set(0.72, 0.9, 1.35); thigh.position.set(s * 0.3, 0.14, 0.04); body.add(thigh);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), fur); foot.scale.set(1, 0.6, 1.4); foot.position.set(s * 0.29, 0.0, 0.32); body.add(foot);
    for (let k = -1; k <= 1; k++) { const toe = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), pink); toe.position.set(s * 0.29 + k * 0.045, 0.02, 0.455); body.add(toe); }
  });
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.05, 10, 28), std('#ffffff', { roughness: 0.6 })); collar.rotation.x = Math.PI / 2; collar.position.y = 0.7; body.add(collar);
  const head = new THREE.Group(); head.position.set(0, 1.6, 0.04); model.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.38, 32, 24), fur); skull.scale.set(1.1, 0.95, 0.95); head.add(skull);
  const patch = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), spot); patch.position.set(i % 2 ? 0.14 : -0.14, 0.05, 0.3); patch.scale.set(1, 1, 0.35); head.add(patch);
  [-1, 1].forEach(s => {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 12), dark); e.position.set(s * 0.13, 0.03, 0.345); e.scale.set(1, 1.15, 0.6); head.add(e);
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), std('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.6 })); hl.position.set(s * 0.13 + 0.016, 0.055, 0.375); head.add(hl);
    const bl = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), pink); bl.position.set(s * 0.25, -0.08, 0.27); bl.scale.set(1, 0.6, 0.35); head.add(bl);
  });
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 14), fur); snout.position.set(0, -0.1, 0.31); snout.scale.set(1.3, 0.8, 0.8); head.add(snout);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), dark); nose.position.set(0, -0.06, 0.41); nose.scale.set(1.25, 0.8, 0.8); head.add(nose);
  const ears = [];
  [-1, 1].forEach(s => {
    const p = new THREE.Group(); p.position.set(s * 0.34, 0.16, -0.02); p.rotation.z = s * 0.28; head.add(p);
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), ear); m.scale.set(0.55, 1.4, 0.9); m.position.set(s * 0.03, -0.17, 0); p.add(m);
    ears.push(p);
  });
  // 前爪：外層固定「搭在桌上」的姿勢，內層 legs[] 給抬爪動畫用
  const legs = [], paws = [];
  [-1, 1].forEach(s => {
    const base = new THREE.Group(); base.position.set(s * 0.27, 1.16, 0.1); base.rotation.x = -0.95; model.add(base);
    const pivot = new THREE.Group(); base.add(pivot);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 6, 12), shirt); arm.position.y = -0.2; pivot.add(arm);
    const pawM = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), fur); pawM.position.y = -0.44; pawM.scale.set(1, 0.85, 1.1); pivot.add(pawM);
    legs.push(pivot); paws.push(pawM);
  });
  legs.push(new THREE.Group(), new THREE.Group());
  const tailP = new THREE.Group(); tailP.position.set(0, 0.74, -0.5);   // 尾巴從屁股後面長出來 model.add(tailP);
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.04, 8, 16, Math.PI * 1.5), ear); tail.position.set(0, 0.08, 0); tail.rotation.y = Math.PI / 2; tailP.add(tail);
  shadowAll(root);
  root.userData = { stool: stoolParts, medalAt: new THREE.Vector3(0, 1.08, 0.33), look0: false, armBase: -0.95, model, breed: null, legs, paws, head, ears, tailP, body, floppy: true, phase: i * 1.7, raise: 0, jump: 0, excite: 0, atHome: true, reach: [0, 0] };
  return root;
}

// 主角面前的兩隻手爪（握著手牌）
function makeHoldPaws() {
  const g = new THREE.Group(), fur = std('#fffaf3', { roughness: 0.85 }), pad = std('#f4b1a8', { roughness: 0.9 });
  [-1, 1].forEach(s => {
    const p = new THREE.Group(); p.position.set(s * 1.45, 0.22, -0.12); p.rotation.z = s * 0.35; g.add(p); p.userData.base = p.position.clone();
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 16), fur); m.scale.set(1, 1.15, 0.8); p.add(m);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.5, 6, 12), fur); arm.position.set(0, -0.4, 0.05); p.add(arm);
    for (let k = -1; k <= 1; k++) { const t = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), pad); t.position.set(k * 0.08, 0.13 - Math.abs(k) * 0.03, -0.15); p.add(t); }
  });
  shadowAll(g); g.userData.fur = fur; return g;
}

function makeBell() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.08, 28), std('#6d4c35', { roughness: 0.6 })); base.position.y = 0.04; g.add(base);
  const domeP = new THREE.Group(); domeP.position.y = 0.08; g.add(domeP);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.22, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), std('#e9c25a', { metalness: 0.85, roughness: 0.25 }));
  domeP.add(dome);
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 14), std('#c0463a', { roughness: 0.4 })); btn.position.y = 0.23; domeP.add(btn);
  const pawDisc = new THREE.Mesh(new THREE.CircleGeometry(0.06, 20), std('#ffffff')); pawDisc.rotation.x = -Math.PI / 2; pawDisc.position.y = 0.262; domeP.add(pawDisc);
  shadowAll(g); g.userData = { domeP, dome, ring: 0 };
  return g;
}

export class World {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    host.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#bfdcea'); this.scene.fog = new THREE.Fog('#bfdcea', 16, 34);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    this.camTarget = new THREE.Vector3(0, 0.6, 0);
    this.view = 'play'; this.speed = 1; this.tweens = []; this.clock = new THREE.Clock();
    this.fans = [[], [], [], []]; this.counts = [7, 7, 7, 7]; this.topId = null; this.pointerSeat = 0; this.dirShown = 1; this.colorShown = null;
    this.warn = [null, null, null, null]; this.lowPerf = false; this.winnerShown = null;
    this.meSeat = 0; this.myHand = null; this.myLegal = []; this.mySel = null; this.onCardPick = null; this.onDeckPick = null;
    this.holdReach = [0, 0]; this.overlay = null; this.lastThrow = null;
    this.build();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(host);
    // 點 3D 桌上自己的手牌＝點下方手牌列
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    this.renderer.domElement.addEventListener('click', (e) => {
      const r = this.renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hit = this.myHand ? ray.intersectObjects(this.fans[this.meSeat].filter(m => m.visible), false)[0] : null;
      if (hit && hit.object.userData.card) { if (this.onCardPick) this.onCardPick(hit.object.userData.card.id); return; }
      // 點中央牌堆＝抽一張
      if (this.onDeckPick && ray.intersectObjects(this.deck.children.filter(m => m.isMesh && m.visible), false).length) this.onDeckPick();
    });
    this.renderer.setAnimationLoop(() => this.frame());
  }

  build() {
    const S = this.scene;
    S.add(new THREE.HemisphereLight('#dbe9ff', '#6b7f5a', 0.85));
    const key = new THREE.DirectionalLight('#fff1d8', 2.3); key.position.set(-6, 10, 7); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 }); key.shadow.bias = -0.0004; key.shadow.radius = 3;
    S.add(key); this.key = key;
    const rim = new THREE.DirectionalLight('#b8d4ff', 0.9); rim.position.set(5, 6, -8); S.add(rim);
    // 草地與橡膠地台
    const grass = new THREE.Mesh(new THREE.CircleGeometry(40, 64), std('#8fbf6a', { map: noiseTex('#8fbf6a', ['#6fa652', '#a6cf7d', '#7fb35d'], 2500, 256, 14) }));
    grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; S.add(grass);
    const mat = new THREE.Mesh(new THREE.CylinderGeometry(5.3, 5.4, 0.25, 64), std('#5b8fa8', { map: noiseTex('#5b8fa8', ['#4b7f98', '#6c9fb8', '#e9d9a8'], 1800, 256, 3), roughness: 0.95 }));
    mat.position.y = 0.125; mat.receiveShadow = true; S.add(mat);
    // 地台上的爪印圖樣
    const pawTex = canvasTex(256, 256, (g) => { g.clearRect(0, 0, 256, 256); paw(g, 128, 128, 90, 'rgba(255,255,255,.55)'); });
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + 0.4; const p = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ map: pawTex, transparent: true, depthWrite: false }));
      p.rotation.x = -Math.PI / 2; p.rotation.z = -a; p.position.set(Math.cos(a) * 4.9, 0.252, Math.sin(a) * 4.9); S.add(p); }
    // 大圓木桌（參考 A 組網頁的木紋圓桌）
    const woodTex = canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = '#ddb684'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 220; k++) {
        g.strokeStyle = ['#c99a63', '#ecc996', '#b98a55', '#d4a874'][k % 4]; g.globalAlpha = 0.28 + Math.random() * 0.25; g.lineWidth = 1 + Math.random() * 4;
        const y = Math.random() * h; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.012 + k) * 6); g.stroke();
      }
      g.globalAlpha = 1;
    });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_R, TABLE_R, 0.14, 96),
      [std('#c99a63', { roughness: 0.7 }), std('#ffffff', { map: woodTex, roughness: 0.65 }), std('#a9804f')]);
    top.position.y = TABLE_Y - 0.07; shadowAll(top); S.add(top);
    const tRim = new THREE.Mesh(new THREE.TorusGeometry(TABLE_R, 0.08, 14, 120), std('#b88f5e', { roughness: 0.55 }));
    tRim.rotation.x = Math.PI / 2; tRim.position.y = TABLE_Y - 0.03; shadowAll(tRim); S.add(tRim);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.8, TABLE_Y - 0.39, 32), std('#a9804f', { roughness: 0.7 })); ped.position.y = 0.25 + (TABLE_Y - 0.39) / 2; shadowAll(ped); S.add(ped);
    const felt = new THREE.Mesh(new THREE.CircleGeometry(1.75, 64), new THREE.MeshStandardMaterial({ color: '#fff3dc', roughness: 1, transparent: true, opacity: 0.55 }));
    felt.rotation.x = -Math.PI / 2; felt.position.y = TABLE_Y + 0.002; felt.receiveShadow = true; S.add(felt);
    // 中央棄牌槽（顏色光環＝目前有效顏色）
    this.slot = new THREE.Group(); this.slot.position.set(0.15, TABLE_Y, 0.05); S.add(this.slot);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.04, 40), std('#7a5338', { roughness: 0.6 })); dish.position.y = 0.02; dish.receiveShadow = true; this.slot.add(dish);
    this.colorRing = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.045, 10, 48), std('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.5 }));
    this.colorRing.rotation.x = Math.PI / 2; this.colorRing.position.y = 0.045; this.slot.add(this.colorRing);
    this.colorIcon = new THREE.Group(); this.colorIcon.position.set(0, 0.75, -0.8); this.slot.add(this.colorIcon);   // 放在棄牌後方，不擋住最上面那張牌
    this.pile = []; // 棄牌疊（最多 5 張）
    // 方向環＋指向目前玩家的骨頭指針
    this.ring = new THREE.Group(); this.ring.position.set(0.15, TABLE_Y + 0.01, 0.05); S.add(this.ring);
    const arcMat = std('#f4a259', { roughness: 0.5, emissive: '#7a3d10', emissiveIntensity: 0.25 });
    this.arrows = new THREE.Group(); this.ring.add(this.arrows);
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      const arc = new THREE.Mesh(new THREE.TorusGeometry(1.32, 0.04, 8, 24, Math.PI / 2 - 0.5), arcMat); arc.rotation.x = -Math.PI / 2; arc.rotation.z = a + 0.25; arc.castShadow = true; this.arrows.add(arc);
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 12), arcMat); const ha = a + Math.PI / 2 - 0.22;
      head.position.set(Math.cos(ha) * 1.32, 0, -Math.sin(ha) * 1.32); head.rotation.set(0, ha + Math.PI / 2, -Math.PI / 2); head.userData.base = ha; this.arrows.add(head);
    }
    // 箭頭本體以 +a 方向（逆時針，從上看）建立；方向 1（順時針）時把整個箭頭組翻面
    this.pointer = new THREE.Group(); this.ring.add(this.pointer);
    const boneMat = std('#fff3dc', { roughness: 0.5 });
    const shaft = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.7, 6, 12), boneMat); shaft.rotation.z = Math.PI / 2; shaft.position.set(1.25 + 0.38, 0.06, 0); this.pointer.add(shaft);
    [[2.05, 0.07], [2.05, -0.07], [1.2, 0.07], [1.2, -0.07]].forEach(([x, z]) => { const b = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), boneMat); b.position.set(x, 0.06, z); this.pointer.add(b); });
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 3), std('#e8823c', { emissive: '#e8823c', emissiveIntensity: 0.4 })); tip.rotation.z = -Math.PI / 2; tip.position.set(2.27, 0.06, 0); this.pointer.add(tip);
    shadowAll(this.pointer);
    // 牌堆
    this.deck = new THREE.Group(); this.deck.position.set(-1.35, TABLE_Y, -0.95); S.add(this.deck);
    for (let k = 0; k < 14; k++) { const m = cardMesh(null); m.rotation.x = -Math.PI / 2; m.rotation.z = (Math.random() - 0.5) * 0.05; m.position.y = 0.01 + k * 0.016; this.deck.add(m); }
    this.deckLabel = labelSprite('牌堆 79', { h: 0.04, px: 30 }); this.deckLabel.position.set(0, 0.6, 0); this.deck.add(this.deckLabel);
    // 吠叫鈴
    this.bell = makeBell(); this.bell.position.set(1.45, TABLE_Y, -1.0); S.add(this.bell);
    const bl = labelSprite('吠叫鈴', { h: 0.035, px: 28 }); bl.position.set(0, 0.55, 0); this.bell.add(bl);
    // 犬偶、手牌、牌量燈
    this.dogs = []; this.lamps = []; this.names = []; this.seatNames = []; this.fanGroups = [];
    for (let i = 0; i < 4; i++) {
      const p = seatPos(i, SEAT_R); const dog = makeDog(i); dog.position.set(p.x, 0.25, p.z); dog.lookAt(0, 0.25, 0); S.add(dog); this.dogs.push(dog);
      dog.userData.home = { pos: dog.position.clone(), quat: dog.quaternion.clone(), y: 0.25 };
      this.tags = this.tags || [null, null, null, null];
      const fg = new THREE.Group(); S.add(fg); this.fanGroups.push(fg);
      const lamp = this.makeLamp(i); const side = seatPos(i, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
      const lp = seatPos(i, SEAT_R - 0.1).add(side.multiplyScalar(-0.95)); lamp.position.set(lp.x, 0.25, lp.z); S.add(lamp); this.lamps.push(lamp);
      this.seatNames.push(`座位${i + 1}`); this.names.push(null); this.refreshName(i);
    }
    this.holdPaws = makeHoldPaws();
    this.layoutFans();
    // 冠軍台與獎牌
    this.podium = new THREE.Group(); this.podium.position.set(3.75, 0.25, -3.55); this.podium.rotation.y = -0.75; this.podium.scale.setScalar(1.1); S.add(this.podium);
    [[0, 0.7, '1'], [-1.0, 0.45, '2'], [1.0, 0.3, '3']].forEach(([x, h, t]) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.95, h, 0.85), std(t === '1' ? '#f2c94c' : t === '2' ? '#cfd6de' : '#d39a6a', { roughness: 0.5 })); b.position.set(x, h / 2, 0); this.podium.add(b);
      const s = labelSprite(t, { h: 0.035, px: 30 }); s.position.set(x, h * 0.45, 0.47); this.podium.add(s);   // 名次數字貼在台子正面，不擋狗
    });
    const pl = labelSprite("冠軍台", { h: 0.035 }); pl.position.set(-1.65, 0.25, 0.3); this.podium.add(pl); shadowAll(this.podium);
    // 獎牌：金、銀、銅，上台時掛在狗狗脖子上（紅色緞帶繞過項圈、牌子垂在胸前）
    const pawTexM = canvasTex(128, 128, g => paw(g, 64, 64, 46, '#5a4200'));
    this.medals = [['#f2c94c', '#6b4f00'], ['#d5dbe2', '#4a5260'], ['#d0884f', '#5a3013']].map(([col, em]) => {
      const g = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.028, 28), std(col, { metalness: 0.85, roughness: 0.25, emissive: em, emissiveIntensity: 0.3 })); disc.rotation.x = Math.PI / 2; g.add(disc);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.065, 20), new THREE.MeshBasicMaterial({ map: pawTexM, transparent: true })); face.position.z = 0.016; g.add(face);
      const rib = std('#d9574a', { roughness: 0.6 });
      [-1, 1].forEach(sx => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.27, 0.012), rib); b.position.set(sx * 0.065, 0.14, -0.02); b.rotation.z = sx * 0.4; g.add(b); });
      shadowAll(g); g.visible = false; S.add(g); return g;
    });
    this.medal = this.medals[0];   // 金牌（測試用：冠軍上台時 visible）
    this.decor = new THREE.Group(); S.add(this.decor); this.buildDecor();
    this.fx = new THREE.Group(); S.add(this.fx);
    this.buildDust();
  }

  // styles：4 個座位各自的造型，null＝原本的 3D 小狗，否則是 BREEDS 的 key（shiba/dalmatian/collie/golden/flower）
  setDogStyles(styles = []) {
    for (let i = 0; i < 4; i++) {
      const want = BREEDS[styles[i]] ? styles[i] : null, old = this.dogs[i];
      if ((old.userData.breed || null) === want) continue;
      const nd = want ? makeBreedDog(want, i) : makeDog(i);
      nd.position.copy(old.position); nd.quaternion.copy(old.quaternion);
      Object.assign(nd.userData, { home: old.userData.home, atHome: old.userData.atHome, baseY: old.userData.baseY });
      if (this.names[i]) { old.remove(this.names[i]); nd.add(this.names[i]); }
      this.scene.remove(old); this.scene.add(nd); this.dogs[i] = nd;
    }
    this.updateHoldFur();
  }
  // 第一人稱的兩隻手爪顏色跟著自己座位的狗
  updateHoldFur() { const b = BREEDS[this.dogs[this.meSeat].userData.breed]; this.holdPaws.userData.fur.color.set(b ? b.paw : '#fffaf3'); }
  nameY() { return 2.3; }

  makeLamp(i) {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.6, 12), std('#5b4636')); post.position.y = 0.3; g.add(post);
    const bulbMat = std(SEAT_COLORS[i], { emissive: SEAT_COLORS[i], emissiveIntensity: 0.6, roughness: 0.3, transparent: true, opacity: 0.92 });
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 20), bulbMat); bulb.position.y = 0.72; g.add(bulb);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), std('#5b4636')); cap.position.y = 0.83; g.add(cap);
    shadowAll(g);
    g.userData = { bulb, bulbMat, label: null };
    this.setLampCount(g, 7, i);
    return g;
  }
  // 頭上名牌：「▲ 名字　n 張」；剩 1 張時變黃色
  refreshName(i) {
    if (!this.names || !this.dogs[i] || this.seatNames[i] == null) return;
    const who = `${SEAT_MARKS[i]} ${this.seatNames[i]}`, n = this.counts[i], text = `${who}　${n} 張`;
    const old = this.names[i];
    if (old && old.userData.text === text) return;
    const nm = labelSprite(text, { h: 0.045, border: SEAT_COLORS[i], bg: n === 1 ? '#ffd54a' : undefined });
    nm.userData.who = who; nm.position.set(0, this.nameY(i), 0); nm.visible = old ? old.visible : true;
    if (old) this.dogs[i].remove(old);
    this.dogs[i].add(nm); this.names[i] = nm;
  }
  setLampCount(lamp, n, i) {
    const u = lamp.userData;
    if (u.n === n) return; u.n = n;
    this.refreshName(i);   // 張數寫在狗頭上的名牌裡（原本燈上的「n 張」標籤會擋到狗的臉）
    u.bulbMat.emissive.set(n === 1 ? '#ffd54a' : SEAT_COLORS[i]); u.bulbMat.color.set(n === 1 ? '#ffd54a' : SEAT_COLORS[i]);
    u.bulbMat.emissiveIntensity = n === 1 ? 1.4 : 0.6;
  }

  buildDecor() {
    const D = this.decor, muted = (c) => std(c, { roughness: 0.9 });
    // 圍籬
    for (let k = 0; k < 44; k++) { const a = k / 44 * Math.PI * 2; const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.8, 0.14), muted('#d8cbb3')); post.position.set(Math.cos(a) * 11, 0.4, Math.sin(a) * 11); D.add(post); }
    const rail = new THREE.Mesh(new THREE.TorusGeometry(11, 0.05, 6, 120), muted('#d8cbb3')); rail.rotation.x = Math.PI / 2; rail.position.y = 0.62; D.add(rail);
    // 跨欄
    const hurdle = (x, z, r, col) => { const g = new THREE.Group(); [-0.6, 0.6].forEach(s => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 10), muted('#e6e1d6')); p.position.set(s, 0.45, 0); g.add(p); });
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 10), muted(col)); bar.rotation.z = Math.PI / 2; bar.position.y = 0.55; g.add(bar); g.position.set(x, 0, z); g.rotation.y = r; D.add(g); };
    hurdle(-6.5, -5.5, 0.6, '#c97b6d'); hurdle(-4.8, -7.2, 0.3, '#7da0c4'); hurdle(7.2, 2.5, -1.2, '#d8b65e');
    // 隧道
    const tun = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 2.4, 24, 1, true, 0, Math.PI), new THREE.MeshStandardMaterial({ color: '#8fb3d1', side: THREE.DoubleSide, roughness: 0.9 }));
    tun.rotation.z = Math.PI / 2; tun.rotation.y = 0.4; tun.position.set(-7.2, 0, 1.5); D.add(tun);
    // 輪胎跳環
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 12, 28), muted('#4c4c4c')); tire.position.set(6.5, 1.1, -4.8); tire.rotation.y = 0.5; D.add(tire);
    [-0.85, 0.85].forEach(s => { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 8), muted('#e6e1d6')); p.position.set(6.5 + s * Math.cos(0.5), 0.9, -4.8 - s * Math.sin(0.5)); D.add(p); });
    // 三角錐、球
    [[-5, 4.5, '#e9a35c'], [5.5, 5.5, '#e9a35c'], [-3.2, -8, '#e9a35c'], [3.5, -8.4, '#e9a35c']].forEach(([x, z, c]) => { const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 16), muted(c)); cone.position.set(x, 0.27, z); D.add(cone); });
    this.balls = [];
    [[-6, -2, '#d9574a'], [6.8, -1, '#4a9e5c'], [-3.6, 7, '#3a83c9'], [2.5, 7.5, '#e0a92c']].forEach(([x, z, c]) => { const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), std(c, { roughness: 0.5 })); b.position.set(x, 0.22, z); D.add(b); this.balls.push(b); });
    // 狗屋
    const house = new THREE.Group(); const hb = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 1.2), muted('#c9a27a')); hb.position.y = 0.5; house.add(hb);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.7, 4), muted('#a65e4d')); roof.position.y = 1.35; roof.rotation.y = Math.PI / 4; house.add(roof);
    const door = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20, 0, Math.PI), std('#3a2a20')); door.position.set(0, 0.35, 0.61); house.add(door);
    const doorB = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.35), std('#3a2a20')); doorB.position.set(0, 0.175, 0.61); house.add(doorB);
    house.position.set(-5.2, 0, -7.6); house.rotation.y = 0.5; D.add(house);
    // 樹
    [[-9, -6], [9, -5], [-8.5, 6], [8.6, 7], [0, -10], [-2.5, -11], [4, -10.5]].forEach(([x, z], k) => { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 1.2, 8), muted('#8a6a4f')); t.position.set(x, 0.6, z); D.add(t);
      const c = new THREE.Mesh(new THREE.SphereGeometry(1 + (k % 3) * 0.2, 14, 10), muted(['#7aa874', '#86b27c', '#6f9f6a'][k % 3])); c.position.set(x, 1.9, z); D.add(c); });
    // 三角旗布（會飄）
    this.flags = [];
    const fcols = ['#e88f84', '#f1cf7a', '#86b5de', '#8ccc95'];
    for (let k = 0; k < 18; k++) { const a = Math.PI * 1.15 + k / 17 * Math.PI * 0.7; const f = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.4, 3), new THREE.MeshStandardMaterial({ color: fcols[k % 4], roughness: 0.9 }));
      f.rotation.x = Math.PI; f.position.set(Math.cos(a) * 9, 2.3 - Math.sin((k / 17) * Math.PI) * 0.4, Math.sin(a) * 9); f.userData.k = k; D.add(f); this.flags.push(f); }
    D.traverse(n => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
  }

  buildDust() {
    const n = 160, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 16; pos[i * 3 + 1] = Math.random() * 4; pos[i * 3 + 2] = (Math.random() - 0.5) * 16; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#fff8e0', size: 0.05, transparent: true, opacity: 0.6, depthWrite: false }));
    this.scene.add(this.dust);
  }

  setLowPerf(on) {
    this.lowPerf = on; this.decor.visible = !on; this.dust.visible = !on;
    this.key.shadow.mapSize.set(on ? 512 : 2048, on ? 512 : 2048); if (this.key.shadow.map) { this.key.shadow.map.dispose(); this.key.shadow.map = null; }
    this.renderer.setPixelRatio(on ? 1 : Math.min(devicePixelRatio, 2));
  }

  // ---------------- 鏡頭 ----------------
  resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const k = Math.max(0.55, Math.min(1, (w / h) / 1.5));
    if (k !== LABEL_K) { LABEL_K = k; this.scene.traverse(o => { if (o.isSprite && o.userData.base) o.scale.set(o.userData.base[0] * k, o.userData.base[1] * k, 1); }); }
    if (!this.camTween) this.setView(this.view, true);
  }
  viewPose(name) {
    if (name === 'play') {
      // 第一人稱：坐在自己座位後方看整張圓桌，自己的牌在畫面下緣，三隻小狗在左、前、右
      const half = THREE.MathUtils.degToRad(this.camera.fov / 2), hh = Math.atan(Math.tan(half) * this.camera.aspect);
      const base = new THREE.Vector3(0, 0.95, -0.3), off = new THREE.Vector3(0, 2.75, 5.6);
      // 先依寬度決定距離（窄螢幕左右小狗可以切到一點），再一路往後拉，直到自己手牌的下緣完整出現在畫面內
      let k = Math.max(1, 3.7 / (off.z * Math.tan(hh - 0.03)));
      const cam = this.camera.clone(), low = new THREE.Vector3(0, TABLE_Y, ME_FAN_R + 0.5);
      let target = base.clone();
      for (let n = 0; n < 60; n++) {
        target = base.clone(); target.y -= Math.min(0.8, Math.max(0, k - 1.34) * 0.35);
        cam.position.copy(base).add(off.clone().multiplyScalar(k)); cam.lookAt(target); cam.updateMatrixWorld();
        if (low.clone().project(cam).y > -0.84) break;
        k += 0.03;
      }
      const pos = cam.position.clone();
      const rot = Math.PI / 2 - seatAngle(this.meSeat), Y = new THREE.Vector3(0, 1, 0);
      return { pos: pos.applyAxisAngle(Y, rot), target: target.applyAxisAngle(Y, rot) };
    }
    const half = THREE.MathUtils.degToRad(this.camera.fov / 2), hh = Math.atan(Math.tan(half) * this.camera.aspect);
    const narrow = this.camera.aspect < 1.1;
    const fit = name === 'full' ? 9.0 : name === 'top' ? (narrow ? 5.4 : 5.3) : (narrow ? 4.9 : 4.1);   // 操作區包圍半徑（桌面＋犬偶）
    const d = fit / Math.sin(Math.min(half, hh)) * (name === 'top' ? 0.92 : 1);
    const pitch = THREE.MathUtils.degToRad(name === 'top' ? 89 : name === 'full' ? 32 : 45);
    const target = new THREE.Vector3(0, name === 'top' ? 0.4 : 0.55, name === 'top' ? 0 : -0.1);
    const pos = new THREE.Vector3(0, Math.sin(pitch) * d, Math.cos(pitch) * d).add(target);
    return { pos, target };
  }
  setView(name, instant = false, dur = 0.7) {
    this.view = name; const p = this.viewPose(name);
    return this.moveCam(p.pos, p.target, instant ? 0 : dur);
  }
  moveCam(pos, target, dur) {
    if (this.camTween) this.camTween.done = true;
    if (!dur) { this.camera.position.copy(pos); this.camTarget.copy(target); this.camera.lookAt(target); this.camTween = null; return Promise.resolve(); }
    const p0 = this.camera.position.clone(), t0 = this.camTarget.clone();
    return new Promise(res => {
      this.camTween = { t: 0, dur, done: false, step: (k) => { this.camera.position.lerpVectors(p0, pos, k); this.camTarget.lerpVectors(t0, target, k); }, res };
    });
  }
  focus(point, dist = 4.2, dur = 0.4) {
    const dir = this.camera.position.clone().sub(this.camTarget).normalize();
    return this.moveCam(point.clone().add(dir.multiplyScalar(dist)), point.clone(), dur / this.speed);
  }
  intro(skipRef) {
    const far = this.viewPose('full'); far.pos.applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.9); far.pos.y += 3;
    this.moveCam(far.pos, far.target, 0);
    const p = this.viewPose('play');
    return this.moveCam(p.pos, p.target, 2.6);
  }
  skipCam() { if (this.camTween) { this.camTween.step(1); this.camera.lookAt(this.camTarget); const r = this.camTween.res; this.camTween = null; r(); } }

  // ---------------- 動畫核心 ----------------
  tween(dur, fn, ez = ease) {
    return new Promise(res => { const tw = { t: 0, dur: Math.max(0.001, dur / this.speed), fn, ez, res }; this.tweens.push(tw); if (this.instant) this.finishAll(); });
  }
  finishAll() {
    const list = this.tweens; this.tweens = [];
    list.forEach(tw => { tw.fn(1); tw.res(); });
    this.skipCam();
  }
  wait(s) { return this.tween(s, () => {}); }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.1), t = this.clock.elapsedTime;
    if (this.tweens.length) {
      const list = this.tweens, keep = []; this.tweens = [];
      for (const tw of list) { tw.t += dt; const k = Math.min(1, tw.t / tw.dur); tw.fn(tw.ez(k)); if (k >= 1) tw.res(); else keep.push(tw); }
      this.tweens = keep.concat(this.tweens);
    }
    if (this.camTween) { const c = this.camTween; c.t += dt; const k = Math.min(1, c.t / c.dur); c.step(ease(k)); if (k >= 1 || c.done) { this.camTween = null; c.res(); } }
    this.camera.lookAt(this.camTarget);
    // 待機動畫：搖尾、呼吸、點頭
    const fp = this.view === 'play';
    this.dogs.forEach((d, i) => { d.visible = !(fp && i === this.meSeat && d.userData.atHome); });
    this.lamps.forEach((l, i) => { l.visible = !(fp && i === this.meSeat); });
    this.holdPaws.visible = fp && this.dogs[this.meSeat].userData.atHome;
    this.holdPaws.children.forEach((p, k) => { const b = p.userData.base, r = this.holdReach[k]; p.position.set(b.x * (1 - r * 0.35), b.y + r * 0.45, b.z + r * 1.1); });
    this.placeOverlay();
    this.dogs.forEach((d, i) => {
      const u = d.userData, ph = t * 2 + u.phase, ex = u.excite;
      // 搖尾巴：等別人出牌的狗開心地大力搖（尾巴翹起來、左右甩，從桌子對面也看得到）；輪到自己的狗專心想牌，慢慢搖
      const over = typeof this.winnerShown === "number" && this.winnerShown >= 0;   // 注意 null >= 0 在 JS 是 true
      const waiting = i !== this.pointerSeat && !over ? 1 : 0;
      u.wag = (u.wag ?? 0) + (waiting - (u.wag ?? 0)) * Math.min(1, dt * 3);
      u.tailPh = (u.tailPh ?? u.phase) + dt * (4 + u.wag * 9 + ex * 8);
      // 像參考 GIF：尾巴在屁股高度大幅左右掃，掃到身體兩側外面，從桌子對面也看得到
      const sw = Math.sin(u.tailPh);
      u.tailP.rotation.set(u.wag * 0.3, sw * (0.25 + u.wag * 1.15 + ex * 0.3), sw * u.wag * 0.25);
      u.body.scale.y = 1 + Math.sin(ph) * 0.02;
      u.head.rotation.x = Math.sin(ph * 0.5) * 0.05 - (this.pointerSeat === i ? 0.12 : 0);
      u.ears.forEach((e, k) => { e.rotation.x = Math.sin(t * 3 + k) * 0.05; });
      u.legs[0].rotation.x = -u.reach[0] * 0.8;
      u.legs[1].rotation.x = -u.raise * 2.3 - u.reach[1] * 0.8;
      const lean = Math.max(u.reach[0], u.reach[1]); u.body.rotation.x = lean * 0.15; u.head.position.z = (u.headZ ?? 0.04) + lean * 0.14;
      if (u.look && !u.onPodium) u.head.rotation.y = Math.sin(t * 0.6 + u.phase) * 0.45 * (1 - lean);   // 品種狗：像參考圖一樣左右張望
      u.head.rotation.z = u.onPodium ? 0.17 : 0;   // 頒獎台上：歪頭開心坐好（參考圖）
      d.position.y = (u.baseY ?? 0.25) + Math.abs(Math.sin(t * 7)) * 0.12 * u.jump;
      u.excite *= 0.98;
    });
    this.bell.userData.domeP.rotation.z = Math.sin(t * 40) * 0.12 * this.bell.userData.ring; this.bell.userData.ring *= 0.96;
    this.arrows.rotation.y += dt * 0.25 * -this.dirShown * (this.lowPerf ? 0 : 1);
    if (this.flags && this.decor.visible) this.flags.forEach(f => { f.rotation.z = Math.sin(t * 2 + f.userData.k) * 0.25; });
    if (this.dust.visible) { const a = this.dust.geometry.attributes.position; for (let i = 0; i < a.count; i++) { let y = a.getY(i) + dt * 0.08; if (y > 4) y = 0; a.setY(i, y); } a.needsUpdate = true; }
    this.warn.forEach((w, i) => { if (w) { w.position.y = 2.35 + Math.sin(t * 5) * 0.06; } });
    this.colorIcon.rotation.y += dt;
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------- 狀態同步（以 Flask 狀態為準） ----------------
  sync(s) {
    s.seats.forEach((p, i) => {
      if (this.seatNames[i] !== p.name) { this.seatNames[i] = p.name; this.refreshName(i); }
      this.setFan(i, p.count);
    });
    this.setTop(s.top, s.discard_count);
    this.setColor(s.color);
    this.setDirection(s.direction, true);
    this.setPointer(s.current, true);
    if (this.deckShown !== s.deck_count) { this.deckShown = s.deck_count; this.deck.remove(this.deckLabel); this.deckLabel = labelSprite(`牌堆 ${s.deck_count}`, { h: 0.04, px: 30 }); this.deckLabel.position.set(0, 0.6, 0); this.deck.add(this.deckLabel); }
    this.deck.children.filter(c => c.isMesh).forEach((m, k) => { m.visible = k < Math.ceil(s.deck_count / 6); });
    for (let i = 0; i < 4; i++) this.setWarn(i, s.bark && s.bark.owner === i);
    this.setPodium(s.over ? (s.podium && s.podium.length ? s.podium : [s.winner]) : null);
  }
  layoutFans() {
    this.fanGroups.forEach((fg, i) => {
      const me = i === this.meSeat, fp = seatPos(i, me ? ME_FAN_R : FAN_R);
      fg.position.set(fp.x, TABLE_Y + 0.02, fp.z); fg.lookAt(0, TABLE_Y + 0.02, 0);
      fg.scale.setScalar(me ? 1.02 : 1);
    });
    this.fanGroups[this.meSeat].add(this.holdPaws);
    for (let i = 0; i < 4; i++) this.setFan(i, this.counts[i]);
  }
  // 主角（目前看手牌的人）的手牌：牌面朝鏡頭；hand=null 時只顯示牌背
  setMine(seat, hand, legal = [], sel = null) {
    if (seat != null && seat !== this.meSeat) {
      this.fans[this.meSeat].forEach(m => setCardFace(m, null));
      this.meSeat = seat; this.layoutFans(); this.updateHoldFur(); if (this.view === 'play' && !this.camTween) this.setView('play', true);
    }
    this.myHand = hand ? hand.slice() : null; this.myLegal = legal || []; this.mySel = sel;
    this.setFan(this.meSeat, this.counts[this.meSeat]);
  }
  setFan(i, n) {
    const fan = this.fans[i], g = this.fanGroups[i], me = i === this.meSeat;
    while (fan.length < n) { const m = cardMesh(null); g.add(m); fan.push(m); }
    while (fan.length > n) { g.remove(fan.pop()); }
    const shown = Math.min(n, me ? 16 : 14), spread = me ? Math.min(0.42, 2.7 / Math.max(1, shown)) : Math.min(0.24, 2.6 / Math.max(1, shown));
    const hand = me && this.myHand && this.myHand.length >= n - 1 ? this.myHand : null;   // 丟牌途中少一張也照樣顯示牌面
    fan.forEach((m, k) => {
      m.visible = k < shown;
      const x = (k - (shown - 1) / 2) * spread;
      const card = hand ? hand[k] || null : null;
      if ((m.userData.card || null) !== card) setCardFace(m, card);
      if (me) {
        const turn = hand && this.myLegal.length, legal = card && this.myLegal.includes(card.id), sel = card && card.id === this.mySel;
        m.material[4].color.set(!hand || !turn || legal ? '#ffffff' : '#9a948c');
        // 扇面在桌組座標裡左右相反：用 -x 讓順序和下方手牌列一致（左→右），後面的牌疊在前面
        m.position.set(-x, 0.4 - x * x * 0.1 + (sel ? 0.25 : legal ? 0.08 : 0), -0.02 - k * 0.03 - (sel ? 0.3 : 0));
        m.rotation.set(0.95, Math.PI, -x * 0.2);
      } else {
        m.position.set(x, 0.36 + Math.abs(x) * -0.05, k * 0.004);
        m.rotation.set(-0.35, Math.PI, -x * 0.25);
      }
    });
    this.counts[i] = n;
    if (this.lamps[i]) this.setLampCount(this.lamps[i], n, i);
  }
  setTop(card, count) {
    if (this.topId === card.id && this.pile.length) return;
    // 棄牌朝向＝丟牌的人（牌的下緣朝向他）＋隨機歪一點；不知道是誰丟的（開局、跳過動畫）就任意角度
    const phi = this.lastThrow && this.lastThrow.id === card.id ? this.lastThrow.phi : Math.random() * Math.PI * 2;
    const m = cardMesh(card); m.scale.setScalar(PILE_K); m.rotation.set(-Math.PI / 2, 0, phi); m.position.y = 0.05 + this.pile.length * 0.016;
    this.slot.add(m); this.pile.push(m);
    while (this.pile.length > 5) { this.slot.remove(this.pile.shift()); this.pile.forEach((p, k) => { p.position.y = 0.05 + k * 0.016; }); }
    this.topId = card.id;
  }
  setColor(color) {
    if (this.colorShown === color) return;
    this.colorShown = color;
    const hex = COLOR_HEX[color] || '#ffffff';
    this.colorRing.material.color.set(hex); this.colorRing.material.emissive.set(hex);
    this.colorIcon.clear();
    const sp = iconSprite((g) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill(); g.lineWidth = 8; g.strokeStyle = hex; g.stroke();
      g.fillStyle = hex; shapePath(g, COLOR_SHAPE[color] || 'heart', 64, 66, 34); g.fill(); }, 0.06);
    this.colorIcon.add(sp);
  }
  setDirection(dir, instant) {
    if (this.dirShown === dir && !instant) return Promise.resolve();
    const from = this.arrows.scale.z, to = dir === 1 ? -1 : 1;
    this.dirShown = dir;
    if (instant) { this.arrows.scale.z = to; return Promise.resolve(); }
    return this.tween(0.7, k => { this.arrows.scale.z = from + (to - from) * k; });
  }
  pointerAngle(seat) { return -seatAngle(seat); }
  setPointer(seat, instant) {
    const target = this.pointerAngle(seat);
    if (instant) { this.pointer.rotation.y = target; this.pointerSeat = seat; return Promise.resolve(); }
    let from = this.pointer.rotation.y, d = target - from;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.pointerSeat = seat;
    return this.tween(0.55, k => { this.pointer.rotation.y = from + d * k; });
  }
  setWarn(i, on) {
    if (on && !this.warn[i]) {
      const g = new THREE.Group();
      const icon = iconSprite((c) => { c.fillStyle = '#ffd54a'; c.beginPath(); c.arc(64, 64, 60, 0, 7); c.fill(); paw(c, 64, 64, 38, '#7a3d10'); }, 0.07);
      const txt = labelSprite('剩 1 張！還沒喊汪', { h: 0.04, bg: '#ffd54a', border: '#7a3d10' }); txt.position.y = 0.42;
      g.add(icon); g.add(txt); const p = seatPos(i, SEAT_R); g.position.set(p.x, 2.35, p.z); this.scene.add(g); this.warn[i] = g;
    } else if (!on && this.warn[i]) { this.scene.remove(this.warn[i]); this.warn[i] = null; }
  }
  // 頒獎台三格：第 1 名中間最高，第 2 名左邊，第 3 名右邊
  podiumTop(k = 0) {
    const spots = [[0, 0.7], [-1.0, 0.45], [1.0, 0.3]], [x, h] = spots[Math.min(2, Math.max(0, k))];
    const v = new THREE.Vector3(x, h, 0); this.podium.updateMatrixWorld(); return this.podium.localToWorld(v);
  }
  homeDog(d) { const h = d.userData.home; d.position.copy(h.pos); d.quaternion.copy(h.quat); d.userData.baseY = h.y; d.userData.atHome = true; }
  // 狗狗離開／回到自己的板凳：板凳留在座位上，狗本身不帶板凳
  leaveStool(d, away) {
    const u = d.userData;
    u.stool.forEach(m => { m.visible = !away; });
    if (away && !u.stoolLeft) {
      const g = new THREE.Group(); u.stool.forEach(m => { const c = m.clone(); c.visible = true; g.add(c); });
      g.position.copy(u.home.pos); g.quaternion.copy(u.home.quat); this.scene.add(g); u.stoolLeft = g;
    }
    if (!away && u.stoolLeft) { this.scene.remove(u.stoolLeft); u.stoolLeft = null; }
  }
  // 上台姿勢：直接坐在頒獎台上（拿掉板凳高度），前腳放下、不舉爪
  setOnPodium(d, on) {
    const u = d.userData;
    u.onPodium = on; this.leaveStool(d, on);
    u.model.position.y = on ? -0.6 : 0;
    if (u.armBase != null) u.legs.slice(0, 2).forEach(l => { l.parent.rotation.x = on ? -0.5 : u.armBase; });
    u.raise = 0; u.jump = 0;
  }
  placeOnPodium(d, k = 0) {
    const top = this.podiumTop(k); d.position.set(top.x, top.y, top.z); d.userData.baseY = top.y; d.userData.atHome = false;
    this.setOnPodium(d, true);
    d.lookAt(this.camera.position.x, top.y, this.camera.position.z);   // 面向鏡頭
    d.userData.jump = k === 0 ? 0.12 : 0;
  }
  hangMedal(d, k) {
    const m = this.medals[k], a = d.userData.medalAt;
    m.position.copy(a); m.rotation.set(-0.12, 0, 0); m.visible = true; d.userData.model.add(m);
  }
  setWinner(seat) { this.setPodium(seat == null || seat < 0 ? null : [seat]); }
  // seats：依名次的座位（最多 3 個）；null＝清空頒獎台
  setPodium(seats) {
    const list = seats && seats.length ? seats.filter(x => x != null && x >= 0).slice(0, 3) : null;
    const key = list && list.length ? list.join(',') : 'none';
    if (key === this.podiumKey) return;
    this.podiumKey = key; this.winnerShown = list && list.length ? list[0] : null;
    this.dogs.forEach((d, i) => { this.setOnPodium(d, false); this.homeDog(d); if (this.names[i]) this.names[i].visible = true; });
    this.medals.forEach(m => { m.visible = false; this.scene.add(m); });
    if (this.winLabel) { this.scene.remove(this.winLabel); this.winLabel = null; }
    if (!list || !list.length) return;
    list.forEach((seat, k) => { const d = this.dogs[seat]; this.placeOnPodium(d, k); this.hangMedal(d, k); this.names[seat].visible = false; });
    const top = this.podiumTop(0), icons = ['🥇', '🥈', '🥉'];
    this.winLabel = labelSprite(list.map((seat, k) => `${icons[k]} ${this.names[seat].userData.who}`).join('　'), { h: 0.05, bg: '#f2c94c', border: '#8a6100' });
    this.winLabel.position.set(top.x, top.y + 1.9, top.z); this.scene.add(this.winLabel);
  }
  setTag(i, text, bg = '#fff4df') {
    this.clearTag(i);
    const t = labelSprite(text, { h: 0.038, bg, px: 30 }); const p = seatPos(i, SEAT_R + 0.9); t.position.set(p.x, 0.75, p.z);
    this.scene.add(t); this.tags[i] = t;
  }
  clearTag(i) { if (this.tags[i]) { this.scene.remove(this.tags[i]); this.tags[i] = null; } }
  clearTags() { for (let i = 0; i < 4; i++) this.clearTag(i); }

  // ---------------- 事件演出 ----------------
  fanWorld(i) { const v = new THREE.Vector3(); this.fanGroups[i].getWorldPosition(v); v.y += 0.4; return v; }
  // 主角在第一人稱時用面前的兩隻手爪；其他人用小狗自己的前爪
  usesHold(seat) { return seat === this.meSeat && this.view === 'play' && this.dogs[seat].userData.atHome; }
  pawWorld(seat, k) {
    const v = new THREE.Vector3();
    if (this.usesHold(seat)) this.holdPaws.children[k].getWorldPosition(v); else this.dogs[seat].userData.paws[k].getWorldPosition(v);
    return v;
  }
  pawToward(seat, point) {   // 離目標比較近的那隻爪
    const d = [0, 1].map(k => this.pawWorld(seat, k).distanceTo(point));
    return d[0] <= d[1] ? 0 : 1;
  }
  setReach(seat, k, v) { if (this.usesHold(seat)) this.holdReach[k] = v; else this.dogs[seat].userData.reach[k] = v; }
  async flyCard(card, fromSeat) {
    const b = new THREE.Vector3(); this.slot.getWorldPosition(b); b.y += 0.06 + this.pile.length * 0.016;
    const k = 1 - this.pawToward(fromSeat, this.deck.getWorldPosition(new THREE.Vector3()));   // 用離牌堆較遠的手丟牌
    if (fromSeat === this.meSeat && this.myHand) { const j = this.myHand.findIndex(c => c.id === card.id); if (j >= 0) { this.myHand.splice(j, 1); this.myLegal = []; this.mySel = null; this.setFan(fromSeat, this.counts[fromSeat]); } }
    if (this.fans[fromSeat].length) this.fans[fromSeat][this.fans[fromSeat].length - 1].visible = false;
    // 1. 伸手
    await this.tween(0.22, x => this.setReach(fromSeat, k, x));
    const a = this.pawWorld(fromSeat, k);
    // 2. 從爪子丟到桌子中間：牌下緣朝向丟牌的人，翻成牌面朝上
    const phi = Math.PI / 2 - seatAngle(fromSeat) + (Math.random() - 0.5) * 0.7;
    this.lastThrow = { id: card.id, phi };
    const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, phi));
    const tmp = new THREE.Object3D(); tmp.position.copy(a); tmp.lookAt(seatPos(fromSeat, 9).setY(a.y + 2)); const q0 = tmp.quaternion.clone();
    const m = cardMesh(card); m.position.copy(a); m.quaternion.copy(q0); this.scene.add(m);
    await this.tween(0.6, t => {
      m.position.lerpVectors(a, b, t); m.position.y += Math.sin(t * Math.PI) * 0.7;
      m.quaternion.slerpQuaternions(q0, q1, t); m.scale.setScalar(1 + (PILE_K - 1) * t);
      this.setReach(fromSeat, k, Math.max(0, 1 - t * 1.6));
    });
    this.setReach(fromSeat, k, 0);
    this.scene.remove(m);
  }
  async drawTo(seat, n) {
    const from = new THREE.Vector3(); this.deck.getWorldPosition(from); from.y += 0.3;
    const k = this.pawToward(seat, from);   // 用離牌堆較近的手抽牌
    await this.tween(0.22, x => this.setReach(seat, k, x));
    const paw = this.pawWorld(seat, k), to = this.fanWorld(seat), list = [];
    for (let j = 0; j < n; j++) { const m = cardMesh(null); m.rotation.x = -Math.PI / 2; m.position.copy(from); this.scene.add(m); list.push(m); }
    await this.tween(0.45 + n * 0.06, x => {
      list.forEach((m, j) => {
        const kk = Math.max(0, Math.min(1, x * (1 + n * 0.15) - j * 0.15));   // 一張接一張
        if (kk < 0.5) { const t = kk * 2; m.position.lerpVectors(from, paw, t); m.position.y += Math.sin(t * Math.PI) * 0.35; }
        else { const t = (kk - 0.5) * 2; m.position.lerpVectors(paw, to, t); m.rotation.x = -Math.PI / 2 + t * 1.2; }
      });
    });
    await this.tween(0.2, x => this.setReach(seat, k, 1 - x));
    list.forEach(m => this.scene.remove(m));
    this.setFan(seat, this.counts[seat] + n);
  }
  // 桌面中央的 HTML 操作區（抽牌、指定顏色…）跟著 3D 桌面位置走
  attachOverlay(el) { this.overlay = el; }
  placeOverlay() {
    if (!this.overlay) return;
    this.camera.updateMatrixWorld();
    const v = seatPos(this.meSeat, this.camera.aspect < 1.1 ? 0.75 : 1.3); v.y = TABLE_Y + 0.1; v.project(this.camera);
    const w = this.host.clientWidth, h = this.host.clientHeight;
    this.overlay.style.left = `${Math.round((v.x + 1) / 2 * w)}px`;
    this.overlay.style.top = `${Math.round((1 - v.y) / 2 * h)}px`;
  }
  // 測試用：自己某張手牌在螢幕上可點的位置（牌左側露出的部分）
  cardScreen(id) {
    const m = this.fans[this.meSeat].find(x => x.userData.card && x.userData.card.id === id); if (!m) return null;
    m.updateMatrixWorld(true);
    const v = new THREE.Vector3(-(CARD_W / 2 - 0.09), 0.1, CARD_T).applyMatrix4(m.matrixWorld).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }
  popAbove(seat, sprite, dur = 1.0) {
    const p = seatPos(seat, SEAT_R); sprite.position.set(p.x, 2.4, p.z); this.fx.add(sprite);
    const s0 = sprite.scale.clone();
    return this.tween(dur, k => { const s = k < 0.2 ? easeOut(k / 0.2) : 1; sprite.scale.set(s0.x * s, s0.y * s, 1); sprite.position.y = 2.4 + k * 0.4; sprite.material.opacity = k > 0.75 ? (1 - k) / 0.25 : 1; }, x => x)
      .then(() => this.fx.remove(sprite));
  }
  skipFx(seat) {
    const sp = iconSprite((g) => { g.fillStyle = '#fff4df'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.lineWidth = 6; g.strokeStyle = '#5b4636'; g.stroke();
      g.fillStyle = '#a65e4d'; g.beginPath(); g.moveTo(22, 64); g.lineTo(64, 26); g.lineTo(106, 64); g.fill(); g.fillStyle = '#c9a27a'; g.fillRect(32, 62, 64, 40); g.fillStyle = '#3a2a20'; g.beginPath(); g.arc(64, 90, 14, Math.PI, 0); g.fill(); g.fillRect(50, 90, 28, 12); }, 0.11);
    this.dogs[seat].userData.excite = 0;
    return Promise.all([this.popAbove(seat, sp, 1.1), this.popAbove(seat, labelSprite('跳過！', { h: 0.045, bg: '#fff4df' }), 1.1)]);
  }
  bubble(seat, text, bg = '#ffffff') { this.dogs[seat].userData.excite = 1; return this.popAbove(seat, labelSprite(text, { h: 0.06, bg, px: 40 }), 1.1); }
  ringBell(strength = 1) { this.bell.userData.ring = strength; return this.wait(0.5); }
  async celebrate(seats) {
    const list = (Array.isArray(seats) ? seats : [seats]).filter(x => x != null && x >= 0).slice(0, 3);
    for (let k = list.length - 1; k >= 0; k--) {   // 第 3、2、1 名依序跳上台
      const d = this.dogs[list[k]], u = d.userData; u.atHome = false;
      const from = d.position.clone(), to = this.podiumTop(k), q0 = d.quaternion.clone();
      const tmp = new THREE.Object3D(); tmp.position.copy(to); tmp.lookAt(this.camera.position.x, to.y, this.camera.position.z); const q1 = tmp.quaternion.clone();
      this.leaveStool(d, true);
      await this.tween(0.75, x => { d.position.lerpVectors(from, to, x); d.position.y += Math.sin(x * Math.PI) * 2.0; d.quaternion.slerpQuaternions(q0, q1, x); u.model.position.y = -0.6 * x; u.baseY = d.position.y; });
      this.placeOnPodium(d, k); this.hangMedal(d, k);
    }
    const p = this.podiumTop(0); p.y -= 0.4;
    const conf = [];
    for (let k = 0; k < (this.lowPerf ? 20 : 70); k++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.12), new THREE.MeshBasicMaterial({ color: Object.values(COLOR_HEX)[k % 4], side: THREE.DoubleSide }));
      m.position.copy(p); m.userData.v = new THREE.Vector3((Math.random() - 0.5) * 3, 3 + Math.random() * 2.5, (Math.random() - 0.5) * 3); this.fx.add(m); conf.push(m);
    }
    await this.tween(1.4, k => {
      conf.forEach(m => { const t = k * 1.4; m.position.set(p.x + m.userData.v.x * t, p.y + 1.2 + m.userData.v.y * t - 4.9 * t * t, p.z + m.userData.v.z * t); m.rotation.x += 0.2; m.rotation.y += 0.13; });
    }, x => x);
    conf.forEach(m => this.fx.remove(m));
  }
  seatPoint(seat) { const p = seatPos(seat, SEAT_R * 0.8); p.y = 0.9; return p; }
  slotPoint() { const v = new THREE.Vector3(); this.slot.getWorldPosition(v); return v; }
}
