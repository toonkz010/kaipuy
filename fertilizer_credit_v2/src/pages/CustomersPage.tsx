import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Edit2, Eye, Printer, Upload } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { uploadPrivateDocument } from '../lib/storage';
import { recordAuditLog } from '../lib/audit';
import { formatBaht, formatThaiDate, PAYMENT_METHOD_LABELS } from '../lib/format';
import { formatPhoneDisplay } from '../lib/phone';
import {
  LoadingSpinner,
  EmptyState,
  AlertBanner,
  Modal,
  StatusBadge,
  PrivateImagePreview,
} from '../components/UI';
import type { Customer, Loan, Payment } from '../types/database';

interface CustomerFormState {
  full_name: string;
  phone: string;
  national_id: string;
  address: string;
  subdistrict: string;
  district: string;
  province: string;
  notes: string;
}

const EMPTY_FORM: CustomerFormState = {
  full_name: '',
  phone: '',
  national_id: '',
  address: '',
  subdistrict: '',
  district: '',
  province: '',
  notes: '',
};

export default function CustomersPage() {
  const { user } = useAuth();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [debtByCustomer, setDebtByCustomer] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [idCardFile, setIdCardFile] = useState<File | null>(null);
  const [deliveryFile, setDeliveryFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // Detail Modal
  const [detailCustomer, setDetailCustomer] = useState<Customer | null>(null);
  const [detailLoans, setDetailLoans] = useState<Loan[]>([]);
  const [detailPayments, setDetailPayments] = useState<Payment[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [custRes, loansRes] = await Promise.all([
      supabase.from('customers').select('*').eq('is_active', true).order('created_at', { ascending: false }),
      supabase.from('loans').select('customer_id, remaining_balance, status').neq('status', 'cancelled'),
    ]);

    if (custRes.error) {
      setError(custRes.error.message);
    } else {
      setCustomers((custRes.data ?? []) as Customer[]);
    }

    if (!loansRes.error && loansRes.data) {
      const map: Record<string, number> = {};
      for (const l of loansRes.data) {
        map[l.customer_id] = (map[l.customer_id] || 0) + Number(l.remaining_balance || 0);
      }
      setDebtByCustomer(map);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  const openCreate = () => {
    setEditingCustomer(null);
    setForm(EMPTY_FORM);
    setIdCardFile(null);
    setDeliveryFile(null);
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditingCustomer(c);
    setForm({
      full_name: c.full_name,
      phone: c.phone || '',
      national_id: c.national_id || '',
      address: c.address || '',
      subdistrict: c.subdistrict || '',
      district: c.district || '',
      province: c.province || '',
      notes: c.notes || '',
    });
    setIdCardFile(null);
    setDeliveryFile(null);
    setModalOpen(true);
  };

  const openDetail = async (c: Customer) => {
    setDetailCustomer(c);
    setLoadingDetail(true);
    const [loansRes, payRes] = await Promise.all([
      supabase.from('loans').select('*').eq('customer_id', c.id).order('loan_date', { ascending: false }),
      supabase
        .from('payments')
        .select('*, loan:loans(contract_no)')
        .eq('customer_id', c.id)
        .order('payment_date', { ascending: false }),
    ]);
    setDetailLoans((loansRes.data ?? []) as Loan[]);
    setDetailPayments((payRes.data ?? []) as Payment[]);
    setLoadingDetail(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!form.full_name.trim()) {
      setError('กรุณากรอกชื่อ-นามสกุลลูกค้า');
      return;
    }

    setSaving(true);
    try {
      let customerId = editingCustomer?.id;
      let idCardPath = editingCustomer?.id_card_path ?? null;
      let deliveryPhotoPath = editingCustomer?.delivery_photo_path ?? null;

      if (editingCustomer) {
        const { error: updErr } = await supabase
          .from('customers')
          .update({
            full_name: form.full_name.trim(),
            phone: form.phone.trim() || null,
            national_id: form.national_id.trim() || null,
            address: form.address.trim() || null,
            subdistrict: form.subdistrict.trim() || null,
            district: form.district.trim() || null,
            province: form.province.trim() || null,
            notes: form.notes.trim() || null,
          })
          .eq('id', editingCustomer.id);
        if (updErr) throw updErr;
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('customers')
          .insert({
            customer_code: '',
            full_name: form.full_name.trim(),
            phone: form.phone.trim() || null,
            national_id: form.national_id.trim() || null,
            address: form.address.trim() || null,
            subdistrict: form.subdistrict.trim() || null,
            district: form.district.trim() || null,
            province: form.province.trim() || null,
            notes: form.notes.trim() || null,
            created_by: user?.id ?? null,
          })
          .select('id')
          .single();
        if (insErr) throw insErr;
        customerId = inserted.id;
      }

      if (customerId && (idCardFile || deliveryFile)) {
        if (idCardFile) {
          const up = await uploadPrivateDocument('id-cards', customerId, idCardFile);
          if (up.error) throw new Error(up.error);
          idCardPath = up.path;
        }
        if (deliveryFile) {
          const up = await uploadPrivateDocument('customer-delivery', customerId, deliveryFile);
          if (up.error) throw new Error(up.error);
          deliveryPhotoPath = up.path;
        }
        const { error: fileUpdErr } = await supabase
          .from('customers')
          .update({
            id_card_path: idCardPath,
            delivery_photo_path: deliveryPhotoPath,
          })
          .eq('id', customerId);
        if (fileUpdErr) throw fileUpdErr;
      }

      await recordAuditLog(
        editingCustomer ? 'update_customer' : 'create_customer',
        'customers',
        customerId,
        { full_name: form.full_name.trim() }
      );

      setSuccess(editingCustomer ? 'แก้ไขข้อมูลลูกค้าเรียบร้อยแล้ว' : 'เพิ่มลูกค้าใหม่เรียบร้อยแล้ว');
      setModalOpen(false);
      await fetchCustomers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'บันทึกข้อมูลลูกค้าไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const filtered = customers.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.full_name.toLowerCase().includes(q) ||
      c.customer_code.toLowerCase().includes(q) ||
      (c.phone || '').toLowerCase().includes(q) ||
      (c.national_id || '').toLowerCase().includes(q) ||
      (c.district || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">จัดการลูกค้า</h1>
          <p className="text-sm text-slate-500">ข้อมูลลูกค้า เอกสารส่วนตัว (Private Storage) และประวัติสินเชื่อ</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 shadow-sm"
        >
          <Plus className="h-4 w-4" />
          <span>เพิ่มลูกค้าใหม่</span>
        </button>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess(null)} />}

      <div className="relative no-print">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="text"
          placeholder="ค้นหาด้วยชื่อ, รหัสลูกค้า, เบอร์โทร, เลขบัตรประชาชน หรืออำเภอ..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-sm focus:border-brand-700 focus:outline-none"
        />
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="ไม่พบข้อมูลลูกค้า"
          description="กดปุ่ม เพิ่มลูกค้าใหม่ เพื่อเริ่มบันทึกรายชื่อลูกค้าสินเชื่อปุ๋ย"
        />
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden no-print">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">รหัส</th>
                  <th className="px-4 py-3">ชื่อ-นามสกุล</th>
                  <th className="px-4 py-3">เบอร์โทร</th>
                  <th className="px-4 py-3">ที่อยู่ (ต./อ./จ.)</th>
                  <th className="px-4 py-3 text-right">ยอดหนี้คงเหลือ</th>
                  <th className="px-4 py-3 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((c) => {
                  const debt = debtByCustomer[c.id] || 0;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-brand-900">
                        {c.customer_code}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{c.full_name}</td>
                      <td className="px-4 py-3">{formatPhoneDisplay(c.phone)}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {[c.subdistrict, c.district, c.province].filter(Boolean).join(' ') || '-'}
                      </td>
                      <td className="px-4 py-3 text-right font-bold">
                        <span className={debt > 0 ? 'text-red-700' : 'text-emerald-700'}>
                          {formatBaht(debt)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openDetail(c)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1"
                          >
                            <Eye className="h-3.5 w-3.5" /> ประวัติ
                          </button>
                          <button
                            onClick={() => openEdit(c)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-50 inline-flex items-center gap-1"
                          >
                            <Edit2 className="h-3.5 w-3.5" /> แก้ไข
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal เพิ่ม / แก้ไขลูกค้า */}
      <Modal
        open={modalOpen}
        title={editingCustomer ? `แก้ไขข้อมูลลูกค้า (${editingCustomer.customer_code})` : 'เพิ่มลูกค้าใหม่'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-700 mb-1">ชื่อ-นามสกุล *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">เบอร์โทรศัพท์</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="0812345678"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">เลขบัตรประชาชน (13 หลัก)</label>
              <input
                type="text"
                maxLength={13}
                value={form.national_id}
                onChange={(e) => setForm({ ...form, national_id: e.target.value.replace(/\D/g, '') })}
                placeholder="1234567890123"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-700 mb-1">ที่อยู่ (บ้านเลขที่ / หมู่ / ถนน)</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">ตำบล</label>
              <input
                type="text"
                value={form.subdistrict}
                onChange={(e) => setForm({ ...form, subdistrict: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">อำเภอ</label>
              <input
                type="text"
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">จังหวัด</label>
              <input
                type="text"
                value={form.province}
                onChange={(e) => setForm({ ...form, province: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">หมายเหตุ</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                รูปบัตรประชาชน (เก็บแบบ Private)
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-xs text-slate-600 hover:bg-slate-50">
                <Upload className="h-4 w-4" />
                <span className="truncate">{idCardFile ? idCardFile.name : 'เลือกรูปบัตรประชาชน'}</span>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => setIdCardFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">
                รูปถ่ายตอนรับสินค้า (เก็บแบบ Private)
              </label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-xs text-slate-600 hover:bg-slate-50">
                <Upload className="h-4 w-4" />
                <span className="truncate">{deliveryFile ? deliveryFile.name : 'เลือกรูปรับสินค้า'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => setDeliveryFile(e.target.files?.[0] ?? null)}
                />
              </label>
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
              {saving ? 'กำลังบันทึก...' : 'บันทึกข้อมูลลูกค้า'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal รายละเอียดลูกค้า + ประวัติสินเชื่อ + พิมพ์ */}
      <Modal
        open={Boolean(detailCustomer)}
        title={`ข้อมูลลูกค้า: ${detailCustomer?.full_name || ''}`}
        onClose={() => setDetailCustomer(null)}
        maxWidth="max-w-3xl"
      >
        {detailCustomer && (
          <div className="space-y-5">
            <div className="flex justify-end no-print">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-900 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800"
              >
                <Printer className="h-4 w-4" /> พิมพ์ข้อมูลลูกค้า
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 text-sm border border-slate-200">
              <div><span className="text-slate-500">รหัสลูกค้า:</span> <strong>{detailCustomer.customer_code}</strong></div>
              <div><span className="text-slate-500">เบอร์โทร:</span> <strong>{formatPhoneDisplay(detailCustomer.phone)}</strong></div>
              <div><span className="text-slate-500">เลขบัตรประชาชน:</span> <strong className="font-mono">{detailCustomer.national_id || '-'}</strong></div>
              <div>
                <span className="text-slate-500">ยอดหนี้คงเหลือรวม:</span>{' '}
                <strong className="text-red-700">{formatBaht(debtByCustomer[detailCustomer.id] || 0)}</strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-500">ที่อยู่:</span>{' '}
                {[detailCustomer.address, detailCustomer.subdistrict, detailCustomer.district, detailCustomer.province]
                  .filter(Boolean)
                  .join(' ') || '-'}
              </div>
              {detailCustomer.notes && (
                <div className="sm:col-span-2">
                  <span className="text-slate-500">หมายเหตุ:</span> {detailCustomer.notes}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <PrivateImagePreview filePath={detailCustomer.id_card_path} label="รูปบัตรประชาชน" />
              <PrivateImagePreview filePath={detailCustomer.delivery_photo_path} label="รูปถ่ายตอนรับสินค้า" />
            </div>

            {loadingDetail ? (
              <LoadingSpinner text="กำลังโหลดประวัติ..." />
            ) : (
              <>
                <div>
                  <h4 className="font-bold text-slate-900 mb-2">ประวัติสัญญาสินเชื่อ ({detailLoans.length})</h4>
                  {detailLoans.length === 0 ? (
                    <p className="text-sm text-slate-500">ยังไม่มีรายการสินเชื่อ</p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50">
                          <tr>
                            <th className="px-3 py-2">เลขสัญญา</th>
                            <th className="px-3 py-2">วันที่</th>
                            <th className="px-3 py-2 text-right">ยอดเงินต้น</th>
                            <th className="px-3 py-2 text-right">ชำระแล้ว</th>
                            <th className="px-3 py-2 text-right">คงเหลือ</th>
                            <th className="px-3 py-2">สถานะ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailLoans.map((l) => (
                            <tr key={l.id}>
                              <td className="px-3 py-2 font-semibold">{l.contract_no}</td>
                              <td className="px-3 py-2">{formatThaiDate(l.loan_date)}</td>
                              <td className="px-3 py-2 text-right">{formatBaht(l.total_amount)}</td>
                              <td className="px-3 py-2 text-right text-emerald-700">{formatBaht(l.paid_amount)}</td>
                              <td className="px-3 py-2 text-right font-bold text-red-700">{formatBaht(l.remaining_balance)}</td>
                              <td className="px-3 py-2"><StatusBadge status={l.status} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="font-bold text-slate-900 mb-2">ประวัติการชำระเงิน ({detailPayments.length})</h4>
                  {detailPayments.length === 0 ? (
                    <p className="text-sm text-slate-500">ยังไม่มีประวัติการชำระเงิน</p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50">
                          <tr>
                            <th className="px-3 py-2">เลขใบเสร็จ</th>
                            <th className="px-3 py-2">วันที่ชำระ</th>
                            <th className="px-3 py-2">เลขสัญญา</th>
                            <th className="px-3 py-2">ช่องทาง</th>
                            <th className="px-3 py-2 text-right">จำนวนเงิน</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detailPayments.map((p) => (
                            <tr key={p.id}>
                              <td className="px-3 py-2 font-semibold">{p.receipt_no}</td>
                              <td className="px-3 py-2">{formatThaiDate(p.payment_date)}</td>
                              <td className="px-3 py-2">{p.loan?.contract_no || '-'}</td>
                              <td className="px-3 py-2">{PAYMENT_METHOD_LABELS[p.payment_method]}</td>
                              <td className="px-3 py-2 text-right font-bold text-emerald-700">{formatBaht(p.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
