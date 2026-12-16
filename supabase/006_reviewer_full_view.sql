-- Apply after 005. Same waitlist fields as admin_people(), separate expiry gate.
-- The shared login can read the complete response, including private answers.
begin;
drop function if exists public.review_people();
create or replace function public.review_people()
returns table (
  user_id uuid, email text, full_name text,
  first_signin timestamptz, last_signin timestamptz, signin_count bigint,
  first_src text, device text,
  joined_at timestamptz, goal text, language text, scary_moment text,
  country text, city text, motivation text, whatsapp text,
  src text, ref text, referral_code text, referrals bigint
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not exists (
    select 1 from public.assignment_reviewer where user_id = auth.uid() and expires_at > now()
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
revoke all on function public.review_people() from public, anon;
grant execute on function public.review_people() to authenticated;


notify pgrst, 'reload schema';
commit;
