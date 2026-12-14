-- Vaeryx 001: waitlist table, guard trigger, RLS, my_status().
-- Already run in Supabase (Dec 2026). Kept here as the record; do not run again.

-- ============ Vaeryx waitlist ============
create table public.waitlist (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text,
  full_name     text,
  goal          text not null check (goal in ('language','work')),
  language      text check (char_length(language) <= 40),
  scary_moment  text not null check (scary_moment in
                  ('job_interview','gsoc_mentor_call','explaining_code',
                   'daily_standup','talking_to_strangers','other')),
  country       text not null check (char_length(country) between 2 and 60),
  city          text check (char_length(city) <= 60),
  motivation    text check (char_length(motivation) <= 500),
  whatsapp      text not null check (whatsapp ~ '^\+?[0-9 ()-]{7,20}$'),
  src           text check (char_length(src) <= 40),   -- channel: linkedin, gdsc...
  ref           text check (char_length(ref) <= 20),   -- referral code they used
  referral_code text unique,                           -- their own code
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index waitlist_ref_idx on public.waitlist (ref);

-- Server fills id, email, name, referral code. Users can't fake them.
create or replace function public.waitlist_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.id            := auth.uid();
    new.created_at    := now();
    new.referral_code := lower(substr(md5(gen_random_uuid()::text), 1, 8));
    if new.ref is not null and not exists
       (select 1 from public.waitlist w where w.referral_code = new.ref) then
      new.ref := null;                       -- ignore fake referral codes
    end if;
  else                                       -- on edit, lock these
    new.id := old.id;  new.created_at := old.created_at;
    new.referral_code := old.referral_code;
    new.ref := old.ref;  new.src := old.src;
  end if;
  new.email     := auth.jwt() ->> 'email';
  new.full_name := coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name',
                            auth.jwt() -> 'user_metadata' ->> 'name');
  new.updated_at := now();
  return new;
end $$;

create trigger waitlist_guard
before insert or update on public.waitlist
for each row execute function public.waitlist_guard();

-- Security: each user sees and edits only their own row
alter table public.waitlist enable row level security;
revoke all on public.waitlist from anon;

create policy "insert own row" on public.waitlist
  for insert to authenticated with check (id = auth.uid());
create policy "read own row" on public.waitlist
  for select to authenticated using (id = auth.uid());
create policy "update own row" on public.waitlist
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Thank-you screen: queue position + referrals (each referral = 5 places up)
create or replace function public.my_status()
returns table (queue_position int, referral_count int, referral_code text)
language sql stable security definer set search_path = public as $$
  with me as (
    select w.created_at, w.referral_code from public.waitlist w where w.id = auth.uid()
  ), refs as (
    select count(*)::int as n from public.waitlist w, me where w.ref = me.referral_code
  )
  select greatest(1,
           (select count(*)::int from public.waitlist w, me where w.created_at <= me.created_at)
           - 5 * refs.n),
         refs.n, me.referral_code
  from me, refs;
$$;
revoke execute on function public.my_status() from public, anon;
grant  execute on function public.my_status() to authenticated;
