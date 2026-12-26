alter table public.workout_logs
  add column session_id uuid
  references public.workout_sessions(id) on delete cascade;

create index on public.workout_logs (session_id);

create index on public.workout_logs
  (user_id, exercise_id, completed_at desc);
