// ============================================================
// js/app.js — Main Application Logic (v6: Contracts, Payments, On-Device AI OCR, Auto-Backup)
// ============================================================

const FORM_DRAFT_KEY = 'agri_form_draft_v6';

let cardPhotoBase64 = null;
let cardHighResBase64 = null;
let cardSourceImg = null;
let pickupPhotoBase64 = null;
let cardOcrCanvas = null;
let cardOcrTextCanvas = null;
let editingContractId = null;
let currentFilterStatus = 'ALL';
let activePaymentContractId = null;
let deferredPwaPrompt = null;
let currentSaleType = 'credit'; // 'credit' = เงินเซ็นต์, 'cash' = เงินสด
let editingPriceItemId = null;

// ---------- Initialization ----------

window.addEventListener('DOMContentLoaded', async function() {
  loadSettings();
  await initDB();
  await loadContracts();
  initSignaturePad();
  initFirebase();
  registerPwa();

  applyDefaultFinancialsToForm();
  setDefaultDueDate();
  if (!restoreFormDraft()) {
    addFertilizerRow();
  }

  ['citizenId', 'customerName', 'customerAddress'].forEach(function(id) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', function(e) { e.target.classList.remove('ocr-filled'); });
  });

  // บันทึกร่างฟอร์มอัตโนมัติทุกครั้งที่พิมพ์
  const formRoot = document.getElementById('tabForm');
  if (formRoot) {
    formRoot.addEventListener('input', scheduleSaveFormDraft);
    formRoot.addEventListener('change', scheduleSaveFormDraft);
  }

  refreshAllViews();
  updateOcrModeBadge();
});

function setDefaultDueDate() {
  const dueEl = document.getElementById('dueDate');
  const seasonEl = document.getElementById('dueSeasonSelect');
  if (seasonEl) seasonEl.value = '';
  if (dueEl) {
    const defDue = new Date();
    defDue.setMonth(defDue.getMonth() + 6);
    dueEl.value = toLocalISO(defDue);
    dueEl.disabled = false;
  }
  updateDueSeasonUI();
}

function applyDefaultFinancialsToForm() {
  document.getElementById('contractDiscount').value = '';
  document.getElementById('lateFeeTypeInput').value = shopSettings.defaultLateFeeType || 'none';
  document.getElementById('lateFeeValueInput').value = shopSettings.defaultLateFeeValue || '';
  onLateFeeTypeChange();
}

function registerPwa() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js?v=6').then(function(reg) {
      if (reg && reg.update) reg.update();
    }).catch(function() {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function() {
      if (reloaded) return;
      reloaded = true;
      location.reload();
    });
  }
  window.addEventListener('beforeinstallprompt', function(e) {
    e.preventDefault();
    deferredPwaPrompt = e;
    const btn = document.getElementById('pwaInstallBtn');
    if (btn) btn.classList.remove('hidden');
  });
}

async function installPwa() {
  if (!deferredPwaPrompt) return;
  deferredPwaPrompt.prompt();
  await deferredPwaPrompt.userChoice;
  deferredPwaPrompt = null;
  const btn = document.getElementById('pwaInstallBtn');
  if (btn) btn.classList.add('hidden');
}

function refreshAllViews() {
  rebuildContracts();
  updateDashboard();
  updateCustomerCountBadge();
  updateDrivePill();
  if (!document.getElementById('tabCustomers').classList.contains('hidden')) renderCustomerList();
  if (!document.getElementById('tabPrices').classList.contains('hidden')) renderPriceTable();
  if (!document.getElementById('contractFilterModal').classList.contains('hidden')) renderFilteredContracts();
  if (activePaymentContractId && !document.getElementById('paymentModal').classList.contains('hidden')) {
    renderPaymentModalBody();
  }
}

function updateDrivePill() {
  const pill = document.getElementById('drivePill');
  if (!pill) return;
  if (isDriveConfigured()) {
    pill.className = 'text-[10px] px-2 py-1 rounded-full bg-blue-500/85 text-white flex items-center gap-1';
    pill.innerHTML = '<i class="fa-brands fa-google-drive"></i><span class="hidden sm:inline">Drive พร้อม</span>';
  } else {
    pill.className = 'text-[10px] px-2 py-1 rounded-full bg-slate-500/50 text-white/90 flex items-center gap-1';
    pill.innerHTML = '<i class="fa-brands fa-google-drive"></i><span class="hidden sm:inline">ยังไม่เชื่อม</span>';
  }
}

// ---------- Auto-Save Form Draft ----------

let draftTimer = null;
function scheduleSaveFormDraft() {
  if (editingContractId) return;
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveFormDraft, 400);
}

function saveFormDraft() {
  if (editingContractId) return;
  try {
    const items = [];
    document.querySelectorAll('.fertilizer-item-row').forEach(function(row) {
      const vals = getRowFormulaAndBrand(row);
      items.push({
        formula: vals.formula,
        brand: vals.brand,
        bags: row.querySelector('.bags-input').value || '',
        price: row.querySelector('.price-input').value || ''
      });
    });
    const draft = {
      citizenId: document.getElementById('citizenId').value || '',
      customerName: document.getElementById('customerName').value || '',
      customerPhone: document.getElementById('customerPhone').value || '',
      customerAddress: document.getElementById('customerAddress').value || '',
      dueDate: document.getElementById('dueDate').value || '',
      dueSeason: document.getElementById('dueSeasonSelect').value || '',
      notes: document.getElementById('contractNotes').value || '',
      discount: document.getElementById('contractDiscount').value || '',
      lateFeeType: document.getElementById('lateFeeTypeInput').value || 'none',
      lateFeeValue: document.getElementById('lateFeeValueInput').value || '',
      saleType: currentSaleType,
      items: items
    };
    const hasAny = draft.citizenId || draft.customerName || draft.customerPhone || draft.customerAddress ||
      items.some(function(i) { return i.formula || i.bags || i.price; });
    if (hasAny) localStorage.setItem(FORM_DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(FORM_DRAFT_KEY);
  } catch (e) {}
}

function restoreFormDraft() {
  try {
    const raw = localStorage.getItem(FORM_DRAFT_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (!d) return false;
    document.getElementById('citizenId').value = d.citizenId || '';
    document.getElementById('customerName').value = d.customerName || '';
    document.getElementById('customerPhone').value = d.customerPhone || '';
    document.getElementById('customerAddress').value = d.customerAddress || '';
    if (d.dueSeason) {
      document.getElementById('dueSeasonSelect').value = d.dueSeason;
      document.getElementById('dueDate').value = '';
    } else if (d.dueDate) {
      document.getElementById('dueSeasonSelect').value = '';
      document.getElementById('dueDate').value = d.dueDate;
    }
    updateDueSeasonUI();
    document.getElementById('contractNotes').value = d.notes || '';
    document.getElementById('contractDiscount').value = d.discount || '';
    if (d.lateFeeType) document.getElementById('lateFeeTypeInput').value = d.lateFeeType;
    if (d.lateFeeValue !== '') document.getElementById('lateFeeValueInput').value = d.lateFeeValue;
    onLateFeeTypeChange();
    setSaleType(d.saleType || 'credit', false);
    document.getElementById('fertilizerItemsList').innerHTML = '';
    if (Array.isArray(d.items) && d.items.length > 0) {
      d.items.forEach(function(it) { addFertilizerRow(it); });
    } else {
      addFertilizerRow();
    }
    calculateTotals();
    return true;
  } catch (e) {
    return false;
  }
}

function clearFormDraft() {
  try { localStorage.removeItem(FORM_DRAFT_KEY); } catch (e) {}
}

// ---------- Photos & On-Device AI / OCR (100% Local — Zero Data Leak) ----------

function triggerPhoto(type) {
  if (type === 'card' && typeof openCardCameraModal === 'function') {
    openCardCameraModal();
  } else {
    document.getElementById(type === 'card' ? 'cardPhotoInput' : 'pickupPhotoInput').click();
  }
}

function resizeToDataUrl(img, maxDim, quality) {
  let w = img.width, h = img.height;
  if (w > maxDim || h > maxDim) {
    if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
    else { w = Math.round(w * maxDim / h); h = maxDim; }
  }
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

function setCardPreview(src) {
  document.getElementById('cardImagePreview').src = src;
  document.getElementById('cardImagePreview').classList.remove('hidden');
  document.getElementById('cardPhotoPlaceholder').classList.add('hidden');
  document.getElementById('cardBadge').classList.remove('hidden');
}

function setPickupPreview(src) {
  document.getElementById('pickupImagePreview').src = src;
  document.getElementById('pickupImagePreview').classList.remove('hidden');
  document.getElementById('pickupPhotoPlaceholder').classList.add('hidden');
  document.getElementById('pickupBadge').classList.remove('hidden');
}

function applyCroppedCardDataUrl(dataUrl) {
  const img = new Image();
  img.onload = function() {
    cardSourceImg = img;
    cardHighResBase64 = dataUrl;
    cardPhotoBase64 = resizeToDataUrl(img, 1000, 0.84);
    setCardPreview(cardPhotoBase64);
    cardOcrTextCanvas = preprocessForThaiText(img);
    cardOcrCanvas = preprocessForOcr(img);
    document.getElementById('ocrPanel').classList.remove('hidden');
    document.getElementById('ocrResultMsg').innerHTML = '';
    showToast('ตัดกรอบบัตรเต็มใบแล้ว กำลังสแกนข้อมูลด้วย AI...', 'info');
    runCardOcr();
  };
  img.src = dataUrl;
}

function recropExistingCard() {
  if (!cardPhotoBase64) {
    showToast('กรุณาถ่ายรูปหรือเลือกรูปบัตรก่อน', 'warning');
    return;
  }
  const img = new Image();
  img.onload = function() { openCardCropModal(img); };
  img.src = cardPhotoBase64;
}

function handleImage(event, type) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      if (type === 'card') {
        openCardCropModal(img);
      } else {
        const stored = resizeToDataUrl(img, 1100, 0.82);
        pickupPhotoBase64 = stored;
        setPickupPreview(stored);
        showToast('บันทึกรูปตอนรับปุ๋ยแล้ว');
      }
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
  event.target.value = '';
}

let ocrWorker = null;
let ocrDigitWorker = null;
function setOcrProgress(m) {
  const map = {
    'loading tesseract core': 'กำลังโหลด AI อ่านบัตรในเครื่อง...',
    'initializing tesseract': 'เตรียมระบบ AI...',
    'loading language traineddata': 'กำลังโหลดโมเดลภาษาลงเครื่อง (ครั้งแรกเท่านั้น)...',
    'initializing api': 'เตรียมระบบ AI...',
    'recognizing text': 'AI กำลังอ่านข้อมูลจากบัตร (ทำงานในเครื่อง 100%)...'
  };
  const pct = Math.round((m.progress || 0) * 100);
  document.getElementById('ocrStatus').innerText = (map[m.status] || m.status) + ' ' + pct + '%';
  document.getElementById('ocrBar').style.width = pct + '%';
}

async function getOcrWorker() {
  if (ocrWorker) return ocrWorker;
  const w = await Tesseract.createWorker('tha', 1, { logger: setOcrProgress });
  await w.setParameters({ preserve_interword_spaces: '1' });
  ocrWorker = w;
  return w;
}

async function getOcrDigitWorker() {
  if (ocrDigitWorker) return ocrDigitWorker;
  const w = await Tesseract.createWorker('eng', 1, { logger: setOcrProgress });
  await w.setParameters({ tessedit_char_whitelist: '0123456789 ' });
  ocrDigitWorker = w;
  return w;
}

function setOcrField(id, val) {
  const el = document.getElementById(id);
  el.value = val;
  el.classList.add('ocr-filled');
}

function updateOcrModeBadge() {
  const el = document.getElementById('ocrPrivacyBadgeText');
  if (!el) return;
  if (getGeminiApiKey()) {
    el.innerHTML = '<b>โหมด Google Gemini AI:</b> ส่งรูปตรง HTTPS ไปยัง Google API โดยไม่ผ่านตัวกลาง (คีย์เก็บเฉพาะในเครื่องนี้เท่านั้น)';
  } else {
    el.innerHTML = '<b>ปลอดภัย 100%:</b> AI สแกนบัตรทำงานในเครื่องนี้เท่านั้น ไม่ส่งรูปบัตรออกไปยังเซิร์ฟเวอร์ภายนอก';
  }
}

async function callGeminiGenerate(model, apiKey, bodyObj) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyObj)
  });
  const data = await res.json();
  if (!res.ok) {
    const errMsg = (data && data.error && data.error.message) ? data.error.message : ('HTTP ' + res.status);
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function scanCardWithGemini(base64DataUrl, apiKey) {
  const cleanBase64 = String(base64DataUrl || '').replace(/^data:[^;]+;base64,/, '');
  if (!cleanBase64) throw new Error('ไม่มีข้อมูลรูปภาพ');

  const prompt =
    'คุณคือผู้เชี่ยวชาญอ่านบัตรประจำตัวประชาชนไทยอย่างแม่นยำ 100%\n' +
    'จงอ่านข้อมูลจากภาพบัตรประชาชนไทยนี้ตามตำแหน่งมาตรฐาน:\n' +
    '1. citizenId: เลขประจำตัวประชาชน 13 หลักด้านบนขวา (ตัวเลขล้วน 13 หลัก ไม่มีขีด ไม่มีเว้นวรรค)\n' +
    '2. name: ชื่อตัวและชื่อสกุลภาษาไทย (เช่น นายสมชาย มั่นคง หรือ นางสาวสุพรรณี ใจดี) ให้ตรวจสอบตัวสะกดและวรรณยุกต์ภาษาไทยให้ถูกต้องแม่นยำ โดยเทียบเสียงกับชื่อภาษาอังกฤษ (Name / Last name) ที่พิมพ์อยู่ด้านล่างประกอบด้วย\n' +
    '3. address: ที่อยู่ภาษาไทยเต็มทุกบรรทัดด้านซ้ายล่าง (บ้านเลขที่ หมู่ที่ ซอย/ถนน ต./แขวง อ./เขต จ./จังหวัด) ไม่ต้องใส่คำว่า "ที่อยู่" และห้ามเอาวันออกบัตร/วันหมดอายุด้านขวามาปน\n' +
    'ตอบกลับเป็น JSON เท่านั้น: {"citizenId":"","name":"","address":""}\n' +
    'หากช่องใดไม่ชัดเจนจนอ่านไม่ได้ให้ใส่ "" ห้ามเดามั่ว';

  const bodyObj = {
    contents: [{
      parts: [
        { text: prompt },
        { inline_data: { mime_type: 'image/jpeg', data: cleanBase64 } }
      ]
    }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json'
    }
  };

  let usedModel = getGeminiModel();
  let data;
  try {
    data = await callGeminiGenerate(usedModel, apiKey, bodyObj);
  } catch (e) {
    if ((e.status === 404 || /not found|not supported/i.test(e.message || '')) && usedModel !== FALLBACK_GEMINI_MODEL) {
      usedModel = FALLBACK_GEMINI_MODEL;
      data = await callGeminiGenerate(usedModel, apiKey, bodyObj);
    } else {
      throw e;
    }
  }

  const text = data && data.candidates && data.candidates[0] && data.candidates[0].content &&
    data.candidates[0].content.parts && data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
  if (!text) throw new Error('ไม่ได้รับผลลัพธ์จาก Google AI');

  const jsonMatch = text.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : text);
  const rawCid = parsed.citizenId || parsed.citizen_id || parsed.idNumber || parsed.id || '';
  const rawName = parsed.name || parsed.fullName || parsed.full_name || parsed.thaiName || parsed.thai_name || '';
  const rawAddr = parsed.address || parsed.addr || parsed.thaiAddress || parsed.thai_address || '';
  const cidDigits = String(rawCid).replace(/\D/g, '').slice(0, 13);
  const cleanName = sanitizeThaiName(rawName);
  const cleanAddr = sanitizeThaiAddress(rawAddr, cleanName);
  return {
    citizenId: cidDigits || null,
    citizenIdValid: isValidCid(cidDigits),
    name: cleanName,
    address: cleanAddr,
    model: usedModel
  };
}

async function runCardOcr() {
  if (!cardPhotoBase64 && !cardOcrCanvas && !cardOcrTextCanvas) { showToast('กรุณาถ่ายรูปบัตรก่อน', 'warning'); return; }
  const btn = document.getElementById('ocrBtn');
  const wrap = document.getElementById('ocrProgressWrap');
  const msg = document.getElementById('ocrResultMsg');
  btn.disabled = true;
  wrap.classList.remove('hidden');
  msg.innerHTML = '';
  document.getElementById('ocrBar').style.width = '10%';

  let bestCid = null, bestCidValid = false, bestName = '', bestAddr = '', engineLabel = 'AI ในเครื่อง';

  try {
    const geminiKey = getGeminiApiKey();
    let usedGemini = false;
    if (geminiKey && (cardHighResBase64 || cardPhotoBase64) && navigator.onLine) {
      try {
        document.getElementById('ocrStatus').innerText = 'กำลังสแกนบัตรด้วย Google Gemini AI...';
        document.getElementById('ocrBar').style.width = '55%';
        const gRes = await scanCardWithGemini(cardHighResBase64 || cardPhotoBase64, geminiKey);
        bestCid = gRes.citizenId;
        bestCidValid = gRes.citizenIdValid;
        bestName = gRes.name;
        bestAddr = gRes.address;
        engineLabel = 'Google AI (' + (gRes.model || getGeminiModel()) + ')';
        usedGemini = true;
        document.getElementById('ocrBar').style.width = '100%';
      } catch (ge) {
        console.warn('Gemini scan failed, falling back to local OCR:', ge);
        msg.innerHTML = '<span class="text-amber-600">Google AI ไม่พร้อมใช้งาน (' + esc(ge.message || ge) + ') กำลังสลับมาใช้ AI ในเครื่อง...</span>';
      }
    }

    if (!usedGemini) {
      if (typeof Tesseract === 'undefined') {
        throw new Error('โหลดโมเดล AI ในเครื่องไม่สำเร็จ (ต้องต่อเน็ตครั้งแรก)');
      }

      if (cardSourceImg) {
        document.getElementById('ocrStatus').innerText = '1/3 กำลังอ่านเลขบัตร 13 หลัก...';
        const digitWorker = await getOcrDigitWorker();
        const cidZone = cropOcrZone(cardSourceImg, 0.36, 0.09, 0.60, 0.17, 'digits');
        const cidRes = await digitWorker.recognize(cidZone);
        const idParsed = findCitizenId(cidRes.data.text || '');
        if (idParsed) { bestCid = idParsed.id; bestCidValid = idParsed.valid; }

        document.getElementById('ocrStatus').innerText = '2/3 กำลังอ่านชื่อ-นามสกุลภาษาไทย...';
        const thaiWorker = await getOcrWorker();
        const nameZone = cropOcrZone(cardSourceImg, 0.18, 0.21, 0.78, 0.17, 'thai');
        const nameRes = await thaiWorker.recognize(nameZone);
        bestName = parseThaiNameZone(nameRes.data.text || '');

        document.getElementById('ocrStatus').innerText = '3/3 กำลังอ่านที่อยู่ภาษาไทย...';
        const addrZone = cropOcrZone(cardSourceImg, 0.06, 0.61, 0.67, 0.24, 'thai');
        const addrRes = await thaiWorker.recognize(addrZone);
        bestAddr = parseThaiAddressZone(addrRes.data.text || '');
      }

      if (!bestCidValid || !bestName || !bestAddr) {
        document.getElementById('ocrStatus').innerText = 'กำลังตรวจทานเพิ่มเติม...';
        const thaiWorker = await getOcrWorker();
        const fullRes = await thaiWorker.recognize(cardOcrTextCanvas || cardOcrCanvas);
        const pf = parseIdCardText(fullRes.data.text || '');
        if (!bestCidValid && pf.citizenId) { bestCid = pf.citizenId; bestCidValid = pf.citizenIdValid; }
        if (!bestName && pf.name) bestName = pf.name;
        if (!bestAddr && pf.address) bestAddr = pf.address;
      }
      engineLabel = 'AI ในเครื่อง (แยกโซนบัตร)';
    }

    const found = [];
    let matchedExisting = false;
    if (bestCid) {
      const el = document.getElementById('citizenId');
      el.value = formatCid(bestCid);
      el.classList.add('ocr-filled');
      matchedExisting = contracts.some(function(c) { return c.customer && c.customer.citizenId === bestCid; });
      await onCitizenIdInput(el);
      found.push('เลขบัตร ' + (bestCidValid ? '✓' : '⚠'));
    }
    const nameEl = document.getElementById('customerName');
    const addrEl = document.getElementById('customerAddress');
    // กรอกชื่อและที่อยู่ลงช่องตรงตามฟิลด์ (ถ้าเป็นลูกค้าเดิมและใช้ OCR ในเครื่อง จะไม่ทับข้อมูลเดิมที่ยืนยันแล้ว)
    if (bestName && (usedGemini || !matchedExisting || !nameEl.value.trim())) {
      setOcrField('customerName', bestName);
      found.push('ชื่อ: ' + bestName);
    }
    if (bestAddr && (usedGemini || !matchedExisting || !addrEl.value.trim())) {
      setOcrField('customerAddress', bestAddr);
      found.push('ที่อยู่ ✓');
    }
    scheduleSaveFormDraft();

    if (found.length === 0) {
      msg.innerHTML = '<span class="text-red-600">อ่านข้อมูลไม่ชัดเจน แนะนำถ่ายบัตรให้ตรงและสว่าง หรือกรอกด้วยตนเอง</span>';
    } else {
      msg.innerHTML = '<span class="text-emerald-700 font-bold">' + esc(engineLabel) + ' กรอกลงช่องแล้ว: ' + esc(found.join(' • ')) + '</span> <span class="text-amber-600">— ตรวจทานช่องสีเหลืองก่อนบันทึก</span>';
    }
  } catch (e) {
    console.error(e);
    msg.innerHTML = '<span class="text-red-600">สแกนบัตรผิดพลาด: ' + esc(e.message || e) + '</span>';
  } finally {
    btn.disabled = false;
    wrap.classList.add('hidden');
  }
}

async function onCitizenIdInput(el) {
  const clean = el.value.replace(/\D/g, '').slice(0, 13);
  el.value = formatCid(clean);
  const hint = document.getElementById('cidHint');
  const badge = document.getElementById('existingCustomerTag');
  if (clean.length < 13) {
    hint.innerHTML = clean.length ? '<span class="text-slate-400">กรอกแล้ว ' + clean.length + '/13 หลัก</span>' : '';
    badge.classList.add('hidden');
    return;
  }
  hint.innerHTML = isValidCid(clean)
    ? '<span class="text-emerald-600 font-semibold">✓ เลขบัตรถูกต้อง</span>'
    : '<span class="text-red-600 font-semibold">✗ เลขบัตรไม่ผ่านการตรวจสอบ กรุณาเช็คตัวเลขอีกครั้ง</span>';

  if (editingContractId) return;
  const mine = contracts.filter(function(c) { return c.customer && c.customer.citizenId === clean; });
  if (mine.length === 0) { badge.classList.add('hidden'); return; }
  badge.classList.remove('hidden');
  const found = mine[0];
  const nameEl = document.getElementById('customerName');
  const phoneEl = document.getElementById('customerPhone');
  const addrEl = document.getElementById('customerAddress');
  if (!nameEl.value) nameEl.value = found.customer.name || '';
  if (!phoneEl.value) phoneEl.value = found.customer.phone || '';
  if (!addrEl.value) addrEl.value = found.customer.address || '';
  if (!cardPhotoBase64) {
    const withPhoto = mine.find(function(c) { return c.cardPhoto || c.hasPhotos; });
    if (withPhoto) {
      await ensurePhotos(withPhoto);
      if (withPhoto.cardPhoto && !cardPhotoBase64) {
        cardPhotoBase64 = withPhoto.cardPhoto;
        setCardPreview(withPhoto.cardPhoto);
      }
    }
  }
  showToast('พบข้อมูลลูกค้าเดิม');
}

// ---------- Fertilizer Price Catalog (เงินสด / เงินเซ็นต์) & Rows ----------

function getPriceList() {
  return Array.isArray(shopSettings.priceList) ? shopSettings.priceList : [];
}

function setSaleType(type, updateExistingRows) {
  currentSaleType = type === 'cash' ? 'cash' : 'credit';
  const creditBtn = document.getElementById('saleTypeCreditBtn');
  const cashBtn = document.getElementById('saleTypeCashBtn');
  if (creditBtn && cashBtn) {
    if (currentSaleType === 'credit') {
      creditBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 text-white shadow-sm transition';
      cashBtn.className = 'flex-1 py-1.5 text-xs font-semibold rounded-lg text-slate-600 hover:bg-white transition';
    } else {
      cashBtn.className = 'flex-1 py-1.5 text-xs font-bold rounded-lg bg-blue-600 text-white shadow-sm transition';
      creditBtn.className = 'flex-1 py-1.5 text-xs font-semibold rounded-lg text-slate-600 hover:bg-white transition';
    }
  }
  refreshFormDatalists();
  if (updateExistingRows !== false) {
    document.querySelectorAll('.fertilizer-item-row').forEach(function(row) {
      onProductSelectChange(row.id, true);
    });
  }
  scheduleSaveFormDraft();
}

function formatItemLabel(it) {
  return (it.formula || '') + (it.brand ? ' (' + it.brand + ')' : '');
}

/**
 * สร้างรายการตัวเลือกปุ๋ยในดรอปดาวน์แบบกระชับ อ่านง่าย (แสดงเฉพาะสูตร ยี่ห้อ และราคาตามประเภทที่เลือก)
 */
function buildProductSelectOptionsHtml(selectedId) {
  let html = '<option value="">-- เลือกสูตร / ยี่ห้อปุ๋ย --</option>';
  getPriceList().forEach(function(p) {
    const activePrice = currentSaleType === 'cash' ? p.cashPrice : p.creditPrice;
    const priceSuffix = (parseFloat(activePrice) || 0) > 0 ? ' — ฿' + money(activePrice) : '';
    const label = formatItemLabel(p) + priceSuffix;
    const sel = (selectedId && selectedId === p.id) ? ' selected' : '';
    html += '<option value="' + esc(p.id) + '"' + sel + '>' + esc(label) + '</option>';
  });
  html += '<option value="__CUSTOM__"' + (selectedId === '__CUSTOM__' ? ' selected' : '') + '>+ พิมพ์สูตร / ยี่ห้อเอง...</option>';
  return html;
}

function buildBrandOptionsHtml() {
  const seen = new Set(COMMON_BRANDS);
  getPriceList().forEach(function(p) { if (p.brand) seen.add(p.brand); });
  let html = '';
  seen.forEach(function(b) { html += '<option value="' + esc(b) + '"></option>'; });
  return html;
}

function findPriceMatchForItem(formula, brand) {
  const fLow = (formula || '').trim().toLowerCase();
  const bLow = (brand || '').trim().toLowerCase();
  if (!fLow) return null;
  const list = getPriceList();
  let match = list.find(function(p) {
    return (p.formula || '').trim().toLowerCase() === fLow && (p.brand || '').trim().toLowerCase() === bLow;
  });
  if (!match && !bLow) {
    match = list.find(function(p) { return (p.formula || '').trim().toLowerCase() === fLow; });
  }
  return match || null;
}

function getRowFormulaAndBrand(row) {
  const sel = row.querySelector('.product-select');
  const val = sel ? sel.value : '';
  if (val && val !== '__CUSTOM__') {
    const item = getPriceList().find(function(p) { return p.id === val; });
    if (item) return { formula: item.formula || '', brand: item.brand || '' };
  }
  return {
    formula: row.querySelector('.formula-input') ? row.querySelector('.formula-input').value.trim() : '',
    brand: row.querySelector('.brand-input') ? row.querySelector('.brand-input').value.trim() : ''
  };
}

function addFertilizerRow(prefill) {
  const container = document.getElementById('fertilizerItemsList');
  const rowId = 'row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);

  let initSel = '';
  let showCustom = false;
  if (prefill && prefill.formula) {
    const matched = findPriceMatchForItem(prefill.formula, prefill.brand);
    if (matched) initSel = matched.id;
    else { initSel = '__CUSTOM__'; showCustom = true; }
  }

  const optionsHtml = buildProductSelectOptionsHtml(initSel);
  const brandOptionsHtml = buildBrandOptionsHtml();
  const formulaVal = prefill && prefill.formula ? esc(prefill.formula) : '';
  const brandVal = prefill && prefill.brand ? esc(prefill.brand) : '';
  const bagsVal = prefill && prefill.bags ? prefill.bags : '';
  const priceVal = prefill && prefill.price ? prefill.price : '';

  const rowHtml =
    '<div id="' + rowId + '" class="fertilizer-item-row bg-slate-50 border border-slate-200 rounded-xl p-3 relative space-y-2">' +
      '<div class="flex items-center justify-between gap-2">' +
        '<div class="flex items-center gap-1.5 flex-wrap">' +
          '<span class="text-xs font-bold text-slate-700">เลือกปุ๋ย</span>' +
          '<span class="price-hint hidden text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"></span>' +
        '</div>' +
        '<button type="button" onclick="removeFertilizerRow(\'' + rowId + '\')" class="text-red-500 hover:text-red-700 text-xs shrink-0">' +
          '<i class="fa-solid fa-trash-can"></i> ลบ' +
        '</button>' +
      '</div>' +
      '<div>' +
        '<select onchange="onProductSelectChange(\'' + rowId + '\', true)"' +
          ' class="product-select w-full px-2.5 py-2 text-xs font-semibold border rounded-lg bg-white border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500">' +
          optionsHtml +
        '</select>' +
      '</div>' +
      '<div class="custom-formula-wrap grid grid-cols-2 gap-2 ' + (showCustom ? '' : 'hidden') + '">' +
        '<input type="text" value="' + formulaVal + '" placeholder="พิมพ์สูตรปุ๋ย เช่น 15-15-15"' +
          ' class="formula-input w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white border-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500">' +
        '<div>' +
          '<input type="text" list="brandList_' + rowId + '" value="' + brandVal + '" placeholder="พิมพ์ยี่ห้อ เช่น ตรากระต่าย"' +
            ' class="brand-input w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white border-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500">' +
          '<datalist id="brandList_' + rowId + '" class="brand-dl">' + brandOptionsHtml + '</datalist>' +
        '</div>' +
      '</div>' +
      '<div class="grid grid-cols-2 gap-2">' +
        '<div>' +
          '<label class="block text-[10px] font-semibold text-slate-500 mb-0.5">จำนวน (กระสอบ)</label>' +
          '<input type="number" inputmode="decimal" min="0.1" step="any" value="' + bagsVal + '" placeholder="เช่น 10" oninput="calculateTotals()"' +
            ' class="bags-input w-full px-2.5 py-2 text-sm border rounded-lg bg-white border-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500 text-center font-bold">' +
        '</div>' +
        '<div>' +
          '<label class="block text-[10px] font-semibold text-slate-500 mb-0.5">ราคา / กระสอบ (บาท)</label>' +
          '<input type="number" inputmode="decimal" min="0" step="any" value="' + priceVal + '" placeholder="เช่น 950" oninput="calculateTotals()"' +
            ' class="price-input w-full px-2.5 py-2 text-sm border rounded-lg bg-white border-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500 text-right font-bold">' +
        '</div>' +
      '</div>' +
      '<div class="text-right text-xs text-slate-600 font-bold">' +
        'รวมรายการนี้: <span class="row-total text-emerald-700">฿ 0</span>' +
      '</div>' +
    '</div>';
  container.insertAdjacentHTML('beforeend', rowHtml);
  if (initSel && initSel !== '__CUSTOM__') onProductSelectChange(rowId, false, true);
  calculateTotals();
}

function onProductSelectChange(rowId, forceUpdatePrice, keepExistingPrice) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const sel = row.querySelector('.product-select');
  const customWrap = row.querySelector('.custom-formula-wrap');
  const hint = row.querySelector('.price-hint');
  const priceEl = row.querySelector('.price-input');
  const val = sel ? sel.value : '';

  if (val === '__CUSTOM__') {
    if (customWrap) customWrap.classList.remove('hidden');
    if (hint) hint.classList.add('hidden');
    return;
  }
  if (customWrap) customWrap.classList.add('hidden');

  const match = getPriceList().find(function(p) { return p.id === val; });
  if (match) {
    const targetPrice = currentSaleType === 'cash' ? (parseFloat(match.cashPrice) || 0) : (parseFloat(match.creditPrice) || 0);
    if (!keepExistingPrice && (forceUpdatePrice || !priceEl.value || parseFloat(priceEl.value) === 0) && targetPrice > 0) {
      priceEl.value = targetPrice;
    }
    if (hint) {
      hint.innerText = (currentSaleType === 'cash' ? 'เงินสด ฿' : 'เงินเซ็นต์ ฿') + money(targetPrice) + ' / กส.';
      hint.classList.remove('hidden');
    }
    calculateTotals();
  } else if (hint) {
    hint.classList.add('hidden');
  }
}

function openPriceCatalogTab() {
  switchTab('prices');
}

function refreshFormDatalists() {
  const bHtml = buildBrandOptionsHtml();
  document.querySelectorAll('.fertilizer-item-row select.product-select').forEach(function(sel) {
    const prev = sel.value;
    sel.innerHTML = buildProductSelectOptionsHtml(prev);
  });
  document.querySelectorAll('.fertilizer-item-row datalist.brand-dl').forEach(function(dl) { dl.innerHTML = bHtml; });
  const priceBrandDl = document.getElementById('priceBrandOptions');
  if (priceBrandDl) priceBrandDl.innerHTML = bHtml;
}

function renderPriceTable() {
  const tbody = document.getElementById('priceTableBody');
  const countEl = document.getElementById('priceTableCount');
  if (!tbody) return;
  refreshFormDatalists();
  const q = (document.getElementById('priceSearchInput') ? document.getElementById('priceSearchInput').value : '').toLowerCase().trim();
  const list = getPriceList().filter(function(p) {
    return !q ||
      (p.formula || '').toLowerCase().indexOf(q) !== -1 ||
      (p.brand || '').toLowerCase().indexOf(q) !== -1;
  });
  if (countEl) countEl.innerText = list.length + ' รายการ';
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-slate-400 text-xs">ไม่พบรายการราคาปุ๋ย</td></tr>';
    return;
  }
  let html = '';
  list.forEach(function(p) {
    const cash = parseFloat(p.cashPrice) || 0;
    const credit = parseFloat(p.creditPrice) || 0;
    const diff = Math.round((credit - cash) * 100) / 100;
    const diffTxt = diff > 0 ? '+฿' + money(diff) : (diff < 0 ? '-฿' + money(Math.abs(diff)) : '฿0');
    html +=
      '<tr class="border-b border-slate-100 hover:bg-slate-50">' +
        '<td class="py-2.5 px-2.5">' +
          '<div class="font-bold text-slate-800 text-xs">' + esc(p.formula) + '</div>' +
          (p.brand ? '<div class="text-[10px] text-slate-500">' + esc(p.brand) + '</div>' : '') +
        '</td>' +
        '<td class="py-2.5 px-2 text-right font-bold text-blue-700 text-xs whitespace-nowrap">฿' + money(cash) + '</td>' +
        '<td class="py-2.5 px-2 text-right font-bold text-emerald-700 text-xs whitespace-nowrap">฿' + money(credit) + '</td>' +
        '<td class="hidden sm:table-cell py-2.5 px-2 text-right text-[11px] font-semibold text-amber-700 whitespace-nowrap">' + diffTxt + '</td>' +
        '<td class="py-2.5 px-2 text-center whitespace-nowrap">' +
          '<button type="button" onclick="editPriceCatalogItem(\'' + esc(p.id) + '\')" class="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-[11px] mr-1" title="แก้ไข"><i class="fa-solid fa-pen"></i></button>' +
          '<button type="button" onclick="deletePriceCatalogItem(\'' + esc(p.id) + '\')" class="w-7 h-7 rounded-lg bg-red-50 text-red-600 border border-red-200 text-[11px]" title="ลบ"><i class="fa-solid fa-trash-can"></i></button>' +
        '</td>' +
      '</tr>';
  });
  tbody.innerHTML = html;
}

function savePriceCatalogItem() {
  const formula = document.getElementById('priceFormulaInput').value.trim();
  const brand = document.getElementById('priceBrandInput').value.trim();
  const cashPrice = Math.max(0, parseFloat(document.getElementById('priceCashInput').value) || 0);
  const creditPrice = Math.max(0, parseFloat(document.getElementById('priceCreditInput').value) || 0);
  if (!formula) { showToast('กรุณากรอกสูตรปุ๋ย', 'error'); return; }
  if (cashPrice <= 0 && creditPrice <= 0) { showToast('กรุณากรอกราคาเงินสดหรือราคาเงินเซ็นต์', 'error'); return; }

  const list = getPriceList().slice();
  if (editingPriceItemId) {
    const item = list.find(function(x) { return x.id === editingPriceItemId; });
    if (item) {
      item.formula = formula;
      item.brand = brand;
      item.cashPrice = cashPrice;
      item.creditPrice = creditPrice;
    }
    editingPriceItemId = null;
    document.getElementById('priceCatalogSubmitBtn').innerText = 'เพิ่มสูตรลงตารางราคา';
    document.getElementById('priceCancelEditBtn').classList.add('hidden');
  } else {
    list.push({
      id: 'f_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      formula: formula,
      brand: brand,
      cashPrice: cashPrice,
      creditPrice: creditPrice
    });
  }
  shopSettings.priceList = list;
  persistSettings(true);
  if (isDriveConfigured()) autoBackupToDrive();
  document.getElementById('priceFormulaInput').value = '';
  document.getElementById('priceBrandInput').value = '';
  document.getElementById('priceCashInput').value = '';
  document.getElementById('priceCreditInput').value = '';
  renderPriceTable();
  refreshFormDatalists();
  showToast('บันทึกราคาปุ๋ยและซิงค์แล้ว');
}

function editPriceCatalogItem(id) {
  const item = getPriceList().find(function(x) { return x.id === id; });
  if (!item) return;
  editingPriceItemId = id;
  document.getElementById('priceFormulaInput').value = item.formula || '';
  document.getElementById('priceBrandInput').value = item.brand || '';
  document.getElementById('priceCashInput').value = item.cashPrice || '';
  document.getElementById('priceCreditInput').value = item.creditPrice || '';
  document.getElementById('priceCatalogSubmitBtn').innerText = 'บันทึกการแก้ไขราคา';
  document.getElementById('priceCancelEditBtn').classList.remove('hidden');
  document.getElementById('priceFormulaInput').focus();
  window.scrollTo(0, 0);
}

function cancelEditPriceItem() {
  editingPriceItemId = null;
  document.getElementById('priceFormulaInput').value = '';
  document.getElementById('priceBrandInput').value = '';
  document.getElementById('priceCashInput').value = '';
  document.getElementById('priceCreditInput').value = '';
  document.getElementById('priceCatalogSubmitBtn').innerText = 'เพิ่มสูตรลงตารางราคา';
  document.getElementById('priceCancelEditBtn').classList.add('hidden');
}

function deletePriceCatalogItem(id) {
  const item = getPriceList().find(function(x) { return x.id === id; });
  if (!item || !confirm('ลบราคาสูตร "' + item.formula + '"?')) return;
  shopSettings.priceList = getPriceList().filter(function(x) { return x.id !== id; });
  persistSettings(true);
  if (isDriveConfigured()) autoBackupToDrive();
  renderPriceTable();
  refreshFormDatalists();
  showToast('ลบรายการราคาปุ๋ยแล้ว');
}

function removeFertilizerRow(rowId) {
  if (document.querySelectorAll('.fertilizer-item-row').length <= 1) {
    showToast('ต้องมีรายการปุ๋ยอย่างน้อย 1 แถว', 'warning');
    return;
  }
  const el = document.getElementById(rowId);
  if (el) el.remove();
  calculateTotals();
  scheduleSaveFormDraft();
}

function onLateFeeTypeChange() {
  const type = document.getElementById('lateFeeTypeInput').value;
  const wrap = document.getElementById('lateFeeValueWrap');
  const unit = document.getElementById('lateFeeUnitLabel');
  if (type === 'none') {
    wrap.classList.add('hidden');
  } else {
    wrap.classList.remove('hidden');
    unit.innerText = type === 'baht_day' ? 'บาท / วัน' : '% / เดือน';
  }
}

function calculateTotals() {
  let totalBags = 0, subtotalAmount = 0;
  document.querySelectorAll('.fertilizer-item-row').forEach(function(row) {
    const bags = Math.max(0, parseFloat(row.querySelector('.bags-input').value) || 0);
    const price = Math.max(0, parseFloat(row.querySelector('.price-input').value) || 0);
    const subtotal = Math.round(bags * price * 100) / 100;
    row.querySelector('.row-total').innerText = '฿ ' + money(subtotal);
    totalBags += bags;
    subtotalAmount += subtotal;
  });

  const discount = Math.max(0, parseFloat(document.getElementById('contractDiscount').value) || 0);
  const grandTotal = Math.max(0, Math.round((subtotalAmount - discount) * 100) / 100);

  document.getElementById('totalBagsDisplay').innerText = money(totalBags) + ' กระสอบ';
  document.getElementById('subtotalDisplay').innerText = '฿ ' + money(subtotalAmount);
  document.getElementById('discountSummaryDisplay').innerText = '฿ ' + money(discount);
  document.getElementById('grandTotalDisplay').innerText = '฿ ' + money(grandTotal);

  return {
    totalBags: Math.round(totalBags * 100) / 100,
    subtotalAmount: Math.round(subtotalAmount * 100) / 100,
    discount: Math.round(discount * 100) / 100,
    interestRate: 0,
    interestMonths: 0,
    interestAmount: 0,
    grandTotal: grandTotal
  };
}

function updateDueSeasonUI() {
  const season = document.getElementById('dueSeasonSelect').value;
  const dueEl = document.getElementById('dueDate');
  const noteEl = document.getElementById('dueSeasonAutoBadge');
  if (season) {
    dueEl.value = '';
    dueEl.disabled = true;
    dueEl.classList.add('opacity-50');
    if (noteEl) {
      noteEl.innerText = 'กำหนดชำระอัตโนมัติ: ช่วง' + season + ' (ไม่ต้องลงวันที่)';
      noteEl.classList.remove('hidden');
    }
  } else {
    dueEl.disabled = false;
    dueEl.classList.remove('opacity-50');
    if (noteEl) noteEl.classList.add('hidden');
  }
}

function selectSeason(val) {
  updateDueSeasonUI();
  scheduleSaveFormDraft();
}

function nextContractNo(now) {
  const z = function(n) { return String(n).padStart(2, '0'); };
  const prefix = 'AGR-' + String(now.getFullYear()).slice(-2) + z(now.getMonth() + 1) + z(now.getDate()) + '-';
  let n = allContracts.filter(function(c) { return (c.contractNo || '').indexOf(prefix) === 0; }).length + 1;
  let no = prefix + String(n).padStart(3, '0');
  while (allContracts.some(function(c) { return c.contractNo === no; })) {
    n++;
    no = prefix + String(n).padStart(3, '0');
  }
  return no;
}

// ---------- Save / Edit Contract (Auto-Backup Every Time) ----------

async function saveContract(mode) {
  const citizenId = document.getElementById('citizenId').value.replace(/\D/g, '');
  const customerName = document.getElementById('customerName').value.trim();
  const customerPhone = document.getElementById('customerPhone').value.trim();
  const customerAddress = document.getElementById('customerAddress').value.trim();
  const dueDate = document.getElementById('dueDate').value;
  const dueSeason = document.getElementById('dueSeasonSelect').value || '';
  const notes = document.getElementById('contractNotes').value.trim();
  const lateFeeType = document.getElementById('lateFeeTypeInput').value || 'none';
  const lateFeeValue = Math.max(0, parseFloat(document.getElementById('lateFeeValueInput').value) || 0);

  if (citizenId.length < 13) {
    showToast('กรุณากรอกเลขบัตรประชาชนให้ครบ 13 หลัก', 'error');
    document.getElementById('citizenId').focus();
    return;
  }
  if (!isValidCid(citizenId) && !confirm('เลขบัตรประชาชนไม่ผ่านการตรวจสอบ ต้องการบันทึกต่อหรือไม่?')) {
    document.getElementById('citizenId').focus();
    return;
  }
  if (!customerName) {
    showToast('กรุณากรอกชื่อ-นามสกุลลูกค้า', 'error');
    document.getElementById('customerName').focus();
    return;
  }
  if (!dueSeason && !dueDate) {
    showToast('กรุณาเลือกช่วงเก็บเกี่ยว หรือระบุวันครบกำหนดชำระ', 'error');
    document.getElementById('dueSeasonSelect').focus();
    return;
  }

  const items = [];
  let missingPrice = false;
  document.querySelectorAll('.fertilizer-item-row').forEach(function(row) {
    const vals = getRowFormulaAndBrand(row);
    const formula = vals.formula;
    const brand = vals.brand;
    const bags = parseFloat(row.querySelector('.bags-input').value) || 0;
    const price = parseFloat(row.querySelector('.price-input').value) || 0;
    if (formula && bags > 0) {
      if (price <= 0) missingPrice = true;
      items.push({
        formula: formula,
        brand: brand,
        bags: bags,
        price: price,
        subtotal: Math.round(bags * price * 100) / 100
      });
    }
  });
  if (items.length === 0) {
    showToast('กรุณากรอกรายการปุ๋ยและจำนวนกระสอบ', 'error');
    return;
  }
  if (missingPrice) {
    showToast('กรุณากรอกราคาต่อกระสอบให้ครบทุกรายการ', 'error');
    return;
  }

  const totals = calculateTotals();
  const now = new Date();
  const nowIso = now.toISOString();
  const sigCopy = {
    buyer: formSignatures.buyer || null,
    seller: formSignatures.seller || null,
    witness: formSignatures.witness || null
  };
  const shopSnapshot = {
    name: shopSettings.name || '',
    sellerName: shopSettings.sellerName || '',
    address: shopSettings.address || '',
    phone: shopSettings.phone || ''
  };

  let targetContract;
  if (editingContractId) {
    targetContract = allContracts.find(function(x) { return x.id === editingContractId; });
    if (!targetContract) { editingContractId = null; return; }

    targetContract.updatedAt = nowIso;
    targetContract.saleType = currentSaleType;
    targetContract.customer = { citizenId: citizenId, name: customerName, phone: customerPhone, address: customerAddress };
    targetContract.items = items;
    targetContract.totalBags = totals.totalBags;
    targetContract.subtotalAmount = totals.subtotalAmount;
    targetContract.discount = totals.discount;
    targetContract.interestRate = totals.interestRate;
    targetContract.interestMonths = totals.interestMonths;
    targetContract.interestAmount = totals.interestAmount;
    targetContract.grandTotal = totals.grandTotal;
    targetContract.lateFeeType = lateFeeType;
    targetContract.lateFeeValue = lateFeeValue;
    targetContract.dueDate = dueSeason ? '' : dueDate;
    targetContract.dueSeason = dueSeason;
    targetContract.notes = notes;
    targetContract.cardPhoto = cardPhotoBase64;
    targetContract.pickupPhoto = pickupPhotoBase64;
    targetContract.signatures = sigCopy;
    targetContract.shop = shopSnapshot;
    targetContract.hasPhotos = !!(cardPhotoBase64 || pickupPhotoBase64 || hasAnySignature(targetContract));
    targetContract.photosSynced = false;
    targetContract.status = computeContractStatus(targetContract);
    if (targetContract.status === 'PAID' && !targetContract.paidAt) targetContract.paidAt = nowIso;
    if (targetContract.status !== 'PAID') targetContract.paidAt = null;

    await saveContractDB(targetContract);
    showToast('อัปเดตสัญญา ' + targetContract.contractNo + ' และสำรองข้อมูลอัตโนมัติแล้ว');
  } else {
    targetContract = {
      id: 'c_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      contractNo: nextContractNo(now),
      createdAt: nowIso,
      updatedAt: nowIso,
      status: 'PENDING',
      saleType: currentSaleType,
      paidAt: null,
      payments: [],
      customer: { citizenId: citizenId, name: customerName, phone: customerPhone, address: customerAddress },
      items: items,
      totalBags: totals.totalBags,
      subtotalAmount: totals.subtotalAmount,
      discount: totals.discount,
      interestRate: totals.interestRate,
      interestMonths: totals.interestMonths,
      interestAmount: totals.interestAmount,
      grandTotal: totals.grandTotal,
      lateFeeType: lateFeeType,
      lateFeeValue: lateFeeValue,
      dueDate: dueSeason ? '' : dueDate,
      dueSeason: dueSeason,
      notes: notes,
      cardPhoto: cardPhotoBase64,
      pickupPhoto: pickupPhotoBase64,
      signatures: sigCopy,
      hasPhotos: !!(cardPhotoBase64 || pickupPhotoBase64 || sigCopy.buyer || sigCopy.seller || sigCopy.witness),
      photosSynced: false,
      shop: shopSnapshot
    };
    await saveContractDB(targetContract);
    allContracts.unshift(targetContract);
    showToast('บันทึกสัญญา ' + targetContract.contractNo + ' และสำรองข้อมูลอัตโนมัติแล้ว');
  }

  clearFormDraft();
  refreshAllViews();
  pushAndUpdate(targetContract);

  // สำรองไฟล์ PDF + รูป + ไฟล์สำรองฐานข้อมูลขึ้น Google Drive อัตโนมัติทุกครั้ง
  if (isDriveConfigured()) {
    syncContractToDrive(targetContract, false).then(function() {
      autoBackupToDrive();
    });
  }

  if (mode === 'print') {
    printContractDocument(targetContract, true);
  } else if (mode === 'pdf') {
    await downloadContractPdf(targetContract);
    resetForm();
  } else {
    resetForm();
  }
}

async function editContractById(id) {
  const c = allContracts.find(function(x) { return x.id === id; });
  if (!c) return;
  await ensurePhotos(c);
  closeContractFilterModal();
  closeCustomerModal();
  switchTab('form');

  editingContractId = c.id;
  document.getElementById('editModeBanner').classList.remove('hidden');
  document.getElementById('editModeContractNo').innerText = c.contractNo;
  document.getElementById('saveMainBtnText').innerText = 'อัปเดตและพิมพ์สัญญา (A4)';

  document.getElementById('citizenId').value = formatCid(c.customer.citizenId || '');
  document.getElementById('customerName').value = c.customer.name || '';
  document.getElementById('customerPhone').value = c.customer.phone || '';
  document.getElementById('customerAddress').value = c.customer.address || '';
  document.getElementById('dueSeasonSelect').value = c.dueSeason || '';
  document.getElementById('dueDate').value = c.dueSeason ? '' : (c.dueDate || '');
  updateDueSeasonUI();
  document.getElementById('contractNotes').value = c.notes || '';
  document.getElementById('contractDiscount').value = c.discount || '';
  document.getElementById('lateFeeTypeInput').value = c.lateFeeType || 'none';
  document.getElementById('lateFeeValueInput').value = c.lateFeeValue || '';
  onLateFeeTypeChange();
  setSaleType(c.saleType || 'credit', false);

  cardPhotoBase64 = c.cardPhoto || null;
  pickupPhotoBase64 = c.pickupPhoto || null;
  if (cardPhotoBase64) setCardPreview(cardPhotoBase64);
  else {
    document.getElementById('cardImagePreview').classList.add('hidden');
    document.getElementById('cardPhotoPlaceholder').classList.remove('hidden');
    document.getElementById('cardBadge').classList.add('hidden');
  }
  if (pickupPhotoBase64) setPickupPreview(pickupPhotoBase64);
  else {
    document.getElementById('pickupImagePreview').classList.add('hidden');
    document.getElementById('pickupPhotoPlaceholder').classList.remove('hidden');
    document.getElementById('pickupBadge').classList.add('hidden');
  }

  formSignatures = {
    buyer: (c.signatures && c.signatures.buyer) || null,
    seller: (c.signatures && c.signatures.seller) || null,
    witness: (c.signatures && c.signatures.witness) || null
  };
  renderSignaturePreviews();

  document.getElementById('fertilizerItemsList').innerHTML = '';
  (c.items || []).forEach(function(it) { addFertilizerRow(it); });
  if (!c.items || c.items.length === 0) addFertilizerRow();
  calculateTotals();
  window.scrollTo(0, 0);
}

function cancelEditContract() {
  resetForm();
  showToast('ยกเลิกการแก้ไขแล้ว', 'warning');
}

function resetForm() {
  editingContractId = null;
  clearFormDraft();
  document.getElementById('editModeBanner').classList.add('hidden');
  document.getElementById('saveMainBtnText').innerText = 'บันทึกและพิมพ์สัญญา (A4)';

  ['citizenId', 'customerName', 'customerPhone', 'customerAddress', 'contractNotes'].forEach(function(id) {
    const el = document.getElementById(id);
    el.value = '';
    el.classList.remove('ocr-filled');
  });
  document.getElementById('cidHint').innerHTML = '';
  document.getElementById('existingCustomerTag').classList.add('hidden');

  cardPhotoBase64 = null;
  cardHighResBase64 = null;
  cardSourceImg = null;
  pickupPhotoBase64 = null;
  cardOcrCanvas = null;
  cardOcrTextCanvas = null;
  document.getElementById('ocrPanel').classList.add('hidden');
  document.getElementById('ocrResultMsg').innerHTML = '';
  document.getElementById('cardImagePreview').classList.add('hidden');
  document.getElementById('cardPhotoPlaceholder').classList.remove('hidden');
  document.getElementById('cardBadge').classList.add('hidden');
  document.getElementById('pickupImagePreview').classList.add('hidden');
  document.getElementById('pickupPhotoPlaceholder').classList.remove('hidden');
  document.getElementById('pickupBadge').classList.add('hidden');

  resetFormSignatures();
  applyDefaultFinancialsToForm();
  setSaleType('credit', false);
  document.getElementById('fertilizerItemsList').innerHTML = '';
  addFertilizerRow();
  setDefaultDueDate();
  calculateTotals();
}

// ---------- Printing (Contract & Receipt — Desktop + Mobile & Home Screen PWA) ----------

let preparedPdfFile = null;
let preparedPdfBlob = null;
let preparedJpgFile = null;
let preparedJpgBlob = null;
let preparedBaseName = 'document';
let printPreviewOnClose = null;

function isStandalonePwa() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
}

function safeAsciiName(name) {
  return String(name || 'document').replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 48) || 'document';
}

async function printContractDocument(contract, resetAfter) {
  if (!contract) return;
  await ensurePhotos(contract);
  const baseName = safeAsciiName(contract.contractNo || 'contract');
  const html = buildContractPrintHtml(contract);
  const onDone = function() { if (resetAfter) resetForm(); };
  openPrintPreviewModal(html, 'สัญญา ' + contract.contractNo, baseName, onDone);
}

function printReceiptDocument(contract, payment) {
  if (!contract || !payment) return;
  const baseName = safeAsciiName((payment.receiptNo || 'receipt') + '_' + (contract.contractNo || ''));
  const html = buildReceiptPrintHtml(contract, payment);
  openPrintPreviewModal(html, 'ใบเสร็จ ' + (payment.receiptNo || ''), baseName);
}

async function openPrintPreviewModal(html, title, baseName, onClose) {
  preparedPdfFile = null;
  preparedPdfBlob = null;
  preparedJpgFile = null;
  preparedJpgBlob = null;
  preparedBaseName = baseName || 'document';
  printPreviewOnClose = typeof onClose === 'function' ? onClose : null;

  const printContainer = document.getElementById('printArea');
  printContainer.innerHTML = html;
  printContainer.classList.remove('hidden');

  document.getElementById('printPreviewTitle').innerText = title || 'ตัวอย่างเอกสารพร้อมพิมพ์';
  document.getElementById('printPreviewBody').innerHTML = html;
  const statusEl = document.getElementById('printPreviewStatus');
  const sharePdfBtn = document.getElementById('previewSharePdfBtn');
  const shareJpgBtn = document.getElementById('previewShareJpgBtn');
  const dlBtn = document.getElementById('previewDownloadPdfBtn');
  const pwaTip = document.getElementById('pwaPrintTip');
  if (pwaTip) pwaTip.classList.toggle('hidden', !isStandalonePwa());

  statusEl.innerText = 'กำลังเตรียมไฟล์ PDF และรูปภาพ A4 สำหรับพิมพ์...';
  sharePdfBtn.disabled = true;
  shareJpgBtn.disabled = true;
  dlBtn.disabled = true;

  document.getElementById('printPreviewModal').classList.remove('hidden');

  try {
    const pdf = await renderHtmlToPdf(html);
    preparedPdfBlob = pdf.blob;
    preparedPdfFile = new File([pdf.blob], preparedBaseName + '.pdf', { type: 'application/pdf' });
    if (pdf.jpgBlob) {
      preparedJpgBlob = pdf.jpgBlob;
      preparedJpgFile = new File([pdf.jpgBlob], preparedBaseName + '.jpg', { type: 'image/jpeg' });
      shareJpgBtn.disabled = false;
    }
    if (pdf.jpgDataUrl) {
      document.getElementById('printPreviewBody').innerHTML =
        '<img src="' + pdf.jpgDataUrl + '" alt="เอกสาร A4" class="w-full h-auto rounded shadow-sm border border-slate-200">';
    }
    sharePdfBtn.disabled = false;
    dlBtn.disabled = false;
    statusEl.innerText = 'พร้อมพิมพ์แล้ว! กด "พิมพ์ / แชร์ PDF" หรือ "พิมพ์ / แชร์รูป A4" (กดค้างที่รูปเพื่อบันทึกได้)';
  } catch (e) {
    console.error('preparePdf', e);
    statusEl.innerText = 'สร้างไฟล์ไม่สำเร็จ ลองกด "สั่งพิมพ์ตรง" แทน (' + (e.message || e) + ')';
  }
}

function closePrintPreviewModal() {
  document.getElementById('printPreviewModal').classList.add('hidden');
  if (typeof printPreviewOnClose === 'function') {
    const cb = printPreviewOnClose;
    printPreviewOnClose = null;
    cb();
  }
}

async function shareOrOpenPreparedPdf() {
  if (!preparedPdfBlob) {
    showToast('กำลังเตรียมไฟล์ PDF กรุณารอสักครู่', 'warning');
    return;
  }
  if (preparedPdfFile && navigator.canShare && navigator.canShare({ files: [preparedPdfFile] })) {
    try {
      await navigator.share({ files: [preparedPdfFile], title: preparedBaseName + '.pdf' });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.warn('Web Share PDF fallback:', e);
    }
  }
  downloadFile(preparedBaseName + '.pdf', preparedPdfBlob, 'application/pdf');
  showToast('ดาวน์โหลด PDF แล้ว เปิดไฟล์จากเครื่องเพื่อสั่งพิมพ์ได้เลย');
}

async function shareOrSavePreparedJpg() {
  if (!preparedJpgBlob) {
    showToast('กำลังเตรียมรูปภาพ A4 กรุณารอสักครู่', 'warning');
    return;
  }
  if (preparedJpgFile && navigator.canShare && navigator.canShare({ files: [preparedJpgFile] })) {
    try {
      await navigator.share({ files: [preparedJpgFile], title: preparedBaseName + '.jpg' });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.warn('Web Share JPG fallback:', e);
    }
  }
  downloadFile(preparedBaseName + '.jpg', preparedJpgBlob, 'image/jpeg');
  showToast('บันทึกรูปสัญญา A4 แล้ว สามารถสั่งพิมพ์จากคลังภาพได้ทันที');
}

function downloadPreparedPdf() {
  if (!preparedPdfBlob) return;
  downloadFile(preparedBaseName + '.pdf', preparedPdfBlob, 'application/pdf');
  showToast('ดาวน์โหลดไฟล์ PDF เรียบร้อย');
}

function nativeBrowserPrint() {
  if (isStandalonePwa() && /iPhone|iPad|iPod/i.test(navigator.userAgent || '')) {
    showToast('โหมดหน้าจอหลักบน iPhone ไม่รองรับพิมพ์ตรง กรุณากด "พิมพ์ / แชร์ PDF" หรือ "พิมพ์ / แชร์รูป A4" แล้วเลือก พิมพ์', 'warning');
    return;
  }
  document.getElementById('printPreviewModal').classList.add('hidden');
  setTimeout(function() { window.print(); }, 200);
}

function printContractById(id) {
  const c = allContracts.find(function(x) { return x.id === id; });
  if (c) printContractDocument(c, false);
}

function downloadContractPdfById(id) {
  const c = allContracts.find(function(x) { return x.id === id; });
  if (c) downloadContractPdf(c);
}

function syncContractDriveById(id) {
  const c = allContracts.find(function(x) { return x.id === id; });
  if (c) syncContractToDrive(c, false);
}

// ---------- Partial Payments & Receipts Modal ----------

function openPaymentModal(contractId) {
  const c = allContracts.find(function(x) { return x.id === contractId; });
  if (!c) return;
  activePaymentContractId = contractId;
  document.getElementById('payDateInput').value = toLocalISO(new Date());
  document.getElementById('payMethodInput').value = 'cash';
  document.getElementById('payNoteInput').value = '';
  renderPaymentModalBody();
  document.getElementById('paymentModal').classList.remove('hidden');
}

function closePaymentModal() {
  document.getElementById('paymentModal').classList.add('hidden');
  activePaymentContractId = null;
}

function renderPaymentModalBody() {
  const c = allContracts.find(function(x) { return x.id === activePaymentContractId; });
  if (!c) return;
  const grand = getContractTotal(c);
  const lateFee = getLateFeeAmount(c);
  const paid = getPaidAmount(c);
  const rem = getRemainingAmount(c);

  document.getElementById('payModalTitle').innerText = c.customer.name;
  document.getElementById('payModalSub').innerText = c.contractNo + ' • กำหนดชำระ ' + formatDueText(c);
  document.getElementById('paySummaryTotal').innerText = '฿ ' + money(grand);
  document.getElementById('paySummaryPaid').innerText = '฿ ' + money(paid);
  document.getElementById('paySummaryRemain').innerText = '฿ ' + money(rem);

  const lateBox = document.getElementById('payLateFeeBanner');
  if (lateFee > 0) {
    lateBox.classList.remove('hidden');
    lateBox.innerText = 'เกินกำหนด ' + daysOverdue(c) + ' วัน • ค่าปรับล่าช้าสะสม ฿' + money(lateFee) + ' (' + lateFeeLabel(c.lateFeeType, c.lateFeeValue) + ')';
  } else {
    lateBox.classList.add('hidden');
  }

  const formWrap = document.getElementById('payAddFormWrap');
  if (rem <= 0) {
    formWrap.classList.add('hidden');
  } else {
    formWrap.classList.remove('hidden');
    document.getElementById('payAmountInput').value = rem;
  }

  const listEl = document.getElementById('payHistoryList');
  const payments = Array.isArray(c.payments) ? c.payments : [];
  if (payments.length === 0) {
    if (c.status === 'PAID') {
      listEl.innerHTML = '<p class="text-xs text-emerald-700 bg-emerald-50 p-2.5 rounded-xl text-center">ชำระครบแล้ว (บันทึกก่อนระบบผ่อนจ่าย)</p>';
    } else {
      listEl.innerHTML = '<p class="text-xs text-slate-400 text-center py-3">ยังไม่มีประวัติการรับชำระ</p>';
    }
    return;
  }

  const methodMap = { cash: 'เงินสด', transfer: 'โอนเงิน', crop: 'หักค่าผลผลิต', other: 'อื่นๆ' };
  let html = '';
  payments.slice().reverse().forEach(function(p) {
    const driveBtn = p.driveUrl
      ? '<a href="' + esc(p.driveUrl) + '" target="_blank" class="text-[11px] bg-blue-50 text-blue-700 px-2 py-1 rounded-lg border border-blue-200"><i class="fa-brands fa-google-drive"></i></a>'
      : (isDriveConfigured() ? '<button type="button" onclick="uploadReceiptDrive(\'' + c.id + '\',\'' + p.id + '\')" class="text-[11px] bg-blue-50 text-blue-700 px-2 py-1 rounded-lg border border-blue-200" title="ส่งขึ้น Drive"><i class="fa-solid fa-cloud-arrow-up"></i></button>' : '');
    html +=
      '<div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs flex items-center justify-between gap-2">' +
        '<div>' +
          '<div class="font-bold text-emerald-700">฿ ' + money(p.amount) + ' <span class="font-normal text-[10px] text-slate-500">(' + esc(methodMap[p.method] || p.method || 'เงินสด') + ')</span></div>' +
          '<div class="text-[10px] text-slate-500">' + esc(p.receiptNo || '') + ' • ' + formatThaiDate(parseDateStr(p.date)) + (p.note ? ' • ' + esc(p.note) : '') + '</div>' +
        '</div>' +
        '<div class="flex items-center gap-1">' +
          '<button type="button" onclick="printReceiptById(\'' + c.id + '\',\'' + p.id + '\')" class="text-[11px] bg-slate-800 text-white px-2 py-1 rounded-lg" title="พิมพ์ใบเสร็จ"><i class="fa-solid fa-print"></i></button>' +
          '<button type="button" onclick="downloadReceiptPdfById(\'' + c.id + '\',\'' + p.id + '\')" class="text-[11px] bg-emerald-600 text-white px-2 py-1 rounded-lg" title="ดาวน์โหลด PDF"><i class="fa-solid fa-file-pdf"></i></button>' +
          driveBtn +
          '<button type="button" onclick="deletePayment(\'' + c.id + '\',\'' + p.id + '\')" class="text-[11px] bg-red-50 text-red-600 border border-red-200 px-2 py-1 rounded-lg" title="ลบรายการ"><i class="fa-solid fa-trash-can"></i></button>' +
        '</div>' +
      '</div>';
  });
  listEl.innerHTML = html;
}

function quickFillPayAmount(ratio) {
  const c = allContracts.find(function(x) { return x.id === activePaymentContractId; });
  if (!c) return;
  const rem = getRemainingAmount(c);
  document.getElementById('payAmountInput').value = Math.round(rem * ratio * 100) / 100;
}

async function submitPayment(printReceipt) {
  const c = allContracts.find(function(x) { return x.id === activePaymentContractId; });
  if (!c) return;
  const amount = Math.round((parseFloat(document.getElementById('payAmountInput').value) || 0) * 100) / 100;
  const date = document.getElementById('payDateInput').value || toLocalISO(new Date());
  const method = document.getElementById('payMethodInput').value || 'cash';
  const note = document.getElementById('payNoteInput').value.trim();

  if (amount <= 0) {
    showToast('กรุณากรอกจำนวนเงินที่รับชำระ', 'error');
    return;
  }

  if (!Array.isArray(c.payments)) c.payments = [];
  const receiptNo = 'RC-' + c.contractNo.replace(/^AGR-/, '') + '-' + String(c.payments.length + 1).padStart(2, '0');
  const payment = {
    id: 'pay_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
    receiptNo: receiptNo,
    amount: amount,
    date: date,
    method: method,
    note: note,
    createdAt: new Date().toISOString()
  };

  c.payments.push(payment);
  c.status = computeContractStatus(c);
  if (c.status === 'PAID') c.paidAt = new Date().toISOString();
  c.updatedAt = new Date().toISOString();

  await saveContractDB(c);
  pushAndUpdate(c);
  refreshAllViews();
  document.getElementById('payNoteInput').value = '';
  showToast('บันทึกรับชำระ ฿' + money(amount) + ' และสำรองข้อมูลอัตโนมัติแล้ว');

  if (isDriveConfigured()) {
    syncReceiptToDrive(c, payment, false).then(function() {
      autoBackupToDrive();
    });
  }
  if (printReceipt) {
    printReceiptDocument(c, payment);
  }
}

async function deletePayment(contractId, paymentId) {
  const c = allContracts.find(function(x) { return x.id === contractId; });
  if (!c || !Array.isArray(c.payments)) return;
  if (!confirm('ลบรายการรับชำระนี้?')) return;
  c.payments = c.payments.filter(function(p) { return p.id !== paymentId; });
  c.status = computeContractStatus(c);
  if (c.status !== 'PAID') c.paidAt = null;
  c.updatedAt = new Date().toISOString();
  await saveContractDB(c);
  pushAndUpdate(c);
  if (isDriveConfigured()) autoBackupToDrive();
  refreshAllViews();
  showToast('ลบรายการรับชำระแล้ว');
}

function printReceiptById(contractId, paymentId) {
  const c = allContracts.find(function(x) { return x.id === contractId; });
  if (!c || !Array.isArray(c.payments)) return;
  const p = c.payments.find(function(x) { return x.id === paymentId; });
  if (p) printReceiptDocument(c, p);
}

function downloadReceiptPdfById(contractId, paymentId) {
  const c = allContracts.find(function(x) { return x.id === contractId; });
  if (!c || !Array.isArray(c.payments)) return;
  const p = c.payments.find(function(x) { return x.id === paymentId; });
  if (p) downloadReceiptPdf(c, p);
}

function uploadReceiptDrive(contractId, paymentId) {
  const c = allContracts.find(function(x) { return x.id === contractId; });
  if (!c || !Array.isArray(c.payments)) return;
  const p = c.payments.find(function(x) { return x.id === paymentId; });
  if (p) syncReceiptToDrive(c, p, false);
}

async function deleteContract(id) {
  const c = allContracts.find(function(x) { return x.id === id; });
  if (!c) return;
  if (!confirm('ลบสัญญา ' + c.contractNo + ' ของ ' + c.customer.name + '?\n(รูปบัตรและรูปรับของจะถูกลบด้วย)')) return;
  c.deleted = true;
  c.cardPhoto = null; c.pickupPhoto = null; c.signatures = null; c.hasPhotos = false; c.photosSynced = false;
  c.updatedAt = new Date().toISOString();
  await saveContractDB(c);
  pushAndUpdate(c);
  if (isDriveConfigured()) autoBackupToDrive();
  refreshAllViews();
  const modal = document.getElementById('customerDetailModal');
  if (!modal.classList.contains('hidden')) {
    if (contracts.some(function(x) { return x.customer.citizenId === c.customer.citizenId; })) openCustomerDetailModal(c.customer.citizenId);
    else closeCustomerModal();
  }
  showToast('ลบสัญญาแล้ว');
}

// ---------- Filter Modal & Contract Cards ----------

function openContractFilterModal(filterStatus) {
  currentFilterStatus = filterStatus;
  const header = document.getElementById('filterModalHeader');
  const icon = document.getElementById('filterModalIcon');
  const titleText = document.getElementById('filterModalTitleText');
  if (filterStatus === 'PENDING') {
    header.className = 'p-4 bg-amber-600 text-white flex items-center justify-between';
    icon.className = 'fa-solid fa-clock text-amber-200';
    titleText.innerText = 'ลูกหนี้ค้างชำระ / ผ่อนจ่าย';
  } else if (filterStatus === 'OVERDUE') {
    header.className = 'p-4 bg-red-600 text-white flex items-center justify-between';
    icon.className = 'fa-solid fa-triangle-exclamation text-red-200';
    titleText.innerText = 'เกินกำหนดชำระ (ต้องทวงถาม)';
  } else if (filterStatus === 'PAID') {
    header.className = 'p-4 bg-emerald-700 text-white flex items-center justify-between';
    icon.className = 'fa-solid fa-circle-check text-emerald-200';
    titleText.innerText = 'สัญญาชำระครบแล้ว';
  } else {
    header.className = 'p-4 bg-slate-800 text-white flex items-center justify-between';
    icon.className = 'fa-solid fa-folder-open text-slate-300';
    titleText.innerText = 'รายการสัญญาทั้งหมดในระบบ';
  }
  renderFilteredContracts();
  document.getElementById('contractFilterModal').classList.remove('hidden');
}

function closeContractFilterModal() {
  document.getElementById('contractFilterModal').classList.add('hidden');
}

function overdueBadge(c) {
  const d = daysOverdue(c);
  return d > 0 ? '<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">เกิน ' + d + ' วัน</span>' : '';
}

function statusBadgeHtml(c) {
  const st = computeContractStatus(c);
  if (st === 'PAID') return '<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">ชำระครบแล้ว</span>';
  if (st === 'PARTIAL') return '<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">ชำระบางส่วน</span>';
  return '<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">ค้างชำระ</span>';
}

function driveActionBtnHtml(c) {
  if (c.driveSync && c.driveSync.folderUrl) {
    return '<a href="' + esc(c.driveSync.folderUrl) + '" target="_blank" class="text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-700 px-2 py-1.5 rounded-xl border border-blue-200 inline-flex items-center gap-1" title="เปิดโฟลเดอร์ Google Drive"><i class="fa-brands fa-google-drive"></i></a>';
  }
  return '<button type="button" onclick="syncContractDriveById(\'' + c.id + '\')" class="text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-700 px-2 py-1.5 rounded-xl border border-blue-200" title="ซิงค์รูปและ PDF ขึ้น Google Drive"><i class="fa-brands fa-google-drive"></i></button>';
}

function renderFilteredContracts() {
  const container = document.getElementById('filterModalList');
  let filtered;
  if (currentFilterStatus === 'PENDING') filtered = contracts.filter(function(c) { return computeContractStatus(c) !== 'PAID'; });
  else if (currentFilterStatus === 'PAID') filtered = contracts.filter(function(c) { return computeContractStatus(c) === 'PAID'; });
  else if (currentFilterStatus === 'OVERDUE') filtered = contracts.filter(function(c) { return daysOverdue(c) > 0; }).sort(function(a, b) { return daysOverdue(b) - daysOverdue(a); });
  else filtered = contracts.slice();

  const sumVal = filtered.reduce(function(s, c) {
    return s + (currentFilterStatus === 'PENDING' || currentFilterStatus === 'OVERDUE' ? getRemainingAmount(c) : getContractTotal(c));
  }, 0);
  document.getElementById('filterModalSub').innerText = filtered.length + ' รายการ';
  document.getElementById('filterModalSummaryCount').innerText = 'พบทั้งหมด: ' + filtered.length + ' สัญญา';
  document.getElementById('filterModalSummarySum').innerText = (currentFilterStatus === 'PENDING' || currentFilterStatus === 'OVERDUE' ? 'คงค้างรวม: ฿ ' : 'ยอดรวม: ฿ ') + money(sumVal);

  if (filtered.length === 0) {
    container.innerHTML =
      '<div class="text-center py-10 text-slate-400">' +
        '<i class="fa-solid fa-circle-check text-4xl mb-2 text-slate-300"></i>' +
        '<p class="text-sm">ไม่มีข้อมูลในหมวดหมู่นี้</p>' +
      '</div>';
    return;
  }

  let html = '';
  filtered.forEach(function(c) {
    const st = computeContractStatus(c);
    const isPaid = st === 'PAID';
    const grand = getContractTotal(c);
    const paid = getPaidAmount(c);
    const rem = getRemainingAmount(c);
    const lateFee = getLateFeeAmount(c);
    const pct = grand > 0 ? Math.min(100, Math.round((paid / grand) * 100)) : 0;
    const summary = (c.items || []).map(function(it) { return formatItemLabel(it) + ' (' + it.bags + ' กส.)'; }).join(', ');
    const tel = c.customer.phone ? esc(c.customer.phone) : '';

    html +=
      '<div class="border border-slate-200 rounded-xl p-3.5 bg-slate-50 space-y-2.5 shadow-sm">' +
        '<div class="flex items-start justify-between gap-2">' +
          '<div>' +
            '<h4 class="font-bold text-slate-800 text-sm flex items-center gap-1.5">' +
              '<i class="fa-solid fa-user text-slate-400 text-xs"></i> ' + esc(c.customer.name) +
            '</h4>' +
            '<div class="flex flex-wrap items-center gap-2 mt-0.5">' +
              '<span class="text-[11px] text-slate-500 font-mono">' + esc(c.contractNo) + '</span>' +
              (tel ? '<a href="tel:' + tel + '" class="inline-flex items-center gap-1 text-[11px] bg-emerald-100 hover:bg-emerald-200 text-emerald-800 px-2 py-0.5 rounded-full font-semibold"><i class="fa-solid fa-phone text-[10px]"></i> ' + tel + '</a>' : '') +
            '</div>' +
          '</div>' +
          '<div class="flex flex-col items-end gap-1">' +
            statusBadgeHtml(c) +
            overdueBadge(c) +
          '</div>' +
        '</div>' +
        '<div class="bg-white p-2.5 rounded-lg border border-slate-200/70 text-xs space-y-1">' +
          '<div class="flex justify-between text-slate-700">' +
            '<span><b>ปุ๋ย:</b> ' + esc(summary) + '</span>' +
            '<span class="font-bold whitespace-nowrap ml-2">' + esc(c.totalBags) + ' กส.</span>' +
          '</div>' +
          '<div class="flex justify-between text-[11px] text-slate-500 border-t border-slate-100 pt-1 mt-1">' +
            '<span>ทำสัญญา: ' + formatThaiDate(new Date(c.createdAt)) + '</span>' +
            '<span class="' + (!isPaid ? 'text-amber-700 font-bold' : '') + '">กำหนด: ' + esc(formatDueText(c)) + '</span>' +
          '</div>' +
          (paid > 0 && !isPaid ? (
            '<div class="pt-1">' +
              '<div class="flex justify-between text-[10px] text-slate-500 mb-0.5"><span>ชำระแล้ว ฿' + money(paid) + ' (' + pct + '%)</span><span>เหลือ ฿' + money(rem) + '</span></div>' +
              '<div class="h-1.5 bg-slate-200 rounded-full overflow-hidden"><div class="h-1.5 bg-blue-500 rounded-full" style="width:' + pct + '%"></div></div>' +
            '</div>'
          ) : '') +
          (lateFee > 0 ? '<div class="text-[10px] text-red-600 font-semibold">รวมค่าปรับล่าช้า: ฿' + money(lateFee) + '</div>' : '') +
        '</div>' +
        '<div class="flex items-center justify-between pt-1 flex-wrap gap-2">' +
          '<div>' +
            '<span class="text-[10px] text-slate-400 block">' + (isPaid ? 'ยอดสัญญา' : 'ยอดคงเหลือ') + '</span>' +
            '<span class="font-black text-sm ' + (isPaid ? 'text-slate-700' : 'text-amber-600') + '">฿ ' + money(isPaid ? grand : rem) + '</span>' +
          '</div>' +
          '<div class="flex items-center gap-1 flex-wrap">' +
            '<button type="button" onclick="openPaymentModal(\'' + c.id + '\')"' +
              ' class="text-[11px] px-2.5 py-1.5 rounded-xl font-semibold shadow-sm ' + (isPaid ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 hover:bg-emerald-700 text-white') + '">' +
              (isPaid ? '<i class="fa-solid fa-receipt"></i> ใบเสร็จ' : '<i class="fa-solid fa-money-bill-wave"></i> รับชำระ') +
            '</button>' +
            '<button type="button" onclick="editContractById(\'' + c.id + '\')" class="text-[11px] bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 px-2 py-1.5 rounded-xl" title="แก้ไขสัญญา"><i class="fa-solid fa-pen"></i></button>' +
            '<button type="button" onclick="printContractById(\'' + c.id + '\')" class="text-[11px] bg-slate-800 hover:bg-black text-white px-2 py-1.5 rounded-xl" title="พิมพ์ A4"><i class="fa-solid fa-print"></i></button>' +
            '<button type="button" onclick="downloadContractPdfById(\'' + c.id + '\')" class="text-[11px] bg-rose-600 hover:bg-rose-700 text-white px-2 py-1.5 rounded-xl" title="ดาวน์โหลด PDF"><i class="fa-solid fa-file-pdf"></i></button>' +
            driveActionBtnHtml(c) +
            '<button type="button" onclick="deleteContract(\'' + c.id + '\')" class="text-[11px] bg-red-50 hover:bg-red-100 text-red-600 px-2 py-1.5 rounded-xl border border-red-200" title="ลบสัญญา"><i class="fa-solid fa-trash-can"></i></button>' +
          '</div>' +
        '</div>' +
      '</div>';
  });
  container.innerHTML = html;
}

// ---------- Dashboard ----------

function updateDashboard() {
  let totalAmount = 0, pendingAmount = 0, paidAmount = 0, pendingCount = 0, paidCount = 0, totalBags = 0;
  let overdueAmount = 0, overdueCount = 0;
  const customerIds = new Set();

  contracts.forEach(function(c) {
    const grand = getContractTotal(c);
    const paid = getPaidAmount(c);
    const rem = getRemainingAmount(c);
    const st = computeContractStatus(c);

    totalAmount += grand;
    totalBags += parseFloat(c.totalBags) || 0;
    paidAmount += paid;
    if (c.customer && c.customer.citizenId) customerIds.add(c.customer.citizenId);

    if (st === 'PAID') {
      paidCount++;
    } else {
      pendingAmount += rem;
      pendingCount++;
      if (daysOverdue(c) > 0) {
        overdueAmount += rem;
        overdueCount++;
      }
    }
  });

  document.getElementById('dashPendingAmount').innerText = '฿ ' + money(pendingAmount);
  document.getElementById('dashPendingCount').innerText = pendingCount + ' สัญญาค้าง (แตะเพื่อดู)';
  document.getElementById('dashTotalAmount').innerText = '฿ ' + money(totalAmount);
  document.getElementById('dashTotalBags').innerText = money(totalBags) + ' กระสอบ (แตะเพื่อดู)';
  document.getElementById('dashPaidAmount').innerText = '฿ ' + money(paidAmount);
  document.getElementById('dashPaidCount').innerText = paidCount + ' สัญญาปิดยอดแล้ว';
  document.getElementById('dashCustomerCount').innerText = customerIds.size + ' คน';
  document.getElementById('dashContractCount').innerText = contracts.length + ' สัญญาทั้งหมด';
  document.getElementById('dashOverdueAmount').innerText = '฿ ' + money(overdueAmount);
  document.getElementById('dashOverdueCount').innerText = overdueCount + ' สัญญา';

  const recentContainer = document.getElementById('dashRecentContracts');
  if (contracts.length === 0) {
    recentContainer.innerHTML = '<p class="text-xs text-slate-400 text-center py-2">ยังไม่มีสัญญาในระบบ</p>';
    return;
  }
  let recentHtml = '';
  contracts.slice(0, 6).forEach(function(c) {
    const st = computeContractStatus(c);
    const isPaid = st === 'PAID';
    const dOver = daysOverdue(c);
    const rem = getRemainingAmount(c);
    const statusText = isPaid ? 'ชำระครบแล้ว' : (dOver > 0 ? 'เกินกำหนด ' + dOver + ' วัน' : (st === 'PARTIAL' ? 'ชำระบางส่วน' : 'ค้างชำระ'));
    const statusClass = isPaid ? 'text-emerald-600' : (dOver > 0 ? 'text-red-600' : (st === 'PARTIAL' ? 'text-blue-600' : 'text-amber-600'));
    const driveIcon = (c.driveSync && c.driveSync.folderUrl) ? '<i class="fa-brands fa-google-drive text-blue-500 ml-1" title="ซิงค์ Drive แล้ว"></i>' : '';
    recentHtml +=
      '<div onclick="openPaymentModal(\'' + c.id + '\')" class="cursor-pointer hover:bg-slate-100 transition flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs">' +
        '<div>' +
          '<span class="font-bold text-slate-800 block">' + esc(c.customer.name) + driveIcon + '</span>' +
          '<span class="text-[10px] text-slate-400">' + esc(c.contractNo) + ' | กำหนด: ' + esc(formatDueText(c)) + '</span>' +
        '</div>' +
        '<div class="text-right">' +
          '<span class="font-bold ' + (isPaid ? 'text-slate-600' : 'text-amber-600') + '">฿' + money(isPaid ? getContractTotal(c) : rem) + '</span>' +
          '<span class="block text-[10px] ' + statusClass + ' font-semibold">' + statusText + '</span>' +
        '</div>' +
      '</div>';
  });
  recentContainer.innerHTML = recentHtml;
}

// ---------- Customers Tab ----------

function renderCustomerList() {
  const container = document.getElementById('customerListContainer');
  const query = (document.getElementById('customerSearchInput').value || '').toLowerCase().trim();
  const queryDigits = query.replace(/\D/g, '');

  const customerMap = {};
  contracts.forEach(function(c) {
    const cid = c.customer.citizenId || 'UNKNOWN';
    if (!customerMap[cid]) {
      customerMap[cid] = { citizenId: cid, name: c.customer.name, phone: c.customer.phone, totalGrand: 0, pendingGrand: 0, totalBags: 0, overdue: 0, contracts: [] };
    }
    const m = customerMap[cid];
    m.totalGrand += getContractTotal(c);
    m.totalBags += parseFloat(c.totalBags) || 0;
    if (computeContractStatus(c) !== 'PAID') {
      m.pendingGrand += getRemainingAmount(c);
      if (daysOverdue(c) > 0) m.overdue++;
    }
    m.contracts.push(c);
  });

  let list = Object.values(customerMap);
  if (query) {
    list = list.filter(function(u) {
      return (u.name || '').toLowerCase().indexOf(query) !== -1 ||
        (queryDigits && u.citizenId.indexOf(queryDigits) !== -1) ||
        (queryDigits && u.phone && u.phone.replace(/\D/g, '').indexOf(queryDigits) !== -1);
    });
  }

  if (list.length === 0) {
    container.innerHTML =
      '<div class="bg-white rounded-2xl p-8 text-center text-slate-400 border border-slate-200">' +
        '<i class="fa-solid fa-users-slash text-3xl mb-2 text-slate-300"></i>' +
        '<p class="text-sm">ไม่พบข้อมูลลูกค้า</p>' +
      '</div>';
    return;
  }

  let html = '';
  list.forEach(function(u) {
    const hasDebt = u.pendingGrand > 0;
    const badgeClass = u.overdue ? 'bg-red-100 text-red-700' : (hasDebt ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800');
    const badgeText = u.overdue ? 'เกินกำหนด' : (hasDebt ? 'มีหนี้ค้าง' : 'ปกติ / ชำระครบ');
    const avatarChar = esc((u.name || '').replace(/^(นางสาว|นาย|นาง)\s*/, '').charAt(0) || 'ล');
    html +=
      '<div class="bg-white rounded-2xl p-4 shadow-sm border border-slate-200 space-y-2.5">' +
        '<div class="flex items-start justify-between">' +
          '<div class="flex items-center gap-3">' +
            '<div class="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-sm">' + avatarChar + '</div>' +
            '<div>' +
              '<h4 class="font-bold text-slate-800 text-sm">' + esc(u.name) + '</h4>' +
              '<p class="text-xs text-slate-400 font-mono">บัตร: ' + esc(formatCid(u.citizenId)) + '</p>' +
            '</div>' +
          '</div>' +
          '<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ' + badgeClass + '">' + badgeText + '</span>' +
        '</div>' +
        '<div class="grid grid-cols-2 gap-2 bg-slate-50 p-2.5 rounded-xl text-xs">' +
          '<div>' +
            '<span class="text-slate-400 block text-[10px]">หนี้คงเหลือ:</span>' +
            '<span class="font-bold ' + (hasDebt ? 'text-amber-600' : 'text-slate-700') + '">฿' + money(u.pendingGrand) + '</span>' +
          '</div>' +
          '<div>' +
            '<span class="text-slate-400 block text-[10px]">ปุ๋ยที่เคยเอาไป:</span>' +
            '<span class="font-bold text-slate-700">' + money(u.totalBags) + ' กระสอบ (' + u.contracts.length + ' สัญญา)</span>' +
          '</div>' +
        '</div>' +
        '<div class="flex items-center justify-between pt-1 border-t border-slate-100">' +
          '<span class="text-[11px] text-slate-400">โทร: ' + esc(u.phone || '-') + '</span>' +
          '<button type="button" onclick="openCustomerDetailModal(\'' + esc(u.citizenId) + '\')"' +
            ' class="text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold px-3 py-1.5 rounded-xl border border-emerald-200 flex items-center gap-1">' +
            '<i class="fa-solid fa-clock-rotate-left"></i> ดูประวัติย้อนหลัง' +
          '</button>' +
        '</div>' +
      '</div>';
  });
  container.innerHTML = html;
}

function openCustomerDetailModal(citizenId) {
  const userContracts = contracts.filter(function(c) { return c.customer && c.customer.citizenId === citizenId; });
  if (userContracts.length === 0) return;
  const first = userContracts[0];
  document.getElementById('modalCustomerName').innerText = first.customer.name;
  document.getElementById('modalCustomerSub').innerText = 'บัตร: ' + formatCid(first.customer.citizenId) + ' | โทร: ' + (first.customer.phone || '-');

  let totalPending = 0, totalAll = 0, listHtml = '';
  userContracts.forEach(function(c) {
    const st = computeContractStatus(c);
    const isPaid = st === 'PAID';
    const grand = getContractTotal(c);
    const paid = getPaidAmount(c);
    const rem = getRemainingAmount(c);
    totalAll += grand;
    if (!isPaid) totalPending += rem;
    const summary = (c.items || []).map(function(it) { return formatItemLabel(it) + ' (' + it.bags + ' กส.)'; }).join(', ');

    listHtml +=
      '<div class="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2">' +
        '<div class="flex items-center justify-between text-xs">' +
          '<span class="font-mono font-bold text-emerald-700">' + esc(c.contractNo) + '</span>' +
          '<div class="flex items-center gap-1">' +
            overdueBadge(c) +
            statusBadgeHtml(c) +
          '</div>' +
        '</div>' +
        '<div class="text-xs text-slate-600">' +
          '<p><b>ปุ๋ย:</b> ' + esc(summary) + '</p>' +
          '<p class="text-[11px] text-slate-500 mt-0.5">ทำสัญญา: ' + formatThaiDate(new Date(c.createdAt)) + ' | กำหนดจ่าย: ' + esc(formatDueText(c)) + '</p>' +
          (paid > 0 && !isPaid ? '<p class="text-[11px] text-blue-700 font-semibold mt-0.5">ชำระแล้ว ฿' + money(paid) + ' • คงเหลือ ฿' + money(rem) + '</p>' : '') +
        '</div>' +
        '<div class="flex items-center justify-between pt-1 border-t border-slate-200 flex-wrap gap-1.5">' +
          '<span class="font-bold text-xs ' + (isPaid ? 'text-slate-600' : 'text-amber-600') + '">' + (isPaid ? 'ยอด: ฿' + money(grand) : 'เหลือ: ฿' + money(rem)) + '</span>' +
          '<div class="flex items-center gap-1">' +
            '<button type="button" onclick="openPaymentModal(\'' + c.id + '\')" class="text-[11px] px-2 py-1 rounded-lg ' + (isPaid ? 'bg-slate-200 text-slate-700' : 'bg-emerald-600 text-white font-semibold') + '">' + (isPaid ? 'ใบเสร็จ' : 'รับชำระ') + '</button>' +
            '<button type="button" onclick="editContractById(\'' + c.id + '\')" class="text-[11px] bg-amber-50 text-amber-700 border border-amber-200 px-2 py-1 rounded-lg"><i class="fa-solid fa-pen"></i></button>' +
            '<button type="button" onclick="printContractById(\'' + c.id + '\')" class="text-[11px] bg-slate-800 text-white px-2 py-1 rounded-lg"><i class="fa-solid fa-print"></i></button>' +
            '<button type="button" onclick="downloadContractPdfById(\'' + c.id + '\')" class="text-[11px] bg-rose-600 text-white px-2 py-1 rounded-lg"><i class="fa-solid fa-file-pdf"></i></button>' +
            driveActionBtnHtml(c) +
            '<button type="button" onclick="deleteContract(\'' + c.id + '\')" class="text-[11px] bg-red-50 text-red-600 border border-red-200 px-2 py-1 rounded-lg"><i class="fa-solid fa-trash-can"></i></button>' +
          '</div>' +
        '</div>' +
      '</div>';
  });

  document.getElementById('modalCustomerPending').innerText = '฿ ' + money(totalPending);
  document.getElementById('modalCustomerTotal').innerText = '฿ ' + money(totalAll);
  document.getElementById('modalCustomerContractsList').innerHTML = listHtml;
  document.getElementById('customerDetailModal').classList.remove('hidden');
}

function closeCustomerModal() {
  document.getElementById('customerDetailModal').classList.add('hidden');
}

function updateCustomerCountBadge() {
  const badge = document.getElementById('customerCountBadge');
  const unique = new Set(contracts.map(function(c) { return c.customer && c.customer.citizenId; }).filter(Boolean)).size;
  if (unique > 0) { badge.innerText = unique; badge.classList.remove('hidden'); }
  else badge.classList.add('hidden');
}

// ---------- Navigation & Settings (4 Tabs: ทำสัญญา / แดชบอร์ด / ราคาปุ๋ย / ลูกค้า) ----------

function switchTab(tab) {
  const tabs = { form: 'tabForm', dashboard: 'tabDashboard', prices: 'tabPrices', customers: 'tabCustomers' };
  const navs = { form: 'navBtnForm', dashboard: 'navBtnDashboard', prices: 'navBtnPrices', customers: 'navBtnCustomers' };
  const inactive = 'py-2.5 text-slate-500 font-medium flex flex-col items-center justify-center gap-0.5 border-t-2 border-transparent hover:text-slate-700';
  const active = 'py-2.5 text-emerald-600 font-bold flex flex-col items-center justify-center gap-0.5 border-t-2 border-emerald-600 bg-emerald-50/40';
  Object.keys(tabs).forEach(function(k) {
    document.getElementById(tabs[k]).classList.toggle('hidden', k !== tab);
    const nav = document.getElementById(navs[k]);
    nav.className = (k === tab ? active : inactive) + (k === 'customers' ? ' relative' : '');
  });
  if (tab === 'dashboard') updateDashboard();
  if (tab === 'prices') renderPriceTable();
  if (tab === 'customers') renderCustomerList();
  window.scrollTo(0, 0);
}

function openSettings() {
  document.getElementById('settingShopName').value = shopSettings.name || '';
  document.getElementById('settingSellerName').value = shopSettings.sellerName || '';
  document.getElementById('settingShopAddress').value = shopSettings.address || '';
  document.getElementById('settingShopPhone').value = shopSettings.phone || '';
  document.getElementById('settingDefaultLateType').value = shopSettings.defaultLateFeeType || 'none';
  document.getElementById('settingDefaultLateVal').value = shopSettings.defaultLateFeeValue || '';
  document.getElementById('settingDriveUrl').value = shopSettings.driveScriptUrl || '';
  document.getElementById('settingDriveFolder').value = shopSettings.driveFolderName || 'ระบบสินเชื่อปุ๋ยเกษตร';
  document.getElementById('settingAutoDrive').checked = !!shopSettings.autoDriveSync;
  const gInput = document.getElementById('settingGeminiKey');
  if (gInput) gInput.value = getGeminiApiKey();
  const gModel = document.getElementById('settingGeminiModel');
  if (gModel) gModel.value = getGeminiModel();
  updateGeminiStatusUI();
  updateSettingsCloudUI();
  document.getElementById('settingsModal').classList.remove('hidden');
}

function updateGeminiStatusUI() {
  const el = document.getElementById('geminiKeyStatus');
  if (!el) return;
  if (getGeminiApiKey()) {
    el.innerHTML = '<span class="text-emerald-700 font-semibold">✓ เปิดใช้งาน Google AI (' + esc(getGeminiModel()) + ') แล้ว — เก็บคีย์เฉพาะเครื่องนี้</span>';
  } else {
    el.innerHTML = '<span class="text-slate-500">ยังไม่ใส่คีย์ — ใช้ AI ในเครื่อง 100% (ไม่ส่งข้อมูลออกนอกเครื่อง)</span>';
  }
}

function saveGeminiKey() {
  const key = (document.getElementById('settingGeminiKey').value || '').trim();
  const model = (document.getElementById('settingGeminiModel').value || '').trim() || DEFAULT_GEMINI_MODEL;
  setGeminiApiKey(key);
  setGeminiModel(model);
  persistSettings(true);
  updateGeminiStatusUI();
  updateOcrModeBadge();
  showToast(key ? ('บันทึกและซิงค์คีย์ (' + model + ') เรียบร้อย') : 'ลบ Google AI Key แล้ว (ใช้ AI ในเครื่อง)');
}

async function testGeminiKey() {
  const key = (document.getElementById('settingGeminiKey').value || '').trim();
  let model = (document.getElementById('settingGeminiModel').value || '').trim() || DEFAULT_GEMINI_MODEL;
  if (!key) { showToast('กรุณาวาง Gemini API Key ก่อน', 'warning'); return; }
  showToast('กำลังทดสอบ ' + model + '...', 'info');
  try {
    try {
      await callGeminiGenerate(model, key, { contents: [{ parts: [{ text: 'ตอบว่า OK' }] }] });
    } catch (e) {
      if ((e.status === 404 || /not found|not supported/i.test(e.message || '')) && model !== FALLBACK_GEMINI_MODEL) {
        model = FALLBACK_GEMINI_MODEL;
        await callGeminiGenerate(model, key, { contents: [{ parts: [{ text: 'ตอบว่า OK' }] }] });
        document.getElementById('settingGeminiModel').value = model;
      } else {
        throw e;
      }
    }
    setGeminiApiKey(key);
    setGeminiModel(model);
    persistSettings(true);
    updateGeminiStatusUI();
    updateOcrModeBadge();
    showToast('เชื่อมต่อ ' + model + ' สำเร็จ! บันทึกและซิงค์แล้ว');
  } catch (e) {
    showToast('ทดสอบไม่ผ่าน: ' + (e.message || e), 'error');
  }
}

function closeSettings() {
  document.getElementById('settingsModal').classList.add('hidden');
}

function saveShopSettings() {
  shopSettings.name = document.getElementById('settingShopName').value.trim() || 'ร้านเกษตรพัฒนาพาณิชย์';
  shopSettings.sellerName = document.getElementById('settingSellerName').value.trim() || '';
  shopSettings.address = document.getElementById('settingShopAddress').value.trim() || '';
  shopSettings.phone = document.getElementById('settingShopPhone').value.trim() || '';
  shopSettings.defaultInterestRate = 0;
  shopSettings.defaultLateFeeType = document.getElementById('settingDefaultLateType').value || 'none';
  shopSettings.defaultLateFeeValue = Math.max(0, parseFloat(document.getElementById('settingDefaultLateVal').value) || 0);
  persistSettings(true);
  if (isDriveConfigured()) autoBackupToDrive();
  if (!editingContractId) applyDefaultFinancialsToForm();
  showToast('บันทึกและซิงค์ข้อมูลร้านค้า (ชื่อ/ที่อยู่/เบอร์โทร) แล้ว');
}

function saveDriveSettings() {
  shopSettings.driveScriptUrl = document.getElementById('settingDriveUrl').value.trim();
  shopSettings.driveFolderName = document.getElementById('settingDriveFolder').value.trim() || 'ระบบสินเชื่อปุ๋ยเกษตร';
  shopSettings.autoDriveSync = !!document.getElementById('settingAutoDrive').checked;
  persistSettings(true);
  updateDrivePill();
  showToast('บันทึกตั้งค่า Google Drive แล้ว');
}

function updateSettingsCloudUI() {
  const cfg = getFirebaseConfig();
  const info = document.getElementById('cloudInfo');
  const cfgBox = document.getElementById('cloudConfigBox');
  const loginBox = document.getElementById('cloudLoginBox');
  const actBox = document.getElementById('cloudActionBox');
  const rm = document.getElementById('cloudRemoveBtn');
  if (!info) return;
  [cfgBox, loginBox, actBox, rm].forEach(function(el) { el.classList.add('hidden'); });
  if (!cfg) {
    info.innerText = 'ยังไม่ได้เชื่อมต่อ — ตอนนี้ข้อมูลเก็บเฉพาะในเครื่องนี้ วางค่า firebaseConfig ด้านล่างเพื่อเชื่อมต่อ';
    cfgBox.classList.remove('hidden');
    return;
  }
  rm.classList.remove('hidden');
  if (!cloudUser) {
    info.innerText = 'โปรเจกต์: ' + cfg.projectId + ' — กรุณาเข้าสู่ระบบ' + (cloudErr ? ' (' + cloudErr + ')' : '');
    loginBox.classList.remove('hidden');
  } else {
    info.innerText = 'โปรเจกต์: ' + cfg.projectId + ' | ผู้ใช้: ' + (cloudUser.email || '') + (cloudErr ? ' | ⚠ ' + cloudErr : ' | ซิงค์สัญญา + ข้อมูลร้านอัตโนมัติ');
    actBox.classList.remove('hidden');
    actBox.classList.add('grid');
  }
}

// ---------- Export & Import ----------

function exportCsv() {
  const head = [
    'เลขที่สัญญา', 'วันที่ทำสัญญา', 'ประเภทราคา', 'ชื่อ-นามสกุล', 'เลขบัตรประชาชน', 'โทรศัพท์', 'ที่อยู่',
    'รายการปุ๋ย', 'จำนวนกระสอบ', 'ค่าปุ๋ย', 'ส่วนลด', 'ดอกเบี้ย', 'ยอดสัญญา (บาท)',
    'ชำระแล้ว (บาท)', 'ค่าปรับล่าช้า (บาท)', 'คงเหลือ (บาท)', 'ครบกำหนด', 'สถานะ',
    'เกินกำหนด (วัน)', 'ลิงก์ Google Drive', 'หมายเหตุ'
  ];
  const q = function(v) { return '"' + String(v == null ? '' : v).replace(/\r?\n/g, ' ').replace(/"/g, '""') + '"'; };
  const asText = function(v) { return v ? '="' + v + '"' : ''; };
  const rows = contracts.map(function(c) {
    const st = computeContractStatus(c);
    const stTxt = st === 'PAID' ? 'ชำระครบแล้ว' : (st === 'PARTIAL' ? 'ชำระบางส่วน' : 'ค้างชำระ');
    return [
      c.contractNo,
      formatThaiDate(new Date(c.createdAt)),
      c.saleType === 'cash' ? 'เงินสด' : 'เงินเซ็นต์',
      c.customer.name,
      asText(c.customer.citizenId),
      asText(c.customer.phone),
      c.customer.address,
      (c.items || []).map(function(i) { return formatItemLabel(i) + ' x' + i.bags + '@' + i.price; }).join(' | '),
      c.totalBags,
      getSubtotalAmount(c),
      c.discount || 0,
      c.interestAmount || 0,
      getContractTotal(c),
      getPaidAmount(c),
      getLateFeeAmount(c),
      getRemainingAmount(c),
      formatDueText(c),
      stTxt,
      daysOverdue(c) || '',
      (c.driveSync && c.driveSync.folderUrl) || '',
      c.notes || ''
    ].map(q).join(',');
  });
  downloadFile('สัญญาปุ๋ย_' + toLocalISO(new Date()) + '.csv', '\uFEFF' + [head.map(q).join(',')].concat(rows).join('\r\n'), 'text/csv;charset=utf-8');
}

async function exportJson() {
  for (const c of contracts) await ensurePhotos(c);
  const data = { version: 6, exportedAt: new Date().toISOString(), shopSettings: shopSettings, contracts: allContracts };
  downloadFile('สำรองสัญญาปุ๋ย_' + toLocalISO(new Date()) + '.json', JSON.stringify(data), 'application/json');
}

function importJson(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function() {
    try {
      const data = JSON.parse(reader.result);
      const list = Array.isArray(data) ? data : data.contracts;
      if (!Array.isArray(list)) throw new Error('รูปแบบไฟล์ไม่ถูกต้อง');
      let added = 0;
      for (const c of list) {
        if (!c || !c.id || !c.customer || !Array.isArray(c.items)) continue;
        if (!c.updatedAt) c.updatedAt = c.createdAt;
        if (!Array.isArray(c.payments)) c.payments = [];
        const ex = allContracts.find(function(x) { return x.id === c.id; });
        if (!ex) { c.photosSynced = false; allContracts.push(c); await saveContractDB(c); added++; }
        else if (new Date(c.updatedAt || 0) > new Date(ex.updatedAt || 0)) { Object.assign(ex, c, { photosSynced: false }); await saveContractDB(ex); added++; }
      }
      if (data.shopSettings && data.shopSettings.name) {
        shopSettings = Object.assign(shopSettings, data.shopSettings);
        persistSettings(true);
      }
      refreshAllViews();
      showToast('นำเข้าแล้ว ' + added + ' สัญญา');
      if (cloudUser) syncAll();
    } catch (e) {
      showToast('นำเข้าไม่สำเร็จ: ' + e.message, 'error');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}
