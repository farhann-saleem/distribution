-- Run after 002, before publishing the new /join/ page.
-- A waitlist row reserves a place. A non-null goal means the profile was submitted.
begin;

alter table public.waitlist
  alter column goal drop not null,
  alter column language drop not null,
  alter column scary_moment drop not null,
  alter column country drop not null;

-- The waitlist_guard trigger (001) stamps id/email/time from the signed-in user.
-- The SQL Editor has no signed-in user, so pause it for this one-time backfill.
alter table public.waitlist disable trigger waitlist_guard;

-- Use the first recorded visit, including its attribution. Google users who
-- signed in before logging was introduced have only their auth timestamp.
-- Never change an existing member's answers, queue timestamp or referral code.
with first_visit as (
  select distinct on (user_id) user_id, created_at, src, ref
  from public.signins order by user_id, created_at, id
)
insert into public.waitlist (id, email, full_name, created_at, src, ref, referral_code)
select u.id, u.email, coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
       coalesce(v.created_at,u.created_at), v.src,
       (select w.referral_code from public.waitlist w where w.referral_code = v.ref and w.id <> u.id),
       substr(replace(gen_random_uuid()::text,'-',''),1,10)
from auth.users u left join first_visit v on v.user_id = u.id
where u.email is not null and u.deleted_at is null
  and (v.user_id is not null or
       (u.last_sign_in_at is not null and u.raw_app_meta_data->>'provider' = 'google'
        and not exists (select 1 from public.admins a where a.email = u.email)))
  and not exists (select 1 from public.waitlist w where w.id = u.id)
on conflict (id) do nothing;

alter table public.waitlist enable trigger waitlist_guard;

-- Called after public Google sign-in and on session restoration. No user ID,
-- email, rank or timestamp is accepted from the browser.
create or replace function public.join_waitlist(p_src text, p_ref text, p_device text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  complete boolean;
begin
  if member is null then raise insufficient_privilege; end if;
  if p_device is not null then
    -- 002 stamps identity/time and suppresses duplicate sign-ins.
    insert into public.signins(src,ref,device) values (p_src,p_ref,p_device);
  end if;
  if not exists(select 1 from public.waitlist where id = member) then
    insert into public.waitlist (id,email,full_name,src,ref,referral_code)
    select u.id,u.email,coalesce(u.raw_user_meta_data->>'full_name',u.raw_user_meta_data->>'name'),
           p_src,(select w.referral_code from public.waitlist w where w.referral_code=p_ref and w.id<>member),
           substr(replace(gen_random_uuid()::text,'-',''),1,10)
    from auth.users u where u.id=member and u.email is not null
    on conflict (id) do nothing;
  end if;
  select goal is not null into strict complete from public.waitlist where id=member;
  return complete;
end $$;

-- Limit edits to the caller's unanswered profile. Keep all existing table checks.
create or replace function public.complete_waitlist_profile(
  p_goal text, p_language text, p_moment text, p_country text,
  p_city text, p_motivation text, p_whatsapp text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if p_goal is null or p_goal not in ('language','work')
    or (p_goal='language' and nullif(trim(p_language),'') is null)
    or nullif(trim(p_moment),'') is null or coalesce(length(trim(p_country)),0)<2
    or length(p_motivation)>500 then raise check_violation; end if;
  update public.waitlist
    set goal=p_goal, language=case when p_goal='language' then trim(p_language) end,
        scary_moment=p_moment, country=trim(p_country), city=p_city,
        motivation=p_motivation, whatsapp=p_whatsapp
    where id=auth.uid() and goal is null;
  if not found and not exists(select 1 from public.waitlist where id=auth.uid() and goal is not null)
    then raise no_data_found; end if;
end $$;

revoke all on function public.join_waitlist(text,text,text) from public, anon;
revoke all on function public.complete_waitlist_profile(text,text,text,text,text,text,text) from public, anon;
grant execute on function public.join_waitlist(text,text,text) to authenticated;
grant execute on function public.complete_waitlist_profile(text,text,text,text,text,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
