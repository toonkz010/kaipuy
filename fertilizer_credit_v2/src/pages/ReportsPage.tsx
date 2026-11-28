import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  exportToCSV,
  formatBaht,
  formatThaiDate,
  LOAN_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../lib/format';
import { LoadingSpinner, StatusBadge } from '../components/UI';
import type { Customer, Loan, Payment } from '../types/database';

type ReportTab = 'debtors' | 'loans' | 'payments' | 'overdue';

export default function ReportsPage() {
  const [tab, setTab] = useState<ReportTab>('debtors');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [customerId, setCustomerId] = useState('all');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const [cRes, lRes, pRes] = await Promise.all([
        supabase.from('customers').select('*').eq('is_active', true).order('full_name'),
        supabase
          .from('loans')
          .select('*, customer:customers(id, customer_code, full_name, phone)')
          .neq('status', 'cancelled')
          .order('loan_date', { ascending: false }),
        supabase
          .from('payments')
          .select('*, customer:customers(id, customer_code, full_name), loan:loans(contract_no)')
          .order('payment_date', { ascending: false }),
      ]);
      setCustomers((cRes.data ?? []) as Customer[]);
      setLoans((lRes.data ?? []) as Loan[]);
      setPayments((pRes.data ?? []) as Payment[]);
      setLoading(false);
    };
    load();
  }, []);

  if (loading) return <LoadingSpinner text="กำลังประมวลผลรายงาน..." />;

  const inRange = (d: string | null) => {
    if (!d) return true;
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  };

  const filteredLoans = loans.filter(
    (l) => (customerId === 'all' || l.customer_id === customerId) && inRange(l.loan_date)
  );

  const filteredPayments = payments.filter(
    (p) => (customerId === 'all' || p.customer_id === customerId) && inRange(p.payment_date)
  );

  const today = new Date().toISOString().slice(0, 10);
  const overdueLoans = filteredLoans.filter(
    (l) => Number(l.remaining_balance) > 0 && (l.status === 'overdue' || (l.due_date && l.due_date < today))
  );

  const debtorRows = customers
    .filter((c) => customerId === 'all' || c.id === customerId)
    .map((c) => {
      const cLoans = filteredLoans.filter((l) => l.customer_id === c.id);
      const total = cLoans.reduce((s, l) => s + Number(l.total_amount), 0);
      const paid = cLoans.reduce((s, l) => s + Number(l.paid_amount), 0);
      const remaining = cLoans.reduce((s, l) => s + Number(l.remaining_balance), 0);
      return { customer: c, contractCount: cLoans.length, total, paid, remaining };
    })
    .filter((r) => r.contractCount > 0 || r.remaining > 0);

  const handleExportCSV = () => {
    if (tab === 'debtors') {
      exportToCSV(
        'รายงานลูกหนี้.csv',
        ['รหัสลูกค้า', 'ชื่อ-นามสกุล', 'จำนวนสัญญา', 'ยอดสินเชื่อรวม', 'ชำระแล้ว', 'ยอดหนี้คงเหลือ'],
        debtorRows.map((r) => [
          r.customer.customer_code,
          r.customer.full_name,
          r.contractCount,
          r.total,
          r.paid,
          r.remaining,
        ])
      );
    } else if (tab === 'loans' || tab === 'overdue') {
      const list = tab === 'overdue' ? overdueLoans : filteredLoans;
      exportToCSV(
        tab === 'overdue' ? 'รายงานหนี้ค้างชำระ.csv' : 'รายงานสินเชื่อ.csv',
        ['เลขสัญญา', 'ลูกค้า', 'วันที่ทำสัญญา', 'ครบกำหนด', 'เงินต้น', 'ชำระแล้ว', 'คงเหลือ', 'สถานะ'],
        list.map((l) => [
          l.contract_no,
          l.customer?.full_name || '',
          l.loan_date,
          l.due_date || '',
          l.total_amount,
          l.paid_amount,
          l.remaining_balance,
          LOAN_STATUS_LABELS[l.status],
        ])
      );
    } else {
      exportToCSV(
        'รายงานรับชำระเงิน.csv',
        ['เลขใบเสร็จ', 'วันที่ชำระ', 'ลูกค้า', 'เลขสัญญา', 'ช่องทาง', 'จำนวนเงิน', 'หมายเหตุ'],
        filteredPayments.map((p) => [
          p.receipt_no,
          p.payment_date,
          p.customer?.full_name || '',
          p.loan?.contract_no || '',
          PAYMENT_METHOD_LABELS[p.payment_method],
          p.amount,
          p.notes || '',
        ])
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">รายงานและส่งออกข้อมูล</h1>
          <p className="text-sm text-slate-500">รองรับการกรองตามช่วงวันที่ รายลูกค้า พิมพ์ และส่งออก CSV</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 rounded-xl border border-brand-800 bg-white px-4 py-2.5 text-sm font-semibold text-brand-900 hover:bg-brand-50"
          >
            <Download className="h-4 w-4" /> ส่งออก CSV
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800"
          >
            <Printer className="h-4 w-4" /> พิมพ์รายงาน
          </button>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="no-print space-y-3 rounded-2xl bg-white p-4 border border-slate-200">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['debtors', 'รายงานลูกหนี้'],
              ['loans', 'รายงานสินเชื่อ'],
              ['payments', 'รายงานรับชำระ'],
              ['overdue', 'รายงานหนี้ค้างชำระ'],
            ] as [ReportTab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                tab === key ? 'bg-brand-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ตั้งแต่วันที่</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ถึงวันที่</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">แยกตามลูกค้า</label>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">ลูกค้าทั้งหมด</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.customer_code} - {c.full_name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Report Table */}
      <div className="print-sheet rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'debtors' && (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">รหัสลูกค้า</th>
                  <th className="px-4 py-3">ชื่อ-นามสกุล</th>
                  <th className="px-4 py-3 text-right">จำนวนสัญญา</th>
                  <th className="px-4 py-3 text-right">ยอดสินเชื่อรวม</th>
                  <th className="px-4 py-3 text-right">ชำระแล้ว</th>
                  <th className="px-4 py-3 text-right">ยอดหนี้คงเหลือ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {debtorRows.map((r) => (
                  <tr key={r.customer.id}>
                    <td className="px-4 py-3 font-mono text-xs">{r.customer.customer_code}</td>
                    <td className="px-4 py-3 font-semibold">{r.customer.full_name}</td>
                    <td className="px-4 py-3 text-right">{r.contractCount}</td>
                    <td className="px-4 py-3 text-right">{formatBaht(r.total)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700">{formatBaht(r.paid)}</td>
                    <td className="px-4 py-3 text-right font-bold text-red-700">{formatBaht(r.remaining)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {(tab === 'loans' || tab === 'overdue') && (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">เลขสัญญา</th>
                  <th className="px-4 py-3">ลูกค้า</th>
                  <th className="px-4 py-3">วันที่ทำสัญญา</th>
                  <th className="px-4 py-3">ครบกำหนด</th>
                  <th className="px-4 py-3 text-right">เงินต้น</th>
                  <th className="px-4 py-3 text-right">ชำระแล้ว</th>
                  <th className="px-4 py-3 text-right">คงเหลือ</th>
                  <th className="px-4 py-3">สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(tab === 'overdue' ? overdueLoans : filteredLoans).map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{l.contract_no}</td>
                    <td className="px-4 py-3 font-semibold">{l.customer?.full_name}</td>
                    <td className="px-4 py-3">{formatThaiDate(l.loan_date)}</td>
                    <td className="px-4 py-3">{formatThaiDate(l.due_date)}</td>
                    <td className="px-4 py-3 text-right">{formatBaht(l.total_amount)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700">{formatBaht(l.paid_amount)}</td>
                    <td className="px-4 py-3 text-right font-bold text-red-700">{formatBaht(l.remaining_balance)}</td>
                    <td className="px-4 py-3"><StatusBadge status={l.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'payments' && (
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">เลขใบเสร็จ</th>
                  <th className="px-4 py-3">วันที่ชำระ</th>
                  <th className="px-4 py-3">ลูกค้า</th>
                  <th className="px-4 py-3">เลขสัญญา</th>
                  <th className="px-4 py-3">ช่องทาง</th>
                  <th className="px-4 py-3 text-right">จำนวนเงิน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPayments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{p.receipt_no}</td>
                    <td className="px-4 py-3">{formatThaiDate(p.payment_date)}</td>
                    <td className="px-4 py-3 font-semibold">{p.customer?.full_name}</td>
                    <td className="px-4 py-3 font-mono text-xs">{p.loan?.contract_no}</td>
                    <td className="px-4 py-3">{PAYMENT_METHOD_LABELS[p.payment_method]}</td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-700">{formatBaht(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
