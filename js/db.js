// ============================================================
// js/db.js — IndexedDB (Contracts + Products), Settings & Firebase
// ============================================================

const DB_NAME = 'FertilizerAppDB';
const DB_VERSION = 2;
const STORE_NAME = 'contracts';
const PRODUCT_STORE = 'products';
const SETTINGS_KEY = 'agri_shop_settings';
const FB_KEY = 'agri_firebase_config';

const DEFAULT_FB_CONFIG = {
  apiKey: "AIzaSyBmSrnYfILpm9HwGD-JgjNMRSuyOXi1LTc",
  authDomain: "fertilizer-credit.firebaseapp.com",
  projectId: "fertilizer-credit",
  storageBucket: "fertilizer-credit.firebasestorage.app",
  messagingSenderId: "279417498312",
  appId: "1:279417498312:web:4963bb784ce4d16f19d3fd",
  measurementId: "G-GS81CJXCJ2"
};

const DEFAULT_PRODUCTS = [
  { id: 'p_151515', formula: '15-15-15 (เสมอ)', defaultPrice: 950, stock: 50, unit: 'กระสอบ' },
  { id: 'p_4600',   formula: '46-0-0 (ยูเรีย)', defaultPrice: 820, stock: 50, unit: 'กระสอบ' },
  { id: 'p_16200',  formula: '16-20-0 (นาดำ/นาหว่าน)', defaultPrice: 880, stock: 50, unit: 'กระสอบ' },
  { id: 'p_0060',   formula: '0-0-60 (เร่งหัว/หวาน)', defaultPrice: 900, stock: 30, unit: 'กระสอบ' },
  { id: 'p_2100',   formula: '21-0-0 (แอมโมเนียม)', defaultPrice: 550, stock: 40, unit: 'กระสอบ' },
  { id: 'p_18460',  formula: '18-46-0 (ไดแอมโมเนียม)', defaultPrice: 1150, stock: 30, unit: 'กระสอบ' }
];

let db = null;
let allContracts = [];
let contracts = [];
let allProducts = [];
let products = [];

const DEFAULT_DRIVE_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbwio0FcniWd3NKtKxjqCtdVoh0RttEUpYff4enOLvQ0C_poa_UZfZT2-0kbLwbT0-PcjA/exec';

let shopSettings = {
  name: 'ร้านเกษตรพัฒนาพาณิชย์',
  address: '123 หมู่ 4 ต.หนองบัว อ.เมือง จ.บุรีรัมย์ โทร. 081-234-5678',
  defaultInterestRate: 0,
  defaultLateFeeType: 'none',
  defaultLateFeeValue: 0,
  trackStock: true,
  driveScriptUrl: DEFAULT_DRIVE_SCRIPT_URL,
  driveFolderName: 'ระบบสินเชื่อปุ๋ยเกษตร',
  autoDriveSync: true
};

// ---------- IndexedDB ----------

function initDB() {
  return new Promise(function(resolve) {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function(e) {
        const database = e.target.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains(PRODUCT_STORE)) {
          database.createObjectStore(PRODUCT_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function(e) { db = e.target.result; resolve(db); };
      req.onerror = function(err) { console.error('DB Error', err); resolve(null); };
    } catch (e) { console.error(e); resolve(null); }
  });
}

function rebuildContracts() {
  allContracts.sort(function(a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
  contracts = allContracts.filter(function(c) { return !c.deleted; });
}

function rebuildProducts() {
  allProducts.sort(function(a, b) { return (a.formula || '').localeCompare(b.formula || '', 'th'); });
  products = allProducts.filter(function(p) { return !p.deleted; });
}

function loadContracts() {
  return new Promise(function(resolve) {
    if (!db) return resolve();
    const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
    req.onsuccess = function() {
      allContracts = req.result || [];
      allContracts.forEach(function(c) {
        if (!c.updatedAt) c.updatedAt = c.createdAt;
        if (!Array.isArray(c.payments)) c.payments = [];
      });
      rebuildContracts();
      resolve();
    };
    req.onerror = function() { resolve(); };
  });
}

function saveContractDB(contract) {
  return new Promise(function(resolve) {
    if (!db) return resolve(false);
    const req = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).put(contract);
    req.onsuccess = function() { resolve(true); };
    req.onerror = function() { resolve(false); };
  });
}

function loadProducts() {
  return new Promise(async function(resolve) {
    if (!db) return resolve();
    const req = db.transaction(PRODUCT_STORE, 'readonly').objectStore(PRODUCT_STORE).getAll();
    req.onsuccess = async function() {
      allProducts = req.result || [];
      if (allProducts.length === 0) {
        const now = new Date().toISOString();
        for (const p of DEFAULT_PRODUCTS) {
          const rec = Object.assign({}, p, { updatedAt: now });
          allProducts.push(rec);
          await saveProductDB(rec);
        }
      }
      rebuildProducts();
      resolve();
    };
    req.onerror = function() { resolve(); };
  });
}

function saveProductDB(product) {
  return new Promise(function(resolve) {
    if (!db) return resolve(false);
    const req = db.transaction(PRODUCT_STORE, 'readwrite').objectStore(PRODUCT_STORE).put(product);
    req.onsuccess = function() { resolve(true); };
    req.onerror = function() { resolve(false); };
  });
}

// Adjust stock by delta (negative = deduct, positive = restore)
async function adjustStockForItems(items, sign) {
  if (!shopSettings.trackStock || !Array.isArray(items)) return;
  const now = new Date().toISOString();
  for (const it of items) {
    const qty = parseFloat(it.bags) || 0;
    if (qty <= 0) continue;
    const prod = products.find(function(p) {
      return (it.productId && p.id === it.productId) ||
             (p.formula && it.formula && p.formula.trim().toLowerCase() === it.formula.trim().toLowerCase());
    });
    if (prod) {
      prod.stock = Math.max(0, Math.round(((parseFloat(prod.stock) || 0) + sign * qty) * 100) / 100);
      prod.updatedAt = now;
      await saveProductDB(prod);
      pushProductCloud(prod);
    }
  }
  rebuildProducts();
}

// ---------- Settings ----------

function loadSettings() {
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved) shopSettings = Object.assign(shopSettings, JSON.parse(saved));
  } catch (e) {}
  if (!shopSettings.driveScriptUrl) shopSettings.driveScriptUrl = DEFAULT_DRIVE_SCRIPT_URL;
  const el = document.getElementById('shopNameDisplay');
  if (el) el.innerText = shopSettings.name;
}

function persistSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(shopSettings)); } catch (e) {}
  const el = document.getElementById('shopNameDisplay');
  if (el) el.innerText = shopSettings.name;
}

// ---------- Firebase Cloud Sync ----------

let fsdb = null, fbAuth = null, cloudUser = null, cloudErr = '';
const CLOUD_UI = {
  off:     ['bg-slate-500/60', 'fa-cloud', 'ออฟไลน์'],
  login:   ['bg-amber-500', 'fa-user-lock', 'ยังไม่ล็อกอิน'],
  syncing: ['bg-blue-500', 'fa-rotate fa-spin', 'กำลังซิงค์'],
  ok:      ['bg-emerald-500', 'fa-cloud', 'ซิงค์แล้ว'],
  error:   ['bg-red-500', 'fa-triangle-exclamation', 'ซิงค์ไม่สำเร็จ']
};

function setCloudState(state, detail) {
  cloudErr = state === 'error' ? (detail || '') : '';
  const ui = CLOUD_UI[state] || CLOUD_UI.off;
  const pill = document.getElementById('cloudPill');
  if (pill) {
    pill.className = 'text-[10px] px-2 py-1 rounded-full flex items-center gap-1 ' + ui[0];
    document.getElementById('cloudIcon').className = 'fa-solid ' + ui[1];
    document.getElementById('cloudText').innerText = ui[2];
  }
  if (typeof updateSettingsCloudUI === 'function') updateSettingsCloudUI();
}

function parseFirebaseConfig(text) {
  const keys = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];
  const cfg = {};
  keys.forEach(function(k) {
    const m = text.match(new RegExp(k + '\\s*["\']?\\s*:\\s*["\']([^"\']+)["\']'));
    if (m) cfg[k] = m[1];
  });
  return (cfg.apiKey && cfg.projectId) ? cfg : null;
}

function getFirebaseConfig() {
  try {
    const stored = localStorage.getItem(FB_KEY);
    if (stored) return JSON.parse(stored);
  } catch (e) {}
  return DEFAULT_FB_CONFIG;
}

function initFirebase() {
  const cfg = getFirebaseConfig();
  if (!cfg || typeof firebase === 'undefined') { setCloudState('off'); return; }
  try {
    if (!firebase.apps.length) firebase.initializeApp(cfg);
    fbAuth = firebase.auth();
    fsdb = firebase.firestore();
    setCloudState('login');
    fbAuth.onAuthStateChanged(async function(u) {
      cloudUser = u;
      if (u) { await syncAll(); }
      else { setCloudState('login'); }
    });
  } catch (e) {
    console.error(e);
    setCloudState('error', 'ค่า config ไม่ถูกต้อง: ' + e.message);
  }
}

function cloudErrText(e) {
  const c = (e && (e.code || '')) + '';
  if (c.includes('permission-denied')) return 'ถูกปฏิเสธสิทธิ์ — ตรวจ Rules ใน Firestore';
  if (c.includes('unavailable') || c.includes('network')) return 'ออฟไลน์ / เชื่อมต่อเน็ตไม่ได้';
  return (e && e.message) ? e.message : 'เกิดข้อผิดพลาด';
}

async function cloudPush(c) {
  if (!fsdb || !cloudUser) return false;
  try {
    const meta = {};
    Object.keys(c).forEach(function(k) {
      if (['cardPhoto', 'pickupPhoto', 'signatures', 'photosSynced'].indexOf(k) === -1) meta[k] = c[k];
    });
    const hasMedia = !c.deleted && !!(c.cardPhoto || c.pickupPhoto || hasAnySignature(c) || c.hasPhotos);
    meta.hasPhotos = hasMedia;
    const clean = JSON.parse(JSON.stringify(meta));
    const batch = fsdb.batch();
    batch.set(fsdb.collection('contracts').doc(c.id), clean);
    if (c.deleted) {
      batch.delete(fsdb.collection('photos').doc(c.id));
    } else {
      const hasNewMedia = !c.photosSynced && (c.cardPhoto || c.pickupPhoto || hasAnySignature(c));
      if (hasNewMedia) {
        batch.set(fsdb.collection('photos').doc(c.id), {
          cardPhoto: c.cardPhoto || null,
          pickupPhoto: c.pickupPhoto || null,
          signatures: c.signatures || null
        });
      }
      c.photosSynced = c.photosSynced || hasNewMedia;
    }
    await batch.commit();
    c.hasPhotos = clean.hasPhotos;
    await saveContractDB(c);
    return true;
  } catch (e) {
    console.error('cloudPush', e);
    setCloudState('error', cloudErrText(e));
    return false;
  }
}

async function pushProductCloud(p) {
  if (!fsdb || !cloudUser) return false;
  try {
    await fsdb.collection('products').doc(p.id).set(JSON.parse(JSON.stringify(p)));
    return true;
  } catch (e) {
    console.error('pushProductCloud', e);
    return false;
  }
}

function pushAndUpdate(c) {
  if (!fsdb || !cloudUser) return;
  setCloudState('syncing');
  cloudPush(c).then(function(ok) { if (ok) setCloudState('ok'); });
}

async function ensurePhotos(c) {
  if (!c || c.deleted || !c.hasPhotos || !fsdb || !cloudUser) return c;
  if (c.cardPhoto || c.pickupPhoto || hasAnySignature(c)) return c;
  try {
    const d = await fsdb.collection('photos').doc(c.id).get();
    if (d.exists) {
      const p = d.data();
      c.cardPhoto = p.cardPhoto || null;
      c.pickupPhoto = p.pickupPhoto || null;
      if (p.signatures) c.signatures = p.signatures;
      c.photosSynced = true;
      await saveContractDB(c);
    }
  } catch (e) { console.error('ensurePhotos', e); }
  return c;
}

async function syncAll() {
  if (!fsdb || !cloudUser) return;
  setCloudState('syncing');
  try {
    // 1. Sync contracts
    const snap = await fsdb.collection('contracts').get();
    const cloudMap = {};
    snap.forEach(function(d) { cloudMap[d.id] = d.data(); });
    const localMap = {};
    allContracts.forEach(function(c) { localMap[c.id] = c; });

    for (const id in cloudMap) {
      const cd = cloudMap[id], ld = localMap[id];
      if (!ld) {
        const rec = Object.assign({ payments: [] }, cd, { photosSynced: true });
        allContracts.push(rec);
        await saveContractDB(rec);
      } else if (new Date(cd.updatedAt || 0) > new Date(ld.updatedAt || 0)) {
        Object.assign(ld, cd, { photosSynced: true });
        if (cd.deleted) { ld.cardPhoto = null; ld.pickupPhoto = null; ld.signatures = null; }
        await saveContractDB(ld);
      }
    }
    let failed = false;
    for (const ld of allContracts) {
      const cd = cloudMap[ld.id];
      const needMedia = !ld.deleted && !ld.photosSynced && (ld.cardPhoto || ld.pickupPhoto || hasAnySignature(ld));
      if (!cd || new Date(ld.updatedAt || 0) > new Date(cd.updatedAt || 0) || needMedia) {
        const ok = await cloudPush(ld);
        if (!ok) { failed = true; break; }
      }
    }

    // 2. Sync products (best effort — Firestore rules might not include products yet)
    try {
      const pSnap = await fsdb.collection('products').get();
      const cpMap = {};
      pSnap.forEach(function(d) { cpMap[d.id] = d.data(); });
      const lpMap = {};
      allProducts.forEach(function(p) { lpMap[p.id] = p; });
      for (const id in cpMap) {
        const cp = cpMap[id], lp = lpMap[id];
        if (!lp) { allProducts.push(cp); await saveProductDB(cp); }
        else if (new Date(cp.updatedAt || 0) > new Date(lp.updatedAt || 0)) {
          Object.assign(lp, cp); await saveProductDB(lp);
        }
      }
      for (const lp of allProducts) {
        const cp = cpMap[lp.id];
        if (!cp || new Date(lp.updatedAt || 0) > new Date(cp.updatedAt || 0)) {
          await pushProductCloud(lp);
        }
      }
      rebuildProducts();
    } catch (pe) {
      console.warn('Product cloud sync skipped:', pe.message || pe);
    }

    if (typeof refreshAllViews === 'function') refreshAllViews();
    if (!failed) setCloudState('ok');
  } catch (e) {
    console.error('syncAll', e);
    setCloudState('error', cloudErrText(e));
  }
}

async function cloudSyncNow() {
  if (!cloudUser) { showToast('ยังไม่ได้เข้าสู่ระบบคลาวด์', 'warning'); return; }
  await syncAll();
  showToast(cloudErr ? 'ซิงค์ไม่สำเร็จ' : 'ซิงค์เรียบร้อย', cloudErr ? 'error' : 'success');
}

async function cloudLogin() {
  if (!fbAuth) { showToast('ยังไม่ได้ตั้งค่าการเชื่อมต่อ', 'warning'); return; }
  const email = document.getElementById('fbEmail').value.trim();
  const pw = document.getElementById('fbPassword').value;
  if (!email || !pw) { showToast('กรอกอีเมลและรหัสผ่าน', 'warning'); return; }
  try {
    await fbAuth.signInWithEmailAndPassword(email, pw);
    document.getElementById('fbPassword').value = '';
    showToast('เข้าสู่ระบบสำเร็จ');
  } catch (e) {
    const c = e.code || '';
    const msg = (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found') || c.includes('invalid-email'))
      ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
      : c.includes('too-many-requests') ? 'ลองผิดหลายครั้ง กรุณารอสักครู่'
      : c.includes('network') ? 'เชื่อมต่ออินเทอร์เน็ตไม่ได้'
      : c.includes('operation-not-allowed') ? 'ยังไม่ได้เปิด Email/Password ใน Firebase'
      : 'เข้าสู่ระบบไม่สำเร็จ (' + c + ')';
    showToast(msg, 'error');
  }
}

async function cloudLogout() {
  if (fbAuth) await fbAuth.signOut();
  showToast('ออกจากระบบคลาวด์แล้ว (ข้อมูลในเครื่องยังอยู่)');
  if (typeof updateSettingsCloudUI === 'function') updateSettingsCloudUI();
}

function saveFirebaseConfig() {
  const cfg = parseFirebaseConfig(document.getElementById('fbConfigInput').value);
  if (!cfg) { showToast('อ่านค่า config ไม่ได้ ต้องมี apiKey และ projectId', 'error'); return; }
  localStorage.setItem(FB_KEY, JSON.stringify(cfg));
  showToast('บันทึกแล้ว กำลังรีโหลด...');
  setTimeout(function() { location.reload(); }, 700);
}

function removeFirebaseConfig() {
  if (!confirm('ยกเลิกการเชื่อมต่อคลาวด์บนเครื่องนี้? (ข้อมูลในคลาวด์และในเครื่องไม่ถูกลบ)')) return;
  localStorage.removeItem(FB_KEY);
  location.reload();
}

window.addEventListener('online', function() { if (cloudUser) syncAll(); });
