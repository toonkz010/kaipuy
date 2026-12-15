// ============================================================
// js/drive.js — A4 Contract & Receipt Builder, PDF Generator & Google Drive Sync
// ============================================================

const APPS_SCRIPT_CODE = `function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'kaipuy-drive-sync', version: 2 }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var rootName = (payload.rootFolderName || 'ระบบสินเชื่อปุ๋ยเกษตร').trim();
    var rootFolder = getOrCreateFolder_(DriveApp, rootName);
    var safeContract = sanitizeName_(payload.contractNo || 'CONTRACT');
    var safeCustomer = sanitizeName_(payload.customerName || 'ลูกค้า');
    var targetFolder = getOrCreateFolder_(rootFolder, safeContract + ' - ' + safeCustomer);

    var result = { ok: true, folderId: targetFolder.getId(), folderUrl: targetFolder.getUrl(), files: {} };
    var files = payload.files || [];
    for (var i = 0; i < files.length; i++) {
      var item = files[i];
      if (!item || !item.base64 || !item.name) continue;
      var saved = upsertFile_(targetFolder, item.name, item.mimeType || 'application/octet-stream', item.base64);
      result.files[item.key || item.name] = { id: saved.getId(), name: saved.getName(), url: saved.getUrl() };
    }
    return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err) })).setMimeType(ContentService.MimeType.JSON);
  }
}

function getOrCreateFolder_(parent, name) {
  var iter = parent.getFoldersByName(name);
  return iter.hasNext() ? iter.next() : parent.createFolder(name);
}

function upsertFile_(folder, fileName, mimeType, base64Data) {
  var clean = String(base64Data).replace(/^data:[^;]+;base64,/, '');
  var blob = Utilities.newBlob(Utilities.base64Decode(clean), mimeType, fileName);
  var existing = folder.getFilesByName(fileName);
  while (existing.hasNext()) existing.next().setTrashed(true);
  return folder.createFile(blob);
}

function sanitizeName_(str) {
  return String(str || '').replace(/[\\\\/:*?"<>|]/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 60);
}`;

// ---------- A4 Contract HTML Template ----------

function buildContractPrintHtml(contract) {
  const createDate = new Date(contract.createdAt);
  const dueDate = parseDateStr(contract.dueDate);
  const shop = contract.shop || shopSettings;
  const subtotalAmt = getSubtotalAmount(contract);
  const discount = parseFloat(contract.discount) || 0;
  const interestAmt = parseFloat(contract.interestAmount) || 0;
  const interestRate = parseFloat(contract.interestRate) || 0;
  const interestMonths = parseFloat(contract.interestMonths) || 0;
  const grandTotal = getContractTotal(contract);
  const paidAmt = getPaidAmount(contract);
  const remainingAmt = getRemainingAmount(contract);
  const lateFeeAmt = getLateFeeAmount(contract);

  let itemsRows = '';
  (contract.items || []).forEach(function(it, idx) {
    itemsRows +=
      '<tr class="border-b border-black">' +
        '<td class="text-center py-1 border-r border-black">' + (idx + 1) + '</td>' +
        '<td class="py-1 px-2 border-r border-black font-semibold">' + esc(it.formula) + '</td>' +
        '<td class="text-center py-1 border-r border-black">' + esc(it.bags) + '</td>' +
        '<td class="text-right py-1 px-2 border-r border-black">' + money(it.price) + '</td>' +
        '<td class="text-right py-1 px-2 font-bold">' + money(it.subtotal) + '</td>' +
      '</tr>';
  });

  let extraRows = '';
  if (discount > 0 || interestAmt > 0) {
    extraRows +=
      '<tr class="border-t border-black">' +
        '<td colspan="4" class="text-right py-1 px-2 border-r border-black">รวมค่าปุ๋ย:</td>' +
        '<td class="text-right py-1 px-2">฿ ' + money(subtotalAmt) + '</td>' +
      '</tr>';
  }
  if (discount > 0) {
    extraRows +=
      '<tr class="border-t border-black">' +
        '<td colspan="4" class="text-right py-1 px-2 border-r border-black">ส่วนลด:</td>' +
        '<td class="text-right py-1 px-2">- ฿ ' + money(discount) + '</td>' +
      '</tr>';
  }
  if (interestAmt > 0) {
    const rateTxt = interestRate > 0 ? ' (' + interestRate + '%/เดือน' + (interestMonths > 0 ? ' x ' + interestMonths + ' เดือน' : '') + ')' : '';
    extraRows +=
      '<tr class="border-t border-black">' +
        '<td colspan="4" class="text-right py-1 px-2 border-r border-black">ดอกเบี้ย' + rateTxt + ':</td>' +
        '<td class="text-right py-1 px-2">+ ฿ ' + money(interestAmt) + '</td>' +
      '</tr>';
  }

  const cardImgTag = contract.cardPhoto
    ? '<img src="' + contract.cardPhoto + '" class="w-full h-28 object-contain border border-black rounded p-0.5 bg-white">'
    : '<div class="w-full h-28 border border-dashed border-black flex items-center justify-center text-xs text-gray-500">ไม่มีรูปบัตรประชาชน</div>';
  const pickupImgTag = contract.pickupPhoto
    ? '<img src="' + contract.pickupPhoto + '" class="w-full h-28 object-contain border border-black rounded p-0.5 bg-white">'
    : '<div class="w-full h-28 border border-dashed border-black flex items-center justify-center text-xs text-gray-500">ไม่มีรูปตอนรับปุ๋ย</div>';

  const sigs = contract.signatures || {};
  const sigBlock = function(imgData, labelName, roleText) {
    const imgHtml = imgData
      ? '<div class="h-14 flex items-center justify-center mb-1"><img src="' + imgData + '" class="max-h-14 max-w-full object-contain"></div>'
      : '<p class="mb-8 mt-4">ลงชื่อ......................................................</p>';
    return '<div>' + imgHtml + '<p class="font-bold">(' + labelName + ')</p><p class="text-[11px] text-gray-600">' + roleText + '</p></div>';
  };

  let clauseNo = 4;
  let extraClauses = '';
  if (contract.lateFeeType && contract.lateFeeType !== 'none' && (parseFloat(contract.lateFeeValue) || 0) > 0) {
    extraClauses += '<p>' + (clauseNo++) + '. กรณีชำระล่าช้ากว่ากำหนด ผู้ซื้อตกลงชำระค่าปรับล่าช้าอัตรา <b>' + esc(lateFeeLabel(contract.lateFeeType, contract.lateFeeValue)) + '</b></p>';
  }
  if (contract.notes) {
    extraClauses += '<p>' + (clauseNo++) + '. หมายเหตุ: ' + esc(contract.notes) + '</p>';
  }

  let paymentSummaryHtml = '';
  if (paidAmt > 0) {
    paymentSummaryHtml =
      '<div class="border border-black p-2 rounded mb-3 text-xs bg-gray-50 flex justify-between">' +
        '<span>ชำระแล้วสะสม: <b>฿ ' + money(paidAmt) + '</b></span>' +
        (lateFeeAmt > 0 ? '<span>ค่าปรับล่าช้า: <b>฿ ' + money(lateFeeAmt) + '</b></span>' : '') +
        '<span>ยอดคงเหลือ: <b>฿ ' + money(remainingAmt) + '</b></span>' +
      '</div>';
  }

  return (
    '<div class="text-black text-[13px] leading-relaxed font-contract bg-white">' +
      '<div class="text-center pb-2 border-b-2 border-black mb-3">' +
        '<h2 class="text-xl font-bold font-sans">' + esc(shop.name) + '</h2>' +
        '<p class="text-xs text-gray-700">' + esc(shop.address) + '</p>' +
        '<h3 class="text-base font-bold mt-1 tracking-wide underline">สัญญาซื้อขายเชื่อปุ๋ยและหนังสือรับสภาพหนี้</h3>' +
        '<div class="flex justify-between text-xs mt-1 font-semibold">' +
          '<span>เลขที่สัญญา: <b class="font-mono text-sm">' + esc(contract.contractNo) + '</b></span>' +
          '<span>วันที่ทำสัญญา: <b>' + formatThaiDate(createDate) + '</b></span>' +
        '</div>' +
      '</div>' +
      '<div class="space-y-1 mb-2">' +
        '<p>สัญญานี้ทำขึ้นระหว่าง <b>' + esc(shop.name) + '</b> (ซึ่งต่อไปนี้เรียกว่า "ผู้ขาย") ฝ่ายหนึ่ง กับ ' +
          '<b>' + esc(contract.customer.name) + '</b> เลขประจำตัวประชาชน <b>' + esc(formatCid(contract.customer.citizenId)) + '</b> ' +
          'โทรศัพท์ <b>' + esc(contract.customer.phone || '-') + '</b> อยู่บ้านเลขที่ <b>' + esc(contract.customer.address || '-') + '</b> (ซึ่งต่อไปนี้เรียกว่า "ผู้ซื้อ") อีกฝ่ายหนึ่ง</p>' +
        '<p>โดยผู้ซื้อได้ตกลงซื้อปุ๋ยเคมี/ปุ๋ยอินทรีย์เป็นเงินเชื่อจากผู้ขาย และได้รับมอบสินค้าถูกต้องครบถ้วนตามรายการดังต่อไปนี้ไปแล้วในวันทำสัญญา:</p>' +
      '</div>' +
      '<table class="w-full border-collapse border border-black text-xs mb-3">' +
        '<thead>' +
          '<tr class="bg-gray-100 border-b border-black">' +
            '<th class="py-1 border-r border-black w-10">ลำดับ</th>' +
            '<th class="py-1 px-2 border-r border-black text-left">รายการสูตรปุ๋ย</th>' +
            '<th class="py-1 border-r border-black w-20">จำนวน (กส.)</th>' +
            '<th class="py-1 px-2 border-r border-black text-right w-24">ราคา/กส. (บาท)</th>' +
            '<th class="py-1 px-2 text-right w-28">จำนวนเงิน (บาท)</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>' +
          itemsRows +
          extraRows +
          '<tr class="border-t-2 border-black bg-gray-50 font-bold">' +
            '<td colspan="2" class="text-center py-1 border-r border-black">รวมจำนวนกระสอบ</td>' +
            '<td class="text-center py-1 border-r border-black">' + esc(contract.totalBags) + '</td>' +
            '<td class="text-right py-1 px-2 border-r border-black">ยอดเงินรวมทั้งสิ้น:</td>' +
            '<td class="text-right py-1 px-2 text-sm">฿ ' + money(grandTotal) + '</td>' +
          '</tr>' +
          '<tr class="border-t border-black bg-gray-50">' +
            '<td colspan="5" class="py-1.5 px-2 text-center font-bold">(ตัวอักษร: ' + thaiBahtText(grandTotal) + ')</td>' +
          '</tr>' +
        '</tbody>' +
      '</table>' +
      paymentSummaryHtml +
      '<div class="border border-black p-2 rounded mb-3 text-xs space-y-1 bg-gray-50/50">' +
        '<p><b>ข้อตกลงและเงื่อนไขการชำระเงิน:</b></p>' +
        '<p>1. ผู้ซื้อสัญญาว่าจะชำระเงินค่าปุ๋ยข้างต้นเต็มจำนวนให้แก่ผู้ขาย <b>ภายในวันที่ ' + formatThaiDate(dueDate) + '</b></p>' +
        '<p>2. ผู้ซื้อยอมรับว่าได้รับมอบปุ๋ยครบถ้วนและถูกต้องตามสภาพเรียบร้อยแล้ว หากผิดนัดชำระยินยอมให้ดำเนินคดีตามกฎหมาย</p>' +
        '<p>3. ผู้ซื้อยินยอมให้ผู้ขายเก็บรวบรวมและใช้ข้อมูลส่วนบุคคล รวมถึงภาพถ่ายบัตรประชาชน เพื่อวัตถุประสงค์ในการทำสัญญานี้และการติดตามการชำระหนี้เท่านั้น</p>' +
        extraClauses +
      '</div>' +
      '<div class="grid grid-cols-2 gap-4 mb-4">' +
        '<div class="text-center"><span class="block text-[11px] font-bold mb-1">ภาพถ่ายบัตรประชาชนผู้ซื้อ</span>' + cardImgTag + '</div>' +
        '<div class="text-center"><span class="block text-[11px] font-bold mb-1">ภาพถ่ายขณะรับมอบสินค้า</span>' + pickupImgTag + '</div>' +
      '</div>' +
      '<div class="grid grid-cols-3 gap-2 text-center text-xs pt-1">' +
        sigBlock(sigs.buyer, esc(contract.customer.name), 'ผู้ซื้อ / ผู้รับสภาพหนี้') +
        sigBlock(sigs.seller, esc(shop.name), 'ผู้ขาย / ผู้ส่งมอบ') +
        sigBlock(sigs.witness, '..................................................', 'พยาน') +
      '</div>' +
    '</div>'
  );
}

// ---------- A4 Receipt HTML Template ----------

function buildReceiptPrintHtml(contract, payment) {
  const shop = contract.shop || shopSettings;
  const payDate = payment.date ? parseDateStr(payment.date) : new Date(payment.createdAt || Date.now());
  const grandTotal = getContractTotal(contract);
  const paidAmt = getPaidAmount(contract);
  const remainingAmt = getRemainingAmount(contract);
  const methodMap = { cash: 'เงินสด', transfer: 'โอนเงิน / พร้อมเพย์', crop: 'หักค่าผลผลิต', other: 'อื่นๆ' };
  const methodTxt = methodMap[payment.method] || payment.method || 'เงินสด';

  return (
    '<div class="text-black text-[13px] leading-relaxed font-contract bg-white border-2 border-black p-6 rounded">' +
      '<div class="text-center pb-3 border-b-2 border-black mb-4">' +
        '<h2 class="text-xl font-bold font-sans">' + esc(shop.name) + '</h2>' +
        '<p class="text-xs text-gray-700">' + esc(shop.address) + '</p>' +
        '<h3 class="text-lg font-bold mt-2 tracking-wide">ใบเสร็จรับเงิน / ใบสำคัญรับชำระหนี้</h3>' +
        '<div class="flex justify-between text-xs mt-2 font-semibold">' +
          '<span>เลขที่ใบเสร็จ: <b class="font-mono text-sm">' + esc(payment.receiptNo || '-') + '</b></span>' +
          '<span>วันที่รับชำระ: <b>' + formatThaiDate(payDate) + '</b></span>' +
        '</div>' +
      '</div>' +
      '<div class="space-y-1.5 mb-4 text-sm">' +
        '<p>ได้รับเงินจาก: <b>' + esc(contract.customer.name) + '</b> &nbsp; เลขบัตรประชาชน: <b class="font-mono">' + esc(formatCid(contract.customer.citizenId)) + '</b></p>' +
        '<p>ที่อยู่: ' + esc(contract.customer.address || '-') + ' &nbsp; โทร: ' + esc(contract.customer.phone || '-') + '</p>' +
        '<p>อ้างอิงสัญญาเลขที่: <b class="font-mono">' + esc(contract.contractNo) + '</b> (ทำสัญญาเมื่อ ' + formatThaiDate(new Date(contract.createdAt)) + ')</p>' +
      '</div>' +
      '<table class="w-full border-collapse border border-black text-sm mb-4">' +
        '<thead>' +
          '<tr class="bg-gray-100 border-b border-black">' +
            '<th class="py-2 px-3 border-r border-black text-left">รายการ</th>' +
            '<th class="py-2 px-3 border-r border-black w-32">ช่องทางชำระ</th>' +
            '<th class="py-2 px-3 text-right w-36">จำนวนเงิน (บาท)</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>' +
          '<tr class="border-b border-black">' +
            '<td class="py-3 px-3 border-r border-black">รับชำระหนี้ค่าปุ๋ยตามสัญญาเลขที่ ' + esc(contract.contractNo) + (payment.note ? '<div class="text-xs text-gray-600 mt-1">หมายเหตุ: ' + esc(payment.note) + '</div>' : '') + '</td>' +
            '<td class="py-3 px-3 border-r border-black text-center">' + esc(methodTxt) + '</td>' +
            '<td class="py-3 px-3 text-right font-bold text-base">฿ ' + money(payment.amount) + '</td>' +
          '</tr>' +
          '<tr class="bg-gray-50 font-bold">' +
            '<td colspan="3" class="py-2 px-3 text-center">(ตัวอักษร: ' + thaiBahtText(payment.amount) + ')</td>' +
          '</tr>' +
        '</tbody>' +
      '</table>' +
      '<div class="grid grid-cols-3 gap-2 border border-black rounded p-3 mb-8 text-xs text-center bg-gray-50">' +
        '<div><span class="block text-gray-600">ยอดสัญญาทั้งหมด</span><b class="text-sm">฿ ' + money(grandTotal) + '</b></div>' +
        '<div><span class="block text-gray-600">ชำระสะสมรวม</span><b class="text-sm">฿ ' + money(paidAmt) + '</b></div>' +
        '<div><span class="block text-gray-600">ยอดคงเหลือ</span><b class="text-sm">' + (remainingAmt <= 0 ? 'ชำระครบแล้ว (฿0)' : '฿ ' + money(remainingAmt)) + '</b></div>' +
      '</div>' +
      '<div class="grid grid-cols-2 gap-6 text-center text-xs pt-4">' +
        '<div><p class="mb-8">ลงชื่อ..........................................................</p><p class="font-bold">(' + esc(contract.customer.name) + ')</p><p class="text-[11px] text-gray-600">ผู้ชำระเงิน</p></div>' +
        '<div><p class="mb-8">ลงชื่อ..........................................................</p><p class="font-bold">(' + esc(shop.name) + ')</p><p class="text-[11px] text-gray-600">ผู้รับเงิน</p></div>' +
      '</div>' +
    '</div>'
  );
}

// ---------- PDF Generation (html2canvas + jsPDF) ----------

async function renderHtmlToPdf(html) {
  if (typeof html2canvas === 'undefined' || !window.jspdf || !window.jspdf.jsPDF) {
    throw new Error('โหลดตัวสร้าง PDF ไม่สำเร็จ (ต้องต่ออินเทอร์เน็ต)');
  }
  const stage = document.getElementById('pdfRenderStage');
  stage.innerHTML = html;

  // Wait for images inside stage to load
  const imgs = Array.from(stage.querySelectorAll('img'));
  await Promise.all(imgs.map(function(img) {
    if (img.complete) return Promise.resolve();
    return new Promise(function(res) {
      img.onload = res;
      img.onerror = res;
      setTimeout(res, 2000);
    });
  }));

  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const canvas = await html2canvas(stage, {
    scale: isMobile ? 1.5 : 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    scrollX: 0,
    scrollY: 0,
    windowWidth: 794,
    logging: false
  });
  stage.innerHTML = '';

  const imgData = canvas.toDataURL('image/jpeg', 0.92);
  const jpgBlob = await new Promise(function(resolve) {
    canvas.toBlob(function(b) { resolve(b); }, 'image/jpeg', 0.92);
  });

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2;

  let drawW = maxW;
  let drawH = (canvas.height * drawW) / canvas.width;
  if (drawH > maxH) {
    const ratio = maxH / drawH;
    drawW = drawW * ratio;
    drawH = maxH;
  }
  const offsetX = (pageW - drawW) / 2;
  pdf.addImage(imgData, 'JPEG', offsetX, margin, drawW, drawH);

  const dataUri = pdf.output('datauristring');
  const base64 = dataUri.split(',')[1];
  const blob = pdf.output('blob');
  return { base64: base64, blob: blob, dataUri: dataUri, jpgBlob: jpgBlob, jpgDataUrl: imgData };
}

async function downloadContractPdf(contract) {
  if (!contract) return;
  showToast('กำลังสร้างไฟล์ PDF สัญญา...', 'info');
  try {
    await ensurePhotos(contract);
    const html = buildContractPrintHtml(contract);
    const pdf = await renderHtmlToPdf(html);
    downloadFile(contract.contractNo + '_' + (contract.customer.name || 'สัญญา') + '.pdf', pdf.blob, 'application/pdf');
    showToast('ดาวน์โหลด PDF สัญญาเรียบร้อย');
  } catch (e) {
    console.error(e);
    showToast('สร้าง PDF ไม่สำเร็จ: ' + (e.message || e), 'error');
  }
}

async function downloadReceiptPdf(contract, payment) {
  if (!contract || !payment) return;
  showToast('กำลังสร้างไฟล์ PDF ใบเสร็จ...', 'info');
  try {
    const html = buildReceiptPrintHtml(contract, payment);
    const pdf = await renderHtmlToPdf(html);
    downloadFile((payment.receiptNo || 'receipt') + '_' + contract.contractNo + '.pdf', pdf.blob, 'application/pdf');
    showToast('ดาวน์โหลด PDF ใบเสร็จเรียบร้อย');
  } catch (e) {
    console.error(e);
    showToast('สร้าง PDF ไม่สำเร็จ: ' + (e.message || e), 'error');
  }
}

// ---------- Google Drive Sync via Google Apps Script ----------

function isDriveConfigured() {
  return !!(shopSettings.driveScriptUrl && shopSettings.driveScriptUrl.trim().startsWith('http'));
}

async function postToDriveScript(payload) {
  const url = (shopSettings.driveScriptUrl || '').trim();
  if (!url) throw new Error('ยังไม่ได้ตั้งค่า Google Apps Script URL');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch (e) {
    throw new Error('สคริปต์ตอบกลับไม่ถูกต้อง (ตรวจสิทธิ์ Deploy เป็น Anyone)');
  }
  if (!data.ok) throw new Error(data.error || 'อัปโหลดไม่สำเร็จ');
  return data;
}

async function syncContractToDrive(contract, silent) {
  if (!contract || !isDriveConfigured()) {
    if (!silent) showToast('กรุณาตั้งค่า Google Drive URL ในหน้าตั้งค่าก่อน', 'warning');
    return false;
  }
  if (!silent) showToast('กำลังสร้าง PDF และอัปโหลดขึ้น Google Drive...', 'info');
  try {
    await ensurePhotos(contract);
    const pdf = await renderHtmlToPdf(buildContractPrintHtml(contract));
    const files = [
      {
        key: 'contractPdf',
        name: contract.contractNo + '_สัญญา.pdf',
        mimeType: 'application/pdf',
        base64: pdf.base64
      }
    ];
    if (contract.cardPhoto) {
      files.push({
        key: 'cardPhoto',
        name: contract.contractNo + '_บัตรประชาชน.jpg',
        mimeType: 'image/jpeg',
        base64: contract.cardPhoto
      });
    }
    if (contract.pickupPhoto) {
      files.push({
        key: 'pickupPhoto',
        name: contract.contractNo + '_รูปรับปุ๋ย.jpg',
        mimeType: 'image/jpeg',
        base64: contract.pickupPhoto
      });
    }

    const res = await postToDriveScript({
      rootFolderName: shopSettings.driveFolderName || 'ระบบสินเชื่อปุ๋ยเกษตร',
      contractNo: contract.contractNo,
      customerName: contract.customer ? contract.customer.name : '',
      files: files
    });

    contract.driveSync = {
      folderUrl: res.folderUrl || null,
      pdfUrl: res.files && res.files.contractPdf ? res.files.contractPdf.url : null,
      cardPhotoUrl: res.files && res.files.cardPhoto ? res.files.cardPhoto.url : null,
      pickupPhotoUrl: res.files && res.files.pickupPhoto ? res.files.pickupPhoto.url : null,
      syncedAt: new Date().toISOString()
    };
    contract.updatedAt = new Date().toISOString();
    await saveContractDB(contract);
    pushAndUpdate(contract);
    if (typeof refreshAllViews === 'function') refreshAllViews();
    if (!silent) showToast('ซิงค์รูปและ PDF ขึ้น Google Drive สำเร็จ!');
    return true;
  } catch (e) {
    console.error('syncContractToDrive', e);
    if (!silent) showToast('ซิงค์ Drive ไม่สำเร็จ: ' + (e.message || e), 'error');
    return false;
  }
}

async function syncReceiptToDrive(contract, payment, silent) {
  if (!contract || !payment || !isDriveConfigured()) return false;
  try {
    const pdf = await renderHtmlToPdf(buildReceiptPrintHtml(contract, payment));
    const res = await postToDriveScript({
      rootFolderName: shopSettings.driveFolderName || 'ระบบสินเชื่อปุ๋ยเกษตร',
      contractNo: contract.contractNo,
      customerName: contract.customer ? contract.customer.name : '',
      files: [{
        key: 'receiptPdf',
        name: (payment.receiptNo || 'receipt') + '_ใบเสร็จ.pdf',
        mimeType: 'application/pdf',
        base64: pdf.base64
      }]
    });
    if (res.files && res.files.receiptPdf) {
      payment.driveUrl = res.files.receiptPdf.url;
      contract.updatedAt = new Date().toISOString();
      await saveContractDB(contract);
      pushAndUpdate(contract);
    }
    if (!silent) showToast('ส่งใบเสร็จ PDF ขึ้น Google Drive แล้ว');
    return true;
  } catch (e) {
    console.error('syncReceiptToDrive', e);
    if (!silent) showToast('ส่งใบเสร็จไป Drive ไม่สำเร็จ: ' + (e.message || e), 'warning');
    return false;
  }
}

async function syncAllUnsyncedToDrive() {
  if (!isDriveConfigured()) {
    showToast('กรุณาใส่ Google Apps Script URL และบันทึกก่อน', 'warning');
    return;
  }
  const pending = contracts.filter(function(c) { return !c.driveSync || !c.driveSync.syncedAt; });
  if (pending.length === 0) {
    showToast('ซิงค์ครบทุกสัญญาแล้ว');
    return;
  }
  showToast('กำลังซิงค์ ' + pending.length + ' สัญญาขึ้น Google Drive...', 'info');
  let okCount = 0;
  for (const c of pending) {
    const ok = await syncContractToDrive(c, true);
    if (ok) okCount++;
  }
  showToast('ซิงค์ขึ้น Google Drive สำเร็จ ' + okCount + '/' + pending.length + ' สัญญา');
}

async function testDriveConnection() {
  const url = (document.getElementById('settingDriveUrl').value || '').trim();
  if (!url) { showToast('กรุณาวาง Web App URL ก่อน', 'warning'); return; }
  showToast('กำลังทดสอบการเชื่อมต่อ Google Drive...', 'info');
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (data && data.ok) showToast('เชื่อมต่อ Google Drive สำเร็จ! พร้อมใช้งาน');
    else showToast('สคริปต์ตอบกลับไม่ถูกต้อง', 'error');
  } catch (e) {
    showToast('เชื่อมต่อไม่ได้ ตรวจสอบ URL และการ Deploy (Anyone)', 'error');
  }
}

function copyAppsScriptCode() {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(APPS_SCRIPT_CODE)
      .then(function() { showToast('คัดลอกโค้ด Apps Script แล้ว'); })
      .catch(function() { fallbackCopy(APPS_SCRIPT_CODE); });
  } else {
    fallbackCopy(APPS_SCRIPT_CODE);
  }
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  showToast('คัดลอกโค้ด Apps Script แล้ว');
}
