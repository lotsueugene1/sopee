-- A transcript someone uploads or pastes (provider 'upload') comes from no meeting link.
-- Every meeting the notetaker joins still has its https link.
alter table public.meeting alter column url drop not null;
alter table public.meeting drop constraint meeting_url_check;
alter table public.meeting add constraint meeting_url_check check (
  case when provider = 'upload' then url is null
       else url ~* '^https://' and char_length(url) <= 2048 end
);
