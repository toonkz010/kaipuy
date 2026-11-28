-- ============================================================================
-- 02_migration_schema.sql
-- Migration แบบ Idempotent (รันซ้ำได้ปลอดภัย ไม่ DROP TABLE และไม่ลบข้อมูลเดิม)
-- ต้องรันด้วย Role: postgres ใน Supabase SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. ตาราง public.profiles (ปรับโครงสร้างเข้ากับตารางเดิมอย่างปลอดภัย)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone text,
  full_name text,
  role text NOT NULL DEFAULT 'pending',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- เพิ่มคอลัมน์ที่อาจยังไม่มีในตาราง profiles เดิม
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS full_name text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_active boolean;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

-- ตั้งค่า default ให้คอลัมน์สำคัญโดยไม่ทับข้อมูลเดิม
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'pending';
ALTER TABLE public.profiles ALTER COLUMN is_active SET DEFAULT true;

UPDATE public.profiles SET role = 'pending' WHERE role IS NULL;
UPDATE public.profiles SET is_active = true WHERE is_active IS NULL;
UPDATE public.profiles SET created_at = now() WHERE created_at IS NULL;
UPDATE public.profiles SET updated_at = now() WHERE updated_at IS NULL;

-- ตรวจสอบ constraint ของ role ให้รองรับ admin, staff, pending
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'profiles_role_check'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_role_check
      CHECK (role IN ('admin', 'staff', 'pending'));
  END IF;
END $$;

-- Unique index สำหรับเบอร์โทร (เฉพาะที่ไม่ใช่ NULL และไม่ว่าง)
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_phone_unique
  ON public.profiles (phone)
  WHERE phone IS NOT NULL AND phone <> '';

-- ----------------------------------------------------------------------------
-- 2. ตาราง public.shop_settings (ข้อมูลร้านสำหรับหัวเอกสาร A4)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  shop_name text NOT NULL DEFAULT 'ร้านจำหน่ายปุ๋ยและเคมีเกษตร',
  shop_address text NOT NULL DEFAULT '',
  shop_phone text NOT NULL DEFAULT '',
  tax_id text DEFAULT '',
  contract_terms text NOT NULL DEFAULT 'ข้าพเจ้าตกลงรับสินค้าตามรายการข้างต้นและยินยอมชำระเงินต้นตามกำหนดโดยไม่มีดอกเบี้ย',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id)
);

INSERT INTO public.shop_settings (id, shop_name)
VALUES (1, 'ร้านจำหน่ายปุ๋ยและเคมีเกษตร')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. ตาราง public.customers (ลูกค้า)
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.customer_code_seq START 1;

CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_code text UNIQUE NOT NULL,
  full_name text NOT NULL,
  phone text,
  national_id text,
  address text,
  subdistrict text,
  district text,
  province text,
  notes text,
  id_card_path text,
  delivery_photo_path text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_full_name ON public.customers (full_name);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers (phone);
CREATE INDEX IF NOT EXISTS idx_customers_code ON public.customers (customer_code);

-- ----------------------------------------------------------------------------
-- 4. ตาราง public.products (สินค้าและปุ๋ย)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_code text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'ปุ๋ยเคมี',
  brand text DEFAULT '',
  formula text DEFAULT '',
  unit text NOT NULL DEFAULT 'กระสอบ',
  unit_price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  cost_price numeric(12, 2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  stock_qty numeric(12, 2) NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_products_category ON public.products (category);
CREATE INDEX IF NOT EXISTS idx_products_active ON public.products (is_active);

-- ----------------------------------------------------------------------------
-- 5. ตาราง public.loans (สัญญาสินเชื่อปุ๋ย — ไม่มีดอกเบี้ย)
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.loan_contract_seq START 1;

CREATE TABLE IF NOT EXISTS public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_no text UNIQUE NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  loan_date date NOT NULL DEFAULT CURRENT_DATE,
  due_date date,
  schedule_type text NOT NULL DEFAULT 'after_harvest'
    CHECK (schedule_type IN ('after_harvest', 'monthly', 'custom_date', 'flexible')),
  installment_count integer NOT NULL DEFAULT 1 CHECK (installment_count >= 1),
  total_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  paid_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  remaining_balance numeric(12, 2) NOT NULL DEFAULT 0 CHECK (remaining_balance >= 0),
  delivery_photo_path text,
  notes text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paid', 'overdue', 'cancelled')),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_loans_customer_id ON public.loans (customer_id);
CREATE INDEX IF NOT EXISTS idx_loans_status ON public.loans (status);
CREATE INDEX IF NOT EXISTS idx_loans_due_date ON public.loans (due_date);
CREATE INDEX IF NOT EXISTS idx_loans_loan_date ON public.loans (loan_date);

-- ----------------------------------------------------------------------------
-- 6. ตาราง public.loan_items (รายการสินค้าในสัญญาสินเชื่อ)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.loan_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  product_formula text DEFAULT '',
  unit text NOT NULL DEFAULT 'กระสอบ',
  quantity numeric(12, 2) NOT NULL CHECK (quantity > 0),
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(12, 2) GENERATED ALWAYS AS (ROUND(quantity * unit_price, 2)) STORED,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_loan_items_loan_id ON public.loan_items (loan_id);

-- ----------------------------------------------------------------------------
-- 7. ตาราง public.payment_schedules (กำหนดการชำระเงิน)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  installment_no integer NOT NULL DEFAULT 1,
  due_date date,
  expected_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (expected_amount >= 0),
  paid_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'partial', 'paid', 'overdue')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_schedules_loan_id ON public.payment_schedules (loan_id);
CREATE INDEX IF NOT EXISTS idx_payment_schedules_due_date ON public.payment_schedules (due_date);

-- ----------------------------------------------------------------------------
-- 8. ตาราง public.payments (ประวัติการรับชำระเงิน)
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.receipt_no_seq START 1;

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_no text UNIQUE NOT NULL,
  loan_id uuid NOT NULL REFERENCES public.loans(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  payment_method text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash', 'transfer')),
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  received_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_loan_id ON public.payments (loan_id);
CREATE INDEX IF NOT EXISTS idx_payments_customer_id ON public.payments (customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_payment_date ON public.payments (payment_date);

-- ----------------------------------------------------------------------------
-- 9. ตาราง public.attachments (ไฟล์แนบ Private Storage)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('customer_id_card', 'customer_delivery', 'loan_delivery', 'payment_slip')),
  entity_id uuid NOT NULL,
  file_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  uploaded_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attachments_entity ON public.attachments (entity_type, entity_id);

-- ----------------------------------------------------------------------------
-- 10. ตาราง public.audit_logs (บันทึกการใช้งานสำหรับ Admin)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  details jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);

-- ============================================================================
-- FUNCTIONS & TRIGGERS (กำหนด search_path อย่างปลอดภัยทุกฟังก์ชัน)
-- ============================================================================

-- A. อัปเดต updated_at อัตโนมัติ
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_loans_updated_at ON public.loans;
CREATE TRIGGER trg_loans_updated_at
  BEFORE UPDATE ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- B. สร้าง Profile อัตโนมัติหลังสมัครสมาชิก (บังคับ role = 'pending' เสมอ!)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_phone text;
  v_full_name text;
BEGIN
  v_phone := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'phone'), ''),
    NULLIF(TRIM(NEW.phone), '')
  );
  v_full_name := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), '');

  INSERT INTO public.profiles (id, phone, full_name, role, is_active, created_at, updated_at)
  VALUES (
    NEW.id,
    v_phone,
    COALESCE(v_full_name, v_phone, 'สมาชิกใหม่'),
    'pending',
    true,
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE
    SET phone = COALESCE(public.profiles.phone, EXCLUDED.phone),
        updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- C. ป้องกันผู้ใช้ทั่วไปแก้ไข role หรือ is_active ของตัวเอง
CREATE OR REPLACE FUNCTION public.prevent_self_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_role text;
  v_caller_active boolean;
BEGIN
  -- อนุญาตเมื่อรันจาก SQL Editor (postgres / service_role ที่ auth.uid() IS NULL)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF (NEW.role IS DISTINCT FROM OLD.role) OR (NEW.is_active IS DISTINCT FROM OLD.is_active) THEN
    SELECT p.role, p.is_active
      INTO v_caller_role, v_caller_active
    FROM public.profiles p
    WHERE p.id = auth.uid();

    IF COALESCE(v_caller_role, '') <> 'admin' OR COALESCE(v_caller_active, false) <> true THEN
      RAISE EXCEPTION 'ไม่อนุญาตให้แก้ไขสิทธิ์หรือสถานะบัญชีด้วยตนเอง';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_self_role_change ON public.profiles;
CREATE TRIGGER trg_prevent_self_role_change
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_self_role_change();

-- D. สร้างรหัสลูกค้าอัตโนมัติ (CUS-0001)
CREATE OR REPLACE FUNCTION public.generate_customer_code()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.customer_code IS NULL OR TRIM(NEW.customer_code) = '' THEN
    NEW.customer_code := 'CUS-' || LPAD(nextval('public.customer_code_seq')::text, 4, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_code ON public.customers;
CREATE TRIGGER trg_customers_code
  BEFORE INSERT ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.generate_customer_code();

-- E. สร้างเลขที่สัญญาสินเชื่ออัตโนมัติ (LN-YYYYMM-0001)
CREATE OR REPLACE FUNCTION public.generate_loan_contract_no()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.contract_no IS NULL OR TRIM(NEW.contract_no) = '' THEN
    NEW.contract_no := 'LN-' || TO_CHAR(COALESCE(NEW.loan_date, CURRENT_DATE), 'YYYYMM') || '-' || LPAD(nextval('public.loan_contract_seq')::text, 4, '0');
  END IF;
  -- ยอดคงเหลือเริ่มต้น = ยอดเงินต้น - ยอดชำระสะสม (ไม่มีดอกเบี้ย)
  NEW.paid_amount := COALESCE(NEW.paid_amount, 0);
  NEW.remaining_balance := GREATEST(COALESCE(NEW.total_amount, 0) - NEW.paid_amount, 0);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_loans_contract_no ON public.loans;
CREATE TRIGGER trg_loans_contract_no
  BEFORE INSERT ON public.loans
  FOR EACH ROW EXECUTE FUNCTION public.generate_loan_contract_no();

-- F. สร้างเลขที่ใบเสร็จอัตโนมัติ (RC-YYYYMM-0001)
CREATE OR REPLACE FUNCTION public.generate_receipt_no()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.receipt_no IS NULL OR TRIM(NEW.receipt_no) = '' THEN
    NEW.receipt_no := 'RC-' || TO_CHAR(COALESCE(NEW.payment_date, CURRENT_DATE), 'YYYYMM') || '-' || LPAD(nextval('public.receipt_no_seq')::text, 4, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_receipt_no ON public.payments;
CREATE TRIGGER trg_payments_receipt_no
  BEFORE INSERT ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.generate_receipt_no();

-- G. คำนวณยอดชำระสะสมและยอดหนี้คงเหลืออัตโนมัติจากตาราง payments (ไม่มีดอกเบี้ย)
CREATE OR REPLACE FUNCTION public.recalculate_loan_balance(p_loan_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total numeric(12, 2);
  v_paid numeric(12, 2);
  v_remaining numeric(12, 2);
  v_due_date date;
  v_current_status text;
  v_new_status text;
  v_pool numeric(12, 2);
  rec record;
BEGIN
  SELECT total_amount, due_date, status
    INTO v_total, v_due_date, v_current_status
  FROM public.loans
  WHERE id = p_loan_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT COALESCE(SUM(amount), 0)
    INTO v_paid
  FROM public.payments
  WHERE loan_id = p_loan_id;

  v_remaining := GREATEST(v_total - v_paid, 0);

  IF v_current_status = 'cancelled' THEN
    v_new_status := 'cancelled';
  ELSIF v_remaining <= 0 AND v_total > 0 THEN
    v_new_status := 'paid';
  ELSIF v_due_date IS NOT NULL AND v_due_date < CURRENT_DATE THEN
    v_new_status := 'overdue';
  ELSE
    v_new_status := 'active';
  END IF;

  UPDATE public.loans
  SET paid_amount = v_paid,
      remaining_balance = v_remaining,
      status = v_new_status,
      updated_at = now()
  WHERE id = p_loan_id;

  -- อัปเดตสถานะในตาราง payment_schedules ตามลำดับงวด
  v_pool := v_paid;
  FOR rec IN
    SELECT id, expected_amount, due_date
    FROM public.payment_schedules
    WHERE loan_id = p_loan_id
    ORDER BY installment_no ASC
  LOOP
    IF v_pool >= rec.expected_amount AND rec.expected_amount > 0 THEN
      UPDATE public.payment_schedules
      SET paid_amount = rec.expected_amount, status = 'paid'
      WHERE id = rec.id;
      v_pool := v_pool - rec.expected_amount;
    ELSIF v_pool > 0 THEN
      UPDATE public.payment_schedules
      SET paid_amount = v_pool,
          status = CASE WHEN rec.due_date IS NOT NULL AND rec.due_date < CURRENT_DATE THEN 'overdue' ELSE 'partial' END
      WHERE id = rec.id;
      v_pool := 0;
    ELSE
      UPDATE public.payment_schedules
      SET paid_amount = 0,
          status = CASE WHEN rec.due_date IS NOT NULL AND rec.due_date < CURRENT_DATE THEN 'overdue' ELSE 'pending' END
      WHERE id = rec.id;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_payments_recalc()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recalculate_loan_balance(OLD.loan_id);
    RETURN OLD;
  ELSE
    PERFORM public.recalculate_loan_balance(NEW.loan_id);
    RETURN NEW;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_payments_after_change ON public.payments;
CREATE TRIGGER trg_payments_after_change
  AFTER INSERT OR UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.trg_payments_recalc();

-- ตรวจสอบผลลัพธ์หลัง Migration
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'profiles', 'shop_settings', 'customers', 'products',
    'loans', 'loan_items', 'payment_schedules', 'payments',
    'attachments', 'audit_logs'
  )
ORDER BY table_name;
