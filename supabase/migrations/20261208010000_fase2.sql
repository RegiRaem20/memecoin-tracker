-- Fase 2: seguimiento automático y modo práctica (paper trading).

-- Seguimiento
alter table public.tokens add column if not exists tracking text not null default 'activo'; -- activo | terminado | muerta
alter table public.tokens add column if not exists tracking_started_at timestamptz not null default now();

create table if not exists public.price_ticks (
  mint text not null references public.tokens(mint) on delete cascade,
  at timestamptz not null,
  price_usd numeric,
  price_sol numeric,
  mc_usd numeric,
  liquidity_usd numeric,
  primary key (mint, at)
);

-- Modo práctica. "session" permite reiniciar la cuenta sin borrar el historial.
create table if not exists public.paper_account (
  id integer primary key default 1 check (id = 1),
  starting_sol numeric not null default 2,
  session integer not null default 1,
  started_at timestamptz not null default now()
);
insert into public.paper_account (id) values (1) on conflict do nothing;

create table if not exists public.paper_orders (
  id bigint generated always as identity primary key,
  session integer not null,
  mint text not null references public.tokens(mint) on delete cascade,
  side text not null check (side in ('compra', 'venta')),
  kind text not null check (kind in ('mercado', 'limite', 'stop')),
  sol_amount numeric,       -- compras: SOL a gastar
  token_fraction numeric,   -- ventas: parte de la posición (0–1)
  trigger_price_sol numeric,
  trigger_mc_usd numeric,
  status text not null default 'abierta' check (status in ('abierta', 'ejecutada', 'cancelada', 'fallida')),
  fail_reason text,
  note text,
  verdict_at_creation text,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists paper_orders_open on public.paper_orders (status) where status = 'abierta';

create table if not exists public.paper_fills (
  id bigint generated always as identity primary key,
  session integer not null,
  order_id bigint references public.paper_orders(id) on delete set null,
  mint text not null references public.tokens(mint) on delete cascade,
  side text not null,
  tokens numeric not null,
  sol numeric not null,
  price_sol numeric not null,
  fee_sol numeric not null,
  impact_pct numeric,
  mc_usd numeric,
  verdict text,
  at timestamptz not null default now()
);
create index if not exists paper_fills_session on public.paper_fills (session, at);

-- Ejecuta una orden pendiente una sola vez, aunque dos procesos lo intenten a la vez.
create or replace function public.fill_paper_order(
  p_order_id bigint, p_tokens numeric, p_sol numeric, p_price_sol numeric, p_fee_sol numeric,
  p_impact_pct numeric, p_mc_usd numeric, p_verdict text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare o public.paper_orders;
begin
  update public.paper_orders set status = 'ejecutada', done_at = now()
  where id = p_order_id and status = 'abierta'
  returning * into o;
  if not found then return false; end if;
  insert into public.paper_fills (session, order_id, mint, side, tokens, sol, price_sol, fee_sol, impact_pct, mc_usd, verdict)
  values (o.session, o.id, o.mint, o.side, p_tokens, p_sol, p_price_sol, p_fee_sol, p_impact_pct, p_mc_usd, p_verdict);
  return true;
end;
$$;
revoke execute on function public.fill_paper_order(bigint, numeric, numeric, numeric, numeric, numeric, numeric, text) from public, anon, authenticated;

alter table public.price_ticks enable row level security;
alter table public.paper_account enable row level security;
alter table public.paper_orders enable row level security;
alter table public.paper_fills enable row level security;

drop policy if exists "owner reads ticks" on public.price_ticks;
create policy "owner reads ticks" on public.price_ticks for select to authenticated using (public.is_owner());
drop policy if exists "owner reads account" on public.paper_account;
create policy "owner reads account" on public.paper_account for select to authenticated using (public.is_owner());
drop policy if exists "owner reads orders" on public.paper_orders;
create policy "owner reads orders" on public.paper_orders for select to authenticated using (public.is_owner());
drop policy if exists "owner reads fills" on public.paper_fills;
create policy "owner reads fills" on public.paper_fills for select to authenticated using (public.is_owner());

-- Cron: cada minuto llama a la función track-tokens.
-- Lee la URL del proyecto y el secreto del cron desde Vault (se guardan una vez, ver docs/SETUP.md).
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'track-tokens',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/track-tokens',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 5000
  );
  $$
);

-- Limpieza diaria: los ticks de precio de más de 14 días no hacen falta.
select cron.schedule(
  'purge-price-ticks',
  '17 3 * * *',
  $$ delete from public.price_ticks where at < now() - interval '14 days'; $$
);

-- Candado para que dos ejecuciones del cron no trabajen a la vez.
create table if not exists public.tracker_lock (
  id integer primary key default 1 check (id = 1),
  locked_until timestamptz not null default 'epoch'
);
insert into public.tracker_lock (id) values (1) on conflict do nothing;
alter table public.tracker_lock enable row level security;

create or replace function public.try_tracker_lock(seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.tracker_lock set locked_until = now() + make_interval(secs => seconds)
  where id = 1 and locked_until < now();
  return found;
end;
$$;

create or replace function public.release_tracker_lock()
returns void
language sql
security definer
set search_path = public
as $$ update public.tracker_lock set locked_until = 'epoch' where id = 1; $$;

revoke execute on function public.try_tracker_lock(integer) from public, anon, authenticated;
revoke execute on function public.release_tracker_lock() from public, anon, authenticated;
