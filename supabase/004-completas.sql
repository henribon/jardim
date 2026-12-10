-- Ideias completas: somem do mapa e da lista, mas ficam no histórico.
alter table public.ideas
  add column if not exists done_at timestamptz;
