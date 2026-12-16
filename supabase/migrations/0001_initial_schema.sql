-- HojeEuTreinei — schema inicial (MVP)
--
-- Princípios (ver docs/DATA_MODEL.md):
--   * Ficha é prescrição; sessão é o que aconteceu. A sessão guarda
--     snapshots, então editar a ficha nunca reescreve o histórico.
--   * Toda tabela de usuário tem user_id + Row Level Security
--     "só o dono acessa". Exercícios do sistema (user_id nulo) são
--     legíveis por qualquer usuário autenticado.
--   * IDs são UUIDs; sessões/séries podem ser gerados no cliente
--     (offline-first, sincronização sem duplicar).
--   * Arquivar em vez de apagar fichas e exercícios.
--   * Unidades fixas: carga em kg, medidas em cm, tempo em segundos,
--     distância em metros.
--   * FKs compostas (id, user_id) garantem que um registro filho nunca
--     aponte para um pai de outro usuário.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Funções utilitárias
-- ---------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  timezone text not null default 'America/Fortaleza',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Cria o perfil automaticamente no cadastro.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, new.raw_user_meta_data ->> 'display_name')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- exercises (catálogo: sistema + personalizados)
-- ---------------------------------------------------------------------

create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  -- null = exercício do sistema, legível por autenticados.
  user_id uuid references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  name_normalized text generated always as (lower(btrim(name))) stored,
  muscle_group text,
  equipment text,
  load_type text not null default 'external'
    check (load_type in ('external', 'bodyweight', 'bodyweight_plus', 'assisted', 'duration')),
  is_unilateral boolean not null default false,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

-- Nome único por usuário; e único entre os exercícios do sistema.
create unique index exercises_user_name_unique
  on public.exercises (user_id, name_normalized)
  where user_id is not null;
create unique index exercises_system_name_unique
  on public.exercises (name_normalized)
  where user_id is null;
create index exercises_user_idx on public.exercises (user_id);

create trigger exercises_set_updated_at
  before update on public.exercises
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- workout_plans -> plan_versions -> plan_workouts -> prescrições
-- ---------------------------------------------------------------------

create table public.workout_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) > 0),
  goal text,
  status text not null default 'active'
    check (status in ('active', 'archived')),
  current_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create index workout_plans_user_status_idx
  on public.workout_plans (user_id, status);

create trigger workout_plans_set_updated_at
  before update on public.workout_plans
  for each row execute function public.set_updated_at();

create table public.plan_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id uuid not null,
  version_number integer not null check (version_number >= 1),
  source text not null default 'manual'
    check (source in ('manual', 'import_json', 'import_markdown', 'ai')),
  notes text,
  created_at timestamptz not null default now(),
  foreign key (plan_id, user_id)
    references public.workout_plans (id, user_id) on delete cascade,
  unique (plan_id, version_number),
  unique (id, user_id),
  unique (id, plan_id, user_id)
);

create index plan_versions_plan_idx on public.plan_versions (plan_id);

-- A versão atual precisa ser uma versão da própria ficha, do próprio dono.
alter table public.workout_plans
  add constraint workout_plans_current_version_fk
  foreign key (current_version_id, id, user_id)
  references public.plan_versions (id, plan_id, user_id)
  on delete set null (current_version_id);

create table public.plan_workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_version_id uuid not null,
  code text not null check (char_length(btrim(code)) between 1 and 10),
  name text not null check (char_length(btrim(name)) > 0),
  focus text,
  position integer not null check (position >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (plan_version_id, user_id)
    references public.plan_versions (id, user_id) on delete cascade,
  unique (plan_version_id, code),
  unique (id, user_id)
);

create index plan_workouts_version_position_idx
  on public.plan_workouts (plan_version_id, position);

create trigger plan_workouts_set_updated_at
  before update on public.plan_workouts
  for each row execute function public.set_updated_at();

create table public.plan_workout_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_workout_id uuid not null,
  exercise_id uuid not null references public.exercises (id) on delete restrict,
  position integer not null check (position >= 0),
  -- Mesmo group_key em exercícios seguidos = supersérie.
  group_key text,
  target_sets integer not null check (target_sets between 1 and 20),
  target_reps_min integer check (target_reps_min between 1 and 200),
  target_reps_max integer check (target_reps_max between 1 and 200),
  -- Alternativa às reps para exercícios por tempo (ex.: prancha).
  target_duration_seconds integer
    check (target_duration_seconds between 1 and 3600),
  rest_seconds integer check (rest_seconds between 0 and 1800),
  target_rir numeric(3, 1) check (target_rir between 0 and 10),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (plan_workout_id, user_id)
    references public.plan_workouts (id, user_id) on delete cascade,
  check (target_reps_min is not null or target_duration_seconds is not null),
  check (target_reps_max is null or target_reps_min is null
         or target_reps_max >= target_reps_min),
  unique (id, user_id)
);

create index plan_workout_exercises_workout_position_idx
  on public.plan_workout_exercises (plan_workout_id, position);

create trigger plan_workout_exercises_set_updated_at
  before update on public.plan_workout_exercises
  for each row execute function public.set_updated_at();

-- Alternativas aceitas para uma prescrição (ex.: "goblet, Smith ou leg press").
create table public.plan_workout_exercise_alternatives (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_workout_exercise_id uuid not null,
  exercise_id uuid not null references public.exercises (id) on delete restrict,
  position integer not null default 0 check (position >= 0),
  foreign key (plan_workout_exercise_id, user_id)
    references public.plan_workout_exercises (id, user_id) on delete cascade,
  unique (plan_workout_exercise_id, exercise_id)
);

create index plan_workout_exercise_alternatives_parent_idx
  on public.plan_workout_exercise_alternatives (plan_workout_exercise_id, position);

-- ---------------------------------------------------------------------
-- workout_sessions -> session_exercises -> session_sets
-- ---------------------------------------------------------------------

create table public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_version_id uuid,
  plan_workout_id uuid,
  -- Snapshots: o histórico não muda se a ficha for editada depois.
  workout_code text,
  workout_name text not null check (char_length(btrim(workout_name)) > 0),
  -- Data no fuso do usuário, para o histórico por dia.
  local_date date not null,
  timezone text not null default 'America/Fortaleza',
  status text not null default 'in_progress'
    check (status in ('in_progress', 'completed', 'cancelled')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  perceived_effort integer check (perceived_effort between 1 and 10),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (plan_version_id, user_id)
    references public.plan_versions (id, user_id)
    on delete set null (plan_version_id),
  foreign key (plan_workout_id, user_id)
    references public.plan_workouts (id, user_id)
    on delete set null (plan_workout_id),
  check (finished_at is null or finished_at >= started_at),
  unique (id, user_id)
);

-- Histórico por dia.
create index workout_sessions_user_date_idx
  on public.workout_sessions (user_id, local_date desc, started_at desc);
create index workout_sessions_user_status_idx
  on public.workout_sessions (user_id, status);

create trigger workout_sessions_set_updated_at
  before update on public.workout_sessions
  for each row execute function public.set_updated_at();

create table public.session_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  exercise_id uuid references public.exercises (id) on delete set null,
  -- Snapshot do nome e da prescrição no momento da sessão.
  exercise_name text not null check (char_length(btrim(exercise_name)) > 0),
  position integer not null check (position >= 0),
  group_key text,
  status text not null default 'pending'
    check (status in ('pending', 'done', 'skipped', 'substituted')),
  target_sets integer check (target_sets between 1 and 20),
  target_reps_min integer check (target_reps_min between 1 and 200),
  target_reps_max integer check (target_reps_max between 1 and 200),
  target_duration_seconds integer
    check (target_duration_seconds between 1 and 3600),
  rest_seconds integer check (rest_seconds between 0 and 1800),
  target_rir numeric(3, 1) check (target_rir between 0 and 10),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (session_id, user_id)
    references public.workout_sessions (id, user_id) on delete cascade,
  unique (id, user_id)
);

create index session_exercises_session_position_idx
  on public.session_exercises (session_id, position);
-- Evolução por exercício e "última vez que fiz isso".
create index session_exercises_user_exercise_idx
  on public.session_exercises (user_id, exercise_id);

create trigger session_exercises_set_updated_at
  before update on public.session_exercises
  for each row execute function public.set_updated_at();

create table public.session_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  session_exercise_id uuid not null,
  set_number integer not null check (set_number >= 1),
  set_type text not null default 'working'
    check (set_type in ('warmup', 'working')),
  side text not null default 'both'
    check (side in ('both', 'left', 'right')),
  reps integer check (reps between 0 and 500),
  load_kg numeric(7, 2) check (load_kg >= 0),
  rir numeric(3, 1) check (rir between 0 and 10),
  duration_seconds integer check (duration_seconds between 0 and 86400),
  is_completed boolean not null default false,
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (session_exercise_id, user_id)
    references public.session_exercises (id, user_id) on delete cascade,
  unique (session_exercise_id, set_number, side, set_type)
);

create index session_sets_exercise_idx
  on public.session_sets (session_exercise_id, set_number);

create trigger session_sets_set_updated_at
  before update on public.session_sets
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- activity_logs, body_measurements, import_batches
-- ---------------------------------------------------------------------

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  activity_type text not null check (char_length(btrim(activity_type)) > 0),
  local_date date not null,
  started_at timestamptz,
  duration_seconds integer check (duration_seconds between 0 and 86400),
  distance_meters numeric(10, 2) check (distance_meters >= 0),
  intensity text check (intensity in ('leve', 'moderada', 'forte')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index activity_logs_user_date_idx
  on public.activity_logs (user_id, local_date desc);

create trigger activity_logs_set_updated_at
  before update on public.activity_logs
  for each row execute function public.set_updated_at();

create table public.body_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  measurement_type text not null
    check (measurement_type in (
      'weight', 'body_fat', 'waist', 'chest', 'arm',
      'thigh', 'calf', 'hip', 'neck'
    )),
  -- kg para peso, cm para circunferências, % para gordura corporal.
  value numeric(7, 2) not null check (value > 0),
  unit text not null check (unit in ('kg', 'cm', '%')),
  local_date date not null,
  measured_at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  check (
    (measurement_type = 'weight' and unit = 'kg')
    or (measurement_type = 'body_fat' and unit = '%')
    or (measurement_type not in ('weight', 'body_fat') and unit = 'cm')
  )
);

create index body_measurements_user_type_date_idx
  on public.body_measurements (user_id, measurement_type, local_date desc);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null
    check (source in ('manual', 'import_json', 'import_markdown', 'ai')),
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'failed')),
  payload jsonb not null,
  error_message text,
  plan_version_id uuid,
  created_at timestamptz not null default now(),
  foreign key (plan_version_id, user_id)
    references public.plan_versions (id, user_id)
    on delete set null (plan_version_id)
);

create index import_batches_user_created_idx
  on public.import_batches (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- Row Level Security: só o dono acessa
-- ---------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.exercises enable row level security;
alter table public.workout_plans enable row level security;
alter table public.plan_versions enable row level security;
alter table public.plan_workouts enable row level security;
alter table public.plan_workout_exercises enable row level security;
alter table public.plan_workout_exercise_alternatives enable row level security;
alter table public.workout_sessions enable row level security;
alter table public.session_exercises enable row level security;
alter table public.session_sets enable row level security;
alter table public.activity_logs enable row level security;
alter table public.body_measurements enable row level security;
alter table public.import_batches enable row level security;

create policy profiles_owner_all on public.profiles
  for all to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Exercícios do sistema são legíveis; personalizados, só do dono.
create policy exercises_select on public.exercises
  for select to authenticated
  using (user_id is null or user_id = auth.uid());
create policy exercises_insert_own on public.exercises
  for insert to authenticated
  with check (user_id = auth.uid());
create policy exercises_update_own on public.exercises
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
create policy exercises_delete_own on public.exercises
  for delete to authenticated
  using (user_id = auth.uid());

create policy workout_plans_owner_all on public.workout_plans
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy plan_versions_owner_all on public.plan_versions
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy plan_workouts_owner_all on public.plan_workouts
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy plan_workout_exercises_owner_all on public.plan_workout_exercises
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy plan_workout_exercise_alternatives_owner_all
  on public.plan_workout_exercise_alternatives
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy workout_sessions_owner_all on public.workout_sessions
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy session_exercises_owner_all on public.session_exercises
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy session_sets_owner_all on public.session_sets
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy activity_logs_owner_all on public.activity_logs
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy body_measurements_owner_all on public.body_measurements
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy import_batches_owner_all on public.import_batches
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- RPC: iniciar sessão copiando um treino da ficha (transacional)
-- ---------------------------------------------------------------------
-- Copia plan_workout -> workout_sessions (com snapshots), cada
-- prescrição -> session_exercises e cria as séries-alvo em session_sets
-- (exercício unilateral gera uma série por lado). O id da sessão pode
-- vir do cliente para a sincronização offline ser idempotente: chamar
-- de novo com o mesmo id devolve a sessão existente sem duplicar.

create or replace function public.start_workout_session(
  p_plan_workout_id uuid,
  p_session_id uuid default gen_random_uuid(),
  p_local_date date default current_date,
  p_timezone text default 'America/Fortaleza'
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_workout public.plan_workouts%rowtype;
  v_existing_user uuid;
begin
  if v_user_id is null then
    raise exception 'Usuário não autenticado.';
  end if;

  -- Idempotência: se a sessão já existe para este usuário, devolve ela.
  select user_id into v_existing_user
  from public.workout_sessions
  where id = p_session_id;
  if found then
    if v_existing_user <> v_user_id then
      raise exception 'ID de sessão já utilizado por outro usuário.';
    end if;
    return p_session_id;
  end if;

  select * into v_workout
  from public.plan_workouts
  where id = p_plan_workout_id and user_id = v_user_id;
  if not found then
    raise exception 'Treino da ficha não encontrado.';
  end if;

  insert into public.workout_sessions (
    id, user_id, plan_version_id, plan_workout_id,
    workout_code, workout_name, local_date, timezone, status
  ) values (
    p_session_id, v_user_id, v_workout.plan_version_id, v_workout.id,
    v_workout.code, v_workout.name, p_local_date, p_timezone, 'in_progress'
  );

  with copied_exercises as (
    insert into public.session_exercises (
      user_id, session_id, exercise_id, exercise_name, position,
      group_key, status, target_sets, target_reps_min, target_reps_max,
      target_duration_seconds, rest_seconds, target_rir, notes
    )
    select
      v_user_id, p_session_id, pwe.exercise_id, e.name, pwe.position,
      pwe.group_key, 'pending', pwe.target_sets, pwe.target_reps_min,
      pwe.target_reps_max, pwe.target_duration_seconds, pwe.rest_seconds,
      pwe.target_rir, pwe.notes
    from public.plan_workout_exercises pwe
    join public.exercises e on e.id = pwe.exercise_id
    where pwe.plan_workout_id = v_workout.id
      and pwe.user_id = v_user_id
    returning id, exercise_id, target_sets
  )
  insert into public.session_sets (
    user_id, session_exercise_id, set_number, set_type, side, is_completed
  )
  select
    v_user_id,
    ce.id,
    set_number,
    'working',
    side,
    false
  from copied_exercises ce
  join public.exercises e on e.id = ce.exercise_id
  cross join generate_series(1, ce.target_sets) as set_number
  cross join lateral (
    select unnest(
      case when e.is_unilateral
        then array['left', 'right']
        else array['both']
      end
    ) as side
  ) sides;

  return p_session_id;
end;
$$;

revoke all on function public.start_workout_session(uuid, uuid, date, text)
  from public;
grant execute on function public.start_workout_session(uuid, uuid, date, text)
  to authenticated;
