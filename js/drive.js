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

// ============================================================
// A4 DOCUMENT DESIGN STANDARDS (Prominent Table & Large Auto-Flex Photos)
// - Font: THSarabunNew (regular 400 & bold 700), never letter-spaced
// - Page Lock: 210x297mm (794x1122px) flex column, fits strictly on 1 A4 page
// - Header & Legal Prose: Compact sizing (13-14.5px) so Table & Photos dominate
// - Table: 1.5px outer/header border, 1px solid #333 inner grid, #f0f0f0 only on header & totals
// - Auto-Compact Mode: .compact-table activates automatically when items >= 5
// - Photos: flex: 1 1 auto (min 110px, max 300px), 1px dashed #999, #fafafa bg, object-fit: contain
// - Signatures: CSS Grid repeat(3, 1fr), centered, equal-width CSS dotted borders (130px)
// ============================================================

function formatThaiDateWithTime(d) {
  if (!d || isNaN(d.getTime())) return '-';
  const z = function(n) { return String(n).padStart(2, '0'); };
  return formatThaiDate(d) + ' เวลา ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ' น.';
}

function buildContractPrintHtml(contract) {
  const createDate = new Date(contract.createdAt);
  const dueDate = parseDateStr(contract.dueDate);
  const shop = contract.shop || shopSettings;
  const shopContact = formatShopContactLine(shop);
  const sellerDisplayName = (shop.sellerName && shop.sellerName.trim()) ? shop.sellerName.trim() : shop.name;
  const sellerPartyHtml = (shop.sellerName && shop.sellerName.trim())
    ? '<b>' + esc(shop.name) + '</b> โดย <b>' + esc(shop.sellerName.trim()) + '</b>'
    : '<b>' + esc(shop.name) + '</b>';
  const saleTypeLabel = contract.saleType === 'cash' ? 'เงินสด' : 'เงินเซ็นต์ (เชื่อ)';
  const subtotalAmt = getSubtotalAmount(contract);
  const discount = parseFloat(contract.discount) || 0;
  const interestAmt = parseFloat(contract.interestAmount) || 0;
  const grandTotal = getContractTotal(contract);
  const paidAmt = getPaidAmount(contract);
  const remainingAmt = getRemainingAmount(contract);
  const lateFeeAmt = getLateFeeAmount(contract);
  const dueDisplay = contract.dueSeason ? ('ช่วง' + esc(contract.dueSeason)) : ('ภายในวันที่ ' + formatThaiDate(dueDate));

  const items = contract.items || [];
  const isCompact = items.length >= 5;
  let itemsRows = '';
  items.forEach(function(it, idx) {
    const brandHtml = it.brand ? ' <span style="font-weight:400;color:#475569;">(' + esc(it.brand) + ')</span>' : '';
    itemsRows +=
      '<tr>' +
        '<td class="item-idx" style="text-align:center;padding:3px 4px 6px 4px;font-size:14.5px;">' + (idx + 1) + '</td>' +
        '<td class="item-formula" style="padding:3px 8px 6px 8px;font-size:16.5px;font-weight:700;">' + esc(it.formula) + brandHtml + '</td>' +
        '<td class="item-qty" style="text-align:center;padding:2px 6px 5px 6px;font-size:20px;font-weight:700;white-space:nowrap;color:#000;">' + esc(it.bags) + '</td>' +
        '<td class="item-price" style="text-align:right;padding:3px 8px 6px 8px;font-size:16.5px;font-weight:700;white-space:nowrap;">' + money(it.price) + '</td>' +
        '<td class="item-sub" style="text-align:right;padding:3px 8px 6px 8px;font-size:16.5px;font-weight:700;white-space:nowrap;">' + money(it.subtotal) + '</td>' +
      '</tr>';
  });

  let extraRows = '';
  if (discount > 0 || interestAmt > 0) {
    extraRows +=
      '<tr>' +
        '<td colspan="4" style="text-align:right;padding:3px 8px 6px 8px;font-size:15.5px;">รวมค่าปุ๋ย:</td>' +
        '<td style="text-align:right;padding:3px 8px 6px 8px;font-size:16px;white-space:nowrap;">฿ ' + money(subtotalAmt) + '</td>' +
      '</tr>';
  }
  if (discount > 0) {
    extraRows +=
      '<tr>' +
        '<td colspan="4" style="text-align:right;padding:3px 8px 6px 8px;font-size:15.5px;">หักส่วนลด:</td>' +
        '<td style="text-align:right;padding:3px 8px 6px 8px;font-size:16px;white-space:nowrap;">- ฿ ' + money(discount) + '</td>' +
      '</tr>';
  }
  if (interestAmt > 0) {
    extraRows +=
      '<tr>' +
        '<td colspan="4" style="text-align:right;padding:3px 8px 6px 8px;font-size:15.5px;">ดอกเบี้ยตามข้อตกลง:</td>' +
        '<td style="text-align:right;padding:3px 8px 6px 8px;font-size:16px;white-space:nowrap;">+ ฿ ' + money(interestAmt) + '</td>' +
      '</tr>';
  }

  const cardImgTag = contract.cardPhoto
    ? '<div class="a4-photo-body" style="background:#fff;"><img src="' + contract.cardPhoto + '" alt="รูปบัตรประชาชน"></div>'
    : '<div class="a4-photo-body"><span style="font-size:14.5px;color:#94a3b8;">ไม่มีรูปบัตรประชาชน</span></div>';
  const pickupImgTag = contract.pickupPhoto
    ? '<div class="a4-photo-body" style="background:#fff;"><img src="' + contract.pickupPhoto + '" alt="รูปขณะรับมอบสินค้า"></div>'
    : '<div class="a4-photo-body"><span style="font-size:14.5px;color:#94a3b8;">ไม่มีรูปขณะรับมอบสินค้า</span></div>';

  const sigs = contract.signatures || {};
  const sigBlock = function(imgData, rawName, roleText, isBlankLine) {
    const cleanName = String(rawName || '');
    const len = cleanName.length;
    const nameFontSize = len > 32 ? '13px' : (len > 24 ? '14px' : '15px');
    const sigVisual = imgData
      ? '<div style="height:32px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:2px;"><img src="' + imgData + '" style="max-height:30px;max-width:90%;object-fit:contain;"></div>'
      : '<div style="height:26px;"></div>';
    const nameContent = isBlankLine
      ? '(<span style="display:inline-block;width:118px;border-bottom:1px dotted #000;height:11px;vertical-align:bottom;"></span>)'
      : '(' + esc(cleanName) + ')';
    return (
      '<div style="text-align:center;">' +
        sigVisual +
        '<div style="font-size:14.5px;color:#1e293b;white-space:nowrap;margin-bottom:4px;line-height:1.3;">ลงชื่อ <span style="display:inline-block;width:128px;border-bottom:1px dotted #000;height:11px;vertical-align:bottom;"></span></div>' +
        '<div style="font-weight:700;font-size:' + nameFontSize + ';line-height:1.38;white-space:nowrap;">' + nameContent + '</div>' +
        '<div style="font-size:13.5px;color:#334155;margin-top:3px;line-height:1.3;white-space:nowrap;">' + roleText + '</div>' +
      '</div>'
    );
  };

  let clauseNo = 4;
  let extraClauses = '';
  if (contract.lateFeeType && contract.lateFeeType !== 'none' && (parseFloat(contract.lateFeeValue) || 0) > 0) {
    extraClauses += '<p style="margin:0 0 2px 0;">' + (clauseNo++) + '. กรณีผิดนัดชำระเกินกำหนด ผู้ซื้อตกลงชำระค่าปรับล่าช้าอัตรา <b>' + esc(lateFeeLabel(contract.lateFeeType, contract.lateFeeValue)) + '</b> นับแต่วันถัดจากวันครบกำหนดจนกว่าจะชำระครบถ้วน</p>';
  }
  if (contract.notes) {
    extraClauses += '<p style="margin:0;">' + (clauseNo++) + '. หมายเหตุ: ' + esc(contract.notes) + '</p>';
  }

  let paymentSummaryHtml = '';
  if (paidAmt > 0) {
    paymentSummaryHtml =
      '<div style="flex-shrink:0;border:1px solid #888;padding:3px 10px 6px 10px;border-radius:4px;margin-bottom:7px;font-size:14px;background:#fafafa;display:flex;justify-content:space-between;">' +
        '<span>ชำระแล้วสะสม: <b>฿ ' + money(paidAmt) + '</b></span>' +
        (lateFeeAmt > 0 ? '<span>ค่าปรับล่าช้า: <b>฿ ' + money(lateFeeAmt) + '</b></span>' : '') +
        '<span>ยอดคงเหลือสุทธิ: <b>฿ ' + money(remainingAmt) + '</b></span>' +
      '</div>';
  }

  return (
    '<div class="font-sarabun-doc a4-contract-page" style="color:#111;background:#fff;">' +

      '<!-- 1. หัวเอกสารแบบ 2 ฝั่ง ซ้าย-ขวา (สะอาดตา ไม่รก) + ชื่อสัญญาตรงกลาง -->' +
      '<div style="flex-shrink:0;display:flex;justify-content:space-between;align-items:flex-end;gap:14px;padding-bottom:7px;border-bottom:1px solid #64748b;margin-bottom:6px;">' +
        '<div style="text-align:left;min-width:0;flex:1;">' +
          '<div style="font-size:21px;font-weight:700;line-height:1.25;color:#0f172a;">' + esc(shop.name) + '</div>' +
          (shopContact ? '<div style="font-size:13.5px;color:#475569;margin-top:2px;line-height:1.3;">' + esc(shopContact) + '</div>' : '') +
        '</div>' +
        '<div style="text-align:right;flex-shrink:0;font-size:14px;line-height:1.38;color:#334155;">' +
          '<div>เลขที่สัญญา: <b style="font-size:15px;color:#000;">' + esc(contract.contractNo) + '</b></div>' +
          '<div>วันที่ทำสัญญา: <b style="color:#000;">' + formatThaiDateWithTime(createDate) + '</b></div>' +
        '</div>' +
      '</div>' +
      '<div style="flex-shrink:0;text-align:center;font-size:19.5px;font-weight:700;line-height:1.3;margin:1px 0 6px 0;color:#000;">สัญญาซื้อขายเชื่อปุ๋ยและหนังสือรับสภาพหนี้</div>' +

      '<!-- 2. บล็อกข้อมูลคู่สัญญาแบบเป็นระเบียบ (ผู้ขาย / ผู้ซื้อ / ที่อยู่) อ่านง่าย ไม่ติดกันเป็นพืด -->' +
      '<div style="flex-shrink:0;border:1px solid #cbd5e1;border-radius:4px;background:#f8fafc;padding:6px 11px 8px 11px;margin-bottom:6px;font-size:15px;line-height:1.38;">' +
        '<div style="display:flex;justify-content:space-between;gap:12px;margin-bottom:2px;">' +
          '<div style="min-width:0;flex:1;"><span style="color:#475569;">ผู้ขาย:</span> ' + sellerPartyHtml + '</div>' +
          '<div style="flex-shrink:0;white-space:nowrap;"><span style="color:#475569;">ประเภท:</span> <b>ราคา' + saleTypeLabel + '</b></div>' +
        '</div>' +
        '<div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:2px;">' +
          '<div style="min-width:0;flex:1;"><span style="color:#475569;">ผู้ซื้อ:</span> <b>' + esc(contract.customer.name) + '</b></div>' +
          '<div style="flex-shrink:0;white-space:nowrap;"><span style="color:#475569;">บัตรประชาชน:</span> <b>' + esc(formatCid(contract.customer.citizenId)) + '</b> &nbsp;<span style="color:#475569;">โทร:</span> <b>' + esc(contract.customer.phone || '-') + '</b></div>' +
        '</div>' +
        '<div><span style="color:#475569;">ที่อยู่ผู้ซื้อ:</span> ' + esc(contract.customer.address || '-') + '</div>' +
      '</div>' +
      '<div style="flex-shrink:0;font-size:14.5px;line-height:1.35;margin-bottom:6px;color:#1e293b;">คู่สัญญาทั้งสองฝ่ายตกลงซื้อขายปุ๋ยและผู้ซื้อได้รับมอบสินค้าครบถ้วนถูกต้องแล้ว ดังรายการต่อไปนี้:</div>' +

      '<!-- 3. ตารางรายการปุ๋ย (สัดส่วนมาตรฐาน A4 เส้น 1px คมเท่ากันทั้งตาราง, Auto-Compact เมื่อ >= 5 รายการ) -->' +
      '<table class="a4-table' + (isCompact ? ' compact-table' : '') + '" style="flex-shrink:0;margin-bottom:8px;">' +
        '<thead>' +
          '<tr style="background:#f1f5f9;">' +
            '<th style="padding:3px 4px 6px 4px;text-align:center;width:7%;font-size:14.5px;font-weight:700;white-space:nowrap;">ลำดับ</th>' +
            '<th style="padding:3px 8px 6px 8px;text-align:left;width:41%;font-size:14.5px;font-weight:700;white-space:nowrap;">รายการสูตรปุ๋ย / ยี่ห้อ</th>' +
            '<th style="padding:3px 6px 6px 6px;text-align:center;width:16%;font-size:14.5px;font-weight:700;white-space:nowrap;">จำนวน (กส.)</th>' +
            '<th style="padding:3px 8px 6px 8px;text-align:right;width:16%;font-size:14.5px;font-weight:700;white-space:nowrap;">ราคา/กส.</th>' +
            '<th style="padding:3px 8px 6px 8px;text-align:right;width:20%;font-size:14.5px;font-weight:700;white-space:nowrap;">จำนวนเงิน (บาท)</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>' +
          itemsRows +
          extraRows +
          '<tr style="background:#f1f5f9;font-weight:700;">' +
            '<td colspan="2" class="total-label" style="text-align:center;padding:4px 8px 6px 8px;font-size:15.5px;">รวมจำนวนกระสอบทั้งสิ้น</td>' +
            '<td class="total-bags-val" style="text-align:center;padding:2px 6px 5px 6px;font-size:20px;font-weight:700;white-space:nowrap;color:#000;">' + esc(contract.totalBags) + ' <span style="font-size:14.5px;">กส.</span></td>' +
            '<td class="total-label" style="text-align:right;padding:4px 8px 6px 4px;font-size:14.5px;white-space:nowrap;">ยอดรวมสุทธิ:</td>' +
            '<td class="total-grand-val" style="text-align:right;padding:2px 8px 5px 8px;font-size:18.5px;font-weight:700;white-space:nowrap;">฿ ' + money(grandTotal) + '</td>' +
          '</tr>' +
          '<tr style="background:#fafafa;">' +
            '<td colspan="5" class="total-baht-row" style="padding:3px 8px 5px 8px;text-align:center;font-weight:700;font-size:14.5px;">( ตัวอักษร: ' + thaiBahtText(grandTotal) + ' )</td>' +
          '</tr>' +
        '</tbody>' +
      '</table>' +

      paymentSummaryHtml +

      '<!-- 4. กล่องข้อตกลงและเงื่อนไข (14.5px line-height 1.38 อ่านชัด สระไทยไม่ชนกัน) -->' +
      '<div style="flex-shrink:0;border:1px solid #94a3b8;padding:6px 11px 8px 11px;border-radius:4px;margin-bottom:8px;font-size:14.5px;line-height:1.38;background:#fafafa;">' +
        '<div style="margin-bottom:3px;font-weight:700;font-size:15px;line-height:1.3;">ข้อตกลงและเงื่อนไขการรับสภาพหนี้:</div>' +
        '<p style="margin:0 0 3px 0;">1. ผู้ซื้อรับสภาพว่าเป็นหนี้ค่าปุ๋ยตามจำนวนเงินข้างต้นจริง และสัญญาว่าจะชำระคืนให้แก่ผู้ขายจนครบถ้วน <b>' + dueDisplay + '</b></p>' +
        '<p style="margin:0 0 3px 0;">2. ผู้ซื้อได้รับมอบปุ๋ยตามรายการข้างต้นครบถ้วนถูกต้องแล้ว หากผิดนัดไม่ชำระตามกำหนด ยินยอมให้ผู้ขายติดตามทวงถามและดำเนินคดีตามกฎหมายได้ทันที โดยผู้ซื้อรับผิดชอบค่าใช้จ่ายและค่าธรรมเนียมศาลทั้งหมด</p>' +
        '<p style="margin:0;' + (extraClauses ? 'margin-bottom:3px;' : '') + '">3. ผู้ซื้อยินยอมให้ผู้ขายเก็บรวบรวมและใช้ข้อมูลส่วนบุคคล ภาพถ่ายบัตรประชาชน และภาพถ่ายขณะรับมอบสินค้า เพื่อเป็นหลักฐานประกอบสัญญาและการติดตามชำระหนี้เท่านั้น (ตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล)</p>' +
        extraClauses +
      '</div>' +

      '<!-- 5. กรอบรูปถ่าย (ยืด-หดอัตโนมัติตามพื้นที่ที่เหลือ flex: 1 1 auto, min 110px, max 300px) -->' +
      '<div class="a4-photo-grid">' +
        '<div class="a4-photo-card">' +
          '<div style="flex-shrink:0;background:#f0f0f0;border-bottom:1px dashed #999;padding:3px 8px 6px 8px;text-align:center;font-size:14.5px;font-weight:700;">ภาพถ่ายบัตรประชาชนผู้ซื้อ</div>' +
          cardImgTag +
        '</div>' +
        '<div class="a4-photo-card">' +
          '<div style="flex-shrink:0;background:#f0f0f0;border-bottom:1px dashed #999;padding:3px 8px 6px 8px;text-align:center;font-size:14.5px;font-weight:700;">ภาพถ่ายขณะรับมอบสินค้า</div>' +
          pickupImgTag +
        '</div>' +
      '</div>' +

      '<!-- 6. ช่องลงลายมือชื่อ 3 คอลัมน์เท่ากัน กระชับ ไม่เบียดรูป -->' +
      '<div style="flex-shrink:0;display:grid;grid-template-columns:repeat(3,1fr);gap:14px;padding-top:2px;">' +
        sigBlock(sigs.buyer, contract.customer.name, 'ผู้ซื้อ / ผู้รับสภาพหนี้', false) +
        sigBlock(sigs.seller, sellerDisplayName, 'ผู้ขาย / ผู้ส่งมอบ', false) +
        sigBlock(sigs.witness, '', 'พยาน', true) +
      '</div>' +
    '</div>'
  );
}

// ---------- A4 Receipt HTML Template (Matching Clean Professional Standards) ----------

function buildReceiptPrintHtml(contract, payment) {
  const shop = contract.shop || shopSettings;
  const shopContact = formatShopContactLine(shop);
  const sellerDisplayName = (shop.sellerName && shop.sellerName.trim()) ? shop.sellerName.trim() : shop.name;
  const payTimeDate = payment.createdAt ? new Date(payment.createdAt) : (payment.date ? parseDateStr(payment.date) : new Date());
  const payDateDisplay = payment.createdAt ? formatThaiDateWithTime(payTimeDate) : formatThaiDate(payTimeDate);
  const grandTotal = getContractTotal(contract);
  const paidAmt = getPaidAmount(contract);
  const remainingAmt = getRemainingAmount(contract);
  const methodMap = { cash: 'เงินสด', transfer: 'โอนเงิน / พร้อมเพย์', crop: 'หักค่าผลผลิต', other: 'อื่นๆ' };
  const methodTxt = methodMap[payment.method] || payment.method || 'เงินสด';

  return (
    '<div class="font-sarabun-doc" style="color:#111;font-size:16.5px;line-height:1.45;background:#fff;border:1px solid #334155;padding:20px 24px;border-radius:4px;">' +
      '<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:14px;padding-bottom:8px;border-bottom:1px solid #64748b;margin-bottom:8px;">' +
        '<div style="text-align:left;min-width:0;flex:1;">' +
          '<div style="font-size:22px;font-weight:700;line-height:1.25;color:#0f172a;">' + esc(shop.name) + '</div>' +
          (shopContact ? '<div style="font-size:14.5px;color:#475569;margin-top:2px;line-height:1.3;">' + esc(shopContact) + '</div>' : '') +
        '</div>' +
        '<div style="text-align:right;flex-shrink:0;font-size:15px;line-height:1.4;color:#334155;">' +
          '<div>เลขที่ใบเสร็จ: <b style="font-size:16px;color:#000;">' + esc(payment.receiptNo || '-') + '</b></div>' +
          '<div>วันที่รับชำระ: <b style="color:#000;">' + payDateDisplay + '</b></div>' +
        '</div>' +
      '</div>' +
      '<div style="text-align:center;font-size:21px;font-weight:700;line-height:1.3;margin:2px 0 10px 0;color:#000;">ใบเสร็จรับเงิน / ใบสำคัญรับชำระหนี้</div>' +
      '<div style="margin-bottom:12px;font-size:16.5px;line-height:1.48;">' +
        '<p style="margin:0 0 4px 0;">ได้รับเงินจาก: <b style="white-space:nowrap;">' + esc(contract.customer.name) + '</b> &nbsp; เลขประจำตัวประชาชน: <b style="white-space:nowrap;">' + esc(formatCid(contract.customer.citizenId)) + '</b></p>' +
        '<p style="margin:0 0 4px 0;">ที่อยู่: ' + esc(contract.customer.address || '-') + ' &nbsp; โทรศัพท์: <span style="white-space:nowrap;">' + esc(contract.customer.phone || '-') + '</span></p>' +
        '<p style="margin:0;">อ้างอิงสัญญาเลขที่: <b style="white-space:nowrap;">' + esc(contract.contractNo) + '</b> (ทำสัญญาเมื่อ ' + formatThaiDateWithTime(new Date(contract.createdAt)) + ')</p>' +
      '</div>' +
      '<table class="a4-table" style="margin-bottom:14px;">' +
        '<thead>' +
          '<tr style="background:#f1f5f9;">' +
            '<th style="padding:5px 8px 8px 8px;text-align:left;width:54%;font-size:16px;font-weight:700;white-space:nowrap;">รายการ</th>' +
            '<th style="padding:5px 8px 8px 8px;text-align:center;width:22%;font-size:16px;font-weight:700;white-space:nowrap;">ช่องทางชำระ</th>' +
            '<th style="padding:5px 8px 8px 8px;text-align:right;width:24%;font-size:16px;font-weight:700;white-space:nowrap;">จำนวนเงิน (บาท)</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>' +
          '<tr>' +
            '<td style="padding:7px 8px 10px 8px;font-size:16.5px;">รับชำระหนี้ค่าปุ๋ยตามสัญญาเลขที่ <span style="white-space:nowrap;">' + esc(contract.contractNo) + '</span>' + (payment.note ? '<div style="font-size:15px;color:#475569;margin-top:2px;">หมายเหตุ: ' + esc(payment.note) + '</div>' : '') + '</td>' +
            '<td style="padding:7px 8px 10px 8px;text-align:center;font-size:16.5px;white-space:nowrap;">' + esc(methodTxt) + '</td>' +
            '<td style="padding:6px 8px 10px 8px;text-align:right;font-weight:700;font-size:20px;white-space:nowrap;">฿ ' + money(payment.amount) + '</td>' +
          '</tr>' +
          '<tr style="background:#f1f5f9;font-weight:700;">' +
            '<td colspan="3" style="padding:5px 8px 8px 8px;text-align:center;font-size:16.5px;">( ตัวอักษร: ' + thaiBahtText(payment.amount) + ' )</td>' +
          '</tr>' +
        '</tbody>' +
      '</table>' +
      '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;border:1px solid #94a3b8;border-radius:4px;padding:8px 12px 10px 12px;margin-bottom:22px;font-size:15.5px;text-align:center;background:#fafafa;">' +
        '<div><span style="display:block;color:#475569;font-size:14.5px;">ยอดสัญญาทั้งหมด</span><b style="font-size:18px;">฿ ' + money(grandTotal) + '</b></div>' +
        '<div><span style="display:block;color:#475569;font-size:14.5px;">ชำระสะสมรวม</span><b style="font-size:18px;">฿ ' + money(paidAmt) + '</b></div>' +
        '<div><span style="display:block;color:#475569;font-size:14.5px;">ยอดคงเหลือ</span><b style="font-size:18px;">' + (remainingAmt <= 0 ? 'ชำระครบแล้ว (฿0)' : '฿ ' + money(remainingAmt)) + '</b></div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:24px;text-align:center;font-size:16px;padding-top:10px;">' +
        '<div><div style="height:40px;"></div><div style="margin-bottom:4px;">ลงชื่อ <span style="display:inline-block;width:150px;border-bottom:1px dotted #000;height:12px;vertical-align:bottom;"></span></div><div style="font-weight:700;white-space:nowrap;">(' + esc(contract.customer.name) + ')</div><div style="font-size:14.5px;color:#334155;margin-top:2px;">ผู้ชำระเงิน</div></div>' +
        '<div><div style="height:40px;"></div><div style="margin-bottom:4px;">ลงชื่อ <span style="display:inline-block;width:150px;border-bottom:1px dotted #000;height:12px;vertical-align:bottom;"></span></div><div style="font-weight:700;white-space:nowrap;">(' + esc(sellerDisplayName) + ')</div><div style="font-size:14.5px;color:#334155;margin-top:2px;">ผู้รับเงิน</div></div>' +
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

  // Force-load custom web fonts (THSarabunNew regular & bold) and wait for images
  if (document.fonts && document.fonts.load) {
    try {
      await Promise.all([
        document.fonts.load('400 16px THSarabunNew', 'ก'),
        document.fonts.load('700 16px THSarabunNew', 'ก')
      ]);
      await document.fonts.ready;
    } catch (e) {}
  }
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
  const margin = 0; // #pdfRenderStage is exact 794x1122px (210x297mm) with built-in 38x54px margins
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

async function autoBackupToDrive() {
  if (!isDriveConfigured()) return false;
  try {
    // สำรองข้อมูลสัญญาทั้งหมด + ประวัติรับชำระ + ข้อมูลร้านค้า (ไม่รวม base64 รูปที่แยกเก็บในโฟลเดอร์สัญญาแล้ว)
    const lightContracts = allContracts.map(function(c) {
      const copy = {};
      Object.keys(c).forEach(function(k) {
        if (k !== 'cardPhoto' && k !== 'pickupPhoto' && k !== 'signatures') copy[k] = c[k];
      });
      return copy;
    });
    const backupObj = {
      version: 6,
      backedUpAt: new Date().toISOString(),
      shopSettings: shopSettings,
      contracts: lightContracts
    };
    const jsonStr = JSON.stringify(backupObj, null, 2);
    const bytes = new TextEncoder().encode(jsonStr);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const base64 = btoa(binary);

    await postToDriveScript({
      rootFolderName: shopSettings.driveFolderName || 'ระบบสินเชื่อปุ๋ยเกษตร',
      contractNo: '_AUTO_BACKUP',
      customerName: 'สำรองข้อมูลอัตโนมัติ',
      files: [{
        key: 'autoBackup',
        name: 'kaipuy_auto_backup.json',
        mimeType: 'application/json',
        base64: base64
      }]
    });
    return true;
  } catch (e) {
    console.warn('autoBackupToDrive skipped:', e);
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
