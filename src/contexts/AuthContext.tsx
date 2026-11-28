import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { normalizeThaiPhone } from '../lib/phone';
import type { Profile } from '../types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  profileError: string | null;
  signInWithPhone: (phone: string, password: string) => Promise<{ error: string | null }>;
  signUpWithPhone: (phone: string, password: string) => Promise<{ error: string | null; needsConfirm?: boolean }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadProfile = useCallback(async (uid: string) => {
    setProfileError(null);
    const { data, error } = await supabase
      .from('profiles')
      .select('id, phone, full_name, role, is_active, created_at, updated_at')
      .eq('id', uid)
      .maybeSingle();

    if (error) {
      setProfile(null);
      setProfileError(
        `ไม่สามารถอ่านข้อมูลโปรไฟล์ได้ (${error.message}) — กรุณาตรวจสอบว่ารันไฟล์ SQL 02 และ 03 ใน Supabase แล้ว`
      );
      return;
    }

    if (!data) {
      setProfile(null);
      setProfileError(
        'ไม่พบข้อมูลโปรไฟล์ของบัญชีนี้ในตาราง profiles กรุณาติดต่อเจ้าของร้านเพื่อตรวจสอบสิทธิ์'
      );
      return;
    }

    setProfile(data as Profile);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (user?.id) {
      await loadProfile(user.id);
    }
  }, [user?.id, loadProfile]);

  useEffect(() => {
    let mounted = true;

    const init = async () => {
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;

      setSession(data.session);
      setUser(data.session?.user ?? null);

      if (data.session?.user) {
        await loadProfile(data.session.user.id);
      } else {
        setProfile(null);
      }
      if (mounted) setLoading(false);
    };

    init();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      setUser(newSession?.user ?? null);
      if (newSession?.user) {
        loadProfile(newSession.user.id);
      } else {
        setProfile(null);
        setProfileError(null);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signInWithPhone = async (phone: string, password: string) => {
    const normalized = normalizeThaiPhone(phone);
    if (!normalized.valid) {
      return { error: normalized.error || 'เบอร์โทรศัพท์ไม่ถูกต้อง' };
    }
    if (!password) {
      return { error: 'กรุณากรอกรหัสผ่าน' };
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalized.emailAlias,
      password,
    });

    if (error) {
      if (error.message.toLowerCase().includes('invalid login credentials')) {
        return { error: 'เบอร์โทรศัพท์หรือรหัสผ่านไม่ถูกต้อง' };
      }
      if (error.message.toLowerCase().includes('email not confirmed')) {
        return {
          error:
            'ระบบ Supabase ยังเปิดการยืนยันอีเมลอยู่ กรุณาให้ผู้ดูแลปิด Confirm Email ใน Supabase Auth -> Providers -> Email',
        };
      }
      return { error: `เข้าสู่ระบบไม่สำเร็จ: ${error.message}` };
    }

    if (data.user) {
      await loadProfile(data.user.id);
    }
    return { error: null };
  };

  const signUpWithPhone = async (phone: string, password: string) => {
    const normalized = normalizeThaiPhone(phone);
    if (!normalized.valid) {
      return { error: normalized.error || 'เบอร์โทรศัพท์ไม่ถูกต้อง' };
    }
    if (password.length < 6) {
      return { error: 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร' };
    }

    // ห้ามส่งค่า role จากฝั่งหน้าเว็บ เด็ดขาด (ฐานข้อมูลจะตั้งเป็น pending อัตโนมัติผ่าน Trigger)
    const { data, error } = await supabase.auth.signUp({
      email: normalized.emailAlias,
      password,
      options: {
        data: {
          phone: normalized.e164,
        },
      },
    });

    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes('already registered') || msg.includes('already exists')) {
        return { error: 'เบอร์โทรศัพท์นี้ถูกใช้งานแล้ว กรุณาเข้าสู่ระบบแทน' };
      }
      if (msg.includes('invalid') && msg.includes('email')) {
        return {
          error:
            'ระบบ Authentication ไม่ยอมรับรูปแบบ Alias ภายใน กรุณาตรวจสอบการตั้งค่า Email Provider ใน Supabase',
        };
      }
      return { error: `สมัครสมาชิกไม่สำเร็จ: ${error.message}` };
    }

    // กรณี Supabase ปิด Confirm Email จะได้ Session ทันที
    if (data.user && data.session) {
      await loadProfile(data.user.id);
      return { error: null, needsConfirm: false };
    }

    // กรณี Supabase เผลอเปิด Confirm Email ไว้
    if (data.user && !data.session) {
      // ป้องกันกรณีสมัครเบอร์ซ้ำแล้ว Supabase คืน identities ว่าง
      if (Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return { error: 'เบอร์โทรศัพท์นี้ถูกสมัครใช้งานไว้แล้ว กรุณาเข้าสู่ระบบแทน' };
      }
      return {
        error:
          'สมัครสมาชิกสำเร็จแล้ว แต่ Supabase ยังเปิด Confirm Email ไว้ กรุณาแจ้งเจ้าของร้านให้ปิด Confirm Email ใน Supabase Dashboard',
        needsConfirm: true,
      };
    }

    return { error: null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setUser(null);
    setProfile(null);
    setProfileError(null);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        loading,
        profileError,
        signInWithPhone,
        signUpWithPhone,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
