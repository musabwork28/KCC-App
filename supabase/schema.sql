-- Enable PostGIS-like simple extensions if needed
create extension if not exists "uuid-ossp";

-- 1. PROFILES TABLE
create table public.profiles (
  id uuid references auth.users on delete cascade primary key,
  email text not null,
  full_name text,
  role text not null default 'user' check (role in ('admin', 'user')),
  created_at timestamptz default now()
);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, new.raw_user_meta_data->>'full_name', 'user');
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Helper function to check admin role safely in RLS
create or replace function public.is_admin()
returns boolean as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$ language sql security definer stable;

-- 2. BINS TABLE
create table public.bins (
  id uuid default uuid_generate_v4() primary key,
  bin_code text unique not null,
  area text not null,
  bin_type text not null default 'General Waste',
  lat double precision not null,
  lng double precision not null,
  status text not null default 'active' check (status in ('active', 'near_full', 'maintenance', 'removed')),
  last_emptied_at timestamptz default now(),
  created_at timestamptz default now()
);

-- 3. REPORTS TABLE
create sequence public.report_code_seq start 1042;

create table public.reports (
  id uuid default uuid_generate_v4() primary key,
  tracking_code text unique not null,
  bin_id uuid references public.bins(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  issue_type text not null check (issue_type in (
    'Missing Dustbin', 'Full Dustbin', 'Damaged Dustbin',
    'Overflowing / Garbage Pile', 'Request New Bin Spot'
  )),
  area text not null,
  landmark text,
  description text,
  photo_url text,
  resolution_photo_url text,
  crew_note text,
  admin_note text,
  upvotes int not null default 1,
  lat double precision not null,
  lng double precision not null,
  status text not null default 'open' check (status in ('open', 'assigned', 'in_progress', 'resolved', 'rejected')),
  resolved_at timestamptz,
  created_at timestamptz default now()
);

-- Auto-generate KCC-XXXX tracking code
create or replace function public.generate_tracking_code()
returns trigger as $$
begin
  if new.tracking_code is null or new.tracking_code = '' then
    new.tracking_code := 'KCC-' || nextval('public.report_code_seq')::text;
  end if;
  return new;
end;
$$ language plpgsql;

create trigger set_tracking_code
  before insert on public.reports
  for each row execute procedure public.generate_tracking_code();

-- 4. REPORT UPDATES (Audit Trail)
create table public.report_updates (
  id uuid default uuid_generate_v4() primary key,
  report_id uuid references public.reports(id) on delete cascade not null,
  actor_id uuid references auth.users(id) on delete set null,
  old_status text,
  new_status text not null,
  note text,
  created_at timestamptz default now()
);

-- 5. ROW LEVEL SECURITY (RLS)
alter table public.profiles enable row level security;
alter table public.bins enable row level security;
alter table public.reports enable row level security;
alter table public.report_updates enable row level security;

-- Profiles policies
create policy "Users can view own profile" on public.profiles
  for select using (auth.uid() = id or public.is_admin());
create policy "Users can update own profile" on public.profiles
  for update using (auth.uid() = id);

-- Bins policies (Public read, Admin write)
create policy "Anyone can view active bins" on public.bins
  for select using (true);
create policy "Admins can insert bins" on public.bins
  for insert with check (public.is_admin());
create policy "Admins can update bins" on public.bins
  for update using (public.is_admin());
create policy "Admins can delete bins" on public.bins
  for delete using (public.is_admin());

-- Reports policies
create policy "Auth users can insert reports" on public.reports
  for insert with check (auth.uid() is not null);
create policy "Users view own reports or admin views all" on public.reports
  for select using (auth.uid() = user_id or public.is_admin());
create policy "Admins can update reports" on public.reports
  for update using (public.is_admin());
create policy "Admins can delete reports" on public.reports
  for delete using (public.is_admin());

-- Report updates policies
create policy "Users view updates for own reports or admin" on public.report_updates
  for select using (
    public.is_admin() or exists (
      select 1 from public.reports r
      where r.id = report_id and r.user_id = auth.uid()
    )
  );
create policy "Admins can insert report updates" on public.report_updates
  for insert with check (public.is_admin());

-- 6. RPCs FOR GUEST TRACKING, DUPLICATE CHECK & UPVOTING
-- Safe single-report lookup for guests (no full table dump)
create or replace function public.track_report_by_code(p_code text)
returns json as $$
declare
  v_report record;
  v_updates json;
begin
  select id, tracking_code, issue_type, area, landmark, description,
         photo_url, resolution_photo_url, crew_note, admin_note,
         upvotes, status, resolved_at, created_at
  into v_report
  from public.reports
  where upper(tracking_code) = upper(trim(p_code))
  limit 1;

  if not found then
    return null;
  end if;

  select coalesce(json_agg(
    json_build_object(
      'old_status', old_status,
      'new_status', new_status,
      'note', note,
      'created_at', created_at
    ) order by created_at asc
  ), '[]'::json)
  into v_updates
  from public.report_updates
  where report_id = v_report.id;

  return json_build_object('report', row_to_json(v_report), 'updates', v_updates);
end;
$$ language plpgsql security definer;

-- Check open reports within ~100m using Haversine formula
create or replace function public.check_nearby_reports(p_lat double precision, p_lng double precision)
returns table (id uuid, tracking_code text, issue_type text, area text, upvotes int, distance_m double precision) as $$
begin
  return query
  select
    r.id, r.tracking_code, r.issue_type, r.area, r.upvotes,
    (6371000 * acos(
      least(1.0, cos(radians(p_lat)) * cos(radians(r.lat)) * cos(radians(r.lng) - radians(p_lng))
      + sin(radians(p_lat)) * sin(radians(r.lat)))
    )) as distance_m
  from public.reports r
  where r.status in ('open', 'assigned', 'in_progress')
    and (6371000 * acos(
      least(1.0, cos(radians(p_lat)) * cos(radians(r.lat)) * cos(radians(r.lng) - radians(p_lng))
      + sin(radians(p_lat)) * sin(radians(r.lat)))
    )) <= 100
  order by distance_m asc
  limit 3;
end;
$$ language plpgsql security definer;

-- Upvote existing duplicate report
create or replace function public.upvote_report(p_report_id uuid)
returns void as $$
begin
  update public.reports set upvotes = upvotes + 1 where id = p_report_id;
end;
$$ language plpgsql security definer;

-- 7. STORAGE BUCKET & POLICIES
insert into storage.buckets (id, name, public)
values ('report-photos', 'report-photos', true)
on conflict (id) do nothing;

create policy "Public read access for report-photos"
  on storage.objects for select using (bucket_id = 'report-photos');

create policy "Authenticated users can upload report photos"
  on storage.objects for insert
  with check (bucket_id = 'report-photos' and auth.role() = 'authenticated');

-- 8. REALTIME
alter publication supabase_realtime add table public.reports;
alter publication supabase_realtime add table public.bins;

-- 9. SAMPLE KARACHI DUSTBIN SEED DATA
insert into public.bins (bin_code, area, bin_type, lat, lng, status) values
('KCC-BIN-001', 'Saddar', 'Large Skip (1000L)', 24.8607, 67.0291, 'active'),
('KCC-BIN-002', 'Saddar', 'Recycling Twin Bin', 24.8569, 67.0195, 'near_full'),
('KCC-BIN-003', 'Clifton', 'Standard Green (240L)', 24.8138, 67.0300, 'active'),
('KCC-BIN-004', 'Clifton', 'Large Skip (1000L)', 24.8056, 67.0211, 'active'),
('KCC-BIN-005', 'Gulshan-e-Iqbal', 'Standard Green (240L)', 24.9180, 67.0971, 'near_full'),
('KCC-BIN-006', 'Gulshan-e-Iqbal', 'Recycling Twin Bin', 24.9255, 67.0912, 'maintenance'),
('KCC-BIN-007', 'Gadap Town', 'Large Skip (1000L)', 25.0086, 67.0672, 'active'),
('KCC-BIN-008', 'Gadap Town', 'Standard Green (240L)', 25.0210, 67.1150, 'active'),
('KCC-BIN-009', 'PECHS', 'Standard Green (240L)', 24.8716, 67.0599, 'active'),
('KCC-BIN-010', 'North Nazimabad', 'Large Skip (1000L)', 24.9372, 67.0423, 'near_full');