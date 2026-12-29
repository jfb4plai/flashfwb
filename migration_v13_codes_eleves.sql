-- FlashPLAI — Migration v13 (à exécuter dans Supabase > SQL Editor)
-- Option par code de classe : n'accepter que des codes élèves (E01 à E99), aucun nouveau prénom.
--   class_codes.codes_only = faux par défaut : rien ne change tant que l'enseignant ne coche pas l'option
--   Les prénoms qui ont DÉJÀ une progression avec ce code de classe restent acceptés et gardent leur progression.
-- Les trois fonctions élève (open, sync, save) sont reprises à l'identique (v12 et v6a), avec seulement ce contrôle en plus.
-- Le refus se fait sur le serveur, avant tout enregistrement : le prénom refusé n'est écrit nulle part dans la base.
-- AUCUNE donnée existante modifiée. Prérequis : v12. Si elle manque, le script s'arrête et ne change rien. Sûr à relancer.

begin;

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'decks' and column_name = 'type_check') then
    raise exception 'Migration v13 arrêtée : exécuter d''abord migration_v12_ecrire_fin_paquet.sql.';
  end if;
end $$;

alter table public.class_codes add column if not exists codes_only boolean not null default false;

-- Identifiant accepté, ou null si refusé. « e7 » devient « E07 ».
create or replace function public.flash_accepted_name(p_known text, p_name text, p_codes_only boolean)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_known is not null then p_known
    when not coalesce(p_codes_only, false) then p_name
    when p_name ~* '^E0*[1-9][0-9]?$' then 'E' || lpad(regexp_replace(upper(p_name), '^E0*', ''), 2, '0')
  end
$$;
revoke all on function public.flash_accepted_name(text, text, boolean) from public;

create or replace function public.flash_student_open(p_code text, p_name text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code  public.class_codes%rowtype;
  v_name  text;
  v_known text;
  v_deck  jsonb;
  v_cards jsonb;
  v_prog  jsonb;
begin
  v_name := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 30);
  if v_name = '' or p_code is null then
    return null;
  end if;

  select * into v_code
  from public.class_codes
  where code = upper(trim(p_code))
    and active = true
    and (expires_at is null or expires_at > now());
  if not found then
    return null;
  end if;

  -- Même identifiant écrit avec une autre casse (Sophie / sophie) : on reprend l'orthographe enregistrée
  select student_name into v_known
  from public.student_progress
  where code_id = v_code.id and lower(student_name) = lower(v_name)
  order by updated_at desc
  limit 1;
  v_name := public.flash_accepted_name(v_known, v_name, v_code.codes_only);
  if v_name is null then
    return jsonb_build_object('status', 'codes_only');
  end if;

  select jsonb_build_object(
           'id', d.id, 'name', d.name, 'lang_q', d.lang_q, 'lang_a', d.lang_a, 'tts', d.tts,
           'shuffle', d.shuffle, 'no_skip_box', d.no_skip_box,
           'weighted_review', d.weighted_review, 'spaced', d.spaced,
           'gap2', d.gap2, 'gap3', d.gap3,
           'target_side', d.target_side,
           'type_check', d.type_check,
           'game_lives', coalesce((select s.game_lives from public.flash_teacher_settings s where s.user_id = d.user_id), 3))
    into v_deck
  from public.decks d
  where d.id = v_code.deck_id;

  -- Cartes : contenu seulement (pas la boîte ni la date de révision personnelles de l'enseignant)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'question', c.question, 'answer', c.answer,
           'q_img', c.q_img, 'a_img', c.a_img, 'q_aud', c.q_aud, 'a_aud', c.a_aud,
           'position', c.position, 'face3', c.face3) order by c.position), '[]'::jsonb)
    into v_cards
  from public.cards c
  where c.deck_id = v_code.deck_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'card_id', p.card_id, 'box', p.box, 'last_seen', p.last_seen)), '[]'::jsonb)
    into v_prog
  from public.student_progress p
  where p.code_id = v_code.id and p.student_name = v_name;

  return jsonb_build_object(
    'code_id', v_code.id,
    'code', v_code.code,
    'student_name', v_name,
    'deck', v_deck,
    'cards', v_cards,
    'progress', v_prog);
end;
$$;

create or replace function public.flash_student_sync(p_code text, p_name text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code     public.class_codes%rowtype;
  v_name     text;
  v_known    text;
  v_item     jsonb;
  v_card     uuid;
  v_box      integer;
  v_seen     timestamptz;
  v_reset    timestamptz;
  v_n        integer;
  v_accepted integer := 0;
  v_rejected integer := 0;
  v_deck     jsonb;
  v_cards    jsonb;
  v_prog     jsonb;
begin
  v_name := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 30);
  if v_name = '' or p_code is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- Code désactivé par l'enseignant : refus. Code expiré : accepté pendant 7 jours (délai de grâce).
  select * into v_code
  from public.class_codes
  where code = upper(trim(p_code)) and active = true;
  if not found then
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_code.expires_at is not null and v_code.expires_at + interval '7 days' <= now() then
    return jsonb_build_object('status', 'expired');
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > 500 then
    return jsonb_build_object('status', 'too_many');
  end if;

  select student_name into v_known
  from public.student_progress
  where code_id = v_code.id and lower(student_name) = lower(v_name)
  order by updated_at desc
  limit 1;
  v_name := public.flash_accepted_name(v_known, v_name, v_code.codes_only);
  if v_name is null then
    return jsonb_build_object('status', 'codes_only');
  end if;

  if not exists (select 1 from public.student_progress where code_id = v_code.id and student_name = v_name)
     and (select count(distinct student_name) from public.student_progress
          where code_id = v_code.id) >= 200 then
    return jsonb_build_object('status', 'full');
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    for v_item in select * from jsonb_array_elements(p_items) loop
      begin
        v_card := (v_item ->> 'card_id')::uuid;
        v_box  := (v_item ->> 'box')::integer;
        -- une horloge d'appareil en avance ne peut pas dépasser l'heure du serveur
        v_seen := least(coalesce((v_item ->> 'last_seen')::timestamptz, now()), now());
      exception when others then
        v_rejected := v_rejected + 1;
        continue;
      end;

      if v_box is null or v_box not between 1 and 3 then
        v_rejected := v_rejected + 1;
        continue;
      end if;

      select progress_reset_at into v_reset
      from public.cards where id = v_card and deck_id = v_code.deck_id;
      if not found then
        v_rejected := v_rejected + 1;   -- carte supprimée ou d'un autre paquet
        continue;
      end if;
      if v_reset is not null and v_seen <= v_reset then
        v_rejected := v_rejected + 1;   -- réponse antérieure à la remise à zéro de l'enseignant
        continue;
      end if;

      insert into public.student_progress (code_id, deck_id, student_name, card_id, box, last_seen, updated_at)
      values (v_code.id, v_code.deck_id, v_name, v_card, v_box, v_seen, now())
      on conflict (code_id, student_name, card_id)
      do update set box = excluded.box, last_seen = excluded.last_seen, updated_at = now()
      where public.student_progress.last_seen is null
         or public.student_progress.last_seen < excluded.last_seen;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_accepted := v_accepted + 1; else v_rejected := v_rejected + 1; end if;
    end loop;
  end if;

  select jsonb_build_object(
           'id', d.id, 'name', d.name, 'lang_q', d.lang_q, 'lang_a', d.lang_a, 'tts', d.tts,
           'shuffle', d.shuffle, 'no_skip_box', d.no_skip_box,
           'weighted_review', d.weighted_review, 'spaced', d.spaced,
           'gap2', d.gap2, 'gap3', d.gap3,
           'target_side', d.target_side,
           'type_check', d.type_check,
           'game_lives', coalesce((select s.game_lives from public.flash_teacher_settings s where s.user_id = d.user_id), 3))
    into v_deck
  from public.decks d
  where d.id = v_code.deck_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'question', c.question, 'answer', c.answer,
           'q_img', c.q_img, 'a_img', c.a_img, 'q_aud', c.q_aud, 'a_aud', c.a_aud,
           'position', c.position, 'face3', c.face3) order by c.position), '[]'::jsonb)
    into v_cards
  from public.cards c
  where c.deck_id = v_code.deck_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'card_id', p.card_id, 'box', p.box, 'last_seen', p.last_seen)), '[]'::jsonb)
    into v_prog
  from public.student_progress p
  where p.code_id = v_code.id and p.student_name = v_name;

  return jsonb_build_object(
    'status', 'ok',
    'grace', (v_code.expires_at is not null and v_code.expires_at <= now()),
    'accepted', v_accepted,
    'rejected', v_rejected,
    'server_time', now(),
    'code_id', v_code.id,
    'code', v_code.code,
    'student_name', v_name,
    'deck', v_deck,
    'cards', v_cards,
    'progress', v_prog);
end;
$$;

create or replace function public.flash_student_save(
  p_code text, p_name text, p_card_id uuid, p_box integer, p_last_seen timestamptz)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code public.class_codes%rowtype;
  v_name text;
  v_known text;
begin
  v_name := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 30);
  if v_name = '' or p_code is null or p_card_id is null or p_box is null or p_box not between 1 and 3 then
    return false;
  end if;

  select * into v_code
  from public.class_codes
  where code = upper(trim(p_code))
    and active = true
    and (expires_at is null or expires_at > now());
  if not found then
    return false;
  end if;

  if not exists (select 1 from public.cards where id = p_card_id and deck_id = v_code.deck_id) then
    return false;
  end if;

  select student_name into v_known
  from public.student_progress
  where code_id = v_code.id and lower(student_name) = lower(v_name)
  order by updated_at desc
  limit 1;
  v_name := public.flash_accepted_name(v_known, v_name, v_code.codes_only);
  if v_name is null then
    return false;
  end if;

  if not exists (select 1 from public.student_progress
                 where code_id = v_code.id and student_name = v_name)
     and (select count(distinct student_name) from public.student_progress
          where code_id = v_code.id) >= 200 then
    return false;
  end if;

  insert into public.student_progress (code_id, deck_id, student_name, card_id, box, last_seen, updated_at)
  values (v_code.id, v_code.deck_id, v_name, p_card_id, p_box, coalesce(p_last_seen, now()), now())
  on conflict (code_id, student_name, card_id)
  do update set box = excluded.box, last_seen = excluded.last_seen, updated_at = now();

  return true;
end;
$$;

revoke all on function public.flash_student_save(text, text, uuid, integer, timestamptz) from public;
grant execute on function public.flash_student_save(text, text, uuid, integer, timestamptz) to anon, authenticated;

revoke all on function public.flash_student_open(text, text) from public;
grant execute on function public.flash_student_open(text, text) to anon, authenticated;

revoke all on function public.flash_student_sync(text, text, jsonb) from public;
grant execute on function public.flash_student_sync(text, text, jsonb) to anon, authenticated;

commit;

-- Contrôles APRÈS exécution :
--   1. select codes_only, count(*) from public.class_codes group by codes_only;   -- tout à « false » au départ
--   2. select public.flash_student_open('CODE-INEXISTANT', 'test');               -- vide (null), sans erreur
