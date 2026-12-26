drop policy "Manage own exercises" on public.exercises;

grant insert on public.exercises to authenticated;

create policy "Users can add their own exercises"
  on public.exercises for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Signed-in users can view exercises used in workouts"
  on public.exercises for select to authenticated
  using (exists (
    select 1 from public.workout_exercises we
    where we.exercise_id = exercises.id
  ));

create index if not exists workout_exercises_exercise_id_idx
  on public.workout_exercises (exercise_id);
