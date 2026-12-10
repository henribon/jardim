-- Quadro: um quadro de desenho por pessoa (traços, formas e textos em json).
create table if not exists public.boards (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.boards enable row level security;

drop policy if exists "boards_owner" on public.boards;
create policy "boards_owner" on public.boards
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
