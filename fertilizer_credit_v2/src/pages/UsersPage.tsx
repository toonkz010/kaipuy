import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, KeyRound, History } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { recordAuditLog } from '../lib/audit';
import { formatPhoneDisplay } from '../lib/phone';
import { formatThaiDateTime, ROLE_LABELS } from '../lib/format';
import { LoadingSpinner, AlertBanner, StatusBadge } from '../components/UI';
import type { AuditLog, Profile, UserRole } from '../types/database';

export default function UsersPage() {
  const { user } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [pRes, lRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(30),
    ]);
    if (pRes.error) setError(pRes.error.message);
    else setProfiles((pRes.data ?? []) as Profile[]);
    setLogs((lRes.data ?? []) as AuditLog[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const updateRole = async (target: Profile, newRole: UserRole) => {
    setError(null);
    setSuccess(null);
    if (target.id === user?.id && newRole !== 'admin') {
      setError('ไม่สามารถลดสิทธิ์บัญชี Admin ของตัวเองได้');
      return;
    }
    const { error: err } = await supabase
      .from('profiles')
      .update({ role: newRole, is_active: true })
      .eq('id', target.id);

    if (err) {
      setError(err.message);
    } else {
      await recordAuditLog('change_user_role', 'profiles', target.id, {
        phone: target.phone,
        new_role: newRole,
      });
      setSuccess(`อัปเดตสิทธิ์ของ ${formatPhoneDisplay(target.phone)} เป็น ${ROLE_LABELS[newRole]} แล้ว`);
      fetchAll();
    }
  };

  const toggleActive = async (target: Profile) => {
    setError(null);
    setSuccess(null);
    if (target.id === user?.id) {
      setError('ไม่สามารถปิดใช้งานบัญชีของตัวเองได้');
      return;
    }
    const nextActive = !target.is_active;
    const { error: err } = await supabase
      .from('profiles')
      .update({ is_active: nextActive })
      .eq('id', target.id);

    if (err) {
      setError(err.message);
    } else {
      await recordAuditLog(nextActive ? 'activate_user' : 'deactivate_user', 'profiles', target.id, {
        phone: target.phone,
      });
      setSuccess(nextActive ? 'เปิดใช้งานบัญชีแล้ว' : 'ระงับการใช้งานบัญชีแล้ว');
      fetchAll();
    }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">จัดการผู้ใช้งานและสิทธิ์ (เฉพาะเจ้าของร้าน)</h1>
        <p className="text-sm text-slate-500">อนุมัติพนักงานใหม่ กำหนดสิทธิ์ ปิดการใช้งานบัญชี และตรวจสอบ Audit Log</p>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess(null)} />}

      {/* User Management Table */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-slate-100">
          <ShieldCheck className="h-5 w-5 text-brand-800" />
          <h2 className="font-bold text-slate-900">รายชื่อบัญชีทั้งหมด ({profiles.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">เบอร์โทรศัพท์</th>
                <th className="px-4 py-3">ชื่อแสดงผล</th>
                <th className="px-4 py-3">สิทธิ์ปัจจุบัน</th>
                <th className="px-4 py-3">สถานะบัญชี</th>
                <th className="px-4 py-3">วันที่สมัคร</th>
                <th className="px-4 py-3 text-right">เปลี่ยนสิทธิ์ / จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {profiles.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-semibold">{formatPhoneDisplay(p.phone)}</td>
                  <td className="px-4 py-3">{p.full_name || '-'}</td>
                  <td className="px-4 py-3"><StatusBadge status={p.role} /></td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        p.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {p.is_active ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">{formatThaiDateTime(p.created_at)}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {p.role !== 'staff' && p.id !== user?.id && (
                        <button
                          onClick={() => updateRole(p, 'staff')}
                          className="rounded-lg bg-brand-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                        >
                          อนุมัติเป็นพนักงาน
                        </button>
                      )}
                      {p.role !== 'admin' && (
                        <button
                          onClick={() => updateRole(p, 'admin')}
                          className="rounded-lg border border-brand-800 px-2.5 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-50"
                        >
                          ตั้งเป็น Admin
                        </button>
                      )}
                      {p.id !== user?.id && (
                        <button
                          onClick={() => toggleActive(p)}
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          {p.is_active ? 'ปิดบัญชี' : 'เปิดบัญชี'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Password Reset Instructions for Admin */}
      <div className="rounded-2xl bg-amber-50 border border-amber-200 p-5 text-sm text-amber-950">
        <div className="flex items-center gap-2 font-bold mb-1.5">
          <KeyRound className="h-4 w-4 text-amber-700" />
          <span>วิธีเปลี่ยนรหัสผ่านให้พนักงานอย่างปลอดภัย (กรณีลืมรหัสผ่าน)</span>
        </div>
        <p className="text-xs leading-relaxed">
          เพื่อความปลอดภัย ระบบหน้าเว็บจะไม่เก็บ Secret Key ของ Supabase ไว้ใน Browser หากพนักงานลืมรหัสผ่าน
          เจ้าของร้านสามารถตั้งรหัสผ่านใหม่ได้ทันทีผ่าน <strong>Supabase Dashboard &rarr; Authentication &rarr; Users</strong>{' '}
          เลือกบัญชีพนักงานตามเบอร์โทร แล้วกด <strong>Update Password</strong> (ดูขั้นตอนละเอียดในไฟล์คู่มือ{' '}
          <code>docs/03_USER_AUTH_GUIDE.md</code>)
        </p>
      </div>

      {/* Audit Logs */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-slate-100">
          <History className="h-5 w-5 text-slate-700" />
          <h2 className="font-bold text-slate-900">ประวัติการใช้งานระบบล่าสุด (Audit Log)</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5">วัน-เวลา</th>
                <th className="px-4 py-2.5">การกระทำ</th>
                <th className="px-4 py-2.5">ตาราง</th>
                <th className="px-4 py-2.5">รายละเอียด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                    ยังไม่มีบันทึก Audit Log
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{formatThaiDateTime(log.created_at)}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{log.action}</td>
                    <td className="px-4 py-2.5 font-mono">{log.entity_type}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600">
                      {JSON.stringify(log.details)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
