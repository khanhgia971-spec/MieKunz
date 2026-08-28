-- MieKunz D1 (SQLite) schema. Binding: DB1.
-- Postgres types from the local PGlite migrations are mapped to SQLite.

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar_data TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  email_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  banned_until TEXT,
  banned_reason TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS profiles_username_idx ON profiles (username);
CREATE INDEX IF NOT EXISTS profiles_role_idx ON profiles (role);

CREATE TABLE IF NOT EXISTS banned_emails (
  email_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS repositories (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private',
  stars_count INTEGER NOT NULL DEFAULT 0,
  downloads_count INTEGER NOT NULL DEFAULT 0,
  rating_sum INTEGER NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (owner_id, slug)
);
CREATE INDEX IF NOT EXISTS repositories_visibility_idx ON repositories (visibility, updated_at);
CREATE INDEX IF NOT EXISTS repositories_owner_idx ON repositories (owner_id);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  repository_id TEXT,
  parent_id TEXT,
  name TEXT NOT NULL,
  original_name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'file',
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT,
  visibility TEXT NOT NULL DEFAULT 'private',
  download_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'complete',
  content_text TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS files_owner_idx ON files (owner_id, updated_at);
CREATE INDEX IF NOT EXISTS files_repo_idx ON files (repository_id, parent_id);
CREATE INDEX IF NOT EXISTS files_visibility_idx ON files (visibility, updated_at);

CREATE TABLE IF NOT EXISTS file_chunks (
  file_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  chunk_size INTEGER NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (file_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS stars (
  user_id TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, resource_type, resource_id)
);

CREATE TABLE IF NOT EXISTS ratings (
  user_id TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  stars INTEGER NOT NULL,
  review TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, resource_type, resource_id)
);

CREATE TABLE IF NOT EXISTS share_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  permission TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS app_projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  package_id TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0.0',
  build_number INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '',
  icon_data TEXT,
  project_type TEXT NOT NULL DEFAULT 'web',
  visibility TEXT NOT NULL DEFAULT 'private',
  status TEXT NOT NULL DEFAULT 'draft',
  repository_id TEXT,
  category TEXT NOT NULL DEFAULT 'tools',
  license TEXT NOT NULL DEFAULT 'Proprietary',
  screenshots TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (owner_id, slug)
);

CREATE TABLE IF NOT EXISTS app_builds (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  version TEXT NOT NULL,
  build_number INTEGER NOT NULL,
  profile TEXT NOT NULL DEFAULT 'release',
  status TEXT NOT NULL DEFAULT 'queued',
  platforms TEXT NOT NULL DEFAULT '[]',
  logs TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  started_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_releases (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private',
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_artifacts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  build_id TEXT,
  release_id TEXT,
  owner_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  architecture TEXT NOT NULL DEFAULT 'any',
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  signed_status TEXT NOT NULL DEFAULT 'unsigned',
  status TEXT NOT NULL DEFAULT 'ready',
  wrap_format TEXT NOT NULL DEFAULT 'original',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_artifact_chunks (
  artifact_id TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  chunk_size INTEGER NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (artifact_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS app_downloads (
  id TEXT PRIMARY KEY,
  artifact_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_reports (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  reporter_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT,
  resource_id TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
