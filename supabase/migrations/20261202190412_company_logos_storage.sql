insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'company-logos',
  'company-logos',
  true,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can read company logos" on storage.objects;
create policy "Public can read company logos"
on storage.objects
for select
to public
using (bucket_id = 'company-logos');

drop policy if exists "Company managers can upload company logos" on storage.objects;
create policy "Company managers can upload company logos"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'company-logos'
  and (storage.foldername(name))[1] = (
    select p.company_id::text
    from public.profiles p
    where p.user_id = (select auth.uid())
      and coalesce(p.is_active, true)
    limit 1
  )
  and (
    public.can_manage_users()
    or public.has_permission((select auth.uid()), 'settings.manage')
  )
);

drop policy if exists "Company managers can update company logos" on storage.objects;
create policy "Company managers can update company logos"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'company-logos'
  and (storage.foldername(name))[1] = (
    select p.company_id::text
    from public.profiles p
    where p.user_id = (select auth.uid())
      and coalesce(p.is_active, true)
    limit 1
  )
  and (
    public.can_manage_users()
    or public.has_permission((select auth.uid()), 'settings.manage')
  )
)
with check (
  bucket_id = 'company-logos'
  and (storage.foldername(name))[1] = (
    select p.company_id::text
    from public.profiles p
    where p.user_id = (select auth.uid())
      and coalesce(p.is_active, true)
    limit 1
  )
  and (
    public.can_manage_users()
    or public.has_permission((select auth.uid()), 'settings.manage')
  )
);

drop policy if exists "Company managers can delete company logos" on storage.objects;
create policy "Company managers can delete company logos"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'company-logos'
  and (storage.foldername(name))[1] = (
    select p.company_id::text
    from public.profiles p
    where p.user_id = (select auth.uid())
      and coalesce(p.is_active, true)
    limit 1
  )
  and (
    public.can_manage_users()
    or public.has_permission((select auth.uid()), 'settings.manage')
  )
);
