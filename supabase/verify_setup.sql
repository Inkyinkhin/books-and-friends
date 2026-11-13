-- Run in the Supabase SQL Editor after the migration. Read-only; every row should be true.
with expected_tables(schema_name, table_name) as (
  values ('public', 'profiles'), ('public', 'reading_sessions'),
    ('public', 'session_memberships'), ('public', 'comments'), ('public', 'comment_reactions'),
    ('bookclub_private', 'session_invitations'), ('bookclub_private', 'request_limits'),
    ('bookclub_private', 'schema_migrations')
), expected_functions(function_name) as (
  values ('create_reading_session'), ('list_reading_sessions'), ('preview_invitation'),
    ('join_reading_session'), ('leave_reading_session'), ('update_reading_progress'),
    ('post_comment'), ('edit_comment'), ('delete_comment'), ('set_comment_reaction'),
    ('get_session_invitation')
), functions as (
  select p.* from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  join expected_functions e on e.function_name = p.proname
  where n.nspname = 'public'
), table_checks as (
  select e.schema_name, e.table_name, c.oid, c.relrowsecurity
  from expected_tables e left join pg_namespace n on n.nspname = e.schema_name
  left join pg_class c on c.relnamespace = n.oid and c.relname = e.table_name and c.relkind = 'r'
)
select 'All 8 application/internal tables exist and have RLS enabled' as check_name,
  (count(*) = 8 and bool_and(oid is not null and relrowsecurity)) as passed from table_checks
union all
select 'All 11 application RPCs exist', count(*) = 11 from functions
union all
select 'RPCs use fixed search_path and SECURITY DEFINER',
  count(*) = 11 and bool_and(prosecdef and exists (
    select 1 from unnest(coalesce(proconfig, array[]::text[])) config where config in ('search_path=""', 'search_path=')
  )) from functions
union all
select 'Signed-in callers can execute application RPCs',
  count(*) = 11 and bool_and(has_function_privilege('authenticated', oid, 'EXECUTE')) from functions
union all
select 'Anonymous callers cannot execute application RPCs',
  count(*) = 11 and bool_and(not has_function_privilege('anon', oid, 'EXECUTE')) from functions
union all
select 'Clients cannot directly insert, update, or delete application rows',
  count(*) = 8 and bool_and(oid is not null
    and not has_table_privilege('authenticated', oid, 'INSERT')
    and not has_table_privilege('authenticated', oid, 'UPDATE')
    and not has_table_privilege('authenticated', oid, 'DELETE')) from table_checks
union all
select 'Signed-in callers can read public tables through RLS',
  count(*) = 5 and bool_and(oid is not null and has_table_privilege('authenticated', oid, 'SELECT'))
from table_checks where schema_name = 'public'
union all
select 'Private tables cannot be directly read by application roles',
  count(*) = 3 and bool_and(oid is not null
    and not has_table_privilege('authenticated', oid, 'SELECT')
    and not has_table_privilege('anon', oid, 'SELECT'))
from table_checks where schema_name = 'bookclub_private'
union all
select 'Anonymous callers cannot read public application tables',
  count(*) = 5 and bool_and(oid is not null and not has_table_privilege('anon', oid, 'SELECT'))
from table_checks where schema_name = 'public'
union all
select 'Auth profile synchronization trigger exists', exists (
  select 1 from pg_trigger where tgname = 'bookclub_sync_profile'
    and tgrelid = 'auth.users'::regclass and not tgisinternal and tgenabled = 'O'
)
order by check_name;
