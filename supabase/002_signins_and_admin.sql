-- Vaeryx: sign-in log + admin read access
-- Run once in Supabase → SQL Editor. Safe to re-run.
-- After running, add yourself as admin (see the last statement, run it with your own email).

-- 0. WhatsApp is optional now
alter table public.waitlist alter column whatsapp drop not null;

-- 1. One row per Google sign-in, including people who never finish the form
create table if not exists public.signins (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  email      text,
  src        text check (char_length(src) <= 40),
  ref        text check (char_length(ref) <= 20),
  device     text check (device in ('mobile', 'desktop')),
  created_at timestamptz not null default now()
);
create index if not exists signins_user_idx on public.signins (user_id, created_at desc);

-- The server decides who and when; the browser only supplies src/ref/device.
-- A repeat within 2 minutes is dropped, so refreshes don't inflate the log.
create or replace function public.signins_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.user_id    := auth.uid();
  new.email      := auth.jwt() ->> 'email';
  new.created_at := now();
  if new.user_id is null then return null; end if;
  if exists (select 1 from public.signins
             where user_id = new.user_id and created_at > now() - interval '2 minutes') then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists signins_guard on public.signins;
create trigger signins_guard before insert on public.signins
  for each row execute function public.signins_guard();

alter table public.signins enable row level security;
revoke all on public.signins from anon;
drop policy if exists "log own sign-in" on public.signins;
create policy "log own sign-in" on public.signins
  for insert to authenticated with check (auth.uid() is not null);
-- no select policy: people can't read the log, only the admin function can

-- 2. Admins (emails allowed to open admin.vaeryx.com)
create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a where a.email = auth.jwt() ->> 'email');
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 3. Everything the dashboard needs: one row per person who ever signed in
create or replace function public.admin_people()
returns table (
  user_id uuid, email text, full_name text,
  first_signin timestamptz, last_signin timestamptz, signin_count bigint,
  first_src text, device text,
  joined_at timestamptz, goal text, language text, scary_moment text,
  country text, city text, motivation text, whatsapp text,
  src text, ref text, referral_code text, referrals bigint
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
  with s as (
    select g.user_id,
           min(g.created_at) as first_at,
           max(g.created_at) as last_at,
           count(*)          as n,
           (array_agg(g.src    order by g.created_at) filter (where g.src is not null))[1] as first_src,
           (array_agg(g.device order by g.created_at desc))[1] as device
    from public.signins g group by g.user_id
  )
  select u.id,
         coalesce(w.email::text, u.email::text),
         coalesce(w.full_name::text, u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')::text,
         coalesce(s.first_at, u.created_at),
         greatest(s.last_at, u.last_sign_in_at),
         coalesce(s.n, 0),
         s.first_src::text, s.device::text,
         w.created_at, w.goal::text, w.language::text, w.scary_moment::text,
         w.country::text, w.city::text, w.motivation::text, w.whatsapp::text,
         w.src::text, w.ref::text, w.referral_code::text,
         (select count(*) from public.waitlist r where w.referral_code is not null and r.ref = w.referral_code)
  from auth.users u
  left join s on s.user_id = u.id
  left join public.waitlist w on w.id = u.id
  order by coalesce(s.last_at, u.last_sign_in_at, u.created_at) desc;
end $$;
revoke all on function public.admin_people() from public, anon;
grant execute on function public.admin_people() to authenticated;

-- 4. Make yourself admin (replace with the Google email you'll use on admin.vaeryx.com)
-- insert into public.admins (email) values ('you@example.com') on conflict do nothing;
