import type { LoanStatus, PaymentMethod, ScheduleType, UserRole } from '../types/database';

export function formatCurrency(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isNaN(num) ? 0 : num);
}

export function formatBaht(amount: number | string | null | undefined): string {
  return `฿${formatCurrency(amount)}`;
}

export function formatThaiDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatThaiDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const SCHEDULE_TYPE_LABELS: Record<ScheduleType, string> = {
  after_harvest: 'ชำระหลังเก็บเกี่ยว',
  monthly: 'ชำระรายเดือน',
  custom_date: 'กำหนดวันชำระเอง',
  flexible: 'ชำระเต็มจำนวนหรือแบ่งชำระ',
};

export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  active: 'กำลังผ่อนชำระ',
  paid: 'ชำระครบแล้ว',
  overdue: 'เกินกำหนดชำระ',
  cancelled: 'ยกเลิกสัญญา',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'เงินสด',
  transfer: 'โอนเงิน',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'เจ้าของร้าน (Admin)',
  staff: 'พนักงาน (Staff)',
  pending: 'รออนุมัติ (Pending)',
};

export function exportToCSV(filename: string, headers: string[], rows: (string | number | null | undefined)[][]) {
  const escapeCell = (value: string | number | null | undefined) => {
    const str = String(value ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvLines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];

  // เพิ่ม UTF-8 BOM เพื่อเปิดใน Excel ภาษาไทยไม่เพี้ยน
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
