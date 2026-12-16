-- Run after 004. The extra return column requires recreating the function.
-- Keep the assigned reviewer and their original expiry unchanged.
begin;
drop function if exists public.review_people();
create or replace function public.review_people()
returns table (
  full_name text, email text, first_signin date, last_signin date, signin_count bigint,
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
  select coalesce(nullif(w.full_name,''),nullif(u.raw_user_meta_data->>'full_name',''),
                  nullif(u.raw_user_meta_data->>'name',''),'Unnamed'),
         coalesce(nullif(w.email::text,''),u.email::text),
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
