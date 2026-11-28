import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { recordAuditLog } from '../lib/audit';
import { LoadingSpinner, AlertBanner } from '../components/UI';

export default function SettingsPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [shopName, setShopName] = useState('');
  const [shopAddress, setShopAddress] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [taxId, setTaxId] = useState('');
  const [contractTerms, setContractTerms] = useState('');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const { data, error: err } = await supabase
        .from('shop_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();

      if (err) {
        setError(err.message);
      } else if (data) {
        setShopName(data.shop_name || '');
        setShopAddress(data.shop_address || '');
        setShopPhone(data.shop_phone || '');
        setTaxId(data.tax_id || '');
        setContractTerms(data.contract_terms || '');
      }
      setLoading(false);
    };
    load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);

    const { error: err } = await supabase
      .from('shop_settings')
      .update({
        shop_name: shopName.trim(),
        shop_address: shopAddress.trim(),
        shop_phone: shopPhone.trim(),
        tax_id: taxId.trim(),
        contract_terms: contractTerms.trim(),
        updated_at: new Date().toISOString(),
        updated_by: user?.id ?? null,
      })
      .eq('id', 1);

    setSaving(false);
    if (err) {
      setError(err.message);
    } else {
      await recordAuditLog('update_shop_settings', 'shop_settings', '1', { shop_name: shopName.trim() });
      setSuccess('บันทึกข้อมูลร้านค้าเรียบร้อยแล้ว ข้อมูลนี้จะแสดงบนหัวเอกสาร A4 ทุกฉบับ');
    }
  };

  if (loading) return <LoadingSpinner />;

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">ตั้งค่าร้านค้า</h1>
        <p className="text-sm text-slate-500">ข้อมูลนี้จะถูกนำไปแสดงบนหัวสัญญาสินเชื่อ ใบส่งสินค้า และใบเสร็จรับเงิน A4</p>
      </div>

      {error && <AlertBanner type="error" message={error} onClose={() => setError(null)} />}
      {success && <AlertBanner type="success" message={success} onClose={() => setSuccess(null)} />}

      <form onSubmit={handleSave} className="rounded-2xl bg-white p-6 border border-slate-200 shadow-sm space-y-4">
        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-1">ชื่อร้าน *</label>
          <input
            type="text"
            required
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-1">ที่อยู่ร้าน</label>
          <textarea
            rows={2}
            value={shopAddress}
            onChange={(e) => setShopAddress(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">เบอร์โทรร้าน</label>
            <input
              type="text"
              value={shopPhone}
              onChange={(e) => setShopPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-1">เลขประจำตัวผู้เสียภาษี (ถ้ามี)</label>
            <input
              type="text"
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-semibold text-slate-700 mb-1">ข้อความเงื่อนไขท้ายสัญญาสินเชื่อ</label>
          <textarea
            rows={3}
            value={contractTerms}
            onChange={(e) => setContractTerms(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
          />
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่าร้าน'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
