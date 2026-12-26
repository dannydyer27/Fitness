alter table public.planned_workouts
  drop constraint planned_workouts_workout_owner_fkey;
alter table public.workouts
  drop constraint workouts_id_user_id_key;
alter table public.planned_workouts
  add constraint planned_workouts_workout_id_fkey
  foreign key (workout_id) references public.workouts (id) on delete set null;

create policy "Signed-in users can view all workouts"
  on public.workouts for select to authenticated
  using (true);

create policy "Signed-in users can view all workout exercises"
  on public.workout_exercises for select to authenticated
  using (true);
