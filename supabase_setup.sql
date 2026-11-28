-- Fertilizer Credit: Supabase Free schema + private storage
-- Run this whole script in Supabase Dashboard > SQL Editor > New query.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  phone_number text,
  role text not null default 'user' check (role in ('admin','staff','user')),
  created_at timestamptz not null default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  citizen_id text,
  name text not null,
  phone text,
  address text,
  id_card_path text,
  extra_path text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  customer_name text not null,
  citizen_id text,
  items jsonb not null default '[]'::jsonb,
  total numeric(12,2) not null check (total > 0),
  paid numeric(12,2) not null default 0 check (paid >= 0),
  balance numeric(12,2) not null check (balance >= 0),
  status text not null default 'unpaid' check (status in ('unpaid','partial','paid')),
  loan_date date not null default current_date,
  repay_type text not null check (repay_type in ('harvest','monthly','custom','full')),
  due_date date,
  note text,
  delivery_photo_path text,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (paid <= total),
  check (balance = total - paid)
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  paid_at date not null default current_date,
  method text not null default 'เงินสด',
  note text,
  received_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.shop_settings (
  id integer primary key check (id = 1),
  name text not null default '',
  address text not null default '',
  phone text not null default '',
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.shop_settings(id) values (1) on conflict (id) do nothing;

create unique index if not exists profiles_phone_number_unique
  on public.profiles (phone_number) where phone_number is not null;

create or replace function public.handle_new_fertilizer_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role, phone_number)
  values (new.id, coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), 'ผู้ใช้ใหม่'), 'user', nullif(new.raw_user_meta_data ->> 'phone_number', ''))
  on conflict (id) do update set phone_number = coalesce(public.profiles.phone_number, excluded.phone_number);
  return new;
end; $$;

drop trigger if exists fertilizer_handle_new_user on auth.users;
create trigger fertilizer_handle_new_user after insert on auth.users
for each row execute procedure public.handle_new_fertilizer_user();

create or replace function public.has_staff_access()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('admin','staff')) $$;
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin') $$;

alter table public.profiles enable row level security;
alter table public.customers enable row level security;
alter table public.loans enable row level security;
alter table public.payments enable row level security;
alter table public.shop_settings enable row level security;

drop policy if exists "profile read self or admin" on public.profiles;
create policy "profile read self or admin" on public.profiles for select to authenticated using (id=auth.uid() or public.is_admin());
drop policy if exists "admin manage profiles" on public.profiles;
create policy "admin manage profiles" on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "staff read customers" on public.customers;
create policy "staff read customers" on public.customers for select to authenticated using (public.has_staff_access());
drop policy if exists "staff insert customers" on public.customers;
create policy "staff insert customers" on public.customers for insert to authenticated with check (public.has_staff_access() and created_by=auth.uid());
drop policy if exists "staff update customers" on public.customers;
create policy "staff update customers" on public.customers for update to authenticated using (public.has_staff_access()) with check (public.has_staff_access());

drop policy if exists "staff read loans" on public.loans;
create policy "staff read loans" on public.loans for select to authenticated using (public.has_staff_access());
drop policy if exists "staff create loans" on public.loans;
create policy "staff create loans" on public.loans for insert to authenticated with check (public.has_staff_access() and created_by=auth.uid() and paid=0 and balance=total);
drop policy if exists "admin update loans" on public.loans;
create policy "admin update loans" on public.loans for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "staff read payments" on public.payments;
create policy "staff read payments" on public.payments for select to authenticated using (public.has_staff_access());
-- No direct payment insert/update/delete policy: payments are recorded atomically by record_payment().

drop policy if exists "staff read shop settings" on public.shop_settings;
create policy "staff read shop settings" on public.shop_settings for select to authenticated using (public.has_staff_access());
drop policy if exists "admin update shop settings" on public.shop_settings;
create policy "admin update shop settings" on public.shop_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.record_payment(
  p_loan_id uuid,
  p_amount numeric,
  p_paid_at date,
  p_method text,
  p_note text default ''
) returns jsonb
language plpgsql security definer set search_path=public
as $$
declare v_loan public.loans%rowtype; v_new_paid numeric(12,2); v_new_balance numeric(12,2); v_status text;
begin
  if not public.has_staff_access() then raise exception 'ไม่มีสิทธิ์รับชำระเงิน'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'จำนวนเงินต้องมากกว่า 0'; end if;
  select * into v_loan from public.loans where id=p_loan_id for update;
  if not found then raise exception 'ไม่พบสัญญา'; end if;
  if p_amount > v_loan.balance then raise exception 'ยอดชำระเกินยอดคงเหลือ'; end if;
  v_new_paid := v_loan.paid + p_amount;
  v_new_balance := v_loan.total - v_new_paid;
  v_status := case when v_new_balance=0 then 'paid' when v_new_paid>0 then 'partial' else 'unpaid' end;
  insert into public.payments(loan_id,amount,paid_at,method,note,received_by)
  values(p_loan_id,p_amount,coalesce(p_paid_at,current_date),coalesce(p_method,'เงินสด'),coalesce(p_note,''),auth.uid());
  update public.loans set paid=v_new_paid,balance=v_new_balance,status=v_status,updated_at=now() where id=p_loan_id;
  return jsonb_build_object('paid',v_new_paid,'balance',v_new_balance,'status',v_status);
end; $$;
grant execute on function public.record_payment(uuid,numeric,date,text,text) to authenticated;

-- Private bucket for customer ID photos and delivery photos.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('private-docs','private-docs',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "staff read private docs" on storage.objects;
create policy "staff read private docs" on storage.objects for select to authenticated using (bucket_id='private-docs' and public.has_staff_access());
drop policy if exists "staff upload private docs" on storage.objects;
create policy "staff upload private docs" on storage.objects for insert to authenticated with check (bucket_id='private-docs' and public.has_staff_access());
drop policy if exists "staff update private docs" on storage.objects;
create policy "staff update private docs" on storage.objects for update to authenticated using (bucket_id='private-docs' and public.has_staff_access()) with check (bucket_id='private-docs' and public.has_staff_access());
drop policy if exists "admin delete private docs" on storage.objects;
create policy "admin delete private docs" on storage.objects for delete to authenticated using (bucket_id='private-docs' and public.is_admin());
