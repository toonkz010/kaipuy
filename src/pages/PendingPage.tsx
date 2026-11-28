import React, { useState } from 'react';
import { Clock, ShieldAlert, RefreshCw, LogOut, Copy, Check } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatPhoneDisplay } from '../lib/phone';

export default function PendingPage() {
  const { user, profile, profileError, refreshProfile, signOut } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    await refreshProfile();
    setRefreshing(false);
  };

  const handleCopyUid = () => {
    if (user?.id) {
      navigator.clipboard.writeText(user.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isDisabled = profile && !profile.is_active;

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl bg-white p-7 sm:p-8 shadow-lg border border-slate-200 text-center">
        <div
          className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full ${
            profileError || isDisabled ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'
          }`}
        >
          {profileError || isDisabled ? (
            <ShieldAlert className="h-8 w-8" />
          ) : (
            <Clock className="h-8 w-8" />
          )}
        </div>

        <h1 className="text-xl font-bold text-slate-900">
          {isDisabled
            ? 'บัญชีของคุณถูกระงับการใช้งาน'
            : profileError
            ? 'ไม่สามารถตรวจสอบสิทธิ์บัญชีได้'
            : 'บัญชีของคุณอยู่ระหว่างรออนุมัติ'}
        </h1>

        <p className="mt-2 text-sm text-slate-600">
          {isDisabled
            ? 'กรุณาติดต่อเจ้าของร้านเพื่อเปิดใช้งานบัญชีอีกครั้ง'
            : profileError
            ? profileError
            : 'เพื่อความปลอดภัยของข้อมูลลูกค้าและการเงิน บัญชีใหม่ทุกบัญชีต้องได้รับการอนุมัติจากเจ้าของร้านก่อนจึงจะเข้าใช้งานระบบได้'}
        </p>

        <div className="mt-6 rounded-xl bg-slate-50 border border-slate-200 p-4 text-left text-sm space-y-2">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">เบอร์โทรศัพท์ที่ลงทะเบียน:</span>
            <span className="font-semibold text-slate-900">
              {formatPhoneDisplay(profile?.phone || (user?.user_metadata?.phone as string))}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">สถานะปัจจุบัน:</span>
            <span className="font-semibold text-amber-700">
              {isDisabled ? 'ปิดใช้งาน' : profile?.role === 'pending' ? 'รออนุมัติ (Pending)' : 'รอตรวจสอบ'}
            </span>
          </div>
          {user?.id && (
            <div className="pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500">รหัสบัญชี (UID สำหรับแจ้งเจ้าของร้าน):</span>
                <button
                  onClick={handleCopyUid}
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-800 hover:underline"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                </button>
              </div>
              <p className="mt-1 font-mono text-xs text-slate-700 break-all bg-white p-2 rounded border border-slate-200">
                {user.id}
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-brand-900 px-4 py-3 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>ตรวจสอบสถานะอีกครั้ง</span>
          </button>
          <button
            onClick={signOut}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </div>
    </div>
  );
}
