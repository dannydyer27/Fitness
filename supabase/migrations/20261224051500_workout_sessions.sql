create table public.workout_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  workout_id uuid references public.workouts (id) on delete set null,
  workout_title text not null,
  category text not null check (category in ('Strength', 'Core', 'Yoga')),
  completed_at timestamptz not null default now()
);

create index workout_sessions_user_completed_at_idx
  on public.workout_sessions (user_id, completed_at desc);

alter table public.workout_sessions enable row level security;

grant select, insert on public.workout_sessions to authenticated;

create policy "Users can view their workout sessions"
  on public.workout_sessions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can record their workout sessions"
  on public.workout_sessions
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);
