-- Penyimpanan produksi harian Familia Food.
-- Data lama di tabel lain tidak disentuh.
create table if not exists public.ff_produksi_harian (
  id uuid primary key default gen_random_uuid(),
  tanggal date not null,
  pcs_naget integer not null default 0 check (pcs_naget >= 0),
  pcs_cireng_isi integer not null default 0 check (pcs_cireng_isi >= 0),
  pcs_cireng_biasa integer not null default 0 check (pcs_cireng_biasa >= 0),
  pcs_cireng_crispy integer not null default 0 check (pcs_cireng_crispy >= 0),
  pcs_cibay integer not null default 0 check (pcs_cibay >= 0),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ff_produksi_harian_owner_tanggal_key unique (owner_id, tanggal)
);

alter table public.ff_produksi_harian enable row level security;
revoke all on table public.ff_produksi_harian from anon, authenticated;
grant select, insert, update on table public.ff_produksi_harian to authenticated;

drop policy if exists "ff_produksi_harian_select_own" on public.ff_produksi_harian;
drop policy if exists "ff_produksi_harian_insert_own" on public.ff_produksi_harian;
drop policy if exists "ff_produksi_harian_update_own" on public.ff_produksi_harian;

create policy "ff_produksi_harian_select_own"
  on public.ff_produksi_harian for select to authenticated
  using ((select auth.uid()) = owner_id);

create policy "ff_produksi_harian_insert_own"
  on public.ff_produksi_harian for insert to authenticated
  with check ((select auth.uid()) = owner_id);

create policy "ff_produksi_harian_update_own"
  on public.ff_produksi_harian for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
