-- MieKunz core schema. Idempotent. user_id columns are TEXT.

create table if not exists profiles (
  user_id text primary key,
  username text not null unique,
  display_name text not null,
  bio text not null default '',
  avatar_data text,
  role text not null default 'user',
  email_hash text,
  created_at timestamptz not null default now(),
  banned_until timestamptz,
  banned_reason text,
  deleted_at timestamptz
);
create index if not exists profiles_username_idx on profiles (username);
create index if not exists profiles_role_idx on profiles (role);

create table if not exists banned_emails (
  email_hash text primary key,
  reason text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists repositories (
  id text primary key,
  owner_id text not null,
  name text not null,
  slug text not null,
  description text not null default '',
  visibility text not null default 'private',
  stars_count integer not null default 0,
  downloads_count integer not null default 0,
  rating_sum integer not null default 0,
  rating_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug)
);
create index if not exists repositories_visibility_idx on repositories (visibility, updated_at desc);
create index if not exists repositories_owner_idx on repositories (owner_id);

create table if not exists files (
  id text primary key,
  owner_id text not null,
  repository_id text,
  parent_id text,
  name text not null,
  original_name text not null,
  kind text not null default 'file',
  mime_type text not null default 'application/octet-stream',
  size_bytes integer not null default 0,
  sha256 text,
  visibility text not null default 'private',
  download_count integer not null default 0,
  status text not null default 'complete',
  content_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists files_owner_idx on files (owner_id, updated_at desc);
create index if not exists files_repo_idx on files (repository_id, parent_id);
create index if not exists files_visibility_idx on files (visibility, updated_at desc);
create index if not exists files_parent_idx on files (parent_id);

create table if not exists file_chunks (
  file_id text not null,
  chunk_index integer not null,
  chunk_size integer not null,
  data text not null,
  created_at timestamptz not null default now(),
  primary key (file_id, chunk_index)
);

create table if not exists stars (
  user_id text not null,
  resource_type text not null,
  resource_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, resource_type, resource_id)
);
create index if not exists stars_resource_idx on stars (resource_type, resource_id);

create table if not exists ratings (
  user_id text not null,
  resource_type text not null,
  resource_id text not null,
  stars integer not null,
  review text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, resource_type, resource_id)
);
create index if not exists ratings_resource_idx on ratings (resource_type, resource_id);

create table if not exists share_tokens (
  id text primary key,
  token_hash text not null unique,
  token_prefix text not null,
  resource_type text not null,
  resource_id text not null,
  owner_id text not null,
  permission text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  max_uses integer,
  used_count integer not null default 0
);
create index if not exists share_tokens_owner_idx on share_tokens (owner_id, created_at desc);
create index if not exists share_tokens_expires_idx on share_tokens (expires_at);

create table if not exists issues (
  id text primary key,
  repository_id text not null,
  author_id text not null,
  number integer not null,
  title text not null,
  body text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now()
);
create index if not exists issues_repo_idx on issues (repository_id, number);

create table if not exists app_projects (
  id text primary key,
  owner_id text not null,
  name text not null,
  slug text not null,
  package_id text not null,
  version text not null default '1.0.0',
  build_number integer not null default 1,
  description text not null default '',
  icon_data text,
  project_type text not null default 'web',
  visibility text not null default 'private',
  status text not null default 'draft',
  repository_id text,
  category text not null default 'tools',
  license text not null default 'Proprietary',
  screenshots text not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug)
);
create index if not exists app_projects_visibility_idx on app_projects (visibility, updated_at desc);
create index if not exists app_projects_owner_idx on app_projects (owner_id);
create index if not exists app_projects_slug_idx on app_projects (slug);

create table if not exists app_builds (
  id text primary key,
  public_id text not null unique,
  project_id text not null,
  owner_id text not null,
  version text not null,
  build_number integer not null,
  profile text not null default 'release',
  status text not null default 'queued',
  platforms text not null default '[]',
  logs text not null default '',
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists app_builds_project_idx on app_builds (project_id, created_at desc);
create index if not exists app_builds_status_idx on app_builds (status);

create table if not exists app_releases (
  id text primary key,
  project_id text not null,
  owner_id text not null,
  version text not null,
  title text not null,
  notes text not null default '',
  visibility text not null default 'private',
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists app_releases_project_idx on app_releases (project_id, created_at desc);

create table if not exists app_artifacts (
  id text primary key,
  project_id text not null,
  build_id text,
  release_id text,
  owner_id text not null,
  platform text not null,
  architecture text not null default 'any',
  filename text not null,
  mime_type text not null,
  size_bytes integer not null,
  sha256 text not null,
  signed_status text not null default 'unsigned',
  status text not null default 'ready',
  wrap_format text not null default 'original',
  created_at timestamptz not null default now()
);
create index if not exists app_artifacts_project_idx on app_artifacts (project_id);
create index if not exists app_artifacts_release_idx on app_artifacts (release_id);

create table if not exists app_artifact_chunks (
  artifact_id text not null,
  chunk_index integer not null,
  chunk_size integer not null,
  data text not null,
  created_at timestamptz not null default now(),
  primary key (artifact_id, chunk_index)
);

create table if not exists app_downloads (
  id text primary key,
  artifact_id text not null,
  project_id text not null,
  user_id text,
  created_at timestamptz not null default now()
);
create index if not exists app_downloads_project_idx on app_downloads (project_id, created_at desc);

create table if not exists app_reports (
  id text primary key,
  project_id text not null,
  reporter_id text not null,
  reason text not null,
  details text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create table if not exists activity_logs (
  id text primary key,
  actor_id text,
  action text not null,
  resource_type text,
  resource_id text,
  meta text not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists activity_logs_created_idx on activity_logs (created_at desc);
