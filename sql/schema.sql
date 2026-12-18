-- ימשיך כבודו: מבנה מסד הנתונים (Supabase / Postgres 15+)
--
-- כל הטבלאות יושבות ב-schema נפרד בשם yamshich, שלא חשוף ל-API.
-- הלקוח מדבר עם השרת רק דרך פונקציות public.yk_* (security definer),
-- כך שאפשר להריץ את הקובץ הזה בתוך פרויקט Supabase קיים בלי לגעת בשום דבר אחר.
-- הקובץ אידמפוטנטי: אפשר להריץ אותו שוב כדי לעדכן פונקציות.

create schema if not exists yamshich;
revoke all on schema yamshich from public;

create table if not exists yamshich.rooms (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  mode             text not null default 'words' check (mode in ('words', 'draw')),
  status           text not null default 'lobby' check (status in ('lobby', 'playing', 'reveal')),
  rounds           int  not null default 0,   -- 0 = אוטומטי לפי מספר השחקנים
  timer            int  not null default 0,   -- שניות לתור, 0 = בלי טיימר
  round            int  not null default 0,
  total_rounds     int  not null default 0,
  chains           int  not null default 0,
  game_no          int  not null default 0,
  round_started_at timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists yamshich.players (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references yamshich.rooms (id) on delete cascade,
  token_hash text not null,
  name       text not null,
  color      int  not null,
  seat       int,
  is_host    boolean not null default false,
  joined_at  timestamptz not null default clock_timestamp(),
  last_seen  timestamptz not null default now()
);
create index if not exists players_room_idx on yamshich.players (room_id);

create table if not exists yamshich.entries (
  room_id    uuid not null references yamshich.rooms (id) on delete cascade,
  game_no    int  not null,
  chain      int  not null,
  round      int  not null,
  player_id  uuid references yamshich.players (id) on delete set null,
  content    text not null,
  tail       text not null,
  skipped    boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (room_id, game_no, chain, round)
);

alter table yamshich.rooms   enable row level security;
alter table yamshich.players enable row level security;
alter table yamshich.entries enable row level security;

-- ---------------------------------------------------------------- helpers

create or replace function yamshich.hash(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(p, ''), 'UTF8')), 'hex')
$$;

create or replace function yamshich.new_token() returns text
language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;

create or replace function yamshich.clean_name(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text;
begin
  v := btrim(regexp_replace(coalesce(p, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  if length(v) = 0 then raise exception 'bad_name'; end if;
  return left(v, 16);
end $$;

create or replace function yamshich.get_room(p_code text) returns yamshich.rooms
language plpgsql stable set search_path = '' as $$
declare r yamshich.rooms;
begin
  select * into r from yamshich.rooms
   where code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g');
  if not found then raise exception 'room_not_found'; end if;
  return r;
end $$;

create or replace function yamshich.get_player(p_room uuid, p_token text) returns yamshich.players
language plpgsql stable set search_path = '' as $$
declare p yamshich.players;
begin
  select * into p from yamshich.players
   where room_id = p_room and token_hash = yamshich.hash(p_token);
  if not found then raise exception 'not_in_room'; end if;
  return p;
end $$;

create or replace function yamshich.ensure_host(p_room uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from yamshich.players where room_id = p_room and is_host) then
    update yamshich.players set is_host = true
     where id = (select id from yamshich.players where room_id = p_room
                  order by (last_seen > now() - interval '20 seconds') desc, joined_at limit 1);
  end if;
end $$;

-- מתקדם לסבב הבא כשכל השרשראות קיבלו קטע בסבב הנוכחי
create or replace function yamshich.try_advance(p_room uuid) returns void
language plpgsql set search_path = '' as $$
declare r yamshich.rooms; n_done int;
begin
  select * into r from yamshich.rooms where id = p_room for update;
  if r.status <> 'playing' then return; end if;
  select count(*) into n_done from yamshich.entries
   where room_id = p_room and game_no = r.game_no and round = r.round;
  if n_done < r.chains then return; end if;
  if r.round + 1 >= r.total_rounds then
    update yamshich.rooms set status = 'reveal', updated_at = now() where id = p_room;
  else
    update yamshich.rooms set round = round + 1, round_started_at = now(), updated_at = now()
     where id = p_room;
  end if;
end $$;

-- ---------------------------------------------------------------- API

create or replace function public.yk_create_room(p_name text, p_mode text default 'words') returns json
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_code text; v_token text; v_room uuid; tries int := 0;
begin
  v_name := yamshich.clean_name(p_name);
  if p_mode not in ('words', 'draw') then p_mode := 'words'; end if;

  -- ניקיון: חדרים שלא זזו יממה נמחקים
  delete from yamshich.rooms where updated_at < now() - interval '24 hours';
  if (select count(*) from yamshich.rooms where created_at > now() - interval '10 minutes') > 300 then
    raise exception 'busy';
  end if;

  loop
    tries := tries + 1;
    v_code := lpad(floor(random() * (case when tries < 40 then 10000 else 1000000 end))::int::text,
                   case when tries < 40 then 4 else 6 end, '0');
    exit when not exists (select 1 from yamshich.rooms where code = v_code);
  end loop;

  v_token := yamshich.new_token();
  insert into yamshich.rooms (code, mode) values (v_code, p_mode) returning id into v_room;
  insert into yamshich.players (room_id, token_hash, name, color, is_host)
  values (v_room, yamshich.hash(v_token), v_name, 0, true);
  return json_build_object('code', v_code, 'token', v_token);
end $$;

create or replace function public.yk_join(p_code text, p_name text) returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; v_name text; v_base text; v_token text; v_color int; i int := 1;
begin
  r := yamshich.get_room(p_code);
  perform 1 from yamshich.rooms where id = r.id for update;
  if r.status <> 'lobby' then raise exception 'game_started'; end if;
  if (select count(*) from yamshich.players where room_id = r.id) >= 12 then
    raise exception 'room_full';
  end if;

  v_base := yamshich.clean_name(p_name);
  v_name := v_base;
  while exists (select 1 from yamshich.players where room_id = r.id and name = v_name) loop
    i := i + 1;
    v_name := left(v_base, 13) || ' ' || i;
  end loop;

  select min(c) into v_color from generate_series(0, 11) c
   where c not in (select color from yamshich.players where room_id = r.id);

  v_token := yamshich.new_token();
  insert into yamshich.players (room_id, token_hash, name, color)
  values (r.id, yamshich.hash(v_token), v_name, coalesce(v_color, 0));
  update yamshich.rooms set updated_at = now() where id = r.id;
  return json_build_object('code', r.code, 'token', v_token);
end $$;

create or replace function public.yk_state(p_code text, p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);

  if p.last_seen < now() - interval '4 seconds' then
    update yamshich.players set last_seen = now() where id = p.id;
  end if;

  -- המארח נעלם? התפקיד עובר לשחקן הוותיק ביותר שמחובר
  if not p.is_host and exists (select 1 from yamshich.players
                                where room_id = r.id and is_host
                                  and last_seen < now() - interval '45 seconds') then
    perform 1 from yamshich.rooms where id = r.id for update;
    update yamshich.players set is_host = false
     where room_id = r.id and is_host and last_seen < now() - interval '45 seconds';
    perform yamshich.ensure_host(r.id);
    p := yamshich.get_player(r.id, p_token);
  end if;

  return json_build_object(
    'now', now(),
    'me', p.id,
    'room', json_build_object(
      'code', r.code, 'mode', r.mode, 'status', r.status, 'rounds', r.rounds,
      'timer', r.timer, 'round', r.round, 'total_rounds', r.total_rounds,
      'chains', r.chains, 'game_no', r.game_no, 'round_started_at', r.round_started_at),
    'players', (
      select json_agg(json_build_object(
               'id', pl.id, 'name', pl.name, 'color', pl.color, 'seat', pl.seat,
               'host', pl.is_host,
               'online', pl.last_seen > now() - interval '15 seconds',
               'done', exists (select 1 from yamshich.entries e
                                where e.room_id = r.id and e.game_no = r.game_no
                                  and e.round = r.round and e.player_id = pl.id))
             order by pl.joined_at)
        from yamshich.players pl where pl.room_id = r.id));
end $$;

create or replace function public.yk_settings(p_code text, p_token text, p_mode text, p_rounds int, p_timer int)
returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);
  if not p.is_host then raise exception 'not_host'; end if;
  if r.status <> 'lobby' then raise exception 'not_lobby'; end if;
  if p_mode not in ('words', 'draw') then raise exception 'bad_settings'; end if;
  if p_rounds <> 0 and (p_rounds < 2 or p_rounds > 12) then raise exception 'bad_settings'; end if;
  if p_timer not in (0, 30, 45, 60, 90, 120, 180) then raise exception 'bad_settings'; end if;
  update yamshich.rooms set mode = p_mode, rounds = p_rounds, timer = p_timer, updated_at = now()
   where id = r.id;
  return json_build_object('ok', true);
end $$;

create or replace function public.yk_start(p_code text, p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players; n int;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);
  if not p.is_host then raise exception 'not_host'; end if;
  perform 1 from yamshich.rooms where id = r.id for update;
  select * into r from yamshich.rooms where id = r.id;
  if r.status <> 'lobby' then raise exception 'not_lobby'; end if;

  -- מי שסגר את הדף בלובי לא נכנס למשחק
  delete from yamshich.players
   where room_id = r.id and not is_host and last_seen < now() - interval '40 seconds';
  select count(*) into n from yamshich.players where room_id = r.id;
  if n < 2 then raise exception 'need_players'; end if;

  update yamshich.players pl set seat = o.s
    from (select id, (row_number() over (order by random()) - 1)::int as s
            from yamshich.players where room_id = r.id) o
   where pl.id = o.id;

  delete from yamshich.entries where room_id = r.id;
  update yamshich.rooms set
    status = 'playing', round = 0, chains = n, game_no = game_no + 1,
    total_rounds = case when rounds > 0 then rounds
                        when mode = 'draw' then least(greatest(n, 3), 6)
                        else least(greatest(n, 3), 8) end,
    round_started_at = now(), updated_at = now()
   where id = r.id;
  return json_build_object('ok', true);
end $$;

-- מה השחקן צריך לראות בתור הנוכחי: רק הקצה של הקטע הקודם
create or replace function public.yk_prompt(p_code text, p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players; v_chain int;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);
  if r.status <> 'playing' or p.seat is null then return null; end if;
  v_chain := (p.seat + r.round) % r.chains;
  return json_build_object(
    'game_no', r.game_no, 'round', r.round, 'chain', v_chain,
    'submitted', exists (select 1 from yamshich.entries
                          where room_id = r.id and game_no = r.game_no
                            and chain = v_chain and round = r.round),
    'tail', (select tail from yamshich.entries
              where room_id = r.id and game_no = r.game_no
                and chain = v_chain and round = r.round - 1));
end $$;

create or replace function public.yk_submit(p_code text, p_token text, p_content text, p_tail text default null)
returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players; v_chain int; v_tail text; v_words text[]; n int;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);
  perform 1 from yamshich.rooms where id = r.id for update;
  select * into r from yamshich.rooms where id = r.id;
  if r.status <> 'playing' then raise exception 'not_playing'; end if;
  if p.seat is null then raise exception 'not_seated'; end if;
  v_chain := (p.seat + r.round) % r.chains;

  if r.mode = 'words' then
    p_content := btrim(regexp_replace(coalesce(p_content, ''), '[[:space:]]+', ' ', 'g'));
    if length(p_content) = 0 then raise exception 'empty'; end if;
    if length(p_content) > 600 then raise exception 'too_long'; end if;
    v_words := regexp_split_to_array(p_content, ' ');
    n := array_length(v_words, 1);
    v_tail := array_to_string(v_words[greatest(n - 2, 1):n], ' ');
  else
    if p_content is null or length(p_content) > 600000 then raise exception 'too_long'; end if;
    if p_tail is null or length(p_tail) > 250000 then raise exception 'too_long'; end if;
    if json_typeof(p_content::json) <> 'array' or json_typeof(p_tail::json) <> 'array' then
      raise exception 'bad_drawing';
    end if;
    v_tail := p_tail;
  end if;

  insert into yamshich.entries (room_id, game_no, chain, round, player_id, content, tail)
  values (r.id, r.game_no, v_chain, r.round, p.id, p_content, v_tail)
  on conflict do nothing;
  update yamshich.rooms set updated_at = now() where id = r.id;
  perform yamshich.try_advance(r.id);
  return json_build_object('ok', true);
end $$;

-- מדלג על מי שתקוע: המארח בכל רגע, כל אחד אחר רק אחרי שהזמן עבר
create or replace function public.yk_skip(p_code text, p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players; v_limit interval;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);
  perform 1 from yamshich.rooms where id = r.id for update;
  select * into r from yamshich.rooms where id = r.id;
  if r.status <> 'playing' then return json_build_object('ok', false); end if;
  v_limit := make_interval(secs => case when r.timer > 0 then r.timer else 180 end) + interval '20 seconds';
  if not p.is_host and now() < r.round_started_at + v_limit then raise exception 'too_early'; end if;

  insert into yamshich.entries (room_id, game_no, chain, round, player_id, content, tail, skipped)
  select r.id, r.game_no, c, r.round,
         (select pl.id from yamshich.players pl
           where pl.room_id = r.id and pl.seat is not null
             and (pl.seat + r.round) % r.chains = c limit 1),
         '',
         coalesce((select prev.tail from yamshich.entries prev
                    where prev.room_id = r.id and prev.game_no = r.game_no
                      and prev.chain = c and prev.round = r.round - 1),
                  case when r.mode = 'draw' then '[]' else '' end),
         true
    from generate_series(0, r.chains - 1) c
  on conflict do nothing;
  perform yamshich.try_advance(r.id);
  return json_build_object('ok', true);
end $$;

create or replace function public.yk_results(p_code text, p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);
  if r.status <> 'reveal' then raise exception 'not_ready'; end if;
  return json_build_object(
    'game_no', r.game_no, 'mode', r.mode,
    'chains', coalesce((
      select json_agg(json_build_object('chain', x.chain, 'entries', x.entries) order by x.chain)
        from (select e.chain,
                     json_agg(json_build_object(
                       'round', e.round, 'player', coalesce(pl.name, '?'), 'color', coalesce(pl.color, 0),
                       'content', e.content, 'tail', e.tail, 'skipped', e.skipped) order by e.round) as entries
                from yamshich.entries e
                left join yamshich.players pl on pl.id = e.player_id
               where e.room_id = r.id and e.game_no = r.game_no
               group by e.chain) x), '[]'::json));
end $$;

-- חזרה ללובי לסיבוב נוסף עם אותה חבורה
create or replace function public.yk_restart(p_code text, p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);
  if not p.is_host then raise exception 'not_host'; end if;
  perform 1 from yamshich.rooms where id = r.id for update;
  delete from yamshich.players
   where room_id = r.id and not is_host and last_seen < now() - interval '60 seconds';
  update yamshich.players set seat = null where room_id = r.id;
  update yamshich.rooms set status = 'lobby', round = 0, updated_at = now() where id = r.id;
  return json_build_object('ok', true);
end $$;

create or replace function public.yk_leave(p_code text, p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare r yamshich.rooms; p yamshich.players;
begin
  r := yamshich.get_room(p_code);
  p := yamshich.get_player(r.id, p_token);
  perform 1 from yamshich.rooms where id = r.id for update;
  select * into r from yamshich.rooms where id = r.id;
  if r.status = 'playing' and p.seat is not null then
    -- באמצע משחק: נשארים ברשימה כדי שהשרשרת לא תישבר, המארח ידלג
    update yamshich.players set is_host = false, last_seen = now() - interval '1 hour' where id = p.id;
  else
    delete from yamshich.players where id = p.id;
  end if;
  if not exists (select 1 from yamshich.players where room_id = r.id and last_seen > now() - interval '1 hour') then
    delete from yamshich.rooms where id = r.id;
  else
    perform yamshich.ensure_host(r.id);
  end if;
  return json_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- grants

do $$
declare f text;
begin
  foreach f in array array[
    'yk_create_room(text,text)', 'yk_join(text,text)', 'yk_state(text,text)',
    'yk_settings(text,text,text,int,int)', 'yk_start(text,text)', 'yk_prompt(text,text)',
    'yk_submit(text,text,text,text)', 'yk_skip(text,text)', 'yk_results(text,text)',
    'yk_restart(text,text)', 'yk_leave(text,text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;

revoke all on all functions in schema yamshich from public;
