/**
 * ฟังก์ชันตรวจสอบและแปลงเบอร์โทรศัพท์ไทยให้เป็นมาตรฐานเดียวกันทั้งระบบ
 * ตัวอย่าง:
 *   0812345678 หรือ 081-234-5678 หรือ +66812345678
 *   -> เบอร์มาตรฐาน: +66812345678
 *   -> Synthetic Email Alias (ภายในระบบเท่านั้น): phone-66812345678@toonkz010.github.io
 */

const ALIAS_DOMAIN = 'toonkz010.github.io';

export interface NormalizedPhoneResult {
  valid: boolean;
  error?: string;
  e164: string;       // เช่น +66812345678
  local: string;      // เช่น 0812345678
  emailAlias: string; // เช่น phone-66812345678@toonkz010.github.io
}

export function normalizeThaiPhone(rawInput: string): NormalizedPhoneResult {
  const cleaned = rawInput.replace(/[\s\-().]/g, '').trim();

  if (!cleaned) {
    return {
      valid: false,
      error: 'กรุณากรอกเบอร์โทรศัพท์',
      e164: '',
      local: '',
      emailAlias: '',
    };
  }

  let digits = cleaned;
  if (digits.startsWith('+')) {
    digits = digits.slice(1);
  }

  if (!/^\d+$/.test(digits)) {
    return {
      valid: false,
      error: 'เบอร์โทรศัพท์ต้องเป็นตัวเลขเท่านั้น',
      e164: '',
      local: '',
      emailAlias: '',
    };
  }

  let localNumber = '';
  if (digits.startsWith('0') && digits.length === 10) {
    localNumber = digits;
  } else if (digits.startsWith('66') && digits.length === 11) {
    localNumber = '0' + digits.slice(2);
  } else {
    return {
      valid: false,
      error: 'กรุณากรอกเบอร์มือถือไทย 10 หลัก (เช่น 0812345678)',
      e164: '',
      local: '',
      emailAlias: '',
    };
  }

  // ตรวจสอบหมวดเบอร์มือถือไทย (06, 08, 09)
  if (!/^0[689]\d{8}$/.test(localNumber)) {
    return {
      valid: false,
      error: 'รูปแบบเบอร์มือถือไทยไม่ถูกต้อง (ต้องขึ้นต้นด้วย 06, 08 หรือ 09)',
      e164: '',
      local: '',
      emailAlias: '',
    };
  }

  const internationalDigits = '66' + localNumber.slice(1); // 66812345678
  return {
    valid: true,
    e164: `+${internationalDigits}`,
    local: localNumber,
    emailAlias: `phone-${internationalDigits}@${ALIAS_DOMAIN}`,
  };
}

export function formatPhoneDisplay(phone: string | null | undefined): string {
  if (!phone) return '-';
  const cleaned = phone.replace(/[\s\-]/g, '');
  let local = cleaned;
  if (cleaned.startsWith('+66') && cleaned.length === 12) {
    local = '0' + cleaned.slice(3);
  } else if (cleaned.startsWith('66') && cleaned.length === 11) {
    local = '0' + cleaned.slice(2);
  }
  if (/^0\d{9}$/.test(local)) {
    return `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}`;
  }
  return phone;
}
