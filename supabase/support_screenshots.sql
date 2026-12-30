-- Apply after support_cases.sql.
begin;

alter table public.support_messages add column if not exists screenshot_path text;
create unique index if not exists support_messages_screenshot_path_idx
  on public.support_messages (screenshot_path) where screenshot_path is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('support-screenshots', 'support-screenshots', false, 5242880,
        array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Upload own support screenshot" on storage.objects;
create policy "Upload own support screenshot" on storage.objects
for insert to authenticated with check (
  bucket_id = 'support-screenshots'
  and name ~ ('^' || auth.uid()::text || '/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}[.](png|jpg|webp)$')
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('customer', 'handyman'))
);

drop policy if exists "Read permitted support screenshots" on storage.objects;
create policy "Read permitted support screenshots" on storage.objects
for select to authenticated using (
  bucket_id = 'support-screenshots' and (
    split_part(name, '/', 1) = auth.uid()::text
    or exists (select 1 from public.support_messages m where m.screenshot_path = storage.objects.name)
  )
);

drop policy if exists "Remove own unattached support screenshot" on storage.objects;
create policy "Remove own unattached support screenshot" on storage.objects
for delete to authenticated using (
  bucket_id = 'support-screenshots' and split_part(name, '/', 1) = auth.uid()::text
  and not exists (select 1 from public.support_messages m where m.screenshot_path = storage.objects.name)
);

create or replace function public.lock_support_screenshot(p_path text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or split_part(p_path, '/', 1) is distinct from auth.uid()::text then
    raise exception 'This screenshot is unavailable for your account.' using errcode = '42501';
  end if;

  perform 1 from storage.objects o where o.bucket_id = 'support-screenshots' and o.name = p_path for update;
  if not found then
    raise exception 'Upload your screenshot before sending the message.';
  end if;
end;
$$;

create or replace function public.create_support_case(
  p_category text, p_subject text, p_body text, p_job_id uuid, p_payout_id uuid, p_screenshot_path text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_case_id uuid;
begin
  perform public.lock_support_screenshot(p_screenshot_path);

  select m.case_id into v_case_id
  from public.support_messages m
  join public.support_cases c on c.id = m.case_id
  where m.screenshot_path = p_screenshot_path and c.requester_id = auth.uid();
  if found then return v_case_id; end if;

  v_case_id := public.create_support_case(p_category, p_subject, p_body, p_job_id, p_payout_id);
  update public.support_messages set screenshot_path = p_screenshot_path where case_id = v_case_id;
  return v_case_id;
end;
$$;

create or replace function public.reply_to_support_case(
  p_case_id uuid, p_body text, p_resolve boolean, p_screenshot_path text
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_resolve is true or not exists (
    select 1 from public.support_cases
    where id = p_case_id and requester_id = auth.uid() and category <> 'safety'
  ) then
    raise exception 'This case is unavailable for your account.' using errcode = '42501';
  end if;

  if coalesce(char_length(btrim(p_body)), 0) not between 1 and 3000 then
    raise exception 'Enter a message of up to 3,000 characters.';
  end if;

  perform public.lock_support_screenshot(p_screenshot_path);
  if exists (select 1 from public.support_messages where case_id = p_case_id and screenshot_path = p_screenshot_path) then
    return;
  end if;

  update public.support_cases set status = 'open', updated_at = now()
  where id = p_case_id and requester_id = auth.uid() and category <> 'safety';
  if not found then
    raise exception 'This case is unavailable for your account.' using errcode = '42501';
  end if;

  insert into public.support_messages (case_id, from_support, body, screenshot_path)
  values (p_case_id, false, btrim(p_body), p_screenshot_path);
end;
$$;

revoke all on function public.lock_support_screenshot(text) from public, anon, authenticated;
revoke all on function public.create_support_case(text, text, text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.reply_to_support_case(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.create_support_case(text, text, text, uuid, uuid, text) to authenticated;
grant execute on function public.reply_to_support_case(uuid, text, boolean, text) to authenticated;

notify pgrst, 'reload schema';

commit;
