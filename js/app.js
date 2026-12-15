// ============================================================
// js/app.js — Main Application Logic (Contracts, Payments, Stock, Dashboard)
// ============================================================

let cardPhotoBase64 = null;
let pickupPhotoBase64 = null;
let cardOcrCanvas = null;
let editingContractId = null;
let currentFilterStatus = 'ALL';
let activePaymentContractId = null;
let editingProductId = null;
let deferredPwaPrompt = null;

// ---------- Initialization ----------

window.addEventListener('DOMContentLoaded', async function() {
  loadSettings();
  await initDB();
  await loadProducts();
  await loadContracts();
  initSignaturePad();
  initFirebase();
  registerPwa();

  applyDefaultFinancialsToForm();
  addFertilizerRow();
  setDefaultDueDate();

  ['citizenId', 'customerName', 'customerAddress'].forEach(function(id) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', function(e) { e.target.classList.remove('ocr-filled'); });
  });

  refreshAllViews();
});

function setDefaultDueDate() {
  const defDue = new Date();
  defDue.setMonth(defDue.getMonth() + 6);
  document.getElementById('dueDate').value = toLocalISO(defDue);
  autoCalcInterestMonths();
}

function applyDefaultFinancialsToForm() {
  document.getElementById('contractDiscount').value = '';
  document.getElementById('interestRateInput').value = shopSettings.defaultInterestRate || '';
  document.getElementById('lateFeeTypeInput').value = shopSettings.defaultLateFeeType || 'none';
  document.getElementById('lateFeeValueInput').value = shopSettings.defaultLateFeeValue || '';
  onLateFeeTypeChange();
}

function registerPwa() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js?v=5').then(function(reg) {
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
  rebuildProducts();
  updateDashboard();
  updateCustomerCountBadge();
  updateDrivePill();
  if (!document.getElementById('tabCustomers').classList.contains('hidden')) renderCustomerList();
  if (!document.getElementById('tabStock').classList.contains('hidden')) renderStockList();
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
    pill.innerHTML = '<i class="fa-brands fa-google-drive"></i><span>Drive พร้อม</span>';
  } else {
    pill.className = 'text-[10px] px-2 py-1 rounded-full bg-slate-500/50 text-white/90 flex items-center gap-1';
    pill.innerHTML = '<i class="fa-brands fa-google-drive"></i><span>ยังไม่เชื่อม</span>';
  }
}

// ---------- Photos & OCR ----------

function triggerPhoto(type) {
  document.getElementById(type === 'card' ? 'cardPhotoInput' : 'pickupPhotoInput').click();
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

function handleImage(event, type) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      const stored = resizeToDataUrl(img, 900, 0.78);
      if (type === 'card') {
        cardPhotoBase64 = stored;
        setCardPreview(stored);
        cardOcrCanvas = preprocessForOcr(img);
        document.getElementById('ocrPanel').classList.remove('hidden');
        document.getElementById('ocrResultMsg').innerHTML = '';
      } else {
        pickupPhotoBase64 = stored;
        setPickupPreview(stored);
      }
      showToast('บันทึกรูปภาพแล้ว');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
  event.target.value = '';
}

let ocrWorker = null;
function setOcrProgress(m) {
  const map = {
    'loading tesseract core': 'กำลังโหลดตัวอ่าน OCR...',
    'initializing tesseract': 'เตรียมระบบ...',
    'loading language traineddata': 'กำลังโหลดข้อมูลภาษาไทย (ครั้งแรกเท่านั้น)...',
    'initializing api': 'เตรียมระบบ...',
    'recognizing text': 'กำลังอ่านข้อความจากบัตร...'
  };
  const pct = Math.round((m.progress || 0) * 100);
  document.getElementById('ocrStatus').innerText = (map[m.status] || m.status) + ' ' + pct + '%';
  document.getElementById('ocrBar').style.width = pct + '%';
}

async function getOcrWorker() {
  if (ocrWorker) return ocrWorker;
  const w = await Tesseract.createWorker('tha+eng', 1, { logger: setOcrProgress });
  await w.setParameters({ preserve_interword_spaces: '1' });
  ocrWorker = w;
  return w;
}

function setOcrField(id, val) {
  const el = document.getElementById(id);
  el.value = val;
  el.classList.add('ocr-filled');
}

async function runCardOcr() {
  if (!cardOcrCanvas) { showToast('กรุณาถ่ายรูปบัตรก่อน', 'warning'); return; }
  if (typeof Tesseract === 'undefined') { showToast('โหลดตัวอ่าน OCR ไม่สำเร็จ (ต้องต่อเน็ต)', 'error'); return; }
  const btn = document.getElementById('ocrBtn');
  const wrap = document.getElementById('ocrProgressWrap');
  const msg = document.getElementById('ocrResultMsg');
  btn.disabled = true;
  wrap.classList.remove('hidden');
  msg.innerHTML = '';
  document.getElementById('ocrBar').style.width = '0%';
  try {
    const worker = await getOcrWorker();
    const res = await worker.recognize(cardOcrCanvas);
    const p = parseIdCardText(res.data.text || '');
    const found = [];
    if (p.citizenId) {
      const el = document.getElementById('citizenId');
      el.value = formatCid(p.citizenId);
      el.classList.add('ocr-filled');
      await onCitizenIdInput(el);
      found.push('เลขบัตร ' + (p.citizenIdValid ? '✓ ผ่านการตรวจสอบ' : '⚠ ตัวเลขอาจผิด'));
    }
    if (p.name) { setOcrField('customerName', p.name); found.push('ชื่อ'); }
    if (p.address) { setOcrField('customerAddress', p.address); found.push('ที่อยู่'); }
    if (found.length === 0) {
      msg.innerHTML = '<span class="text-red-600">อ่านข้อมูลไม่ได้ แนะนำวางบัตรแนวราบ แสงสว่างสม่ำเสมอ หรือกรอกด้วยตนเอง</span>';
    } else {
      msg.innerHTML = '<span class="text-emerald-700 font-bold">อ่านได้: ' + esc(found.join(' • ')) + '</span> <span class="text-amber-600">— ตรวจทานช่องสีเหลืองก่อนบันทึก</span>';
    }
  } catch (e) {
    console.error(e);
    msg.innerHTML = '<span class="text-red-600">OCR ผิดพลาด: ' + esc(e.message || e) + '</span>';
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

// ---------- Fertilizer Rows & Financials ----------

function addFertilizerRow(prefill) {
  const container = document.getElementById('fertilizerItemsList');
  const rowId = 'row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
  let optionsHtml = '';
  products.forEach(function(p) {
    optionsHtml += '<option value="' + esc(p.formula) + '">' + esc(p.formula) + ' (฿' + money(p.defaultPrice) + ' | คงเหลือ ' + money(p.stock) + ')</option>';
  });

  const formulaVal = prefill && prefill.formula ? esc(prefill.formula) : '';
  const bagsVal = prefill && prefill.bags ? prefill.bags : '';
  const priceVal = prefill && prefill.price ? prefill.price : '';

  const rowHtml =
    '<div id="' + rowId + '" class="fertilizer-item-row bg-slate-50 border border-slate-200 rounded-xl p-3 relative space-y-2">' +
      '<div class="flex items-center justify-between">' +
        '<div class="flex items-center gap-2">' +
          '<span class="text-xs font-bold text-slate-700">สูตรปุ๋ย</span>' +
          '<span class="stock-hint text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 hidden"></span>' +
        '</div>' +
        '<button type="button" onclick="removeFertilizerRow(\'' + rowId + '\')" class="text-red-500 hover:text-red-700 text-xs">' +
          '<i class="fa-solid fa-trash-can"></i> ลบ' +
        '</button>' +
      '</div>' +
      '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">' +
        '<div>' +
          '<input type="text" list="formulaList_' + rowId + '" value="' + formulaVal + '" placeholder="เลือกหรือพิมพ์สูตร..."' +
            ' oninput="onFormulaChange(\'' + rowId + '\')"' +
            ' class="formula-input w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white border-slate-300 focus:outline-none focus:ring-1 focus:ring-emerald-500">' +
          '<datalist id="formulaList_' + rowId + '">' + optionsHtml + '</datalist>' +
        '</div>' +
        '<div class="grid grid-cols-2 gap-2">' +
          '<div>' +
            '<input type="number" inputmode="decimal" min="0.1" step="any" value="' + bagsVal + '" placeholder="จำนวน (กส.)" oninput="calculateTotals()"' +
              ' class="bags-input w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white border-slate-300 focus:outline-none text-center font-semibold">' +
          '</div>' +
          '<div>' +
            '<input type="number" inputmode="decimal" min="0" step="any" value="' + priceVal + '" placeholder="ราคา/กส." oninput="calculateTotals()"' +
              ' class="price-input w-full px-2.5 py-1.5 text-xs border rounded-lg bg-white border-slate-300 focus:outline-none text-right font-semibold">' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="text-right text-xs text-slate-600 font-bold">' +
        'รวมรายการนี้: <span class="row-total text-emerald-700">฿ 0</span>' +
      '</div>' +
    '</div>';
  container.insertAdjacentHTML('beforeend', rowHtml);
  if (prefill) onFormulaChange(rowId, true);
  calculateTotals();
}

function onFormulaChange(rowId, keepPrice) {
  const row = document.getElementById(rowId);
  if (!row) return;
  const val = (row.querySelector('.formula-input').value || '').trim().toLowerCase();
  const hint = row.querySelector('.stock-hint');
  const priceEl = row.querySelector('.price-input');
  const match = products.find(function(p) { return (p.formula || '').trim().toLowerCase() === val; });
  if (match) {
    row.dataset.productId = match.id;
    if (!keepPrice && (!priceEl.value || parseFloat(priceEl.value) === 0) && match.defaultPrice > 0) {
      priceEl.value = match.defaultPrice;
    }
    hint.innerText = 'สต็อก: ' + money(match.stock) + ' ' + (match.unit || 'กส.');
    hint.className = 'stock-hint text-[10px] px-1.5 py-0.5 rounded font-semibold ' +
      (match.stock <= 5 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700');
    calculateTotals();
  } else {
    delete row.dataset.productId;
    hint.classList.add('hidden');
  }
}

function removeFertilizerRow(rowId) {
  if (document.querySelectorAll('.fertilizer-item-row').length <= 1) {
    showToast('ต้องมีรายการปุ๋ยอย่างน้อย 1 แถว', 'warning');
    return;
  }
  const el = document.getElementById(rowId);
  if (el) el.remove();
  calculateTotals();
}

function autoCalcInterestMonths() {
  const dueStr = document.getElementById('dueDate').value;
  if (!dueStr) return;
  const due = parseDateStr(dueStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.max(0, Math.round((due - today) / 86400000));
  const months = Math.max(1, Math.round((diffDays / 30) * 10) / 10);
  const el = document.getElementById('interestMonthsInput');
  if (el) el.value = months;
  calculateTotals();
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
  const afterDiscount = Math.max(0, subtotalAmount - discount);
  const interestRate = Math.max(0, parseFloat(document.getElementById('interestRateInput').value) || 0);
  const interestMonths = Math.max(0, parseFloat(document.getElementById('interestMonthsInput').value) || 0);
  const interestAmount = interestRate > 0 ? Math.round(afterDiscount * (interestRate / 100) * (interestMonths || 1) * 100) / 100 : 0;
  const grandTotal = Math.round((afterDiscount + interestAmount) * 100) / 100;

  document.getElementById('totalBagsDisplay').innerText = money(totalBags) + ' กระสอบ';
  document.getElementById('subtotalDisplay').innerText = '฿ ' + money(subtotalAmount);
  document.getElementById('interestAmountDisplay').innerText = '฿ ' + money(interestAmount);
  document.getElementById('grandTotalDisplay').innerText = '฿ ' + money(grandTotal);

  return {
    totalBags: Math.round(totalBags * 100) / 100,
    subtotalAmount: Math.round(subtotalAmount * 100) / 100,
    discount: Math.round(discount * 100) / 100,
    interestRate: interestRate,
    interestMonths: interestMonths,
    interestAmount: interestAmount,
    grandTotal: grandTotal
  };
}

function selectSeason(val) {
  if (!val) return;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let due = new Date();
  if (val.indexOf('ข้าวนาปี') !== -1) {
    due = new Date(today.getFullYear(), 11, 15);
    if (due < today) due.setFullYear(today.getFullYear() + 1);
  } else if (val.indexOf('ข้าวนาปรัง') !== -1) {
    due = new Date(today.getFullYear(), 4, 15);
    if (due < today) due.setFullYear(today.getFullYear() + 1);
  } else if (val.indexOf('ตัดอ้อย') !== -1) {
    due = new Date(today.getFullYear(), 2, 31);
    if (due < today) due.setFullYear(today.getFullYear() + 1);
  } else {
    due = new Date(today); due.setMonth(today.getMonth() + 6);
  }
  document.getElementById('dueDate').value = toLocalISO(due);
  autoCalcInterestMonths();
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

// ---------- Save / Edit Contract ----------

async function saveContract(mode) {
  // mode: 'print' | 'pdf' | 'save'
  const citizenId = document.getElementById('citizenId').value.replace(/\D/g, '');
  const customerName = document.getElementById('customerName').value.trim();
  const customerPhone = document.getElementById('customerPhone').value.trim();
  const customerAddress = document.getElementById('customerAddress').value.trim();
  const dueDate = document.getElementById('dueDate').value;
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
  if (!dueDate) {
    showToast('กรุณาระบุวันครบกำหนดชำระ', 'error');
    document.getElementById('dueDate').focus();
    return;
  }

  const items = [];
  let missingPrice = false;
  document.querySelectorAll('.fertilizer-item-row').forEach(function(row) {
    const formula = row.querySelector('.formula-input').value.trim();
    const bags = parseFloat(row.querySelector('.bags-input').value) || 0;
    const price = parseFloat(row.querySelector('.price-input').value) || 0;
    if (formula && bags > 0) {
      if (price <= 0) missingPrice = true;
      items.push({
        productId: row.dataset.productId || null,
        formula: formula,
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

  let targetContract;
  if (editingContractId) {
    targetContract = allContracts.find(function(x) { return x.id === editingContractId; });
    if (!targetContract) { editingContractId = null; return; }
    // Restore previous items stock, then deduct new items stock
    await adjustStockForItems(targetContract.items, +1);
    await adjustStockForItems(items, -1);

    targetContract.updatedAt = nowIso;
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
    targetContract.dueDate = dueDate;
    targetContract.notes = notes;
    targetContract.cardPhoto = cardPhotoBase64;
    targetContract.pickupPhoto = pickupPhotoBase64;
    targetContract.signatures = sigCopy;
    targetContract.hasPhotos = !!(cardPhotoBase64 || pickupPhotoBase64 || hasAnySignature(targetContract));
    targetContract.photosSynced = false;
    targetContract.status = computeContractStatus(targetContract);
    if (targetContract.status === 'PAID' && !targetContract.paidAt) targetContract.paidAt = nowIso;
    if (targetContract.status !== 'PAID') targetContract.paidAt = null;

    await saveContractDB(targetContract);
    showToast('อัปเดตสัญญา ' + targetContract.contractNo + ' เรียบร้อย');
  } else {
    await adjustStockForItems(items, -1);
    targetContract = {
      id: 'c_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      contractNo: nextContractNo(now),
      createdAt: nowIso,
      updatedAt: nowIso,
      status: 'PENDING',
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
      dueDate: dueDate,
      notes: notes,
      cardPhoto: cardPhotoBase64,
      pickupPhoto: pickupPhotoBase64,
      signatures: sigCopy,
      hasPhotos: !!(cardPhotoBase64 || pickupPhotoBase64 || sigCopy.buyer || sigCopy.seller || sigCopy.witness),
      photosSynced: false,
      shop: { name: shopSettings.name, address: shopSettings.address }
    };
    await saveContractDB(targetContract);
    allContracts.unshift(targetContract);
    showToast('บันทึกสัญญา ' + targetContract.contractNo + ' สำเร็จแล้ว');
  }

  refreshAllViews();
  pushAndUpdate(targetContract);

  // Auto-sync to Google Drive in background if enabled
  if (shopSettings.autoDriveSync && isDriveConfigured()) {
    syncContractToDrive(targetContract, false);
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
  document.getElementById('dueDate').value = c.dueDate || '';
  document.getElementById('contractNotes').value = c.notes || '';
  document.getElementById('contractDiscount').value = c.discount || '';
  document.getElementById('interestRateInput').value = c.interestRate || '';
  document.getElementById('interestMonthsInput').value = c.interestMonths || '';
  document.getElementById('lateFeeTypeInput').value = c.lateFeeType || 'none';
  document.getElementById('lateFeeValueInput').value = c.lateFeeValue || '';
  onLateFeeTypeChange();

  // Photos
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

  // Signatures
  formSignatures = {
    buyer: (c.signatures && c.signatures.buyer) || null,
    seller: (c.signatures && c.signatures.seller) || null,
    witness: (c.signatures && c.signatures.witness) || null
  };
  renderSignaturePreviews();

  // Items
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
  pickupPhotoBase64 = null;
  cardOcrCanvas = null;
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

async function doPrintHtml(html, onDone) {
  const printContainer = document.getElementById('printArea');
  printContainer.innerHTML = html;
  printContainer.classList.remove('hidden');

  const imgs = Array.from(printContainer.querySelectorAll('img'));
  await Promise.all(imgs.map(function(img) {
    if (img.complete) return Promise.resolve();
    return new Promise(function(res) {
      img.onload = res;
      img.onerror = res;
      setTimeout(res, 1500);
    });
  }));

  let finished = false;
  const done = function() {
    if (finished) return;
    finished = true;
    window.removeEventListener('afterprint', done);
    if (typeof onDone === 'function') onDone();
  };
  window.addEventListener('afterprint', done);

  setTimeout(function() {
    window.print();
    window.addEventListener('focus', function onFocusBack() {
      window.removeEventListener('focus', onFocusBack);
      setTimeout(done, 500);
    }, { once: true });
  }, 250);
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
  document.getElementById('payModalSub').innerText = c.contractNo + ' • ครบกำหนด ' + formatThaiDate(parseDateStr(c.dueDate));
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
  showToast('บันทึกรับชำระ ฿' + money(amount) + ' เรียบร้อย');

  if (shopSettings.autoDriveSync && isDriveConfigured()) {
    syncReceiptToDrive(c, payment, false);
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
  if (!confirm('ลบสัญญา ' + c.contractNo + ' ของ ' + c.customer.name + '?\n(รูปภาพจะถูกลบ และคืนสต็อกปุ๋ยอัตโนมัติ)')) return;
  await adjustStockForItems(c.items, +1);
  c.deleted = true;
  c.cardPhoto = null; c.pickupPhoto = null; c.signatures = null; c.hasPhotos = false; c.photosSynced = false;
  c.updatedAt = new Date().toISOString();
  await saveContractDB(c);
  pushAndUpdate(c);
  refreshAllViews();
  const modal = document.getElementById('customerDetailModal');
  if (!modal.classList.contains('hidden')) {
    if (contracts.some(function(x) { return x.customer.citizenId === c.customer.citizenId; })) openCustomerDetailModal(c.customer.citizenId);
    else closeCustomerModal();
  }
  showToast('ลบสัญญาและคืนสต็อกแล้ว');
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
    const summary = (c.items || []).map(function(it) { return it.formula + ' (' + it.bags + ' กส.)'; }).join(', ');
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
            '<span class="' + (!isPaid ? 'text-amber-700 font-bold' : '') + '">ครบกำหนด: ' + formatThaiDate(parseDateStr(c.dueDate)) + '</span>' +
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
          '<span class="text-[10px] text-slate-400">' + esc(c.contractNo) + ' | ครบ: ' + formatThaiDate(parseDateStr(c.dueDate)) + '</span>' +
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
    const summary = (c.items || []).map(function(it) { return it.formula + ' (' + it.bags + ' กส.)'; }).join(', ');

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
          '<p class="text-[11px] text-slate-500 mt-0.5">ทำสัญญา: ' + formatThaiDate(new Date(c.createdAt)) + ' | กำหนดจ่าย: ' + formatThaiDate(parseDateStr(c.dueDate)) + '</p>' +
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

// ---------- Stock / Product Catalog Tab ----------

function renderStockList() {
  const container = document.getElementById('stockListContainer');
  const trackChk = document.getElementById('trackStockToggle');
  if (trackChk) trackChk.checked = !!shopSettings.trackStock;

  const totalBagsInStock = products.reduce(function(s, p) { return s + (parseFloat(p.stock) || 0); }, 0);
  const lowCount = products.filter(function(p) { return (parseFloat(p.stock) || 0) <= 10; }).length;
  document.getElementById('stockTotalSummary').innerText = money(totalBagsInStock) + ' กระสอบ (' + products.length + ' สูตร)';
  document.getElementById('stockLowSummary').innerText = lowCount > 0 ? 'ใกล้หมด ' + lowCount + ' สูตร' : 'สต็อกปกติ';

  if (products.length === 0) {
    container.innerHTML = '<div class="bg-white rounded-2xl p-6 text-center text-slate-400 text-xs">ยังไม่มีรายการปุ๋ย</div>';
    return;
  }

  let html = '';
  products.forEach(function(p) {
    const isLow = (parseFloat(p.stock) || 0) <= 10;
    html +=
      '<div class="bg-white rounded-2xl p-3.5 shadow-sm border border-slate-200 flex items-center justify-between gap-2">' +
        '<div>' +
          '<div class="font-bold text-slate-800 text-sm flex items-center gap-1.5">' +
            esc(p.formula) +
            (isLow ? '<span class="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded-full">ใกล้หมด</span>' : '') +
          '</div>' +
          '<div class="text-xs text-slate-500 mt-0.5">ราคากลาง: <b class="text-emerald-700">฿' + money(p.defaultPrice) + '</b> / ' + esc(p.unit || 'กระสอบ') + '</div>' +
        '</div>' +
        '<div class="flex items-center gap-1.5">' +
          '<button type="button" onclick="quickAdjustStock(\'' + p.id + '\', -1)" class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm">-</button>' +
          '<span class="min-w-[3.2rem] text-center font-black text-sm ' + (isLow ? 'text-red-600' : 'text-slate-800') + '">' + money(p.stock) + '</span>' +
          '<button type="button" onclick="quickAdjustStock(\'' + p.id + '\', 10)" class="px-2 h-7 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-xs">+10</button>' +
          '<button type="button" onclick="editProduct(\'' + p.id + '\')" class="w-7 h-7 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs"><i class="fa-solid fa-pen"></i></button>' +
          '<button type="button" onclick="deleteProduct(\'' + p.id + '\')" class="w-7 h-7 rounded-lg bg-red-50 text-red-600 border border-red-200 text-xs"><i class="fa-solid fa-trash-can"></i></button>' +
        '</div>' +
      '</div>';
  });
  container.innerHTML = html;
}

function toggleTrackStock(checked) {
  shopSettings.trackStock = !!checked;
  persistSettings();
  showToast(checked ? 'เปิดตัดสต็อกอัตโนมัติแล้ว' : 'ปิดการตัดสต็อกอัตโนมัติ');
}

async function saveProductForm() {
  const formula = document.getElementById('prodFormulaInput').value.trim();
  const price = Math.max(0, parseFloat(document.getElementById('prodPriceInput').value) || 0);
  const stock = Math.max(0, parseFloat(document.getElementById('prodStockInput').value) || 0);
  if (!formula) { showToast('กรุณากรอกชื่อสูตรปุ๋ย', 'error'); return; }

  const now = new Date().toISOString();
  let prod;
  if (editingProductId) {
    prod = allProducts.find(function(x) { return x.id === editingProductId; });
    if (prod) {
      prod.formula = formula;
      prod.defaultPrice = price;
      prod.stock = stock;
      prod.updatedAt = now;
    }
    editingProductId = null;
    document.getElementById('prodSubmitBtn').innerText = 'เพิ่มสูตรปุ๋ย';
  } else {
    prod = {
      id: 'p_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      formula: formula,
      defaultPrice: price,
      stock: stock,
      unit: 'กระสอบ',
      updatedAt: now
    };
    allProducts.push(prod);
  }
  await saveProductDB(prod);
  pushProductCloud(prod);
  document.getElementById('prodFormulaInput').value = '';
  document.getElementById('prodPriceInput').value = '';
  document.getElementById('prodStockInput').value = '';
  refreshAllViews();
  showToast('บันทึกสูตรปุ๋ยแล้ว');
}

function editProduct(id) {
  const p = allProducts.find(function(x) { return x.id === id; });
  if (!p) return;
  editingProductId = id;
  document.getElementById('prodFormulaInput').value = p.formula || '';
  document.getElementById('prodPriceInput').value = p.defaultPrice || '';
  document.getElementById('prodStockInput').value = p.stock || 0;
  document.getElementById('prodSubmitBtn').innerText = 'บันทึกการแก้ไข';
  document.getElementById('prodFormulaInput').focus();
}

async function quickAdjustStock(id, delta) {
  const p = allProducts.find(function(x) { return x.id === id; });
  if (!p) return;
  p.stock = Math.max(0, Math.round(((parseFloat(p.stock) || 0) + delta) * 100) / 100);
  p.updatedAt = new Date().toISOString();
  await saveProductDB(p);
  pushProductCloud(p);
  renderStockList();
}

async function deleteProduct(id) {
  const p = allProducts.find(function(x) { return x.id === id; });
  if (!p || !confirm('ลบสูตรปุ๋ย "' + p.formula + '"?')) return;
  p.deleted = true;
  p.updatedAt = new Date().toISOString();
  await saveProductDB(p);
  pushProductCloud(p);
  refreshAllViews();
  showToast('ลบสูตรปุ๋ยแล้ว');
}

// ---------- Navigation & Settings ----------

function switchTab(tab) {
  const tabs = { form: 'tabForm', dashboard: 'tabDashboard', stock: 'tabStock', customers: 'tabCustomers' };
  const navs = { form: 'navBtnForm', dashboard: 'navBtnDashboard', stock: 'navBtnStock', customers: 'navBtnCustomers' };
  const inactive = 'py-2.5 text-slate-500 font-medium flex flex-col items-center justify-center gap-0.5 border-t-2 border-transparent hover:text-slate-700';
  const active = 'py-2.5 text-emerald-600 font-bold flex flex-col items-center justify-center gap-0.5 border-t-2 border-emerald-600 bg-emerald-50/40';
  Object.keys(tabs).forEach(function(k) {
    document.getElementById(tabs[k]).classList.toggle('hidden', k !== tab);
    const nav = document.getElementById(navs[k]);
    nav.className = (k === tab ? active : inactive) + (k === 'customers' ? ' relative' : '');
  });
  if (tab === 'dashboard') updateDashboard();
  if (tab === 'stock') renderStockList();
  if (tab === 'customers') renderCustomerList();
  window.scrollTo(0, 0);
}

function openSettings() {
  document.getElementById('settingShopName').value = shopSettings.name || '';
  document.getElementById('settingShopAddress').value = shopSettings.address || '';
  document.getElementById('settingDefaultInterest').value = shopSettings.defaultInterestRate || '';
  document.getElementById('settingDefaultLateType').value = shopSettings.defaultLateFeeType || 'none';
  document.getElementById('settingDefaultLateVal').value = shopSettings.defaultLateFeeValue || '';
  document.getElementById('settingDriveUrl').value = shopSettings.driveScriptUrl || '';
  document.getElementById('settingDriveFolder').value = shopSettings.driveFolderName || 'ระบบสินเชื่อปุ๋ยเกษตร';
  document.getElementById('settingAutoDrive').checked = !!shopSettings.autoDriveSync;
  updateSettingsCloudUI();
  document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettings() {
  document.getElementById('settingsModal').classList.add('hidden');
}

function saveShopSettings() {
  shopSettings.name = document.getElementById('settingShopName').value.trim() || 'ร้านเกษตรพัฒนาพาณิชย์';
  shopSettings.address = document.getElementById('settingShopAddress').value.trim() || '';
  shopSettings.defaultInterestRate = Math.max(0, parseFloat(document.getElementById('settingDefaultInterest').value) || 0);
  shopSettings.defaultLateFeeType = document.getElementById('settingDefaultLateType').value || 'none';
  shopSettings.defaultLateFeeValue = Math.max(0, parseFloat(document.getElementById('settingDefaultLateVal').value) || 0);
  persistSettings();
  if (!editingContractId) applyDefaultFinancialsToForm();
  showToast('บันทึกข้อมูลร้านและค่าเริ่มต้นแล้ว');
}

function saveDriveSettings() {
  shopSettings.driveScriptUrl = document.getElementById('settingDriveUrl').value.trim();
  shopSettings.driveFolderName = document.getElementById('settingDriveFolder').value.trim() || 'ระบบสินเชื่อปุ๋ยเกษตร';
  shopSettings.autoDriveSync = !!document.getElementById('settingAutoDrive').checked;
  persistSettings();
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
    info.innerText = 'โปรเจกต์: ' + cfg.projectId + ' | ผู้ใช้: ' + (cloudUser.email || '') + (cloudErr ? ' | ⚠ ' + cloudErr : ' | ซิงค์อัตโนมัติทุกครั้งที่บันทึก');
    actBox.classList.remove('hidden');
    actBox.classList.add('grid');
  }
}

// ---------- Export & Import ----------

function exportCsv() {
  const head = [
    'เลขที่สัญญา', 'วันที่ทำสัญญา', 'ชื่อ-นามสกุล', 'เลขบัตรประชาชน', 'โทรศัพท์', 'ที่อยู่',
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
      c.customer.name,
      asText(c.customer.citizenId),
      asText(c.customer.phone),
      c.customer.address,
      (c.items || []).map(function(i) { return i.formula + ' x' + i.bags + '@' + i.price; }).join(' | '),
      c.totalBags,
      getSubtotalAmount(c),
      c.discount || 0,
      c.interestAmount || 0,
      getContractTotal(c),
      getPaidAmount(c),
      getLateFeeAmount(c),
      getRemainingAmount(c),
      formatThaiDate(parseDateStr(c.dueDate)),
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
  const data = { version: 2, exportedAt: new Date().toISOString(), contracts: allContracts, products: allProducts };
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
      if (Array.isArray(data.products)) {
        for (const p of data.products) {
          if (!p || !p.id) continue;
          const ex = allProducts.find(function(x) { return x.id === p.id; });
          if (!ex) { allProducts.push(p); await saveProductDB(p); }
          else if (new Date(p.updatedAt || 0) > new Date(ex.updatedAt || 0)) { Object.assign(ex, p); await saveProductDB(ex); }
        }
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
