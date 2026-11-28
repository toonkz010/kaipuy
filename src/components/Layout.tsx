import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Package,
  FileSpreadsheet,
  Wallet,
  Printer,
  BarChart3,
  ShieldCheck,
  Settings,
  LogOut,
  Menu,
  X,
  Sprout,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatPhoneDisplay } from '../lib/phone';
import { ROLE_LABELS } from '../lib/format';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'แดชบอร์ด', icon: LayoutDashboard },
  { to: '/customers', label: 'ลูกค้า', icon: Users },
  { to: '/products', label: 'สินค้าและปุ๋ย', icon: Package },
  { to: '/loans', label: 'สินเชื่อปุ๋ย', icon: FileSpreadsheet },
  { to: '/payments', label: 'รับชำระเงิน', icon: Wallet },
  { to: '/documents', label: 'เอกสาร A4', icon: Printer },
  { to: '/reports', label: 'รายงาน', icon: BarChart3 },
  { to: '/users', label: 'จัดการผู้ใช้งาน', icon: ShieldCheck, adminOnly: true },
  { to: '/settings', label: 'ตั้งค่าร้าน', icon: Settings, adminOnly: true },
];

export function Layout() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || profile?.role === 'admin'
  );

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const mobileBottomItems = visibleItems.slice(0, 5);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col bg-brand-900 text-white shrink-0 no-print">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-brand-800">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-700">
            <Sprout className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-tight">Fertilizer Credit</h1>
            <p className="text-xs text-emerald-200">ระบบบริหารสินเชื่อปุ๋ย</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-white text-brand-900 shadow-sm'
                      : 'text-emerald-100 hover:bg-brand-800 hover:text-white'
                  }`
                }
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-brand-800 p-4">
          <div className="mb-3 rounded-xl bg-brand-950/50 px-3 py-2.5">
            <p className="text-sm font-semibold truncate">
              {profile?.full_name || formatPhoneDisplay(profile?.phone)}
            </p>
            <p className="text-xs text-emerald-300">
              {profile ? ROLE_LABELS[profile.role] : ''}
            </p>
          </div>
          <button
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-800 px-3 py-2.5 text-sm font-medium text-white hover:bg-red-700 transition"
          >
            <LogOut className="h-4 w-4" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between bg-brand-900 px-4 py-3 text-white shadow no-print">
        <div className="flex items-center gap-2.5">
          <Sprout className="h-6 w-6 text-emerald-300" />
          <span className="font-bold text-base">สินเชื่อปุ๋ย</span>
        </div>
        <button
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="rounded-lg p-2 hover:bg-brand-800"
          aria-label="เปิดเมนู"
        >
          {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </header>

      {/* Mobile Slide-down Menu */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-x-0 top-[56px] bottom-0 z-40 bg-brand-900 text-white p-4 overflow-y-auto no-print">
          <div className="mb-4 rounded-xl bg-brand-950/60 p-3">
            <p className="font-semibold">
              {profile?.full_name || formatPhoneDisplay(profile?.phone)}
            </p>
            <p className="text-xs text-emerald-300">
              {profile ? ROLE_LABELS[profile.role] : ''}
            </p>
          </div>
          <div className="space-y-1">
            {visibleItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-xl px-4 py-3 text-base font-medium ${
                      isActive ? 'bg-white text-brand-900' : 'text-emerald-100 hover:bg-brand-800'
                    }`
                  }
                >
                  <Icon className="h-5 w-5" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
          <button
            onClick={handleLogout}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 text-base font-medium text-white"
          >
            <LogOut className="h-5 w-5" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-20 md:pb-8">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white grid grid-cols-5 no-print">
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-2 text-[11px] font-medium ${
                  isActive ? 'text-brand-800' : 'text-slate-500'
                }`
              }
            >
              <Icon className="h-5 w-5 mb-0.5" />
              <span className="truncate max-w-full px-1">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
