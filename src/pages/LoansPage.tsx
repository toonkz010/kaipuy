import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, Eye, Printer, Upload, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { uploadPrivateDocument } from '../lib/storage';
import { recordAuditLog } from '../lib/audit';
import {
  formatBaht,
  formatThaiDate,
  todayISO,
  SCHEDULE_TYPE_LABELS,
} from '../lib/format';
import {
  LoadingSpinner,
  EmptyState,
  AlertBanner,
  Modal,
  StatusBadge,
  PrivateImagePreview,
} from '../components/UI';
import type { Customer, Loan, Product, ScheduleType } from '../types/database';

interface DraftLoanItem {
  product_id: string;
  product_name: string;
  product_formula: string;
  unit: string;
  quantity: number;
  unit_price: number;
}

export default function LoansPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [loans, setLoans] = useState<Loan[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create Loan Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [loanDate, setLoanDate] = useState(todayISO());
  const [scheduleType, setScheduleType] = useState<ScheduleType>('after_harvest');
  const [dueDate, setDueDate] = useState('');
  const [installmentCount, setInstallmentCount] = useState(1);
  const [notes, setNotes] = useState('');
  const [deliveryFile, setDeliveryFile] = useState<File | null>(null);
  const [items, setItems] = useState<DraftLoanItem[]>([
    { product_id: '', product_name: '', product_formula: '', unit: 'กระสอบ', quantity: 1, unit_price: 0 },
  ]);
  const [saving, setSaving] = useState(false);

  // Detail Modal
  const [detailLoan, setDetailLoan] = useState<Loan | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [loansRes, custRes, prodRes] = await Promise.all([
      supabase
        .from('loans')
        .select('*, customer:customers(*), loan_items(*), payment_schedules(*)')
        .order('created_at', { ascending: false }),
      supabase.from('customers').select('*').eq('is_active', true).order('full_name'),
      supabase.from('products').select('*').eq('is_active', true).order('name'),
    ]);

    if (loansRes.error) setError(loansRes.error.message);
    else setLoans((loansRes.data ?? []) as Loan[]);

    setCustomers((custRes.data ?? []) as Customer[]);
    setProducts((prodRes.data ?? []) as Product[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const totalAmount = items.reduce(
    (sum, it) => sum + Number(it.quantity || 0) * Number(it.unit_price || 0),
    0
  );

  const handleProductSelect = (index: number, prodId: string) => {
    const prod = products.find((p) => p.id === prodId);
    setItems((prev) =>
      prev.map((it, idx) =>
        idx === index
          ? {
              ...it,
              product_id: prodId,
              product_name: prod ? prod.name : it.product_name,
              product_formula: prod ? prod.formula : '',
              unit: prod ? prod.unit : 'กระสอบ',
              unit_price: prod ? Number(prod.unit_price) : 0,
            }
          : it
      )
    );
  };

  const addItemRow = () => {
    setItems((prev) => [
      ...prev,
      { product_id: '', product_name: '', product_formula: '', unit: 'กระสอบ', quantity: 1, unit_price: 0 },
    ]);
  };

  const removeItemRow = (index: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const resetCreateForm = () => {
    setCustomerId('');
    setLoanDate(todayISO());
    setScheduleType('after_harvest');
    setDueDate('');
    setInstallmentCount(1);
    setNotes('');
    setDeliveryFile(null);
    setItems([{ product_id: '', product_name: '', product_formula: '', unit: 'กระสอบ', quantity: 1, unit_price: 0 }]);
  };

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!customerId) {
      setError('กรุณาเลือกลูกค้า');
      return;
    }

    const validItems = items.filter((it) => it.product_name.trim() && it.quantity > 0);
    if (validItems.length === 0) {
      setError('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');
      return;
    }

    setSaving(true);
    try {
      const count = scheduleType === 'monthly' ? Math.max(1, installmentCount) : 1;

      // 1. สร้างสัญญาสินเชื่อ (ไม่มีดอกเบี้ย: ยอดหนี้คงเหลือ = ยอดเงินต้น)
      const { data: loanData, error: loanErr } = await supabase
        .from('loans')
        .insert({
          contract_no: '',
          customer_id: customerId,
          loan_date: loanDate,
          due_date: dueDate || null,
          schedule_type: scheduleType,
          installment_count: count,
          total_amount: Number(totalAmount.toFixed(2)),
          paid_amount: 0,
          remaining_balance: Number(totalAmount.toFixed(2)),
          notes: notes.trim() || null,
          status: 'active',
          created_by: user?.id ?? null,
        })
        .select('id, contract_no')
        .single();

      if (loanErr) throw loanErr;

      // 2. บันทึกรายการสินค้าในสัญญา
      const itemPayloads = validItems.map((it) => ({
        loan_id: loanData.id,
        product_id: it.product_id || null,
        product_name: it.product_name.trim(),
        product_formula: it.product_formula || '',
        unit: it.unit || 'กระสอบ',
        quantity: Number(it.quantity),
        unit_price: Number(it.unit_price),
      }));

      const { error: itemsErr } = await supabase.from('loan_items').insert(itemPayloads);
      if (itemsErr) throw itemsErr;

      // 3. ตัดสต็อกสินค้าตามจำนวนที่เบิก
      for (const it of validItems) {
        if (it.product_id) {
          const prod = products.find((p) => p.id === it.product_id);
          if (prod) {
            const newStock = Math.max(0, Number(prod.stock_qty) - Number(it.quantity));
            await supabase.from('products').update({ stock_qty: newStock }).eq('id', it.product_id);
          }
        }
      }

      // 4. สร้างกำหนดการชำระเงิน (ไม่มีดอกเบี้ย)
      const schedules: {
        loan_id: string;
        installment_no: number;
        due_date: string | null;
        expected_amount: number;
        status: string;
        notes: string;
      }[] = [];

      if (scheduleType === 'monthly' && count > 1) {
        const basePerMonth = Math.floor((totalAmount / count) * 100) / 100;
        let allocated = 0;
        const start = dueDate ? new Date(dueDate) : new Date(loanDate);
        for (let i = 1; i <= count; i++) {
          const d = new Date(start);
          if (!dueDate) d.setMonth(d.getMonth() + i);
          else if (i > 1) d.setMonth(d.getMonth() + (i - 1));
          const amt =
            i === count ? Number((totalAmount - allocated).toFixed(2)) : basePerMonth;
          allocated += amt;
          schedules.push({
            loan_id: loanData.id,
            installment_no: i,
            due_date: d.toISOString().slice(0, 10),
            expected_amount: amt,
            status: 'pending',
            notes: `งวดที่ ${i}/${count} (ไม่มีดอกเบี้ย)`,
          });
        }
      } else {
        schedules.push({
          loan_id: loanData.id,
          installment_no: 1,
          due_date: dueDate || null,
          expected_amount: Number(totalAmount.toFixed(2)),
          status: 'pending',
          notes: SCHEDULE_TYPE_LABELS[scheduleType],
        });
      }

      const { error: schedErr } = await supabase.from('payment_schedules').insert(schedules);
      if (schedErr) throw schedErr;

      // 5. อัปโหลดรูปส่งมอบสินค้า (Private Storage)
      if (deliveryFile) {
        const up = await uploadPrivateDocument('loan-delivery', loanData.id, deliveryFile);
        if (up.error) throw new Error(up.error);
        await supabase
          .from('loans')
          .update({ delivery_photo_path: up.path })
          .eq('id', loanData.id);
      }

      await recordAuditLog('create_loan', 'loans', loanData.id, {
        contract_no: loanData.contract_no,
        total_amount: totalAmount,
      });

      setSuccess(`สร้างสัญญาสินเชื่อเลขที่ ${loanData.contract_no} เรียบร้อยแล้ว`);
      setCreateOpen(false);
      resetCreateForm();
      await fetchData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'สร้างรายการสินเชื่อไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const filtered = loans.filter((l) => {
    if (statusFilter !== 'all' && l.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      l.contract_no.toLowerCase().includes(q) ||
      (l.customer?.full_name || '').toLowerCase().includes(q) ||
      (l.customer?.customer_code || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ระบบสินเชื่อปุ๋ย</h1>
          <p className="text-sm text-slate-500">ออกสัญญาสินเชื่อหลายรายการสินค้า คำนวณเฉพาะเงินต้น ไม่มีดอกเบี้ย</p>
        </div>
        <button
          onClick={() => {
            resetCreateForm();
            setCreateOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 shadow-sm"
        >
          <Plus className="h-4 w-4" />
          <span>สร้างสัญญาสินเชื่อใหม่</span>
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess(null)} />}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="ค้นหาเลขสัญญา หรือชื่อลูกค้า..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
        >
          <option value="all">ทุกสถานะ</option>
          <option value="active">กำลังผ่อนชำระ</option>
          <option value="overdue">เกินกำหนด</option>
          <option value="paid">ชำระครบแล้ว</option>
          <option value="cancelled">ยกเลิก</option>
        </select>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : filtered.length === 0 ? (
        <EmptyState title="ยังไม่มีสัญญาสินเชื่อ" description="กดปุ่ม สร้างสัญญาสินเชื่อใหม่ เพื่อเริ่มบันทึกรายการ" />
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">เลขสัญญา</th>
                  <th className="px-4 py-3">ลูกค้า</th>
                  <th className="px-4 py-3">วันที่ / ครบกำหนด</th>
                  <th className="px-4 py-3">รูปแบบชำระ</th>
                  <th className="px-4 py-3 text-right">เงินต้น</th>
                  <th className="px-4 py-3 text-right">ชำระแล้ว</th>
                  <th className="px-4 py-3 text-right">คงเหลือ</th>
                  <th className="px-4 py-3">สถานะ</th>
                  <th className="px-4 py-3 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-brand-900">{l.contract_no}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{l.customer?.full_name || '-'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>ทำสัญญา: {formatThaiDate(l.loan_date)}</p>
                      <p>ครบกำหนด: {formatThaiDate(l.due_date)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">{SCHEDULE_TYPE_LABELS[l.schedule_type]}</td>
                    <td className="px-4 py-3 text-right">{formatBaht(l.total_amount)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700">{formatBaht(l.paid_amount)}</td>
                    <td className="px-4 py-3 text-right font-bold text-red-700">{formatBaht(l.remaining_balance)}</td>
                    <td className="px-4 py-3"><StatusBadge status={l.status} /></td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          onClick={() => setDetailLoan(l)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                        >
                          <Eye className="h-3.5 w-3.5" /> ดู
                        </button>
                        <button
                          onClick={() => navigate(`/documents?type=contract&loanId=${l.id}`)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-50 inline-flex items-center gap-1"
                        >
                          <Printer className="h-3.5 w-3.5" /> พิมพ์
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal สร้างสัญญาสินเชื่อ */}
      <Modal
        open={createOpen}
        title="สร้างสัญญาสินเชื่อปุ๋ยใหม่ (ไม่มีดอกเบี้ย)"
        onClose={() => setCreateOpen(false)}
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreateLoan} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-700 mb-1">เลือกลูกค้า *</label>
              <select
                required
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              >
                <option value="">-- กรุณาเลือกลูกค้า --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customer_code} - {c.full_name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">วันที่ทำรายการ *</label>
              <input
                type="date"
                required
                value={loanDate}
                onChange={(e) => setLoanDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">รูปแบบการชำระ *</label>
              <select
                value={scheduleType}
                onChange={(e) => setScheduleType(e.target.value as ScheduleType)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              >
                <option value="after_harvest">1. ชำระหลังเก็บเกี่ยว</option>
                <option value="monthly">2. ชำระรายเดือน</option>
                <option value="custom_date">3. กำหนดวันชำระเอง</option>
                <option value="flexible">4. ชำระเต็มจำนวนหรือแบ่งชำระ</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                {scheduleType === 'monthly' ? 'วันครบกำหนดงวดแรก' : 'วันครบกำหนดชำระ (ถ้ามี)'}
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            {scheduleType === 'monthly' && (
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">จำนวนงวด (เดือน)</label>
                <input
                  type="number"
                  min={1}
                  max={36}
                  value={installmentCount}
                  onChange={(e) => setInstallmentCount(Number(e.target.value || 1))}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
            )}
          </div>

          {/* รายการสินค้า */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">รายการสินค้าและปุ๋ย</h4>
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-100"
              >
                <Plus className="h-3.5 w-3.5" /> เพิ่มรายการสินค้า
              </button>
            </div>

            <div className="space-y-2.5">
              {items.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 rounded-xl border border-slate-200 p-3 bg-slate-50/70">
                  <div className="col-span-12 sm:col-span-5">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">เลือกสินค้า</label>
                    <select
                      value={it.product_id}
                      onChange={(e) => handleProductSelect(idx, e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    >
                      <option value="">-- เลือกจากคลังสินค้า --</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.formula ? `(${p.formula})` : ''} — {formatBaht(p.unit_price)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">จำนวน</label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={it.quantity}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, quantity: Number(e.target.value) } : row))
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    />
                  </div>
                  <div className="col-span-5 sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">ราคา/หน่วย</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={it.unit_price}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, unit_price: Number(e.target.value) } : row))
                        )
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-2 flex flex-col justify-between items-end">
                    <span className="text-[11px] text-slate-500">รวม</span>
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-bold text-slate-900">
                        {formatBaht(it.quantity * it.unit_price)}
                      </span>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeItemRow(idx)}
                          className="text-red-500 hover:text-red-700 p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between rounded-xl bg-brand-900 px-4 py-3 text-white">
              <span className="text-sm font-medium">ยอดสินเชื่อรวม (ไม่มีดอกเบี้ย 0%)</span>
              <span className="text-xl font-bold">{formatBaht(totalAmount)}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">รูปถ่ายการส่งมอบสินค้า (Private)</label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-xs text-slate-600 hover:bg-slate-50">
                <Upload className="h-4 w-4" />
                <span className="truncate">{deliveryFile ? deliveryFile.name : 'เลือกรูปถ่ายส่งมอบสินค้า'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setDeliveryFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">หมายเหตุ</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="เช่น ส่งมอบที่บ้านลูกค้า"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-brand-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
            >
              {saving ? 'กำลังบันทึกสัญญา...' : 'บันทึกสัญญาสินเชื่อ'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal รายละเอียดสัญญา */}
      <Modal
        open={Boolean(detailLoan)}
        title={`รายละเอียดสัญญา ${detailLoan?.contract_no || ''}`}
        onClose={() => setDetailLoan(null)}
        maxWidth="max-w-3xl"
      >
        {detailLoan && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-slate-50 p-4 text-sm border border-slate-200">
              <div>
                <p className="text-xs text-slate-500">ลูกค้า</p>
                <p className="font-bold">{detailLoan.customer?.full_name}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">ยอดเงินต้น</p>
                <p className="font-bold">{formatBaht(detailLoan.total_amount)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">ชำระสะสม</p>
                <p className="font-bold text-emerald-700">{formatBaht(detailLoan.paid_amount)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">คงเหลือ</p>
                <p className="font-bold text-red-700">{formatBaht(detailLoan.remaining_balance)}</p>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-sm mb-2">รายการสินค้าในสัญญา</h4>
              <table className="w-full text-xs border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-3 py-2 text-left">สินค้า</th>
                    <th className="px-3 py-2 text-right">จำนวน</th>
                    <th className="px-3 py-2 text-right">ราคา/หน่วย</th>
                    <th className="px-3 py-2 text-right">รวม</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(detailLoan.loan_items ?? []).map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2">
                        {it.product_name} {it.product_formula ? `(${it.product_formula})` : ''}
                      </td>
                      <td className="px-3 py-2 text-right">{it.quantity} {it.unit}</td>
                      <td className="px-3 py-2 text-right">{formatBaht(it.unit_price)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatBaht(it.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <PrivateImagePreview filePath={detailLoan.delivery_photo_path} label="รูปถ่ายการส่งมอบสินค้า" />

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => navigate(`/documents?type=delivery&loanId=${detailLoan.id}`)}
                className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                พิมพ์ใบส่งสินค้า
              </button>
              <button
                onClick={() => navigate(`/documents?type=contract&loanId=${detailLoan.id}`)}
                className="rounded-xl bg-brand-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                พิมพ์สัญญาสินเชื่อ A4
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
