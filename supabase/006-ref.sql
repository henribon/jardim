-- REF: um mural de imagens de referência por pessoa (posições e arquivos em json).
create table if not exists public.refs (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.refs enable row level security;

drop policy if exists "refs_owner" on public.refs;
create policy "refs_owner" on public.refs
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
