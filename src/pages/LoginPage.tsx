import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Sprout, Phone, Lock, Info } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AlertBanner } from '../components/UI';

export default function LoginPage() {
  const { user, loading, signInWithPhone } = useAuth();
  const navigate = useNavigate();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForgotInfo, setShowForgotInfo] = useState(false);

  if (!loading && user) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await signInWithPhone(phone, password);
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
    } else {
      navigate('/');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-brand-950 via-brand-900 to-emerald-800 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white p-7 sm:p-8 shadow-2xl">
        <div className="text-center mb-7">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-900 text-white shadow-md">
            <Sprout className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900">ระบบบริหารสินเชื่อปุ๋ย</h1>
          <p className="mt-1 text-sm text-slate-500">เข้าสู่ระบบด้วยเบอร์โทรศัพท์และรหัสผ่าน</p>
        </div>

        {error && (
          <div className="mb-4">
            <AlertBanner type="error" message={error} onClose={() => setError(null)} />
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-phone" className="block text-sm font-semibold text-slate-700 mb-1.5">
              เบอร์โทรศัพท์
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                id="login-phone"
                type="tel"
                inputMode="tel"
                autoComplete="username"
                placeholder="เช่น 0812345678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-300 pl-11 pr-4 py-3 text-base focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-700/20"
              />
            </div>
          </div>

          <div>
            <label htmlFor="login-password" className="block text-sm font-semibold text-slate-700 mb-1.5">
              รหัสผ่าน
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="กรอกรหัสผ่าน"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-300 pl-11 pr-4 py-3 text-base focus:border-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-700/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-brand-900 py-3.5 text-base font-semibold text-white hover:bg-brand-800 disabled:opacity-60 transition shadow-sm"
          >
            {submitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
          </button>
        </form>

        <div className="mt-5 flex items-center justify-between text-sm">
          <button
            type="button"
            onClick={() => setShowForgotInfo((v) => !v)}
            className="text-slate-500 hover:text-brand-800 underline"
          >
            ลืมรหัสผ่าน?
          </button>
          <Link to="/register" className="font-semibold text-brand-800 hover:text-brand-900">
            สมัครสมาชิกใหม่
          </Link>
        </div>

        {showForgotInfo && (
          <div className="mt-4 rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 flex gap-2">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
            <div>
              <p className="font-semibold">กรณีลืมรหัสผ่าน</p>
              <p className="mt-0.5">
                ระบบนี้ไม่ใช้อีเมลหรือ SMS กรุณาติดต่อ<strong>เจ้าของร้าน (ผู้ดูแลระบบ)</strong>{' '}
                เพื่อทำการตั้งรหัสผ่านใหม่ให้ผ่านระบบผู้ดูแลอย่างปลอดภัย
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
