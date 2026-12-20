-- Kept messages are found by their words and their meaning, each message indexed on its own.
--
-- Each vector is made from one message's own text, never its neighbours', so a message deleted in Slack
-- or expired leaves nothing behind in another message's entry. Members read the index through the
-- message's own visibility, so an expired message stops answering at once.

alter table public.message add column fts tsvector generated always as (to_tsvector('english', coalesce(author_name, '') || ' ' || coalesce(body, ''))) stored;
create index message_fts_idx on public.message using gin (fts);

create table public.message_embedding (
  message_id      uuid primary key references public.message(id) on delete cascade,
  org_id          uuid not null references public.organization(id) on delete cascade,
  conversation_id uuid not null references public.conversation(id) on delete cascade,
  source_md5      text not null,
  embedding       public.vector(1024) not null,
  model           text not null,
  created_at      timestamptz not null default now()
);
-- Exact scans per workspace, as document_chunk: fine into the tens of thousands of messages
create index message_embedding_org_idx on public.message_embedding (org_id);
-- Deleting a conversation finds its messages' entries quickly
create index message_embedding_conversation_idx on public.message_embedding (conversation_id);
alter table public.message_embedding enable row level security;
create policy message_embedding_select on public.message_embedding for select to authenticated
  using (exists (select 1 from public.message m where m.id = message_id));
grant select on public.message_embedding to authenticated;
grant select, insert, update, delete on public.message_embedding to service_role;

create function public.message_source_md5(author_name text, body text) returns text
  language sql immutable set search_path = ''
as $$ select md5(coalesce(author_name, '') || E'\n' || coalesce(body, '')) $$;

-- Messages whose vector is missing or out of date, newest first
create function public.stale_messages(p_org uuid, p_limit int)
returns table (message_id uuid, author_name text, body text, channel text, source text, source_md5 text)
  language sql stable set search_path = ''
as $$
  select m.id, m.author_name, m.body, c.channel, c.source, h.md5
  from public.message m
  join public.conversation c on c.id = m.conversation_id
  cross join lateral (select public.message_source_md5(m.author_name, m.body) as md5) h
  left join public.message_embedding e on e.message_id = m.id
  where m.org_id = p_org and c.content_deleted_at is null and (m.expires_at is null or m.expires_at > now())
    and btrim(m.body) <> '' and e.source_md5 is distinct from h.md5
  order by m.sent_at desc
  limit greatest(p_limit, 0)
$$;

-- Stores vectors only for messages that still have the text they were made from.
-- p_rows: [{ "message_id": "...", "md5": "...", "embedding": [..1024 floats..] }]
create function public.put_message_embeddings(p_model text, p_rows jsonb)
returns int
  language sql set search_path = ''
as $$
  with given as (
    select (r ->> 'message_id')::uuid as message_id, r ->> 'md5' as md5, (r -> 'embedding')::text::public.vector(1024) as embedding
    from jsonb_array_elements(p_rows) r
  ), saved as (
    insert into public.message_embedding (message_id, org_id, conversation_id, source_md5, embedding, model)
    select m.id, m.org_id, m.conversation_id, g.md5, g.embedding, p_model
    from given g join public.message m on m.id = g.message_id
    where public.message_source_md5(m.author_name, m.body) = g.md5
    on conflict (message_id) do update set source_md5 = excluded.source_md5, embedding = excluded.embedding, model = excluded.model, created_at = now()
    returning 1
  )
  select count(*)::int from saved
$$;

revoke all on function public.message_source_md5(text, text) from public;
revoke all on function public.stale_messages(uuid, int) from public;
revoke all on function public.put_message_embeddings(text, jsonb) from public;
grant execute on function public.message_source_md5(text, text) to service_role, authenticated;
grant execute on function public.stale_messages(uuid, int) to service_role;
grant execute on function public.put_message_embeddings(text, jsonb) to service_role;

-- Hybrid search as the caller, as search_sections: row level security on message, conversation and the
-- index decides what is found. A message from a meeting says which meeting, so search can open it.
create function public.search_messages(p_org uuid, p_query text, p_embedding public.vector(1024), p_limit int default 8)
returns table (message_id uuid, conversation_id uuid, meeting_id uuid, source text, channel text, title text, external_url text, author_name text, sent_at timestamptz, body text, semantic_rank int, lexical_rank int, score double precision)
  language sql stable set search_path = ''
as $$
  with q as (
    select nullif(replace(replace(websearch_to_tsquery('english', coalesce(p_query, ''))::text, '!', ''), ' & ', ' | '), '')::tsquery as tsq
  ),
  vec as (
    select e.message_id, e.embedding operator(public.<=>) p_embedding as dist
    from public.message_embedding e
    where p_embedding is not null and e.org_id = p_org
    order by e.embedding operator(public.<=>) p_embedding
    limit 100
  ),
  vec_ranked as (
    select message_id, row_number() over (order by dist) as rnk from vec
  ),
  lex as (
    select m.id as message_id, ts_rank_cd(m.fts, q.tsq) as r
    from public.message m cross join q
    where q.tsq is not null and m.org_id = p_org and m.fts @@ q.tsq
    order by r desc
    limit 100
  ),
  lex_ranked as (
    select message_id, row_number() over (order by r desc) as rnk from lex
  ),
  fused as (
    select coalesce(v.message_id, l.message_id) as message_id, v.rnk as vr, l.rnk as lr,
           coalesce(1.0 / (60 + v.rnk), 0) + coalesce(1.0 / (60 + l.rnk), 0) as score
    from vec_ranked v
    full outer join lex_ranked l on l.message_id = v.message_id
  )
  select m.id, c.id, (select mt.id from public.meeting mt where mt.conversation_id = c.id limit 1), c.source, c.channel, c.title, c.external_url, m.author_name, m.sent_at, m.body,
         f.vr::int, f.lr::int, f.score::double precision
  from fused f
  join public.message m on m.id = f.message_id
  join public.conversation c on c.id = m.conversation_id
  where c.content_deleted_at is null
  order by f.score desc, m.sent_at desc
  limit least(greatest(coalesce(p_limit, 8), 1), 30)
$$;
revoke all on function public.search_messages(uuid, text, public.vector(1024), int) from public;
grant execute on function public.search_messages(uuid, text, public.vector(1024), int) to authenticated, service_role;
