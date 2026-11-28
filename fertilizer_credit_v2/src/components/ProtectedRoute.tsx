import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { LoadingSpinner } from './UI';
import PendingPage from '../pages/PendingPage';

export function ProtectedRoute({
  children,
  adminOnly = false,
}: {
  children: React.ReactNode;
  adminOnly?: boolean;
}) {
  const { user, profile, loading, profileError } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <LoadingSpinner text="กำลังตรวจสอบสิทธิ์การเข้าใช้งาน..." />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // หากยังไม่มีโปรไฟล์ / อ่านโปรไฟล์ไม่ได้ / บัญชีถูกปิด / สถานะยังเป็น pending
  // ห้ามเข้าถึงข้อมูลลูกค้าหรือการเงินเด็ดขาด
  if (profileError || !profile || !profile.is_active || profile.role === 'pending') {
    return <PendingPage />;
  }

  if (adminOnly && profile.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
