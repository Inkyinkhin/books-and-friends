-- Books & Friends v1. Run ONCE in the Supabase SQL Editor as postgres.
-- Creates application objects only; no demo users, auth settings, or sample books.
-- All statements are transactional. Existing matching objects cause a safe failure.
begin;

grant usage on schema public to authenticated;

create schema bookclub_private;
revoke all on schema bookclub_private from public, anon, authenticated;
grant usage on schema bookclub_private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reading_sessions (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles(id) on delete set null,
  book_title text not null check (char_length(btrim(book_title)) between 1 and 200),
  book_author text not null check (char_length(btrim(book_author)) between 1 and 200),
  total_chapters integer not null check (total_chapters between 1 and 1000),
  visibility text not null check (visibility in ('public', 'private')),
  cover_style text not null default 'olive'
    check (cover_style in ('olive', 'peach', 'blue', 'rose', 'lavender', 'sand')),
  created_at timestamptz not null default now()
);

create table public.session_memberships (
  session_id uuid not null references public.reading_sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  completed_chapters integer not null default 0 check (completed_chapters >= 0),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  progress_updated_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.reading_sessions(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  client_request_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (author_id, client_request_id)
);

create table public.comment_reactions (
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '🎉', '🤔', '📚')),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id, emoji)
);

-- This schema must NOT be added to the Data API's exposed schemas.
-- Retaining the bearer token allows any active participant to copy the same link.
-- It is readable only by the database owner and the checked invitation functions.
create table bookclub_private.session_invitations (
  session_id uuid primary key references public.reading_sessions(id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  check (token_hash = sha256(convert_to(token, 'UTF8')))
);

create table bookclub_private.request_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  window_start timestamptz not null,
  requests integer not null check (requests > 0),
  primary key (user_id, action)
);

create table bookclub_private.schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);

create index reading_sessions_discovery_idx on public.reading_sessions (visibility, created_at desc, id desc);
create index reading_sessions_creator_idx on public.reading_sessions (created_by);
create index memberships_user_idx on public.session_memberships (user_id, session_id) where left_at is null;
create index comments_feed_idx on public.comments (session_id, created_at desc, id desc);
create index comments_author_idx on public.comments (author_id, session_id);
create index reactions_user_idx on public.comment_reactions (user_id);

-- Auth metadata is used only for a display name, never for privileges.
create function bookclub_private.sync_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), 'Reader'), 50))
  on conflict (id) do update
    set display_name = excluded.display_name, updated_at = now();
  return new;
end;
$$;

create trigger bookclub_sync_profile
after insert or update of raw_user_meta_data on auth.users
for each row execute function bookclub_private.sync_profile();

-- Include accounts that were registered before this migration was applied.
insert into public.profiles (id, display_name)
select id, left(coalesce(nullif(btrim(raw_user_meta_data ->> 'display_name'), ''), 'Reader'), 50)
from auth.users;

create function bookclub_private.validate_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_total integer;
begin
  select total_chapters into v_total from public.reading_sessions where id = new.session_id;
  if v_total is null then
    raise exception using errcode = '23503', message = 'Session unavailable.';
  end if;
  if new.completed_chapters < 0 or new.completed_chapters > v_total then
    raise exception using errcode = '23514', message = 'Progress exceeds the book chapter bounds.';
  end if;
  return new;
end;
$$;

create trigger bookclub_validate_progress
before insert or update of session_id, completed_chapters on public.session_memberships
for each row execute function bookclub_private.validate_progress();

create function bookclub_private.is_member(p_session_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.session_memberships m
    where m.session_id = p_session_id and m.user_id = (select auth.uid()) and m.left_at is null
  );
$$;

create function bookclub_private.can_read_comment(p_comment_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.comments c
    where c.id = p_comment_id and bookclub_private.is_member(c.session_id)
  );
$$;

create function bookclub_private.can_read_profile(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    p_profile_id = (select auth.uid())
    or exists (
      select 1 from public.reading_sessions s
      where s.created_by = p_profile_id and (s.visibility = 'public' or bookclub_private.is_member(s.id))
    )
    or exists (
      select 1 from public.session_memberships m
      where m.user_id = p_profile_id and m.left_at is null and bookclub_private.is_member(m.session_id)
    )
    or exists (
      select 1 from public.comments c
      where c.author_id = p_profile_id and bookclub_private.is_member(c.session_id)
    )
  );
$$;

create function bookclub_private.require_user()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception using errcode = '42501', message = 'Sign in to continue.';
  end if;
  return v_user;
end;
$$;

-- Lock the actor's membership so writes and leaving serialize correctly.
create function bookclub_private.require_member(p_session_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := bookclub_private.require_user();
begin
  perform 1 from public.session_memberships
  where session_id = p_session_id and user_id = v_user and left_at is null
  for update;
  if not found then
    raise exception using errcode = '42501', message = 'Resource unavailable.';
  end if;
  return v_user;
end;
$$;

-- Atomic fixed-window limits, one row per user/action (no growing request log).
create function bookclub_private.consume_limit(p_action text, p_max integer, p_seconds integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := bookclub_private.require_user();
  v_start timestamptz := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_seconds) * p_seconds);
  v_requests integer;
begin
  insert into bookclub_private.request_limits as limits (user_id, action, window_start, requests)
  values (v_user, p_action, v_start, 1)
  on conflict (user_id, action) do update set
    requests = case when limits.window_start = excluded.window_start then limits.requests + 1 else 1 end,
    window_start = excluded.window_start
  returning requests into v_requests;
  if v_requests > p_max then
    raise exception using errcode = 'P0001', message = 'Too many requests. Please try again shortly.';
  end if;
end;
$$;

-- All application tables default to deny. Clients get SELECT and checked RPCs only.
alter table public.profiles enable row level security;
alter table public.reading_sessions enable row level security;
alter table public.session_memberships enable row level security;
alter table public.comments enable row level security;
alter table public.comment_reactions enable row level security;
alter table bookclub_private.session_invitations enable row level security;
alter table bookclub_private.request_limits enable row level security;
alter table bookclub_private.schema_migrations enable row level security;

create policy profiles_read on public.profiles for select to authenticated
using (bookclub_private.can_read_profile(id));
create policy sessions_read on public.reading_sessions for select to authenticated
using (visibility = 'public' or bookclub_private.is_member(id));
create policy memberships_read on public.session_memberships for select to authenticated
using (left_at is null and bookclub_private.is_member(session_id));
create policy comments_read on public.comments for select to authenticated
using (bookclub_private.is_member(session_id));
create policy reactions_read on public.comment_reactions for select to authenticated
using (bookclub_private.can_read_comment(comment_id));

revoke all on table public.profiles, public.reading_sessions, public.session_memberships,
  public.comments, public.comment_reactions from public, anon, authenticated;
grant select on table public.profiles, public.reading_sessions, public.session_memberships,
  public.comments, public.comment_reactions to authenticated;
revoke all on all tables in schema bookclub_private from public, anon, authenticated;
revoke all on all functions in schema bookclub_private from public, anon, authenticated;
grant execute on function bookclub_private.is_member(uuid),
  bookclub_private.can_read_comment(uuid), bookclub_private.can_read_profile(uuid) to authenticated;

create function public.create_reading_session(
  p_book_title text, p_book_author text, p_total_chapters integer,
  p_visibility text, p_cover_style text default 'olive'
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := bookclub_private.require_user();
  v_id uuid;
  v_token text;
begin
  if coalesce(char_length(btrim(p_book_title)), 0) not between 1 and 200
    or coalesce(char_length(btrim(p_book_author)), 0) not between 1 and 200
    or p_total_chapters is null or p_total_chapters not between 1 and 1000
    or p_visibility is null or p_visibility not in ('public', 'private')
    or p_cover_style is null or p_cover_style not in ('olive', 'peach', 'blue', 'rose', 'lavender', 'sand') then
    raise exception using errcode = '22023', message = 'Check the book details, chapters, and visibility.';
  end if;
  perform bookclub_private.consume_limit('create_session', 10, 3600);
  insert into public.reading_sessions (created_by, book_title, book_author, total_chapters, visibility, cover_style)
  values (v_user, btrim(p_book_title), btrim(p_book_author), p_total_chapters, p_visibility, p_cover_style)
  returning id into v_id;
  insert into public.session_memberships (session_id, user_id) values (v_id, v_user);
  if p_visibility = 'private' then
    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    insert into bookclub_private.session_invitations (session_id, token, token_hash)
    values (v_id, v_token, sha256(convert_to(v_token, 'UTF8')));
  end if;
  return v_id;
end;
$$;

-- Public discovery includes counts without exposing participant identities/content.
-- Both cursor fields must be supplied together; order is newest first.
create function public.list_reading_sessions(
  p_scope text default 'public', p_limit integer default 12,
  p_before_created_at timestamptz default null, p_before_id uuid default null
)
returns table (
  id uuid, book_title text, book_author text, total_chapters integer, visibility text,
  cover_style text, created_by uuid, creator_name text, created_at timestamptz,
  participant_count bigint, is_joined boolean, completed_chapters integer, comment_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare v_user uuid := bookclub_private.require_user();
begin
  if p_scope is null or p_scope not in ('public', 'mine')
    or p_limit is null or p_limit not between 1 and 50
    or (p_before_created_at is null) <> (p_before_id is null) then
    raise exception using errcode = '22023', message = 'Invalid session list or cursor.';
  end if;
  return query
  select s.id, s.book_title, s.book_author, s.total_chapters, s.visibility, s.cover_style,
    s.created_by, coalesce(p.display_name, 'Former reader'), s.created_at,
    (select count(*) from public.session_memberships m where m.session_id = s.id and m.left_at is null),
    mine.user_id is not null, mine.completed_chapters,
    case when mine.user_id is not null then (select count(*) from public.comments c where c.session_id = s.id) else null::bigint end
  from public.reading_sessions s
  left join public.profiles p on p.id = s.created_by
  left join public.session_memberships mine on mine.session_id = s.id and mine.user_id = v_user and mine.left_at is null
  where ((p_scope = 'public' and s.visibility = 'public') or (p_scope = 'mine' and mine.user_id is not null))
    and (p_before_created_at is null or (s.created_at, s.id) < (p_before_created_at, p_before_id))
  order by s.created_at desc, s.id desc limit p_limit;
end;
$$;

create function public.preview_invitation(p_token text)
returns table (
  id uuid, book_title text, book_author text, total_chapters integer,
  visibility text, cover_style text, creator_name text, created_at timestamptz, participant_count bigint
)
language plpgsql security definer set search_path = '' as $$
begin
  perform bookclub_private.require_user();
  perform bookclub_private.consume_limit('preview_invitation', 60, 60);
  -- Return zero rows for an invalid token so rejected attempts still consume quota.
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return; end if;
  return query
  select s.id, s.book_title, s.book_author, s.total_chapters, s.visibility, s.cover_style,
    coalesce(p.display_name, 'Former reader'), s.created_at,
    (select count(*) from public.session_memberships m where m.session_id = s.id and m.left_at is null)
  from bookclub_private.session_invitations i
  join public.reading_sessions s on s.id = i.session_id
  left join public.profiles p on p.id = s.created_by
  where i.token_hash = sha256(convert_to(p_token, 'UTF8')) and s.visibility = 'private';
end;
$$;

create function public.join_reading_session(p_session_id uuid, p_invitation_token text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := bookclub_private.require_user();
  v_visibility text;
  v_left_at timestamptz;
begin
  perform bookclub_private.consume_limit('join_session', 30, 60);
  select visibility into v_visibility from public.reading_sessions where id = p_session_id;
  if v_visibility is null then return null; end if;
  select left_at into v_left_at from public.session_memberships
  where session_id = p_session_id and user_id = v_user for update;
  if found and v_left_at is null then return p_session_id; end if;
  if v_visibility = 'private' and not exists (
    select 1 from bookclub_private.session_invitations i
    where i.session_id = p_session_id
      and p_invitation_token ~ '^[0-9a-f]{64}$'
      and i.token_hash = sha256(convert_to(p_invitation_token, 'UTF8'))
  ) then return null; end if;
  insert into public.session_memberships (session_id, user_id)
  values (p_session_id, v_user)
  on conflict (session_id, user_id) do update set left_at = null;
  return p_session_id;
end;
$$;

create function public.leave_reading_session(p_session_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := bookclub_private.require_user();
begin
  update public.session_memberships set left_at = now()
  where session_id = p_session_id and user_id = v_user and left_at is null;
end;
$$;

create function public.update_reading_progress(p_session_id uuid, p_completed_chapters integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := bookclub_private.require_member(p_session_id);
  v_total integer;
begin
  select total_chapters into v_total from public.reading_sessions where id = p_session_id;
  if p_completed_chapters is null or p_completed_chapters < 0 or p_completed_chapters > v_total then
    raise exception using errcode = '22023', message = 'Choose a chapter count between zero and the book total.';
  end if;
  perform bookclub_private.consume_limit('update_progress', 60, 60);
  update public.session_memberships set completed_chapters = p_completed_chapters, progress_updated_at = now()
  where session_id = p_session_id and user_id = v_user;
  return p_completed_chapters;
end;
$$;

create function public.post_comment(p_session_id uuid, p_body text, p_client_request_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := bookclub_private.require_member(p_session_id);
  v_existing public.comments%rowtype;
  v_id uuid;
begin
  if coalesce(char_length(btrim(p_body)), 0) not between 1 and 5000 or p_client_request_id is null then
    raise exception using errcode = '22023', message = 'Write 1–5,000 characters and provide a request ID.';
  end if;
  select * into v_existing from public.comments where author_id = v_user and client_request_id = p_client_request_id;
  if found then
    if v_existing.session_id <> p_session_id or v_existing.body <> btrim(p_body) then
      raise exception using errcode = '22023', message = 'Use a new request ID for a different comment.';
    end if;
    return v_existing.id;
  end if;
  perform bookclub_private.consume_limit('post_comment', 20, 60);
  insert into public.comments (session_id, author_id, body, client_request_id)
  values (p_session_id, v_user, btrim(p_body), p_client_request_id)
  on conflict (author_id, client_request_id) do nothing
  returning id into v_id;
  if v_id is null then
    -- A retry in another concurrent transaction may have inserted first.
    select * into v_existing from public.comments where author_id = v_user and client_request_id = p_client_request_id;
    if v_existing.session_id <> p_session_id or v_existing.body <> btrim(p_body) then
      raise exception using errcode = '22023', message = 'Use a new request ID for a different comment.';
    end if;
    v_id := v_existing.id;
  end if;
  return v_id;
end;
$$;

create function public.edit_comment(p_comment_id uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_session uuid; v_user uuid;
begin
  select session_id into v_session from public.comments where id = p_comment_id;
  v_user := bookclub_private.require_member(v_session);
  if coalesce(char_length(btrim(p_body)), 0) not between 1 and 5000 then
    raise exception using errcode = '22023', message = 'Write a comment between 1 and 5,000 characters.';
  end if;
  perform bookclub_private.consume_limit('edit_comment', 30, 60);
  update public.comments set body = btrim(p_body), updated_at = clock_timestamp()
  where id = p_comment_id and author_id = v_user;
  if not found then raise exception using errcode = '42501', message = 'Resource unavailable.'; end if;
end;
$$;

create function public.delete_comment(p_comment_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_session uuid; v_user uuid;
begin
  select session_id into v_session from public.comments where id = p_comment_id;
  v_user := bookclub_private.require_member(v_session);
  delete from public.comments where id = p_comment_id and author_id = v_user;
  if not found then raise exception using errcode = '42501', message = 'Resource unavailable.'; end if;
end;
$$;

-- Set desired state rather than toggle: retrying a network request is idempotent.
create function public.set_comment_reaction(p_comment_id uuid, p_emoji text, p_active boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_session uuid; v_user uuid;
begin
  select session_id into v_session from public.comments where id = p_comment_id;
  v_user := bookclub_private.require_member(v_session);
  if p_emoji is null or p_emoji not in ('👍', '❤️', '😂', '🎉', '🤔', '📚') or p_active is null then
    raise exception using errcode = '22023', message = 'Choose a supported emoji and reaction state.';
  end if;
  perform bookclub_private.consume_limit('set_reaction', 120, 60);
  if p_active then
    insert into public.comment_reactions (comment_id, user_id, emoji)
    values (p_comment_id, v_user, p_emoji) on conflict do nothing;
  else
    delete from public.comment_reactions where comment_id = p_comment_id and user_id = v_user and emoji = p_emoji;
  end if;
  return p_active;
end;
$$;

create function public.get_session_invitation(p_session_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_token text;
begin
  perform bookclub_private.require_member(p_session_id);
  perform bookclub_private.consume_limit('get_invitation', 30, 60);
  select token into v_token from bookclub_private.session_invitations where session_id = p_session_id;
  -- Public sessions share their ordinary session URL and have no invitation token.
  return v_token;
end;
$$;

-- Revoke PostgreSQL's default PUBLIC EXECUTE, then allow authenticated callers.
revoke all on function
  public.create_reading_session(text, text, integer, text, text),
  public.list_reading_sessions(text, integer, timestamptz, uuid),
  public.preview_invitation(text), public.join_reading_session(uuid, text),
  public.leave_reading_session(uuid), public.update_reading_progress(uuid, integer),
  public.post_comment(uuid, text, uuid), public.edit_comment(uuid, text),
  public.delete_comment(uuid), public.set_comment_reaction(uuid, text, boolean),
  public.get_session_invitation(uuid)
from public, anon, authenticated;

grant execute on function
  public.create_reading_session(text, text, integer, text, text),
  public.list_reading_sessions(text, integer, timestamptz, uuid),
  public.preview_invitation(text), public.join_reading_session(uuid, text),
  public.leave_reading_session(uuid), public.update_reading_progress(uuid, integer),
  public.post_comment(uuid, text, uuid), public.edit_comment(uuid, text),
  public.delete_comment(uuid), public.set_comment_reaction(uuid, text, boolean),
  public.get_session_invitation(uuid)
to authenticated;

insert into bookclub_private.schema_migrations (version) values ('202611110001');
notify pgrst, 'reload schema';
commit;
