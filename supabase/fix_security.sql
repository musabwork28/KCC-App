-- schema.sql ke BAAD, Supabase SQL Editor mein chalayein.

-- 1. Koi user apna role 'admin' na bana sake
revoke update on public.profiles from anon, authenticated;
grant update (full_name) on public.profiles to authenticated;

-- 2. Nayi report sirf apne naam se aur 'open' status mein
drop policy if exists "Auth users can insert reports" on public.reports;
create policy "Auth users can insert reports" on public.reports
  for insert with check (
    auth.uid() = user_id and status = 'open' and upvotes = 1
    and resolved_at is null and resolution_photo_url is null
    and crew_note is null and admin_note is null
  );

-- Tracking code hamesha server banaye
create or replace function public.generate_tracking_code()
returns trigger as $$
begin
  new.tracking_code := 'KCC-' || nextval('public.report_code_seq')::text;
  return new;
end;
$$ language plpgsql;

-- 3. Har user ek report ko sirf ek dafa confirm kare
create table if not exists public.report_votes (
  report_id uuid references public.reports(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  primary key (report_id, user_id)
);
alter table public.report_votes enable row level security;

drop function if exists public.upvote_report(uuid);
create function public.upvote_report(p_report_id uuid)
returns boolean as $$
begin
  if auth.uid() is null then
    raise exception 'Login required';
  end if;
  insert into public.report_votes values (p_report_id, auth.uid())
    on conflict do nothing;
  if not found then
    return false;
  end if;
  update public.reports set upvotes = upvotes + 1 where id = p_report_id;
  return true;
end;
$$ language plpgsql security definer set search_path = public;

revoke execute on function public.upvote_report(uuid) from public, anon;
grant execute on function public.upvote_report(uuid) to authenticated;

-- 4. 'resolutions' folder mein sirf admin upload kare
drop policy if exists "Authenticated users can upload report photos" on storage.objects;
create policy "Authenticated users can upload report photos" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'report-photos'
    and ((storage.foldername(name))[1] = 'issues' or public.is_admin())
  );

-- Check karein ke admin sirf wohi hain jinhein aap jante hain
select id, email from public.profiles where role = 'admin';
