create table public.planned_workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  workout_id uuid references public.workouts (id) on delete set null,
  workout_title text not null,
  activity_type text not null check (activity_type in ('workout', 'run', 'swim')),
  scheduled_date date not null,
  created_at timestamptz not null default now()
);

create index planned_workouts_user_scheduled_date_idx
  on public.planned_workouts (user_id, scheduled_date);

alter table public.planned_workouts enable row level security;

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
