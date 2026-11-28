import React, { useEffect, useState } from 'react';
import { Loader2, AlertCircle, CheckCircle2, X, Image as ImageIcon } from 'lucide-react';
import { getSignedDocumentUrl } from '../lib/storage';

export function LoadingSpinner({ text = 'กำลังโหลดข้อมูล...' }: { text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-slate-500">
      <Loader2 className="h-8 w-8 animate-spin text-brand-700 mb-3" />
      <p className="text-sm">{text}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <p className="text-base font-semibold text-slate-700">{title}</p>
      {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function AlertBanner({
  type,
  message,
  onClose,
}: {
  type: 'error' | 'success' | 'info';
  message: string;
  onClose?: () => void;
}) {
  const styles = {
    error: 'bg-red-50 border-red-200 text-red-800',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    info: 'bg-blue-50 border-blue-200 text-blue-800',
  }[type];

  return (
    <div className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${styles}`}>
      {type === 'error' ? (
        <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
      ) : (
        <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
      )}
      <div className="flex-1">{message}</div>
      {onClose && (
        <button onClick={onClose} className="opacity-70 hover:opacity-100" aria-label="ปิด">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto no-print">
      <div className={`w-full ${maxWidth} rounded-2xl bg-white shadow-xl max-h-[90vh] flex flex-col`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-lg font-bold text-slate-900">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    active: { label: 'กำลังผ่อนชำระ', cls: 'bg-emerald-100 text-emerald-800' },
    paid: { label: 'ชำระครบแล้ว', cls: 'bg-blue-100 text-blue-800' },
    overdue: { label: 'เกินกำหนด', cls: 'bg-red-100 text-red-800' },
    cancelled: { label: 'ยกเลิก', cls: 'bg-slate-200 text-slate-700' },
    pending: { label: 'รอชำระ', cls: 'bg-amber-100 text-amber-800' },
    partial: { label: 'ชำระบางส่วน', cls: 'bg-sky-100 text-sky-800' },
    admin: { label: 'เจ้าของร้าน', cls: 'bg-brand-900 text-white' },
    staff: { label: 'พนักงาน', cls: 'bg-emerald-100 text-emerald-800' },
  };
  const info = map[status] || { label: status, cls: 'bg-slate-100 text-slate-700' };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${info.cls}`}>
      {info.label}
    </span>
  );
}

export function PrivateImagePreview({
  filePath,
  label,
}: {
  filePath: string | null | undefined;
  label: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (!filePath) {
      setUrl(null);
      return;
    }
    setLoading(true);
    getSignedDocumentUrl(filePath, 300).then((signed) => {
      if (active) {
        setUrl(signed);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [filePath]);

  if (!filePath) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-300 p-3 text-xs text-slate-400">
        <ImageIcon className="h-4 w-4" />
        <span>ยังไม่มี{label}</span>
      </div>
    );
  }

  if (loading) {
    return <div className="text-xs text-slate-500">กำลังโหลด{label}...</div>;
  }

  if (!url) {
    return <div className="text-xs text-red-600">ไม่สามารถเปิด{label}ได้</div>;
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-slate-600">{label} (Private Signed URL)</p>
      <a href={url} target="_blank" rel="noreferrer" className="block">
        <img
          src={url}
          alt={label}
          className="h-36 w-full rounded-lg border border-slate-200 object-cover hover:opacity-90"
        />
      </a>
    </div>
  );
}
