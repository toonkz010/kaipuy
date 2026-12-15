/**
 * Google Apps Script สำหรับ "ระบบสินเชื่อปุ๋ยเกษตร"
 * ทำหน้าที่รับไฟล์ PDF สัญญา, ใบเสร็จรับเงิน, รูปบัตรประชาชน และรูปตอนรับปุ๋ย
 * แล้วจัดเก็บลงโฟลเดอร์ใน Google Drive อัตโนมัติ (ใช้งานฟรี 100%)
 *
 * วิธีติดตั้ง (ทำครั้งเดียว):
 * 1. ไปที่ https://script.google.com แล้วกด "New project" (โปรเจกต์ใหม่)
 * 2. ลบโค้ดเดิมออกทั้งหมด แล้ววางโค้ดไฟล์นี้ลงไป -> กดบันทึก (Ctrl+S)
 * 3. กดปุ่ม "Deploy" (ทำให้ใช้งานได้) -> "New deployment" (การทำให้ใช้งานได้รายการใหม่)
 * 4. เลือกประเภทเป็น "Web app" (เว็บแอป)
 *    - Execute as: Me (ฉัน)
 *    - Who has access: Anyone (ทุกคน)
 * 5. กด Deploy -> อนุญาตสิทธิ์เข้าถึง Google Drive -> คัดลอก "Web app URL"
 * 6. นำ URL ไปวางในหน้า "ตั้งค่า > ซิงค์ Google Drive" ของแอพสินเชื่อปุ๋ยเกษตร
 */

function doGet() {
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
    var subFolderName = safeContract + ' - ' + safeCustomer;
    var targetFolder = getOrCreateFolder_(rootFolder, subFolderName);

    var result = {
      ok: true,
      folderId: targetFolder.getId(),
      folderUrl: targetFolder.getUrl(),
      files: {}
    };

    var files = payload.files || [];
    for (var i = 0; i < files.length; i++) {
      var item = files[i];
      if (!item || !item.base64 || !item.name) continue;
      var saved = upsertFile_(targetFolder, item.name, item.mimeType || 'application/octet-stream', item.base64);
      result.files[item.key || item.name] = {
        id: saved.getId(),
        name: saved.getName(),
        url: saved.getUrl()
      };
    }

    return ContentService
      .createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err && err.message ? err.message : err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function getOrCreateFolder_(parent, name) {
  var iter = parent.getFoldersByName(name);
  if (iter.hasNext()) return iter.next();
  return parent.createFolder(name);
}

function upsertFile_(folder, fileName, mimeType, base64Data) {
  var cleanBase64 = String(base64Data).replace(/^data:[^;]+;base64,/, '');
  var bytes = Utilities.base64Decode(cleanBase64);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);

  // ลบไฟล์ชื่อซ้ำเดิมในโฟลเดอร์สัญญาเดียวกัน เพื่ออัปเดตเป็นเวอร์ชันล่าสุด
  var existing = folder.getFilesByName(fileName);
  while (existing.hasNext()) {
    existing.next().setTrashed(true);
  }
  return folder.createFile(blob);
}

function sanitizeName_(str) {
  return String(str || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}
