alter table public.workouts
  add constraint workouts_id_user_id_key unique (id, user_id);

create table public.planned_workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  workout_id uuid,
  workout_title text not null,
  activity_type text not null check (activity_type in ('workout', 'run', 'swim')),
  scheduled_date date not null,
  created_at timestamptz not null default now(),
  constraint planned_workouts_workout_owner_fkey
    foreign key (workout_id, user_id)
    references public.workouts (id, user_id)
    on delete set null (workout_id)
);

create index planned_workouts_user_scheduled_date_idx
  on public.planned_workouts (user_id, scheduled_date);

create index planned_workouts_workout_id_idx
  on public.planned_workouts (workout_id);

alter table public.planned_workouts enable row level security;

revoke all on public.planned_workouts from anon, authenticated;

grant select, insert, delete on public.planned_workouts to authenticated;

create policy "Users can view their planned workouts"
  on public.planned_workouts
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can plan their own workouts"
  on public.planned_workouts
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can remove their planned workouts"
  on public.planned_workouts
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
