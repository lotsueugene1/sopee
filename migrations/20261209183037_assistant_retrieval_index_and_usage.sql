-- The assistant's retrieval index, and a record of what it costs.
--
-- Each SOP section is split into passages (document_chunk), each with an embedding. Searches are
-- hybrid: the passages' embeddings for meaning, the sections' own full-text index (always current)
-- for exact words, fused by reciprocal rank. A section is re-indexed when the text its passages
-- were made from changes: document_section.indexed_md5 records what was indexed, so a section whose
-- title, heading or body has changed since is stale and its old passages are never trusted.
--
-- Only server code writes the index (service_role). Members read it through row level security
-- that follows the section: whoever can't see a section can't see its passages either.

alter table public.document_section add column indexed_md5 text;

create table public.document_chunk (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organization(id) on delete cascade,
  document_id uuid not null references public.document(id) on delete cascade,
  section_id  uuid not null references public.document_section(id) on delete cascade,
  ordinal     int not null check (ordinal >= 0),
  -- The text that was embedded: document and section names, then the passage
  content     text not null,
  source_md5  text not null,
  embedding   public.vector(1024) not null,
  model       text not null,
  created_at  timestamptz not null default now(),
  unique (section_id, ordinal)
);
-- Searches scan one workspace's passages exactly (no approximate index): every result is the true
-- nearest match, and a workspace's passages number in the thousands. If one grows past ~100k,
-- add an HNSW index and set hnsw.iterative_scan so the workspace filter can't starve results.
create index document_chunk_org_idx on public.document_chunk (org_id);

alter table public.document_chunk enable row level security;
create policy document_chunk_select on public.document_chunk for select to authenticated
  using (exists (select 1 from public.document_section s where s.id = section_id));
grant select on public.document_chunk to authenticated;
grant select, insert, update, delete on public.document_chunk to service_role;

-- What a section's passages are made from. One definition, used to find stale sections and to
-- check a section hasn't changed while its new passages were being embedded.
create function private.section_source_md5(title text, number text, heading text, body text) returns text
  language sql immutable set search_path = ''
as $$ select md5(coalesce(title, '') || E'\n' || coalesce(number, '') || E'\n' || coalesce(heading, '') || E'\n' || coalesce(body, '')) $$;

-- Sections in a workspace whose index is missing or out of date, most recently changed documents first.
create function private.stale_sections(p_org uuid, p_limit int)
returns table (section_id uuid, document_id uuid, document_number text, document_title text, number text, heading text, body text, source_md5 text)
  language sql stable set search_path = ''
as $$
  select s.id, d.id, d.number, d.title, s.number, s.heading, s.body, h.md5
  from public.document_section s
  join public.document d on d.id = s.document_id
  cross join lateral (select private.section_source_md5(d.title, s.number, s.heading, s.body) as md5) h
  where d.org_id = p_org and d.status <> 'archived' and s.indexed_md5 is distinct from h.md5
  order by d.updated_at desc, s.ordinal
  limit greatest(p_limit, 0)
$$;

-- Replaces a section's passages in one transaction, but only if the section still has the text
-- they were made from (p_md5). Returns false when it changed meanwhile or was deleted; the next
-- search re-indexes it. p_chunks: [{ "ordinal": 0, "content": "...", "embedding": [..1024 floats..] }]
create function private.replace_section_chunks(p_section uuid, p_md5 text, p_model text, p_chunks jsonb)
returns boolean
  language plpgsql set search_path = ''
as $$
declare
  sec record;
begin
  select s.id, s.document_id, d.org_id, private.section_source_md5(d.title, s.number, s.heading, s.body) as md5
    into sec
    from public.document_section s join public.document d on d.id = s.document_id
    where s.id = p_section
    for update of s;
  if not found or sec.md5 is distinct from p_md5 then
    return false;
  end if;
  delete from public.document_chunk where section_id = p_section;
  insert into public.document_chunk (org_id, document_id, section_id, ordinal, content, source_md5, embedding, model)
    select sec.org_id, sec.document_id, p_section, (c ->> 'ordinal')::int, c ->> 'content', p_md5,
           (c -> 'embedding')::text::public.vector(1024), p_model
    from jsonb_array_elements(p_chunks) c;
  update public.document_section set indexed_md5 = p_md5 where id = p_section;
  return true;
end
$$;

revoke all on function private.section_source_md5(text, text, text, text) from public;
revoke all on function private.stale_sections(uuid, int) from public;
revoke all on function private.replace_section_chunks(uuid, text, text, jsonb) from public;
grant execute on function private.section_source_md5(text, text, text, text) to service_role;
grant execute on function private.stale_sections(uuid, int) to service_role;
grant execute on function private.replace_section_chunks(uuid, text, text, jsonb) to service_role;

-- Hybrid search as the caller: row level security applies to every table read here, so a viewer
-- never gets a draft's sections. Lexical matching uses any of the query's words (ranked by how
-- many and how close); semantic matching uses the query's embedding (null: words only). Each
-- side's ranks are fused with reciprocal rank fusion (k = 60). `passage` is the closest passage
-- for semantic hits, so a long section can be quoted where it matters.
create function public.search_sections(p_org uuid, p_query text, p_embedding public.vector(1024), p_limit int default 8)
returns table (
  section_id uuid, document_id uuid, document_number text, document_title text, document_status text,
  number text, heading text, body text, passage text, semantic_rank int, lexical_rank int, score double precision
)
  language sql stable set search_path = ''
as $$
  with q as (
    -- "a b -c" becomes a | b (any word; a negation would otherwise match almost everything)
    select nullif(replace(replace(websearch_to_tsquery('english', coalesce(p_query, ''))::text, '!', ''), ' & ', ' | '), '')::tsquery as tsq
  ),
  vec_chunks as (
    select c.section_id, c.content, c.embedding operator(public.<=>) p_embedding as dist
    from public.document_chunk c
    where p_embedding is not null and c.org_id = p_org
    order by c.embedding operator(public.<=>) p_embedding
    limit 100
  ),
  vec as (
    select distinct on (section_id) section_id, content, dist from vec_chunks order by section_id, dist
  ),
  vec_ranked as (
    select section_id, content, row_number() over (order by dist) as rnk from vec
  ),
  lex as (
    select s.id as section_id, ts_rank_cd(s.fts, q.tsq) as r
    from public.document_section s
    join public.document d on d.id = s.document_id
    cross join q
    where q.tsq is not null and d.org_id = p_org and s.fts @@ q.tsq
    order by r desc
    limit 100
  ),
  lex_ranked as (
    select section_id, row_number() over (order by r desc) as rnk from lex
  ),
  fused as (
    select coalesce(v.section_id, l.section_id) as section_id, v.content as passage, v.rnk as vr, l.rnk as lr,
           coalesce(1.0 / (60 + v.rnk), 0) + coalesce(1.0 / (60 + l.rnk), 0) as score
    from vec_ranked v
    full outer join lex_ranked l on l.section_id = v.section_id
  )
  select s.id, d.id, d.number, d.title, d.status, s.number, s.heading, s.body,
         f.passage, f.vr::int, f.lr::int, f.score::double precision
  from fused f
  join public.document_section s on s.id = f.section_id
  join public.document d on d.id = s.document_id
  where d.status <> 'archived'
  order by f.score desc, s.id
  limit least(greatest(coalesce(p_limit, 8), 1), 30)
$$;
grant execute on function public.search_sections(uuid, text, public.vector, int) to authenticated, service_role;

-- One row per model call the assistant makes: tokens for cost tracking, and the basis of the
-- per-person rate limit. No question or answer text is kept.
create table public.assistant_usage (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references public.organization(id) on delete cascade,
  user_id            text not null references auth."user"(id) on delete cascade,
  at                 timestamptz not null default now(),
  model              text not null,
  input_tokens       int not null default 0,
  output_tokens      int not null default 0,
  cache_read_tokens  int not null default 0,
  cache_write_tokens int not null default 0,
  stop_reason        text
);
create index assistant_usage_user_at_idx on public.assistant_usage (user_id, at desc);
create index assistant_usage_org_at_idx on public.assistant_usage (org_id, at desc);

alter table public.assistant_usage enable row level security;
-- People see their own usage; owners and admins see their workspace's
create policy assistant_usage_select on public.assistant_usage for select to authenticated
  using (user_id = (select auth.uid()) or org_id in (select private.my_org_ids_with(array['owner', 'admin'])));
grant select on public.assistant_usage to authenticated;
grant select, insert, delete on public.assistant_usage to service_role;
grant usage, select on sequence public.assistant_usage_id_seq to service_role;
