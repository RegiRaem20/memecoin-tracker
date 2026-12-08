-- Fase 1: monedas, fotos y contador de créditos.
-- Seguridad: solo el dueño de la app (tabla app_owner) puede leer; solo el servidor escribe.

create table if not exists public.app_owner (
  email text primary key
);

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.app_owner
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

create table if not exists public.tokens (
  mint text primary key,
  name text,
  symbol text,
  protocol text,
  phase text,
  added_at timestamptz not null default now(),
  archived boolean not null default false,
  last_verdict text,
  last_snapshot_at timestamptz,
  manual_notes jsonb not null default '{}'::jsonb
);

create table if not exists public.snapshots (
  id bigint generated always as identity primary key,
  mint text not null references public.tokens(mint) on delete cascade,
  taken_at timestamptz not null default now(),
  phase text,
  market jsonb,
  mint_info jsonb,
  holders jsonb,
  rules jsonb,
  verdict text,
  credits_used integer not null default 0,
  errors jsonb not null default '[]'::jsonb
);
create index if not exists snapshots_mint_taken on public.snapshots (mint, taken_at desc);

create table if not exists public.credit_usage (
  day date primary key default (now() at time zone 'utc')::date,
  credits integer not null default 0
);

create or replace function public.add_credits(amount integer)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.credit_usage (day, credits)
  values ((now() at time zone 'utc')::date, amount)
  on conflict (day) do update set credits = public.credit_usage.credits + excluded.credits;
$$;
revoke execute on function public.add_credits(integer) from public, anon, authenticated;

alter table public.app_owner enable row level security;
alter table public.tokens enable row level security;
alter table public.snapshots enable row level security;
alter table public.credit_usage enable row level security;

drop policy if exists "owner reads owner" on public.app_owner;
create policy "owner reads owner" on public.app_owner for select to authenticated using (public.is_owner());

drop policy if exists "owner reads tokens" on public.tokens;
create policy "owner reads tokens" on public.tokens for select to authenticated using (public.is_owner());
drop policy if exists "owner updates tokens" on public.tokens;
create policy "owner updates tokens" on public.tokens for update to authenticated using (public.is_owner()) with check (public.is_owner());

drop policy if exists "owner reads snapshots" on public.snapshots;
create policy "owner reads snapshots" on public.snapshots for select to authenticated using (public.is_owner());

drop policy if exists "owner reads credits" on public.credit_usage;
create policy "owner reads credits" on public.credit_usage for select to authenticated using (public.is_owner());
