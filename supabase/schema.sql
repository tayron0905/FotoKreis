-- FotoKreis: production database foundation for Supabase
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  display_name text not null default 'Neues Mitglied',
  avatar_url text,
  bio text check (char_length(bio) <= 180),
  created_at timestamptz not null default now()
);
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  image_url text not null,
  media_path text not null,
  caption text not null default '',
  visibility text not null default 'public' check (visibility in ('public','friends','private')),
  created_at timestamptz not null default now()
);
create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create table if not exists public.likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table if not exists public.saves (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists posts_created_at_idx on public.posts(created_at desc);
create index if not exists posts_user_id_idx on public.posts(user_id);
create index if not exists follows_following_idx on public.follows(following_id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  base_name text;
begin
  base_name := coalesce(nullif(new.raw_user_meta_data ->> 'display_name',''), split_part(new.email,'@',1), 'mitglied');
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    lower(regexp_replace(base_name, '[^a-zA-Z0-9_]', '', 'g')) || '_' || substr(new.id::text,1,6),
    base_name
  );
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.follows enable row level security;
alter table public.likes enable row level security;
alter table public.saves enable row level security;

create policy "Profiles are visible to signed-in members" on public.profiles for select to authenticated using (true);
create policy "Members can update their profile" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "Posts visible by privacy" on public.posts for select to authenticated using (
  visibility = 'public'
  or user_id = auth.uid()
  or (visibility = 'friends' and exists (
    select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = user_id
  ))
);
create policy "Members create own posts" on public.posts for insert to authenticated with check (auth.uid() = user_id);
create policy "Members update own posts" on public.posts for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Members delete own posts" on public.posts for delete to authenticated using (auth.uid() = user_id);
create policy "Follow relations visible to members" on public.follows for select to authenticated using (true);
create policy "Members follow themselves" on public.follows for insert to authenticated with check (auth.uid() = follower_id);
create policy "Members unfollow themselves" on public.follows for delete to authenticated using (auth.uid() = follower_id);
create policy "Likes visible to members" on public.likes for select to authenticated using (true);
create policy "Members like as themselves" on public.likes for insert to authenticated with check (auth.uid() = user_id);
create policy "Members remove own likes" on public.likes for delete to authenticated using (auth.uid() = user_id);
create policy "Members see own saves" on public.saves for select to authenticated using (auth.uid() = user_id);
create policy "Members save as themselves" on public.saves for insert to authenticated with check (auth.uid() = user_id);
create policy "Members remove own saves" on public.saves for delete to authenticated using (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-media','post-media',false,104857600,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy "Members read media for visible posts" on storage.objects for select to authenticated using (
  bucket_id = 'post-media' and exists (
    select 1 from public.posts p where p.media_path = name
  )
);
create policy "Members upload to own folder" on storage.objects for insert to authenticated with check (bucket_id = 'post-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Members update own media" on storage.objects for update to authenticated using (bucket_id = 'post-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Members delete own media" on storage.objects for delete to authenticated using (bucket_id = 'post-media' and (storage.foldername(name))[1] = auth.uid()::text);