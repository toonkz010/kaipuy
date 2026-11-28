-- Fertilizer Credit: phone + password registration without SMS/OTP/Twilio
-- Run once in Supabase Dashboard > SQL Editor > New query.
-- New signups receive role='user' (pending). Only an admin can approve them as staff.

begin;

alter table public.profiles
  add column if not exists phone_number text;

alter table public.profiles
  drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check check (role in ('admin', 'staff', 'user'));

create unique index if not exists profiles_phone_number_unique
  on public.profiles (phone_number)
  where phone_number is not null;

create or replace function public.handle_new_fertilizer_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role, phone_number)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), 'ผู้ใช้ใหม่'),
    'user',
    nullif(new.raw_user_meta_data ->> 'phone_number', '')
  )
  on conflict (id) do update
    set phone_number = coalesce(public.profiles.phone_number, excluded.phone_number);

  return new;
end;
$$;

drop trigger if exists fertilizer_handle_new_user on auth.users;
create trigger fertilizer_handle_new_user
after insert on auth.users
for each row execute procedure public.handle_new_fertilizer_user();

commit;

-- หลังสมัครบัญชีเจ้าของร้านผ่านหน้าเว็บแล้ว ให้นำ UID ที่หน้าเว็บแสดงมาใส่ในคำสั่งนี้
-- แล้วรันแยกต่างหากเพื่อกำหนดบัญชีเจ้าของร้านเป็น admin:
-- update public.profiles
-- set role = 'admin', display_name = 'เจ้าของร้าน'
-- where id = 'วาง-UID-ที่นี่';
