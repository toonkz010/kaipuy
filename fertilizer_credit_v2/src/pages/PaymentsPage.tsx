import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Printer, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { recordAuditLog } from '../lib/audit';
import {
  formatBaht,
  formatThaiDate,
  formatThaiDateTime,
  todayISO,
  PAYMENT_METHOD_LABELS,
} from '../lib/format';
import { LoadingSpinner, EmptyState, AlertBanner, Modal } from '../components/UI';
import type { Loan, Payment, PaymentMethod } from '../types/database';

export default function PaymentsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [payments, setPayments] = useState<Payment[]>([]);
  const [openLoans, setOpenLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedLoanId, setSelectedLoanId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    const [payRes, loansRes] = await Promise.all([
      supabase
        .from('payments')
        .select('*, customer:customers(full_name, customer_code), loan:loans(contract_no, remaining_balance)')
        .order('created_at', { ascending: false }),
      supabase
        .from('loans')
        .select('*, customer:customers(id, customer_code, full_name)')
        .gt('remaining_balance', 0)
        .neq('status', 'cancelled')
        .order('loan_date', { ascending: false }),
    ]);

    if (payRes.error) setError(payRes.error.message);
    else setPayments((payRes.data ?? []) as Payment[]);

    setOpenLoans((loansRes.data ?? []) as Loan[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const selectedLoan = openLoans.find((l) => l.id === selectedLoanId);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!selectedLoan) {
      setError('กรุณาเลือกสัญญาสินเชื่อที่ต้องการรับชำระ');
      return;
    }

    const payAmt = Number(amount);
    if (Number.isNaN(payAmt) || payAmt <= 0) {
      setError('กรุณากรอกจำนวนเงินที่รับชำระให้ถูกต้อง');
      return;
    }

    if (payAmt > Number(selectedLoan.remaining_balance) + 0.001) {
      setError(`จำนวนเงินเกินยอดหนี้คงเหลือ (${formatBaht(selectedLoan.remaining_balance)})`);
      return;
    }

    setSaving(true);
    try {
      const { data, error: insErr } = await supabase
        .from('payments')
        .insert({
          receipt_no: '',
          loan_id: selectedLoan.id,
          customer_id: selectedLoan.customer_id,
          amount: Number(payAmt.toFixed(2)),
          payment_method: method,
          payment_date: paymentDate,
          notes: notes.trim() || null,
          received_by: user?.id ?? null,
        })
        .select('id, receipt_no')
        .single();

      if (insErr) throw insErr;

      await recordAuditLog('create_payment', 'payments', data.id, {
        receipt_no: data.receipt_no,
        loan_id: selectedLoan.id,
        amount: payAmt,
        payment_method: method,
      });

      setSuccess(`บันทึกรับชำระเงินเลขที่ใบเสร็จ ${data.receipt_no} เรียบร้อยแล้ว (ระบบปรับยอดหนี้คงเหลือให้อัตโนมัติ)`);
      setModalOpen(false);
      setSelectedLoanId('');
      setAmount('');
      setNotes('');
      await fetchData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'บันทึกรับชำระเงินไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const filtered = payments.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.receipt_no.toLowerCase().includes(q) ||
      (p.customer?.full_name || '').toLowerCase().includes(q) ||
      (p.loan?.contract_no || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">รับชำระเงิน</h1>
          <p className="text-sm text-slate-500">รองรับรับชำระบางส่วนและเต็มจำนวน คำนวณยอดคงเหลืออัตโนมัติจากรายการชำระจริง</p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 shadow-sm"
        >
          <Plus className="h-4 w-4" />
          <span>บันทึกรับชำระเงิน</span>
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess(null)} />}

      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="text"
          placeholder="ค้นหาเลขใบเสร็จ, ชื่อลูกค้า หรือเลขสัญญา..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-sm"
        />
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : filtered.length === 0 ? (
        <EmptyState title="ยังไม่มีประวัติการรับชำระเงิน" description="กดปุ่ม บันทึกรับชำระเงิน เพื่อออกใบเสร็จรับเงิน" />
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">เลขใบเสร็จ</th>
                  <th className="px-4 py-3">วันที่ชำระ</th>
                  <th className="px-4 py-3">ลูกค้า</th>
                  <th className="px-4 py-3">เลขสัญญา</th>
                  <th className="px-4 py-3">ช่องทาง</th>
                  <th className="px-4 py-3 text-right">จำนวนเงิน</th>
                  <th className="px-4 py-3">เวลาบันทึก</th>
                  <th className="px-4 py-3 text-right">ใบเสร็จ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-brand-900">{p.receipt_no}</td>
                    <td className="px-4 py-3">{formatThaiDate(p.payment_date)}</td>
                    <td className="px-4 py-3 font-semibold">{p.customer?.full_name || '-'}</td>
                    <td className="px-4 py-3 font-mono text-xs">{p.loan?.contract_no || '-'}</td>
                    <td className="px-4 py-3">{PAYMENT_METHOD_LABELS[p.payment_method]}</td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-700">{formatBaht(p.amount)}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatThaiDateTime(p.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => navigate(`/documents?type=receipt&paymentId=${p.id}`)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-50 inline-flex items-center gap-1"
                      >
                        <Printer className="h-3.5 w-3.5" /> พิมพ์ใบเสร็จ
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={modalOpen} title="บันทึกรับชำระเงิน" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">เลือกสัญญาสินเชื่อที่มียอดค้าง *</label>
            <select
              required
              value={selectedLoanId}
              onChange={(e) => {
                setSelectedLoanId(e.target.value);
                const found = openLoans.find((l) => l.id === e.target.value);
                if (found) setAmount(String(found.remaining_balance));
              }}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            >
              <option value="">-- เลือกสัญญาสินเชื่อ --</option>
              {openLoans.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.contract_no} | {l.customer?.full_name} — คงเหลือ {formatBaht(l.remaining_balance)}
                </option>
              ))}
            </select>
          </div>

          {selectedLoan && (
            <div className="rounded-xl bg-brand-50 border border-brand-200 p-3.5 text-sm flex justify-between">
              <div>
                <p className="text-xs text-slate-600">เงินต้น: {formatBaht(selectedLoan.total_amount)}</p>
                <p className="text-xs text-emerald-700">ชำระสะสมแล้ว: {formatBaht(selectedLoan.paid_amount)}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-600">ยอดหนี้คงเหลือ</p>
                <p className="text-lg font-bold text-red-700">{formatBaht(selectedLoan.remaining_balance)}</p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">จำนวนเงินที่รับชำระ (บาท) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={selectedLoan ? selectedLoan.remaining_balance : undefined}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold"
              />
              {selectedLoan && (
                <div className="mt-1.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setAmount(String(selectedLoan.remaining_balance))}
                    className="text-xs font-semibold text-brand-800 hover:underline"
                  >
                    ชำระเต็มจำนวน
                  </button>
                  <button
                    type="button"
                    onClick={() => setAmount(String(Math.round((selectedLoan.remaining_balance / 2) * 100) / 100))}
                    className="text-xs text-slate-600 hover:underline"
                  >
                    แบ่งชำระ 50%
                  </button>
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">วันที่ชำระ *</label>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">ช่องทางชำระเงิน *</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              >
                <option value="cash">เงินสด</option>
                <option value="transfer">โอนเงิน</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">หมายเหตุ</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="เช่น โอนเข้าบัญชีร้าน"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-brand-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {saving ? 'กำลังบันทึก...' : 'ยืนยันรับชำระเงิน'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
