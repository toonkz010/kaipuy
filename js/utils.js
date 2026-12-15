// ============================================================
// js/utils.js — Formatting, Validation, Financial Math & OCR
// ============================================================

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function toLocalISO(d) {
  const z = function(n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
}

function parseDateStr(s) {
  if (!s) return new Date(NaN);
  const p = String(s).split('-').map(Number);
  return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
}

function formatThaiDate(d) {
  if (!d || isNaN(d.getTime())) return '-';
  const m = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return d.getDate() + ' ' + m[d.getMonth()] + ' ' + (d.getFullYear() + 543);
}

function formatThaiDateTime(d) {
  if (!d || isNaN(d.getTime())) return '-';
  const z = function(n) { return String(n).padStart(2, '0'); };
  return formatThaiDate(d) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ' น.';
}

function money(n) {
  const val = Math.round((Number(n) || 0) * 100) / 100;
  return val.toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function isValidCid(id) {
  if (!/^\d{13}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += parseInt(id[i], 10) * (13 - i);
  return ((11 - (sum % 11)) % 10) === parseInt(id[12], 10);
}

function formatCid(v) {
  const d = String(v || '').replace(/\D/g, '').slice(0, 13);
  return [d.slice(0, 1), d.slice(1, 5), d.slice(5, 10), d.slice(10, 12), d.slice(12, 13)].filter(Boolean).join('-');
}

function hasAnySignature(c) {
  return !!(c && c.signatures && (c.signatures.buyer || c.signatures.seller || c.signatures.witness));
}

// ---------- Financial Calculations (Backward-Compatible) ----------

function getSubtotalAmount(c) {
  if (!c) return 0;
  if (typeof c.subtotalAmount === 'number') return c.subtotalAmount;
  if (Array.isArray(c.items) && c.items.length > 0) {
    return c.items.reduce(function(s, it) { return s + (parseFloat(it.subtotal) || 0); }, 0);
  }
  return parseFloat(c.grandTotal) || 0;
}

function getContractTotal(c) {
  if (!c) return 0;
  return Math.max(0, Math.round((parseFloat(c.grandTotal) || 0) * 100) / 100);
}

function getPaidAmount(c) {
  if (!c) return 0;
  if (Array.isArray(c.payments) && c.payments.length > 0) {
    const sum = c.payments.reduce(function(s, p) { return s + (parseFloat(p.amount) || 0); }, 0);
    return Math.round(sum * 100) / 100;
  }
  // Legacy contract marked PAID without payment rows
  if (c.status === 'PAID') return getContractTotal(c);
  return 0;
}

function formatDueText(c) {
  if (!c) return '-';
  if (c.dueSeason && String(c.dueSeason).trim()) return String(c.dueSeason).trim();
  if (c.dueDate) return formatThaiDate(parseDateStr(c.dueDate));
  return '-';
}

function daysOverdue(c) {
  if (!c || c.status === 'PAID') return 0;
  if (!c.dueDate) return 0;
  const baseRemaining = getContractTotal(c) - getPaidAmount(c);
  if (baseRemaining <= 0.01) return 0;
  const due = parseDateStr(c.dueDate);
  if (isNaN(due.getTime())) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - due) / 86400000);
  return diff > 0 ? diff : 0;
}

function getLateFeeAmount(c) {
  if (!c || c.status === 'PAID') return 0;
  const d = daysOverdue(c);
  if (d <= 0) return 0;
  const type = c.lateFeeType || 'none';
  const val = parseFloat(c.lateFeeValue) || 0;
  if (type === 'none' || val <= 0) return 0;
  const unpaidBase = Math.max(0, getContractTotal(c) - getPaidAmount(c));
  if (unpaidBase <= 0) return 0;
  if (type === 'baht_day') {
    return Math.round(d * val * 100) / 100;
  }
  if (type === 'pct_month') {
    return Math.round(unpaidBase * (val / 100) * (d / 30) * 100) / 100;
  }
  return 0;
}

function getRemainingAmount(c) {
  if (!c || c.status === 'PAID') return 0;
  const rem = getContractTotal(c) + getLateFeeAmount(c) - getPaidAmount(c);
  return rem <= 0.01 ? 0 : Math.round(rem * 100) / 100;
}

function computeContractStatus(c) {
  if (!c) return 'PENDING';
  const total = getContractTotal(c);
  const paid = getPaidAmount(c);
  if (total > 0 && paid >= total - 0.01) return 'PAID';
  if (paid > 0.01) return 'PARTIAL';
  return 'PENDING';
}

function lateFeeLabel(type, val) {
  const v = parseFloat(val) || 0;
  if (!type || type === 'none' || v <= 0) return 'ไม่คิดค่าปรับ';
  if (type === 'baht_day') return 'วันละ ฿' + money(v);
  if (type === 'pct_month') return 'ร้อยละ ' + v + '% ต่อเดือน';
  return 'ไม่คิดค่าปรับ';
}

// ---------- Thai Baht Text ----------

function readChunk(s, hasHigher) {
  const dig = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
  const pos = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
  s = s.replace(/^0+/, '');
  const n = s.length;
  let r = '';
  for (let k = 0; k < n; k++) {
    const d = parseInt(s[k], 10), p = n - k - 1;
    if (!d) continue;
    if (p === 0) r += (d === 1 && (n > 1 || hasHigher)) ? 'เอ็ด' : dig[d];
    else if (p === 1) r += (d === 1 ? '' : d === 2 ? 'ยี่' : dig[d]) + 'สิบ';
    else r += dig[d] + pos[p];
  }
  return r;
}

function intToThai(str) {
  str = str.replace(/^0+/, '');
  if (!str) return '';
  if (str.length > 6) {
    const head = str.slice(0, -6), tail = str.slice(-6);
    return intToThai(head) + 'ล้าน' + (/^0+$/.test(tail) ? '' : readChunk(tail, true));
  }
  return readChunk(str, false);
}

function thaiBahtText(amount) {
  amount = Math.round((Number(amount) || 0) * 100) / 100;
  if (amount <= 0) return 'ศูนย์บาทถ้วน';
  const parts = amount.toFixed(2).split('.');
  const intTxt = intToThai(parts[0]);
  const decTxt = readChunk(parts[1], false);
  if (!intTxt) return decTxt + 'สตางค์';
  return intTxt + 'บาท' + (parts[1] === '00' ? 'ถ้วน' : decTxt + 'สตางค์');
}

// ---------- On-Device AI / OCR Helpers (100% Local — Zero Data Leak) ----------

function fixOcrDigitConfusions(s) {
  return String(s || '')
    .replace(/[OoQq]/g, '0')
    .replace(/[Il|!]/g, '1')
    .replace(/[Zz]/g, '2')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8');
}

function findCitizenId(raw) {
  const lines = raw.split(/\r?\n/);
  const cands = [];
  lines.forEach(function(l) {
    const d1 = l.replace(/\D/g, '');
    for (let i = 0; i + 13 <= d1.length; i++) cands.push(d1.substr(i, 13));
    const d2 = fixOcrDigitConfusions(l).replace(/\D/g, '');
    for (let i = 0; i + 13 <= d2.length; i++) cands.push(d2.substr(i, 13));
  });
  const valid = cands.find(isValidCid);
  if (valid) return { id: valid, valid: true };

  const whole = raw.replace(/\D/g, '');
  for (let i = 0; i + 13 <= whole.length; i++) {
    const c = whole.substr(i, 13);
    if (isValidCid(c)) return { id: c, valid: true };
  }
  const line13 = lines
    .map(function(l) { return fixOcrDigitConfusions(l).replace(/\D/g, ''); })
    .find(function(d) { return d.length === 13; });
  if (line13) return { id: line13, valid: false };
  return null;
}

// Pass 1: Soft high-contrast grayscale (preserves thin Thai vowels & tone marks)
function preprocessForThaiText(img) {
  const maxDim = 2000;
  let w = img.width, h = img.height;
  const scale = Math.min(1.5, maxDim / Math.max(w, h));
  w = Math.round(w * scale);
  h = Math.round(h * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.filter = 'grayscale(100%) contrast(145%) brightness(106%)';
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

// Pass 2: Otsu binarization (crisp digits for 13-digit Citizen ID)
function preprocessForOcr(img) {
  const maxDim = 1800;
  let w = img.width, h = img.height;
  const scale = Math.min(1, maxDim / Math.max(w, h));
  w = Math.round(w * scale);
  h = Math.round(h * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.filter = 'contrast(140%) brightness(105%)';
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    gray[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
  }

  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = w * h;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0, wB = 0, wF = 0, varMax = 0, threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varBetween > varMax) {
      varMax = varBetween;
      threshold = t;
    }
  }

  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const val = gray[j] > threshold ? 255 : 0;
    d[i] = val; d[i + 1] = val; d[i + 2] = val; d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

// Zone cropper for standard Thai National ID Card (1.586:1 aspect ratio)
// mode: 'digits' (high-contrast Otsu for 13-digit CID) | 'thai' (soft grayscale preserving thin tone marks)
function cropOcrZone(img, xPct, yPct, wPct, hPct, mode) {
  const sx = Math.round(img.width * xPct);
  const sy = Math.round(img.height * yPct);
  const sw = Math.max(10, Math.round(img.width * wPct));
  const sh = Math.max(10, Math.round(img.height * hPct));
  const upscale = mode === 'digits' ? 2.5 : 2.0;
  const dw = Math.min(2200, Math.round(sw * upscale));
  const dh = Math.min(1200, Math.round(sh * upscale));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, dw, dh);

  if (mode === 'digits') {
    ctx.filter = 'grayscale(100%) contrast(170%) brightness(108%)';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
    // Light Otsu binarization for crisp black digits
    const imgData = ctx.getImageData(0, 0, dw, dh);
    const d = imgData.data;
    const hist = new Int32Array(256);
    for (let i = 0; i < d.length; i += 4) hist[d[i]]++;
    const total = dw * dh;
    let sum = 0;
    for (let t = 0; t < 256; t++) sum += t * hist[t];
    let sumB = 0, wB = 0, varMax = 0, thr = 135;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > varMax) { varMax = v; thr = t; }
    }
    for (let i = 0; i < d.length; i += 4) {
      const val = d[i] > thr ? 255 : 0;
      d[i] = val; d[i + 1] = val; d[i + 2] = val; d[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  } else {
    // Soft grayscale + moderate contrast so thin Thai vowels/tone marks (ิ ี ่ ้ ๊ ๋ ั ็) survive intact
    ctx.filter = 'grayscale(100%) contrast(135%) brightness(108%)';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  }
  return canvas;
}

function sanitizeThaiName(s) {
  let v = String(s || '')
    .replace(/ชื่อตัวและชื่อสกุล|ชื่อตัว|ชื่อสกุล|ชื่อ|Name|Last\s*name/gi, ' ')
    .replace(/(ที่อยู่|หมู่ที่|หมู่|ต\.|ตำบล|อ\.|อำเภอ|จ\.|จังหวัด).*/, '')
    .replace(/[^ก-๙\.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const m = v.match(/(นางสาว|นาวสาว|นางสว|น\.ส\.|นาย|นาบ|นาง|เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.)\s*([ก-๙]{2,})\s+([ก-๙]{2,})/);
  if (m) return (normalizeThaiTitle(m[1]) + ' ' + m[2] + ' ' + m[3]).trim();
  const m2 = v.match(/(นางสาว|น\.ส\.|นาย|นาง)([ก-๙]{2,})\s+([ก-๙]{2,})/);
  if (m2) return (normalizeThaiTitle(m2[1]) + ' ' + m2[2] + ' ' + m2[3]).trim();
  return v.split(' ').length >= 2 && v.length >= 5 ? v : '';
}

function sanitizeThaiAddress(s, excludeName) {
  let v = String(s || '')
    .replace(/ที่อยู่|ที่อยู|Address/gi, ' ')
    .replace(/(วันออกบัตร|วัน(?:บัตร)?หมดอายุ|หมดอายุ|เจ้าพนักงานออกบัตร|ตลอดชีพ).*/, '')
    .replace(/\r?\n/g, ' ')
    .replace(/[^ก-๙0-9\/\.\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (excludeName) {
    v = v.replace(excludeName, '').replace(/\s+/g, ' ').trim();
  }
  const houseMatch = v.match(/(\d+[\d\/]*\s+.*)/);
  const out = (houseMatch ? houseMatch[1] : v).trim();
  return out.length >= 8 ? out : '';
}

function parseThaiNameZone(raw) {
  if (!raw) return '';
  return sanitizeThaiName(raw);
}

function parseThaiAddressZone(raw) {
  if (!raw) return '';
  return sanitizeThaiAddress(raw);
}

function normalizeThaiTitle(t) {
  if (/^(น\.ส\.|นาวสาว|นางสว|นางสาว)$/.test(t)) return 'นางสาว';
  if (/^(นาบ|นาย)$/.test(t)) return 'นาย';
  if (/^(นาง)$/.test(t)) return 'นาง';
  if (/^(ด\.ช\.|เด็กชาย)$/.test(t)) return 'เด็กชาย';
  if (/^(ด\.ญ\.|เด็กหญิง)$/.test(t)) return 'เด็กหญิง';
  return t;
}

function parseIdCardText(raw) {
  const out = { citizenId: null, citizenIdValid: false, name: '', address: '' };
  if (!raw) return out;

  const idRes = findCitizenId(raw);
  if (idRes) {
    out.citizenId = idRes.id;
    out.citizenIdValid = idRes.valid;
  }

  const rawLines = raw.split(/\r?\n/)
    .map(function(l) { return l.replace(/[^ก-๙0-9a-zA-Z\s\/\.\-]/g, ' ').replace(/\s+/g, ' ').trim(); })
    .filter(function(l) { return l.length > 2; });

  const TITLE_PATTERN = /(นางสาว|นาวสาว|นางสว|น\.ส\.|นาย|นาบ|นาง|เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.)\s*([ก-๙]{2,})\s+([ก-๙]{2,})/;
  for (const line of rawLines) {
    const match = line.match(TITLE_PATTERN);
    if (match) {
      out.name = (normalizeThaiTitle(match[1]) + ' ' + match[2] + ' ' + match[3]).trim();
      break;
    }
  }

  if (!out.name) {
    const nameIndex = rawLines.findIndex(function(l) { return /ชื่อตัว|ชื่อสกุล|ชื่อ|Name/i.test(l); });
    if (nameIndex !== -1) {
      for (let k = nameIndex; k <= Math.min(rawLines.length - 1, nameIndex + 2); k++) {
        const cleaned = rawLines[k].replace(/ชื่อตัวและชื่อสกุล|ชื่อตัว|ชื่อสกุล|ชื่อ|Name|Last/gi, '').replace(/[a-zA-Z0-9]/g, '').replace(/\s+/g, ' ').trim();
        const m2 = cleaned.match(TITLE_PATTERN);
        if (m2) {
          out.name = (normalizeThaiTitle(m2[1]) + ' ' + m2[2] + ' ' + m2[3]).trim();
          break;
        }
        if (k > nameIndex && cleaned.split(' ').length >= 2 && cleaned.length > 5) {
          out.name = cleaned;
          break;
        }
      }
    }
  }

  const joinedText = rawLines.join(' ');
  const addrMatch = joinedText.match(/(?:ที่อยู่|ที่อยู|Address)?\s*(\d+[\d\/\sก-๙\.\-]+(?:หมู่ที่|หมู่|ม\.|ต\.|ตำบล|แขวง|อ\.|อำเภอ|เขต|จ\.|จังหวัด)[\d\sก-๙\.\-]+)/);
  if (addrMatch && addrMatch[1]) {
    const cleanAddr = addrMatch[1]
      .replace(/[A-Za-z]/g, '')
      .replace(/(วันออกบัตร|วันบัตรหมดอายุ|วันที่|เกิด|หมดอายุ|เจ้าพนักงาน|Date|Issue|Expiry).*/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanAddr.length > 8) out.address = cleanAddr;
  }

  return out;
}

// ---------- UI & File Helpers ----------

function downloadFile(filename, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(function() { URL.revokeObjectURL(url); a.remove(); }, 800);
}

function showToast(msg, type) {
  if (type === undefined) type = 'success';
  const toast = document.getElementById('toast');
  if (!toast) return;
  document.getElementById('toastMsg').innerText = msg;
  const icon = document.getElementById('toastIcon');
  if (type === 'error') icon.className = 'fa-solid fa-circle-exclamation text-red-400';
  else if (type === 'warning') icon.className = 'fa-solid fa-triangle-exclamation text-amber-400';
  else if (type === 'info') icon.className = 'fa-solid fa-cloud-arrow-up text-blue-400';
  else icon.className = 'fa-solid fa-circle-check text-emerald-400';
  toast.classList.remove('opacity-0', 'pointer-events-none');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(function() {
    toast.classList.add('opacity-0', 'pointer-events-none');
  }, 3000);
}
