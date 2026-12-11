begin;

drop policy if exists "Replace own handyman profile photo" on storage.objects;
drop policy if exists "Remove own handyman profile photo" on storage.objects;

-- Keep the first upload available and protect saved photos even if another
-- permissive storage policy grants editing access to authenticated users.
drop policy if exists "Lock saved handyman profile photos against updates" on storage.objects;
create policy "Lock saved handyman profile photos against updates" on storage.objects
as restrictive for update to anon, authenticated
using (bucket_id <> 'handyman-profile-photos')
with check (bucket_id <> 'handyman-profile-photos');

drop policy if exists "Lock saved handyman profile photos against deletion" on storage.objects;
create policy "Lock saved handyman profile photos against deletion" on storage.objects
as restrictive for delete to anon, authenticated
using (bucket_id <> 'handyman-profile-photos');

commit;
