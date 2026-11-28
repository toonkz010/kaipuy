import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  FileSpreadsheet,
  TrendingUp,
  Wallet,
  AlertTriangle,
  Clock,
  ArrowRight,
  Plus,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatBaht, formatThaiDate, PAYMENT_METHOD_LABELS } from '../lib/format';
import { LoadingSpinner, AlertBanner, StatusBadge } from '../components/UI';
import type { Loan, Payment } from '../types/database';

export default function DashboardPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [customerCount, setCustomerCount] = useState(0);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [recentPayments, setRecentPayments] = useState<Payment[]>([]);

  useEffect(() => {
    const fetchDashboard = async () => {
      setLoading(true);
      setError(null);
      try {
        const [custRes, loansRes, payRes] = await Promise.all([
          supabase.from('customers').select('id', { count: 'exact', head: true }).eq('is_active', true),
          supabase
            .from('loans')
            .select('*, customer:customers(id, customer_code, full_name, phone)')
            .neq('status', 'cancelled')
            .order('created_at', { ascending: false }),
          supabase
            .from('payments')
            .select('*, customer:customers(full_name), loan:loans(contract_no)')
            .order('created_at', { ascending: false })
            .limit(8),
        ]);

        if (custRes.error) throw custRes.error;
        if (loansRes.error) throw loansRes.error;
        if (payRes.error) throw payRes.error;

        setCustomerCount(custRes.count ?? 0);
        setLoans((loansRes.data ?? []) as Loan[]);
        setRecentPayments((payRes.data ?? []) as Payment[]);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลแดชบอร์ดได้');
      } finally {
        setLoading(false);
      }
    };

    fetchDashboard();
  }, []);

  if (loading) return <LoadingSpinner text="กำลังสรุปข้อมูลร้าน..." />;

  const totalCredit = loans.reduce((sum, l) => sum + Number(l.total_amount || 0), 0);
  const totalPaid = loans.reduce((sum, l) => sum + Number(l.paid_amount || 0), 0);
  const totalRemaining = loans.reduce((sum, l) => sum + Number(l.remaining_balance || 0), 0);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const in7Days = new Date(today);
  in7Days.setDate(in7Days.getDate() + 7);

  const overdueLoans = loans.filter((l) => {
    if (l.remaining_balance <= 0 || l.status === 'paid') return false;
    if (l.status === 'overdue') return true;
    if (!l.due_date) return false;
    return new Date(l.due_date) < today;
  });

  const dueSoonLoans = loans.filter((l) => {
    if (l.remaining_balance <= 0 || l.status === 'paid' || !l.due_date) return false;
    const due = new Date(l.due_date);
    return due >= today && due <= in7Days;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ภาพรวมระบบสินเชื่อปุ๋ย</h1>
          <p className="text-sm text-slate-500">สรุปยอดสินเชื่อ การรับชำระ และรายการครบกำหนด (ไม่มีดอกเบี้ย)</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/loans"
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>สร้างสินเชื่อใหม่</span>
          </Link>
          <Link
            to="/payments"
            className="inline-flex items-center gap-1.5 rounded-xl border border-brand-800 bg-white px-4 py-2.5 text-sm font-semibold text-brand-900 hover:bg-brand-50"
          >
            <Wallet className="h-4 w-4" />
            <span>รับชำระเงิน</span>
          </Link>
        </div>
      </div>

      {error && <AlertBanner type="error" message={error} />}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>ลูกค้าทั้งหมด</span>
            <Users className="h-4 w-4 text-brand-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{customerCount.toLocaleString('th-TH')} ราย</p>
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>สัญญาสินเชื่อ</span>
            <FileSpreadsheet className="h-4 w-4 text-brand-700" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{loans.length.toLocaleString('th-TH')} สัญญา</p>
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>ยอดสินเชื่อรวม</span>
            <TrendingUp className="h-4 w-4 text-slate-600" />
          </div>
          <p className="mt-2 text-xl font-bold text-slate-900">{formatBaht(totalCredit)}</p>
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-emerald-700 text-xs font-medium">
            <span>ยอดรับชำระรวม</span>
            <Wallet className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-xl font-bold text-emerald-700">{formatBaht(totalPaid)}</p>
        </div>

        <div className="rounded-2xl bg-brand-900 p-5 text-white shadow-sm">
          <div className="flex items-center justify-between text-emerald-200 text-xs font-medium">
            <span>ยอดหนี้คงเหลือรวม</span>
            <AlertTriangle className="h-4 w-4 text-amber-300" />
          </div>
          <p className="mt-2 text-xl font-bold">{formatBaht(totalRemaining)}</p>
        </div>
      </div>

      {/* Overdue & Due Soon */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" />
              <h2 className="font-bold text-slate-900">รายการเกินกำหนดชำระ ({overdueLoans.length})</h2>
            </div>
            <Link to="/reports" className="text-xs font-semibold text-brand-800 hover:underline inline-flex items-center gap-1">
              ดูทั้งหมด <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {overdueLoans.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">ไม่มีรายการเกินกำหนดชำระ</p>
            ) : (
              overdueLoans.slice(0, 5).map((loan) => (
                <div key={loan.id} className="flex items-center justify-between px-5 py-3.5 gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{loan.customer?.full_name || '-'}</p>
                    <p className="text-xs text-slate-500">
                      {loan.contract_no} • ครบกำหนด {formatThaiDate(loan.due_date)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold text-red-700">{formatBaht(loan.remaining_balance)}</p>
                    <StatusBadge status="overdue" />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-amber-600" />
              <h2 className="font-bold text-slate-900">ครบกำหนดภายใน 7 วัน ({dueSoonLoans.length})</h2>
            </div>
            <Link to="/loans" className="text-xs font-semibold text-brand-800 hover:underline inline-flex items-center gap-1">
              ดูสัญญาทั้งหมด <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {dueSoonLoans.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">ไม่มีรายการครบกำหนดใน 7 วันนี้</p>
            ) : (
              dueSoonLoans.slice(0, 5).map((loan) => (
                <div key={loan.id} className="flex items-center justify-between px-5 py-3.5 gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{loan.customer?.full_name || '-'}</p>
                    <p className="text-xs text-slate-500">
                      {loan.contract_no} • ครบกำหนด {formatThaiDate(loan.due_date)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold text-amber-700">{formatBaht(loan.remaining_balance)}</p>
                    <StatusBadge status="active" />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Payments */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <h2 className="font-bold text-slate-900">รายการเคลื่อนไหวรับชำระล่าสุด</h2>
          <Link to="/payments" className="text-xs font-semibold text-brand-800 hover:underline">
            ดูประวัติทั้งหมด
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-3">เลขใบเสร็จ</th>
                <th className="px-4 py-3">ลูกค้า</th>
                <th className="px-4 py-3">เลขสัญญา</th>
                <th className="px-4 py-3">วันที่ชำระ</th>
                <th className="px-4 py-3">ช่องทาง</th>
                <th className="px-4 py-3 text-right">จำนวนเงิน</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentPayments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    ยังไม่มีรายการรับชำระเงิน
                  </td>
                </tr>
              ) : (
                recentPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">{p.receipt_no}</td>
                    <td className="px-4 py-3">{p.customer?.full_name || '-'}</td>
                    <td className="px-4 py-3 text-slate-600">{p.loan?.contract_no || '-'}</td>
                    <td className="px-4 py-3">{formatThaiDate(p.payment_date)}</td>
                    <td className="px-4 py-3">{PAYMENT_METHOD_LABELS[p.payment_method]}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                      {formatBaht(p.amount)}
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
