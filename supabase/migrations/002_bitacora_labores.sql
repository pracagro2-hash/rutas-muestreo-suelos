-- Bitácora de labores de campo (jornada del día y labores con tiempo).
-- Ejecutar una sola vez en Supabase → SQL Editor. Usa la misma regla de acceso que el resto:
-- solo los correos de usuarios_autorizados pueden leer y escribir.
create table if not exists public.labores_campo (
  id                 uuid primary key,
  tipo               text not null check (tipo in ('jornada', 'labor')),
  ingenio            text not null,
  punto_id           text,
  labor              text not null,
  nota               text default '',
  meta_puntos        integer,
  inicio             timestamptz not null,
  fin                timestamptz,
  duracion_s         integer,
  observacion_cierre text default '',
  lat                double precision,
  lon                double precision,
  responsable        text,
  creado_en          timestamptz not null default now(),
  creado_por         uuid default auth.uid()
);
create index if not exists labores_campo_ingenio_idx on public.labores_campo (ingenio, inicio);

alter table public.labores_campo enable row level security;
drop policy if exists "leer labores" on public.labores_campo;
create policy "leer labores" on public.labores_campo
  for select to authenticated using (public.es_autorizado());
drop policy if exists "agregar labores" on public.labores_campo;
create policy "agregar labores" on public.labores_campo
  for insert to authenticated with check (public.es_autorizado());
drop policy if exists "actualizar labores" on public.labores_campo;
create policy "actualizar labores" on public.labores_campo
  for update to authenticated using (public.es_autorizado()) with check (public.es_autorizado());
revoke all on public.labores_campo from anon;
grant select, insert, update on public.labores_campo to authenticated;
