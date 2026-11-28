import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  formatBaht,
  formatThaiDate,
  PAYMENT_METHOD_LABELS,
  SCHEDULE_TYPE_LABELS,
} from '../lib/format';
import { formatPhoneDisplay } from '../lib/phone';
import { LoadingSpinner } from '../components/UI';
import type { Customer, Loan, Payment, ShopSettings } from '../types/database';

type DocType = 'contract' | 'delivery' | 'receipt' | 'debt_summary' | 'payment_history';

export default function DocumentsPage() {
  const [searchParams] = useSearchParams();
  const [docType, setDocType] = useState<DocType>(
    (searchParams.get('type') as DocType) || 'contract'
  );
  const [selectedLoanId, setSelectedLoanId] = useState(searchParams.get('loanId') || '');
  const [selectedPaymentId, setSelectedPaymentId] = useState(searchParams.get('paymentId') || '');
  const [selectedCustomerId, setSelectedCustomerId] = useState(searchParams.get('customerId') || '');

  const [shop, setShop] = useState<ShopSettings | null>(null);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadAll = async () => {
      setLoading(true);
      const [shopRes, loansRes, payRes, custRes] = await Promise.all([
        supabase.from('shop_settings').select('*').eq('id', 1).maybeSingle(),
        supabase
          .from('loans')
          .select('*, customer:customers(*), loan_items(*), payment_schedules(*)')
          .order('created_at', { ascending: false }),
        supabase
          .from('payments')
          .select('*, customer:customers(*), loan:loans(*)')
          .order('created_at', { ascending: false }),
        supabase.from('customers').select('*').eq('is_active', true).order('full_name'),
      ]);

      setShop((shopRes.data as ShopSettings) || null);
      const loansList = (loansRes.data ?? []) as Loan[];
      const payList = (payRes.data ?? []) as Payment[];
      const custList = (custRes.data ?? []) as Customer[];

      setLoans(loansList);
      setPayments(payList);
      setCustomers(custList);

      if (!selectedLoanId && loansList.length > 0) setSelectedLoanId(loansList[0].id);
      if (!selectedPaymentId && payList.length > 0) setSelectedPaymentId(payList[0].id);
      if (!selectedCustomerId && custList.length > 0) setSelectedCustomerId(custList[0].id);

      setLoading(false);
    };
    loadAll();
  }, []);

  if (loading) return <LoadingSpinner text="กำลังเตรียมเอกสาร A4..." />;

  const activeLoan = loans.find((l) => l.id === selectedLoanId) || loans[0];
  const activePayment = payments.find((p) => p.id === selectedPaymentId) || payments[0];
  const activeCustomer = customers.find((c) => c.id === selectedCustomerId) || customers[0];

  const customerLoans = activeCustomer
    ? loans.filter((l) => l.customer_id === activeCustomer.id && l.status !== 'cancelled')
    : [];
  const customerPayments = activeCustomer
    ? payments.filter((p) => p.customer_id === activeCustomer.id)
    : [];

  const shopName = shop?.shop_name || 'ร้านจำหน่ายปุ๋ยและเคมีเกษตร';
  const shopAddress = shop?.shop_address || 'กรุณาตั้งค่าที่อยู่ร้านในเมนู ตั้งค่าร้าน';
  const shopPhone = shop?.shop_phone || '-';

  const docTitleMap: Record<DocType, string> = {
    contract: 'สัญญาสินเชื่อปุ๋ย (ไม่มีดอกเบี้ย)',
    delivery: 'ใบส่งสินค้า',
    receipt: 'ใบเสร็จรับเงิน',
    debt_summary: 'ใบสรุปยอดหนี้คงเหลือ',
    payment_history: 'รายงานประวัติการชำระเงิน',
  };

  return (
    <div className="space-y-5">
      {/* Control Bar (Hidden on Print) */}
      <div className="no-print space-y-4 rounded-2xl bg-white p-5 border border-slate-200 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">ศูนย์เอกสารพร้อมพิมพ์ (A4)</h1>
            <p className="text-xs text-slate-500">รองรับการพิมพ์และบันทึกเป็น PDF ผ่าน Browser โดยไม่ตัดขอบ</p>
          </div>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-800 shadow-sm"
          >
            <Printer className="h-4 w-4" />
            <span>พิมพ์เอกสาร / บันทึก PDF</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">ประเภทเอกสาร</label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as DocType)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="contract">1. สัญญาสินเชื่อปุ๋ย</option>
              <option value="delivery">2. ใบส่งสินค้า</option>
              <option value="receipt">3. ใบเสร็จรับเงิน</option>
              <option value="debt_summary">4. ใบสรุปยอดหนี้</option>
              <option value="payment_history">5. รายงานประวัติชำระเงิน</option>
            </select>
          </div>

          {(docType === 'contract' || docType === 'delivery') && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">เลือกสัญญาสินเชื่อ</label>
              <select
                value={selectedLoanId}
                onChange={(e) => setSelectedLoanId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {loans.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.contract_no} — {l.customer?.full_name} ({formatBaht(l.total_amount)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {docType === 'receipt' && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">เลือกใบเสร็จรับเงิน</label>
              <select
                value={selectedPaymentId}
                onChange={(e) => setSelectedPaymentId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {payments.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.receipt_no} — {p.customer?.full_name} ({formatBaht(p.amount)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {(docType === 'debt_summary' || docType === 'payment_history') && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">เลือกลูกค้า</label>
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.customer_code} — {c.full_name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* A4 Printable Sheet */}
      <div className="print-sheet mx-auto max-w-[210mm] rounded-2xl bg-white p-8 sm:p-10 shadow-md border border-slate-200 text-slate-900">
        {/* Header */}
        <div className="border-b-2 border-brand-900 pb-4 mb-5 flex flex-col sm:flex-row sm:justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-brand-950">{shopName}</h2>
            <p className="text-xs text-slate-700 mt-0.5">{shopAddress}</p>
            <p className="text-xs text-slate-700">โทร: {shopPhone}</p>
          </div>
          <div className="sm:text-right">
            <h3 className="text-lg font-bold text-brand-900">{docTitleMap[docType]}</h3>
            <p className="text-xs text-slate-600 mt-0.5">
              วันที่พิมพ์เอกสาร: {formatThaiDate(new Date().toISOString())}
            </p>
          </div>
        </div>

        {/* 1 & 2: Contract / Delivery Note */}
        {(docType === 'contract' || docType === 'delivery') && activeLoan && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-300 p-3.5 text-xs">
              <div><strong>เลขที่สัญญา:</strong> {activeLoan.contract_no}</div>
              <div><strong>วันที่ทำรายการ:</strong> {formatThaiDate(activeLoan.loan_date)}</div>
              <div><strong>ชื่อลูกค้า:</strong> {activeLoan.customer?.full_name}</div>
              <div><strong>เบอร์โทร:</strong> {formatPhoneDisplay(activeLoan.customer?.phone)}</div>
              <div className="col-span-2">
                <strong>ที่อยู่ลูกค้า:</strong>{' '}
                {[
                  activeLoan.customer?.address,
                  activeLoan.customer?.subdistrict,
                  activeLoan.customer?.district,
                  activeLoan.customer?.province,
                ]
                  .filter(Boolean)
                  .join(' ') || '-'}
              </div>
              <div><strong>รูปแบบชำระ:</strong> {SCHEDULE_TYPE_LABELS[activeLoan.schedule_type]}</div>
              <div><strong>ครบกำหนดชำระ:</strong> {formatThaiDate(activeLoan.due_date)}</div>
            </div>

            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2.5 py-2 text-center w-10">ลำดับ</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">รายการสินค้า / สูตรปุ๋ย</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">จำนวน</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">ราคา/หน่วย</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">จำนวนเงิน</th>
                </tr>
              </thead>
              <tbody>
                {(activeLoan.loan_items ?? []).map((it, idx) => (
                  <tr key={it.id}>
                    <td className="border border-slate-300 px-2.5 py-2 text-center">{idx + 1}</td>
                    <td className="border border-slate-300 px-2.5 py-2">
                      {it.product_name} {it.product_formula ? `(สูตร ${it.product_formula})` : ''}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right">
                      {it.quantity} {it.unit}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right">{formatBaht(it.unit_price)}</td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-semibold">
                      {formatBaht(it.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 font-bold">
                  <td colSpan={4} className="border border-slate-300 px-2.5 py-2 text-right">
                    ยอดรวมเงินต้นทั้งสิ้น (ไม่มีดอกเบี้ย 0%)
                  </td>
                  <td className="border border-slate-300 px-2.5 py-2 text-right text-base">
                    {formatBaht(activeLoan.total_amount)}
                  </td>
                </tr>
              </tfoot>
            </table>

            {docType === 'contract' && (
              <div className="rounded-lg border border-slate-300 p-3.5 text-xs leading-relaxed">
                <p className="font-bold mb-1">ข้อตกลงและเงื่อนไข:</p>
                <p>{shop?.contract_terms || 'ข้าพเจ้าตกลงรับสินค้าตามรายการข้างต้นและยินยอมชำระเงินต้นตามกำหนดโดยไม่มีดอกเบี้ย'}</p>
              </div>
            )}
          </div>
        )}

        {/* 3: Payment Receipt */}
        {docType === 'receipt' && activePayment && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-300 p-3.5 text-xs">
              <div><strong>เลขที่ใบเสร็จ:</strong> {activePayment.receipt_no}</div>
              <div><strong>วันที่รับชำระ:</strong> {formatThaiDate(activePayment.payment_date)}</div>
              <div><strong>ได้รับเงินจาก:</strong> {activePayment.customer?.full_name}</div>
              <div><strong>เลขที่สัญญา:</strong> {activePayment.loan?.contract_no}</div>
              <div><strong>ช่องทางชำระ:</strong> {PAYMENT_METHOD_LABELS[activePayment.payment_method]}</div>
              <div><strong>หมายเหตุ:</strong> {activePayment.notes || '-'}</div>
            </div>

            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-3 py-2 text-left">รายการ</th>
                  <th className="border border-slate-300 px-3 py-2 text-right">จำนวนเงิน</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-300 px-3 py-3">
                    รับชำระค่างวดสินเชื่อปุ๋ย สัญญาเลขที่ {activePayment.loan?.contract_no} (ไม่มีดอกเบี้ย)
                  </td>
                  <td className="border border-slate-300 px-3 py-3 text-right font-bold text-base">
                    {formatBaht(activePayment.amount)}
                  </td>
                </tr>
              </tbody>
            </table>

            {activePayment.loan && (
              <div className="grid grid-cols-3 gap-3 rounded-lg bg-slate-50 border border-slate-300 p-3 text-xs">
                <div>เงินต้นสัญญา: <strong>{formatBaht(activePayment.loan.total_amount)}</strong></div>
                <div>ชำระสะสมแล้ว: <strong>{formatBaht(activePayment.loan.paid_amount)}</strong></div>
                <div>ยอดหนี้คงเหลือ: <strong className="text-red-700">{formatBaht(activePayment.loan.remaining_balance)}</strong></div>
              </div>
            )}
          </div>
        )}

        {/* 4: Debt Summary */}
        {docType === 'debt_summary' && activeCustomer && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-slate-300 p-3.5 grid grid-cols-2 gap-2">
              <div><strong>รหัสลูกค้า:</strong> {activeCustomer.customer_code}</div>
              <div><strong>ชื่อ-นามสกุล:</strong> {activeCustomer.full_name}</div>
              <div><strong>เบอร์โทร:</strong> {formatPhoneDisplay(activeCustomer.phone)}</div>
              <div>
                <strong>ยอดหนี้คงเหลือรวม:</strong>{' '}
                <strong className="text-sm text-red-700">
                  {formatBaht(customerLoans.reduce((s, l) => s + Number(l.remaining_balance), 0))}
                </strong>
              </div>
            </div>

            <table className="w-full border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2.5 py-2 text-left">เลขสัญญา</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">วันที่ทำสัญญา</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">ครบกำหนด</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">เงินต้น</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">ชำระแล้ว</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">คงเหลือ</th>
                </tr>
              </thead>
              <tbody>
                {customerLoans.map((l) => (
                  <tr key={l.id}>
                    <td className="border border-slate-300 px-2.5 py-2">{l.contract_no}</td>
                    <td className="border border-slate-300 px-2.5 py-2">{formatThaiDate(l.loan_date)}</td>
                    <td className="border border-slate-300 px-2.5 py-2">{formatThaiDate(l.due_date)}</td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right">{formatBaht(l.total_amount)}</td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right">{formatBaht(l.paid_amount)}</td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-bold">{formatBaht(l.remaining_balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 5: Payment History */}
        {docType === 'payment_history' && activeCustomer && (
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-slate-300 p-3.5 grid grid-cols-2 gap-2">
              <div><strong>ลูกค้า:</strong> {activeCustomer.full_name} ({activeCustomer.customer_code})</div>
              <div>
                <strong>ยอดชำระสะสมทั้งหมด:</strong>{' '}
                <strong className="text-sm text-emerald-700">
                  {formatBaht(customerPayments.reduce((s, p) => s + Number(p.amount), 0))}
                </strong>
              </div>
            </div>

            <table className="w-full border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 px-2.5 py-2 text-left">เลขใบเสร็จ</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">วันที่ชำระ</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">เลขสัญญา</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-left">ช่องทาง</th>
                  <th className="border border-slate-300 px-2.5 py-2 text-right">จำนวนเงิน</th>
                </tr>
              </thead>
              <tbody>
                {customerPayments.map((p) => (
                  <tr key={p.id}>
                    <td className="border border-slate-300 px-2.5 py-2">{p.receipt_no}</td>
                    <td className="border border-slate-300 px-2.5 py-2">{formatThaiDate(p.payment_date)}</td>
                    <td className="border border-slate-300 px-2.5 py-2">{p.loan?.contract_no}</td>
                    <td className="border border-slate-300 px-2.5 py-2">{PAYMENT_METHOD_LABELS[p.payment_method]}</td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-semibold">{formatBaht(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Signatures (Always on A4) */}
        <div className="mt-12 pt-6 grid grid-cols-2 gap-8 text-center text-xs avoid-break">
          <div className="space-y-2">
            <p className="border-b border-dotted border-slate-500 pb-8 mx-6"></p>
            <p className="font-semibold">ลงชื่อผู้ขาย / ผู้รับเงิน</p>
            <p className="text-slate-600">({shopName})</p>
            <p className="text-slate-500">วันที่ ........../........../..........</p>
          </div>
          <div className="space-y-2">
            <p className="border-b border-dotted border-slate-500 pb-8 mx-6"></p>
            <p className="font-semibold">ลงชื่อลูกค้า / ผู้รับสินค้า</p>
            <p className="text-slate-600">
              (
              {docType === 'receipt'
                ? activePayment?.customer?.full_name
                : docType === 'debt_summary' || docType === 'payment_history'
                ? activeCustomer?.full_name
                : activeLoan?.customer?.full_name || '................................'}
              )
            </p>
            <p className="text-slate-500">วันที่ ........../........../..........</p>
          </div>
        </div>
      </div>
    </div>
  );
}
