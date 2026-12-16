-- 004: Temporary assignment access. Run once after 003. No passwords here.
-- Create ONE dedicated, auto-confirmed email user in Supabase Auth (not an admin).
-- After running this file, copy its UUID into the following separate command:
-- insert into public.assignment_reviewer(user_id) values ('PASTE-USER-UUID');
-- Revoke immediately: delete from public.assignment_reviewer;
-- Also delete the dedicated Auth user when the assignment is over.
begin;

create table if not exists public.assignment_reviewer (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '7 days')
);
alter table public.assignment_reviewer enable row level security;
revoke all on public.assignment_reviewer from public, anon, authenticated;
drop policy if exists "Owner manages reviewer via SQL only" on public.assignment_reviewer;
create policy "Owner manages reviewer via SQL only" on public.assignment_reviewer
  as restrictive for all to anon, authenticated using (false) with check (false);

-- The regular admin API still requires its original allowlist. Exclude the
-- dedicated credential from waitlist counts, even after its access expires.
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
  if not public.is_admin() or exists (
    select 1 from public.assignment_reviewer where user_id = auth.uid()
  ) then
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
  where not exists (select 1 from public.assignment_reviewer a where a.user_id = u.id)
  order by coalesce(s.last_at, u.last_sign_in_at, u.created_at) desc;
end $$;
revoke all on function public.admin_people() from public, anon;
grant execute on function public.admin_people() to authenticated;


-- Return only a fixed, masked projection. Do not expose IDs, exact times,
-- names, email, invitation codes, phone numbers or unrestricted answers.
create or replace function public.review_people()
returns table (
  full_name text, first_signin date, last_signin date, signin_count bigint,
  device text, joined_at date, goal text, language text, scary_moment text,
  country text, src text, ref boolean, referrals bigint
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.assignment_reviewer r
    where r.user_id = auth.uid() and r.expires_at > now()
  ) then
    raise insufficient_privilege;
  end if;
  return query
  with visits as (
    select s.user_id, min(s.created_at) as first_at, max(s.created_at) as last_at,
           count(*) as n,
           (array_agg(s.src order by s.created_at) filter (where s.src is not null))[1] as channel,
           (array_agg(s.device order by s.created_at desc))[1] as last_device
    from public.signins s group by s.user_id
  )
  select 'Member ' || row_number() over (order by u.created_at,u.id),
         (coalesce(v.first_at,u.created_at) at time zone 'Asia/Karachi')::date,
         (greatest(v.last_at,u.last_sign_in_at) at time zone 'Asia/Karachi')::date,
         coalesce(v.n,0), v.last_device,
         (w.created_at at time zone 'Asia/Karachi')::date,
         w.goal, case when w.language in ('English','German','Arabic','Chinese','French','Spanish','Urdu')
                      then w.language when w.language is not null then 'Other' end,
         w.scary_moment,
         case when lower(w.country) in ('pakistan','india','bangladesh','united states','united kingdom','germany','canada')
              then initcap(w.country) when w.country is not null then 'Other' end,
         case when coalesce(w.src,v.channel) is null then 'direct'
              when lower(coalesce(w.src,v.channel)) in ('linkedin','whatsapp','gsoc','instagram','facebook','twitter','reddit','discord','direct')
              then lower(coalesce(w.src,v.channel)) else 'other' end,
         case when w.ref is not null then true end,
         (select count(*) from public.waitlist f where f.ref = w.referral_code)
  from auth.users u
  left join visits v on v.user_id=u.id
  left join public.waitlist w on w.id=u.id
  where u.id <> auth.uid()
  order by greatest(v.last_at,u.last_sign_in_at) desc;
end $$;
revoke all on function public.review_people() from public, anon;
grant execute on function public.review_people() to authenticated;
notify pgrst, 'reload schema';
commit;
