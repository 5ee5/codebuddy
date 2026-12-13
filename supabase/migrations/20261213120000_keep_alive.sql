-- A no-op that the keep-alive workflow (.github/workflows/supabase-keep-alive.yml)
-- calls every few days, so the free Supabase project sees database activity
-- and isn't paused. It reads no table and returns nothing but 1.

create or replace function public.keep_alive()
returns integer
language sql
stable
security invoker
set search_path = ''
as $$ select 1 $$;

revoke execute on function public.keep_alive() from public, authenticated;
grant execute on function public.keep_alive() to anon;
