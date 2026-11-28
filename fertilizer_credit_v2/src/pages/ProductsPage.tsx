import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Edit2, Power } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { recordAuditLog } from '../lib/audit';
import { formatBaht } from '../lib/format';
import { LoadingSpinner, EmptyState, AlertBanner, Modal } from '../components/UI';
import type { Product } from '../types/database';

const CATEGORIES = ['ปุ๋ยเคมี', 'ปุ๋ยอินทรีย์', 'ปุ๋ยน้ำ/อาหารเสริม', 'ยาปราบศัตรูพืช', 'เมล็ดพันธุ์', 'อื่นๆ'];

const EMPTY_FORM = {
  product_code: '',
  name: '',
  category: 'ปุ๋ยเคมี',
  brand: '',
  formula: '',
  unit: 'กระสอบ',
  unit_price: '',
  cost_price: '',
  stock_qty: '0',
};

export default function ProductsPage() {
  const { user, profile } = useAuth();
  const isAdmin = profile?.role === 'admin';

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('products')
      .select('*')
      .order('is_active', { ascending: false })
      .order('name', { ascending: true });

    if (err) setError(err.message);
    else setProducts((data ?? []) as Product[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, product_code: `PRD-${String(products.length + 1).padStart(4, '0')}` });
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      product_code: p.product_code,
      name: p.name,
      category: p.category,
      brand: p.brand || '',
      formula: p.formula || '',
      unit: p.unit,
      unit_price: String(p.unit_price),
      cost_price: String(p.cost_price),
      stock_qty: String(p.stock_qty),
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);

    const payload = {
      product_code: form.product_code.trim(),
      name: form.name.trim(),
      category: form.category,
      brand: form.brand.trim(),
      formula: form.formula.trim(),
      unit: form.unit.trim() || 'กระสอบ',
      unit_price: Number(form.unit_price || 0),
      cost_price: Number(form.cost_price || 0),
      stock_qty: Number(form.stock_qty || 0),
    };

    try {
      if (editing) {
        const { error: updErr } = await supabase.from('products').update(payload).eq('id', editing.id);
        if (updErr) throw updErr;
        await recordAuditLog('update_product', 'products', editing.id, payload);
        setSuccess('แก้ไขข้อมูลสินค้าเรียบร้อยแล้ว');
      } else {
        const { data, error: insErr } = await supabase
          .from('products')
          .insert({ ...payload, created_by: user?.id ?? null })
          .select('id')
          .single();
        if (insErr) throw insErr;
        await recordAuditLog('create_product', 'products', data.id, payload);
        setSuccess('เพิ่มสินค้าใหม่เรียบร้อยแล้ว');
      }
      setModalOpen(false);
      await fetchProducts();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'บันทึกสินค้าไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (p: Product) => {
    const next = !p.is_active;
    const { error: err } = await supabase.from('products').update({ is_active: next }).eq('id', p.id);
    if (err) {
      setError(err.message);
    } else {
      await recordAuditLog(next ? 'enable_product' : 'disable_product', 'products', p.id, { name: p.name });
      setSuccess(next ? `เปิดใช้งานสินค้า "${p.name}" แล้ว` : `ปิดใช้งานสินค้า "${p.name}" แล้ว (ไม่ลบประวัติเก่า)`);
      fetchProducts();
    }
  };

  const filtered = products.filter((p) => {
    if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.product_code.toLowerCase().includes(q) ||
      (p.brand || '').toLowerCase().includes(q) ||
      (p.formula || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">สินค้าและปุ๋ย</h1>
          <p className="text-sm text-slate-500">จัดการสูตรปุ๋ย ราคาขาย ต้นทุน และจำนวนสต็อกคงเหลือ</p>
        </div>
        {isAdmin && (
          <button
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>เพิ่มสินค้าใหม่</span>
          </button>
        )}
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess(null)} />}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="ค้นหาชื่อสินค้า, รหัส, ยี่ห้อ หรือสูตรปุ๋ย (เช่น 15-15-15)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 py-2.5 text-sm"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm"
        >
          <option value="all">ทุกหมวดหมู่</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSpinner />
      ) : filtered.length === 0 ? (
        <EmptyState title="ไม่พบรายการสินค้า" description="ยังไม่มีสินค้าที่ตรงกับคำค้นหา" />
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">รหัส</th>
                  <th className="px-4 py-3">สินค้า / สูตรปุ๋ย</th>
                  <th className="px-4 py-3">หมวดหมู่ / ยี่ห้อ</th>
                  <th className="px-4 py-3 text-right">ราคาขาย</th>
                  {isAdmin && <th className="px-4 py-3 text-right">ต้นทุน</th>}
                  <th className="px-4 py-3 text-right">คงเหลือ</th>
                  <th className="px-4 py-3">สถานะ</th>
                  <th className="px-4 py-3 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((p) => (
                  <tr key={p.id} className={!p.is_active ? 'bg-slate-50 opacity-60' : 'hover:bg-slate-50'}>
                    <td className="px-4 py-3 font-mono text-xs">{p.product_code}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      {p.formula && <p className="text-xs text-brand-800">สูตร {p.formula}</p>}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{p.category}</p>
                      {p.brand && <p className="text-xs text-slate-400">{p.brand}</p>}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {formatBaht(p.unit_price)} / {p.unit}
                    </td>
                    {isAdmin && <td className="px-4 py-3 text-right text-slate-600">{formatBaht(p.cost_price)}</td>}
                    <td className="px-4 py-3 text-right font-bold">
                      <span className={p.stock_qty <= 5 ? 'text-red-600' : 'text-slate-900'}>
                        {Number(p.stock_qty).toLocaleString('th-TH')} {p.unit}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          p.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {p.is_active ? 'เปิดขาย' : 'ปิดใช้งาน'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          onClick={() => openEdit(p)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-50 inline-flex items-center gap-1"
                        >
                          <Edit2 className="h-3.5 w-3.5" /> แก้ไข
                        </button>
                        {isAdmin && (
                          <button
                            onClick={() => toggleActive(p)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"
                            title="ปิด/เปิดใช้งานแบบปลอดภัย"
                          >
                            <Power className="h-3.5 w-3.5" /> {p.is_active ? 'ปิด' : 'เปิด'}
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
      )}

      <Modal
        open={modalOpen}
        title={editing ? 'แก้ไขข้อมูลสินค้า' : 'เพิ่มสินค้าใหม่'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">รหัสสินค้า *</label>
              <input
                type="text"
                required
                value={form.product_code}
                onChange={(e) => setForm({ ...form, product_code: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">ประเภทสินค้า *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-700 mb-1">ชื่อสินค้า *</label>
              <input
                type="text"
                required
                placeholder="เช่น ปุ๋ยยูเรีย ตราหัววัวคันไถ"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">ยี่ห้อ</label>
              <input
                type="text"
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">สูตรปุ๋ย</label>
              <input
                type="text"
                placeholder="เช่น 46-0-0, 15-15-15"
                value={form.formula}
                onChange={(e) => setForm({ ...form, formula: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">หน่วยนับ *</label>
              <input
                type="text"
                required
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="กระสอบ / ถุง / ขวด"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">จำนวนคงเหลือ</label>
              <input
                type="number"
                step="0.01"
                value={form.stock_qty}
                onChange={(e) => setForm({ ...form, stock_qty: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">ราคาขายต่อหน่วย (บาท) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.unit_price}
                onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1">ต้นทุนต่อหน่วย (บาท)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.cost_price}
                onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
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
              {saving ? 'กำลังบันทึก...' : 'บันทึกสินค้า'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
