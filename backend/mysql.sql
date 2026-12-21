-- DocVault schema.
--
-- One MySQL database shared by the user, document, admin and content services.
-- It contains only the tables those services read or write: identity and access,
-- documents and sharing, billing, platform administration, the Contact Us inbox
-- and the CMS content behind the public site.
--
-- The MySQL image runs this file once, when the data volume is empty.

SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS docvault
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE docvault;


-- ---------------------------------------------------------------------------
-- Identity and access
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(26) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(40) NULL,
  display_name VARCHAR(150) NULL,
  company VARCHAR(150) NULL,
  job_title VARCHAR(150) NULL,
  avatar_url VARCHAR(500) NULL,
  password_hash VARCHAR(255) NULL,
  password_changed_at DATETIME NULL,
  status ENUM('active','pending','suspended','deleted') NOT NULL DEFAULT 'active',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified_at DATETIME NULL,
  two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at DATETIME NULL,
  last_login_ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  INDEX idx_users_status (status),
  INDEX idx_users_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_storage (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  storage_used_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  storage_limit_bytes BIGINT UNSIGNED NOT NULL DEFAULT 32212254720,
  document_count INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_storage_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_onboarding (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  use_case ENUM('personal','student','professional','team') NULL,
  selected_category VARCHAR(100) NULL,
  custom_category VARCHAR(100) NULL,
  current_step TINYINT UNSIGNED NOT NULL DEFAULT 1,
  is_completed BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_onboarding_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_vaults (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(26) NOT NULL UNIQUE,
  owner_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  use_case VARCHAR(30) NOT NULL DEFAULT 'personal',
  region VARCHAR(40) NOT NULL DEFAULT 'ap-south-1',
  encryption_mode VARCHAR(40) NOT NULL DEFAULT 'AES-256-GCM',
  reminder_days JSON NULL,
  categories JSON NULL,
  settings JSON NULL,
  status ENUM('active','archived','deleted') NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_user_vaults_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_user_vaults_owner (owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  session_token_hash CHAR(64) NOT NULL UNIQUE,
  device_name VARCHAR(150) NULL,
  browser VARCHAR(100) NULL,
  platform VARCHAR(100) NULL,
  ip_address VARCHAR(45) NULL,
  location VARCHAR(150) NULL,
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  last_seen_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_sessions_user (user_id),
  INDEX idx_sessions_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE password_reset_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_password_reset_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE contact_messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL,
  topic VARCHAR(40) NOT NULL DEFAULT 'general',
  message TEXT NOT NULL,
  status ENUM('new','read') NOT NULL DEFAULT 'new',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at DATETIME NULL,
  CONSTRAINT fk_contact_messages_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_contact_messages_created (created_at),
  INDEX idx_contact_messages_email_time (email, created_at),
  INDEX idx_contact_messages_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE rate_limits (
  scope VARCHAR(40) NOT NULL,
  subject_hash CHAR(64) NOT NULL,
  window_start DATETIME NOT NULL,
  hits INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, subject_hash, window_start),
  INDEX idx_rate_limits_window (window_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  kind VARCHAR(40) NOT NULL DEFAULT 'system',
  title VARCHAR(190) NOT NULL,
  body TEXT NULL,
  link_url VARCHAR(500) NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_notifications_user (user_id, created_at),
  INDEX idx_notifications_unread (user_id, is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notification_preferences (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  channels JSON NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_preferences_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_security_settings (
  user_id BIGINT UNSIGNED PRIMARY KEY,
  require_2fa_for_shares BOOLEAN NOT NULL DEFAULT FALSE,
  block_new_device_downloads BOOLEAN NOT NULL DEFAULT TRUE,
  auto_signout_minutes INT UNSIGNED NOT NULL DEFAULT 30,
  trash_retention_days INT UNSIGNED NOT NULL DEFAULT 30,
  version_retention_months INT UNSIGNED NOT NULL DEFAULT 12,
  last_audit_export_at DATETIME NULL,
  last_audit_export_count INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_security_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE auth_otps (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  purpose VARCHAR(40) NOT NULL DEFAULT 'signup',
  code_hash CHAR(64) NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auth_otp_email_purpose (email, purpose),
  INDEX idx_auth_otp_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE pending_registrations (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(40) NULL,
  password_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_pending_reg_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE auth_captchas (
  id VARCHAR(40) NOT NULL PRIMARY KEY,
  answer_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auth_captcha_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE auth_login_attempts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  ip_address VARCHAR(45) NULL,
  succeeded BOOLEAN NOT NULL DEFAULT FALSE,
  attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_login_attempt_email_time (email, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(100) NOT NULL,
  outcome ENUM('success','allowed','denied','flagged','logged','failed') NOT NULL DEFAULT 'success',
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  target_type VARCHAR(50) NULL,
  target_id VARCHAR(100) NULL,
  target_label VARCHAR(255) NULL,
  ip VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  metadata TEXT NULL,
  INDEX idx_audit_user_time (user_id, occurred_at),
  INDEX idx_audit_action_time (action, occurred_at),
  INDEX idx_audit_outcome_time (outcome, occurred_at),
  INDEX idx_audit_time_id (occurred_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------------

-- user_id NULL marks a built-in category shared by every account; a value
-- marks a category created by that user.
CREATE TABLE document_categories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  parent_id BIGINT UNSIGNED NULL,
  name VARCHAR(100) NOT NULL,
  slug VARCHAR(100) NOT NULL,
  icon VARCHAR(50) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_categories_user_slug (user_id, slug),
  INDEX idx_categories_user (user_id),
  CONSTRAINT fk_categories_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id) REFERENCES document_categories(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(26) NOT NULL UNIQUE,
  owner_id BIGINT UNSIGNED NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  name VARCHAR(255) NOT NULL,
  original_filename VARCHAR(255) NULL,
  file_type VARCHAR(20) NULL,
  mime_type VARCHAR(150) NULL,
  file_size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  storage_key VARCHAR(500) NULL,
  checksum_sha256 CHAR(64) NULL,
  issue_date DATE NULL,
  expiry_date DATE NULL,
  status ENUM('valid','expiring','expired') NOT NULL DEFAULT 'valid',
  ocr_status ENUM('pending','processing','completed','failed','not_requested') NOT NULL DEFAULT 'not_requested',
  description TEXT NULL,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_documents_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_documents_category FOREIGN KEY (category_id) REFERENCES document_categories(id) ON DELETE SET NULL,
  INDEX idx_documents_owner (owner_id, is_deleted, created_at),
  INDEX idx_documents_category (category_id),
  INDEX idx_documents_expiry (expiry_date),
  INDEX idx_documents_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE document_files (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  document_id BIGINT UNSIGNED NOT NULL UNIQUE,
  backend VARCHAR(20) NOT NULL DEFAULT 's3',
  bucket VARCHAR(255) NULL,
  object_key VARCHAR(500) NOT NULL,
  algorithm VARCHAR(40) NOT NULL DEFAULT 'aes-256-gcm',
  iv VARBINARY(16) NOT NULL,
  content_length BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_document_files_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE document_reminders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  document_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  kind VARCHAR(20) NOT NULL,
  email VARCHAR(190) NULL,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_document_reminder (document_id, kind),
  CONSTRAINT fk_document_reminders_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_document_reminders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_document_reminders_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only history of document content. Each row maps to an immutable S3
-- object version of the same key; `is_current` marks the version served by
-- normal document downloads.
CREATE TABLE document_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  document_id BIGINT UNSIGNED NOT NULL,
  version_number INT NOT NULL,
  object_key VARCHAR(500) NOT NULL,
  storage_version_id VARCHAR(200) NULL,
  backend VARCHAR(20) NOT NULL DEFAULT 's3',
  algorithm VARCHAR(40) NOT NULL DEFAULT 'aes-256-gcm',
  iv VARBINARY(16) NOT NULL,
  content_length BIGINT UNSIGNED NOT NULL DEFAULT 0,
  checksum_sha256 CHAR(64) NULL,
  original_filename VARCHAR(255) NULL,
  file_type VARCHAR(20) NULL,
  mime_type VARCHAR(150) NULL,
  note VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NULL,
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_document_version (document_id, version_number),
  CONSTRAINT fk_document_versions_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  INDEX idx_document_versions_document (document_id, version_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE shared_links (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id VARCHAR(64) NOT NULL UNIQUE,
  document_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  access_type ENUM('view','download','edit','code') NOT NULL DEFAULT 'view',
  allow_download BOOLEAN NOT NULL DEFAULT FALSE,
  allow_print BOOLEAN NOT NULL DEFAULT FALSE,
  can_download BOOLEAN NOT NULL DEFAULT FALSE,
  can_print BOOLEAN NOT NULL DEFAULT FALSE,
  can_edit BOOLEAN NOT NULL DEFAULT FALSE,
  password_hash VARCHAR(255) NULL,
  max_views INT NULL,
  max_downloads INT NULL,
  view_count INT NOT NULL DEFAULT 0,
  download_count INT NOT NULL DEFAULT 0,
  print_count INT NOT NULL DEFAULT 0,
  edit_count INT NOT NULL DEFAULT 0,
  watermark_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  watermark_text VARCHAR(40) NULL,
  watermark_style VARCHAR(16) NOT NULL DEFAULT 'tile',
  watermark_opacity INT NOT NULL DEFAULT 25,
  watermark_size VARCHAR(10) NOT NULL DEFAULT 'medium',
  last_accessed_at DATETIME NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at DATETIME NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  CONSTRAINT fk_shares_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_shares_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_shares_document (document_id),
  INDEX idx_shares_owner (created_by, is_active),
  INDEX idx_shares_active_expiry (is_active, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Team workspaces. Documents are shared into a team explicitly through
-- team_documents; joining a team never exposes the owner's whole vault.
CREATE TABLE teams (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(26) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  owner_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_teams_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_teams_owner (owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE team_members (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  team_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NULL,
  email VARCHAR(190) NOT NULL,
  name VARCHAR(150) NULL,
  role ENUM('owner','admin','editor','viewer') NOT NULL DEFAULT 'viewer',
  status ENUM('active','pending') NOT NULL DEFAULT 'pending',
  invited_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  joined_at DATETIME NULL,
  UNIQUE KEY uq_team_member_email (team_id, email),
  CONSTRAINT fk_team_members_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  CONSTRAINT fk_team_members_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_team_members_team (team_id),
  INDEX idx_team_members_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE team_documents (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  team_id BIGINT UNSIGNED NOT NULL,
  document_id BIGINT UNSIGNED NOT NULL,
  permission ENUM('view','edit','manage') NOT NULL DEFAULT 'view',
  added_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_team_document (team_id, document_id),
  CONSTRAINT fk_team_documents_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  CONSTRAINT fk_team_documents_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  INDEX idx_team_documents_team (team_id),
  INDEX idx_team_documents_document (document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE team_document_shares (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  team_document_id BIGINT UNSIGNED NOT NULL,
  member_id BIGINT UNSIGNED NOT NULL,
  permission ENUM('view','edit','manage') NOT NULL DEFAULT 'view',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_team_document_share (team_document_id, member_id),
  CONSTRAINT fk_team_document_shares_document FOREIGN KEY (team_document_id) REFERENCES team_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_team_document_shares_member FOREIGN KEY (member_id) REFERENCES team_members(id) ON DELETE CASCADE,
  INDEX idx_team_document_shares_document (team_document_id),
  INDEX idx_team_document_shares_member (member_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE document_comments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  document_id BIGINT UNSIGNED NOT NULL,
  team_id BIGINT UNSIGNED NULL,
  author_id BIGINT UNSIGNED NOT NULL,
  body TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_document_comments_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_document_comments_team FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL,
  CONSTRAINT fk_document_comments_author FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_document_comments_document (document_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Billing
-- ---------------------------------------------------------------------------

CREATE TABLE plans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  plan_key VARCHAR(50) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  monthly_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  yearly_price DECIMAL(10,2) NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  storage_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  max_members INT UNSIGNED NULL,
  cta_label VARCHAR(100) NULL,
  cta_url VARCHAR(500) NOT NULL DEFAULT '/signup',
  badge VARCHAR(50) NULL,
  features JSON NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  provider VARCHAR(50) NOT NULL DEFAULT 'manual',
  provider_subscription_id VARCHAR(255) NULL,
  status ENUM('active','trialing','past_due','canceled','expired') NOT NULL DEFAULT 'active',
  billing_cycle ENUM('monthly','yearly') NOT NULL DEFAULT 'monthly',
  amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  starts_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  renews_at DATETIME NULL,
  ends_at DATETIME NULL,
  canceled_at DATETIME NULL,
  CONSTRAINT fk_subscriptions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_subscriptions_plan FOREIGN KEY (plan_id) REFERENCES plans(id),
  INDEX idx_subscriptions_user_status (user_id, status),
  INDEX idx_subscriptions_plan_status (plan_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE invoices (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  subscription_id BIGINT UNSIGNED NULL,
  invoice_number VARCHAR(50) NOT NULL UNIQUE,
  amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  tax_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  status ENUM('draft','open','paid','void','failed') NOT NULL DEFAULT 'open',
  billing_date DATE NOT NULL,
  due_date DATE NULL,
  paid_at DATETIME NULL,
  invoice_url VARCHAR(500) NULL,
  CONSTRAINT fk_invoices_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_invoices_subscription FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE SET NULL,
  INDEX idx_invoices_status_date (status, billing_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Platform administration
-- ---------------------------------------------------------------------------

-- Platform administrators live in their own table. Client accounts in `users`
-- and administrator accounts in `admin_users` never share a login, password
-- recovery or registration flow, even when both use the same email address.
CREATE TABLE admin_users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(26) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(40) NULL,
  avatar_url VARCHAR(500) NULL,
  password_hash VARCHAR(255) NULL,
  password_changed_at DATETIME NULL,
  status ENUM('active','pending','suspended','deleted') NOT NULL DEFAULT 'active',
  email_verified_at DATETIME NULL,
  two_factor_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at DATETIME NULL,
  last_login_ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  INDEX idx_admin_users_status (status),
  INDEX idx_admin_users_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_user_id BIGINT UNSIGNED NOT NULL,
  session_token_hash CHAR(64) NOT NULL UNIQUE,
  device_name VARCHAR(150) NULL,
  browser VARCHAR(100) NULL,
  platform VARCHAR(100) NULL,
  ip_address VARCHAR(45) NULL,
  location VARCHAR(150) NULL,
  last_seen_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_admin_sessions_user FOREIGN KEY (admin_user_id) REFERENCES admin_users(id) ON DELETE CASCADE,
  INDEX idx_admin_sessions_user (admin_user_id),
  INDEX idx_admin_sessions_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_password_reset_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_admin_reset_user FOREIGN KEY (admin_user_id) REFERENCES admin_users(id) ON DELETE CASCADE,
  INDEX idx_admin_reset_user (admin_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_roles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_role_assignments (
  admin_user_id BIGINT UNSIGNED NOT NULL,
  role_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (admin_user_id, role_id),
  CONSTRAINT fk_admin_assignment_user FOREIGN KEY (admin_user_id) REFERENCES admin_users(id) ON DELETE CASCADE,
  CONSTRAINT fk_admin_assignment_role FOREIGN KEY (role_id) REFERENCES admin_roles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_role_permissions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  role_id BIGINT UNSIGNED NOT NULL,
  permission_key VARCHAR(100) NOT NULL,
  is_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE KEY uk_role_permission (role_id, permission_key),
  CONSTRAINT fk_admin_permission_role FOREIGN KEY (role_id) REFERENCES admin_roles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_settings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  setting_key VARCHAR(100) NOT NULL UNIQUE,
  label VARCHAR(150) NOT NULL,
  description VARCHAR(255) NULL,
  value VARCHAR(500) NOT NULL DEFAULT '',
  category VARCHAR(30) NOT NULL DEFAULT 'policy',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- CMS content
-- ---------------------------------------------------------------------------

CREATE TABLE site_pages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(150) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  meta_title VARCHAR(255) NULL,
  meta_description VARCHAR(500) NULL,
  og_image_url VARCHAR(500) NULL,
  status ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  published_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE site_content_blocks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  page_slug VARCHAR(150) NOT NULL,
  section_key VARCHAR(100) NOT NULL,
  locale VARCHAR(20) NOT NULL DEFAULT 'en',
  content JSON NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_page_section_locale (page_slug, section_key, locale),
  CONSTRAINT fk_content_page FOREIGN KEY (page_slug) REFERENCES site_pages(slug) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE site_navigation (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  location VARCHAR(50) NOT NULL,
  parent_id BIGINT UNSIGNED NULL,
  label VARCHAR(100) NOT NULL,
  url VARCHAR(500) NOT NULL,
  open_in_new_tab BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT fk_navigation_parent FOREIGN KEY (parent_id) REFERENCES site_navigation(id) ON DELETE CASCADE,
  INDEX idx_navigation_location (location, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE landing_features (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  icon VARCHAR(50) NULL,
  eyebrow VARCHAR(100) NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE landing_faqs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  question VARCHAR(255) NOT NULL,
  answer TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Operational telemetry (admin dashboard, refreshed by operations jobs)
-- ---------------------------------------------------------------------------

CREATE TABLE service_health (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  service_key VARCHAR(100) NOT NULL UNIQUE,
  service_name VARCHAR(150) NOT NULL,
  status ENUM('operational','degraded','down','maintenance') NOT NULL DEFAULT 'operational',
  latency_ms INT UNSIGNED NULL,
  uptime_percent DECIMAL(5,3) NULL,
  last_checked_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Rolling probe history used to compute real uptime on the System Health page.
CREATE TABLE health_check_samples (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  service_key VARCHAR(100) NOT NULL,
  status VARCHAR(20) NOT NULL,
  latency_ms INT UNSIGNED NULL,
  checked_at DATETIME NOT NULL,
  INDEX idx_health_sample_key_time (service_key, checked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE storage_classes (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  class_key VARCHAR(100) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  used_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  capacity_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE storage_health_checks (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  check_key VARCHAR(100) NOT NULL UNIQUE,
  label VARCHAR(150) NOT NULL,
  status_value VARCHAR(100) NOT NULL,
  status_type ENUM('ok','warning','error') NOT NULL DEFAULT 'ok',
  checked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE system_background_queues (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  queue_key VARCHAR(100) NOT NULL UNIQUE,
  queue_name VARCHAR(150) NOT NULL,
  queued_jobs BIGINT UNSIGNED NOT NULL DEFAULT 0,
  processing_jobs BIGINT UNSIGNED NOT NULL DEFAULT 0,
  failed_jobs BIGINT UNSIGNED NOT NULL DEFAULT 0,
  utilization_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_storage_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  record_date DATE NOT NULL UNIQUE,
  standard_documents_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  ocr_derivatives_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_activity_heatmap (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  activity_date DATE NOT NULL,
  hour_slot TINYINT UNSIGNED NOT NULL,
  activity_level TINYINT UNSIGNED NOT NULL DEFAULT 0,
  UNIQUE KEY uk_admin_activity (activity_date, hour_slot)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- Seed data
-- ---------------------------------------------------------------------------

INSERT INTO document_categories (name, slug, icon, sort_order) VALUES
  ('Education', 'education', 'graduation-cap', 1);

INSERT INTO plans
  (plan_key, name, description, monthly_price, yearly_price, currency,
   storage_bytes, max_members, cta_label, cta_url, badge, features,
   sort_order, is_featured, is_active)
VALUES
  ('free', 'Free', 'Secure essentials for personal documents', 0, 0, 'INR',
   32212254720, 1, 'Your plan', '/signup', NULL,
   JSON_ARRAY('30 GB encrypted storage', 'Categories and version history', '10 active share links', 'Expiry reminders by email'),
   1, FALSE, TRUE),
  ('plus', 'Plus', 'More space and protection for power users', 199, 1990, 'INR',
   107374182400, 1, 'Upgrade to Plus', '/signup', NULL,
   JSON_ARRAY('100 GB storage', 'Password and view-limit links', 'In-browser document editing', 'OCR when it launches'),
   2, TRUE, TRUE),
  ('team', 'Team', 'Shared workflows and controls for teams', 799, 7990, 'INR',
   549755813888, 10, 'Upgrade to Team', '/signup', NULL,
   JSON_ARRAY('500 GB shared storage', 'Roles and approvals', 'Audit log export', 'API keys and webhooks'),
   3, FALSE, TRUE),
  ('enterprise', 'Enterprise', 'Custom storage, security, and support', 0, NULL, 'INR',
   1099511627776, NULL, 'Contact sales', '/signup', 'CUSTOM',
   JSON_ARRAY('Custom storage', 'Unlimited members', 'Dedicated support', 'Enterprise controls'),
   4, FALSE, TRUE);

INSERT INTO admin_roles (name, description, is_system) VALUES
  ('Super Admin', 'Full platform administration access', TRUE),
  ('Support Admin', 'Customer support and user review access', FALSE),
  ('Billing Admin', 'Plans, subscriptions and invoice access', FALSE),
  ('Operations', 'System health, queue and storage access', FALSE);

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'users.manage', TRUE FROM admin_roles
WHERE name IN ('Super Admin', 'Support Admin');

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'content.manage', TRUE FROM admin_roles WHERE name = 'Super Admin';

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'billing.manage', TRUE FROM admin_roles
WHERE name IN ('Super Admin', 'Billing Admin');

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'system.operate', TRUE FROM admin_roles
WHERE name IN ('Super Admin', 'Operations');

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'audit.view', TRUE FROM admin_roles
WHERE name IN ('Super Admin', 'Support Admin', 'Billing Admin', 'Operations');

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'access.manage', TRUE FROM admin_roles WHERE name = 'Super Admin';

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'overview.view', TRUE FROM admin_roles
WHERE name IN ('Super Admin', 'Support Admin', 'Billing Admin', 'Operations');

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'storage.manage', TRUE FROM admin_roles
WHERE name IN ('Super Admin', 'Operations');

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'settings.manage', TRUE FROM admin_roles WHERE name = 'Super Admin';

INSERT INTO admin_role_permissions (role_id, permission_key, is_allowed)
SELECT id, 'contact.manage', TRUE FROM admin_roles
WHERE name IN ('Super Admin', 'Support Admin');

INSERT INTO admin_settings (setting_key, label, description, value, category) VALUES
  ('default_region', 'Default region', 'Primary storage region for new vaults', 'ap-south-1', 'policy'),
  ('timezone', 'Timezone', 'Timezone used across the admin console', 'IST (UTC +05:30)', 'policy'),
  ('mfa_required', 'MFA for administrators', 'Require two-factor authentication for privileged accounts', 'Disabled', 'policy'),
  ('session_idle_timeout', 'Session idle timeout', 'Automatically end inactive admin sessions', '30 minutes', 'policy'),
  ('failed_login_attempts', 'Failed login attempts', 'Lock after repeated failures', '5 attempts', 'policy'),
  ('password_min_length', 'Password minimum length', 'Account password policy', '12 characters', 'policy'),
  ('audit_retention_days', 'Audit log retention', 'Immutable event history retention', '365 days', 'policy'),
  ('incident_alerts', 'Service incident alerts', 'Notify administrators about service incidents', 'Enabled', 'notification'),
  ('payment_failure_alerts', 'Payment failure alerts', 'Notify billing administrators about failed payments', 'Enabled', 'notification'),
  ('weekly_digest', 'Weekly usage digest', 'Delivery schedule for the weekly platform digest', 'Monday 09:00 IST', 'notification');

INSERT INTO site_pages (slug, title, meta_title, meta_description, status) VALUES
  ('home', 'DocVault', 'DocVault - Secure document vault', 'Store, organize, share, and track important documents securely.', 'published'),
  ('privacy', 'Privacy Policy', 'Privacy Policy - DocVault', 'How DocVault handles and protects personal information.', 'published'),
  ('terms', 'Terms of Service', 'Terms of Service - DocVault', 'Terms governing use of DocVault.', 'published');

INSERT INTO site_content_blocks (page_slug, section_key, locale, content, sort_order) VALUES
  ('home', 'brand', 'en', JSON_OBJECT(
    'name', 'DocVault'
  ), 1),
  ('home', 'header', 'en', JSON_OBJECT(
    'signin_label', 'Sign in',
    'signin_url', '/login',
    'cta_label', 'Start your vault',
    'cta_url', '/signup'
  ), 2),
  ('home', 'hero', 'en', JSON_OBJECT(
    'eyebrow', 'Private document vault',
    'title', 'Every document, *filed*, found, and never expired.',
    'description', 'One calm, secure place for the documents that keep life moving.',
    'primary_cta', 'Start your vault',
    'primary_cta_url', '/signup',
    'secondary_cta', 'See how it works',
    'secondary_cta_url', '#how',
    'trust', 'AES-256 at rest · TLS 1.3 · Mumbai region'
  ), 3),
  ('home', 'hero_visual', 'en', JSON_OBJECT(
    'passport', JSON_OBJECT(
      'topline', 'REPUBLIC OF INDIA · PASSPORT',
      'title', 'PASSPORT',
      'fields', JSON_ARRAY(
        JSON_OBJECT('label', 'SURNAME', 'value', 'MALHOTRA'),
        JSON_OBJECT('label', 'GIVEN NAME', 'value', 'ANANYA'),
        JSON_OBJECT('label', 'PASSPORT NO.', 'value', 'P 7392046'),
        JSON_OBJECT('label', 'DATE OF EXPIRY', 'value', '02 AUG 2031')
      ),
      'highlights', JSON_ARRAY(
        JSON_OBJECT('value', 'MALHOTRA'),
        JSON_OBJECT('value', 'P7392046'),
        JSON_OBJECT('value', '02 AUG 2031')
      ),
      'stamp', 'VERIFIED'
    ),
    'extracted', JSON_OBJECT(
      'icon', 'Sparkles',
      'title', 'Extracted fields',
      'note', 'Preview only — OCR is coming soon',
      'rows', JSON_ARRAY(
        JSON_OBJECT('label', 'SURNAME', 'value', 'Malhotra', 'confidence', '99%'),
        JSON_OBJECT('label', 'PASSPORT NO.', 'value', 'P7392046', 'confidence', '98%'),
        JSON_OBJECT('label', 'DATE OF EXPIRY', 'value', '02 Aug 2031', 'confidence', '99%'),
        JSON_OBJECT('label', 'PLACE OF ISSUE', 'value', 'New Delhi', 'confidence', '96%')
      ),
      'cta', 'Confirm and file'
    )
  ), 4),
  ('home', 'proof_points', 'en', JSON_ARRAY(
    JSON_OBJECT('value', '47', 'label', 'documents normally filed in five folders'),
    JSON_OBJECT('value', '14', 'label', 'days of expiry coverage in a calm queue'),
    JSON_OBJECT('value', '100%', 'label', 'of uploads encrypted at rest'),
    JSON_OBJECT('value', '1-click', 'label', 'revoke for every access code and share link')
  ), 5),
  ('home', 'steps_header', 'en', JSON_OBJECT(
    'eyebrow', 'How it works',
    'title', 'From a phone photo to a filed record in\nfour steps.'
  ), 6),
  ('home', 'steps', 'en', JSON_ARRAY(
    JSON_OBJECT('number', '01', 'icon', 'UploadCloud', 'title', 'Upload', 'description', 'Drag in PDFs or photos. Files are encrypted before they are stored.'),
    JSON_OBJECT('number', '02', 'icon', 'ScanText', 'title', 'Scan and extract', 'description', 'Automatic field extraction is on the way — files are already encrypted and filed today.', 'badge', 'Coming soon'),
    JSON_OBJECT('number', '03', 'icon', 'FolderOpen', 'title', 'Organize', 'description', 'Use categories, search and versions to keep every copy in order.'),
    JSON_OBJECT('number', '04', 'icon', 'Share2', 'title', 'Remember and share', 'description', 'Get expiry reminders and send controlled, revocable links.')
  ), 7),
  ('home', 'categories_header', 'en', JSON_OBJECT(
    'eyebrow', 'Made for real paperwork',
    'title', 'One vault for every folder\nin your life.',
    'description', 'Start with the categories that match your life. Every document is tagged, searchable by the text inside it, and has its own reminder schedule.',
    'count_suffix', 'documents',
    'link_label', 'Open category'
  ), 8),
  ('home', 'document_categories', 'en', JSON_ARRAY(
    JSON_OBJECT('name', 'Identity', 'icon', 'Home', 'copy', 'Aadhaar, PAN, passport, driving licence', 'count', 12, 'url', '/app/documents/identity'),
    JSON_OBJECT('name', 'Education', 'icon', 'GraduationCap', 'copy', 'Marksheets, degree, enrolment letters', 'count', 8, 'url', '/app/documents/education'),
    JSON_OBJECT('name', 'Finance', 'icon', 'Wallet', 'copy', 'Bank statements, policies, tax records', 'count', 15, 'url', '/app/documents/finance'),
    JSON_OBJECT('name', 'Property', 'icon', 'Building2', 'copy', 'Rental agreements, deeds, utility bills', 'count', 5, 'url', '/app/documents/property'),
    JSON_OBJECT('name', 'Medical', 'icon', 'HeartPulse', 'copy', 'Prescriptions, reports, health insurance', 'count', 7, 'url', '/app/documents/medical'),
    JSON_OBJECT('name', 'Vehicle', 'icon', 'Car', 'copy', 'Insurance, PUC, registration and service records', 'count', 4, 'url', '/app/documents')
  ), 9),
  ('home', 'features_header', 'en', JSON_OBJECT(
    'eyebrow', 'Everything in the vault',
    'title', 'Built for the documents that cannot go\nmissing.'
  ), 10),
  ('home', 'security_header', 'en', JSON_OBJECT(
    'eyebrow', 'Security & privacy',
    'title', 'Your paperwork stays yours.',
    'description', 'Documents are encrypted before they leave your device. Access codes expire on their own, and every view is recorded in an audit trail you can export whenever you need it.'
  ), 11),
  ('home', 'security', 'en', JSON_ARRAY(
    JSON_OBJECT('title', 'Encryption at rest', 'description', 'Files are encrypted before being written to object storage.'),
    JSON_OBJECT('title', 'Encrypted downloads', 'description', 'Files are decrypted only for an owner or a valid share link.'),
    JSON_OBJECT('title', 'Controlled sharing', 'description', 'Links support passwords, access limits and expiry.')
  ), 12),
  ('home', 'security_access', 'en', JSON_OBJECT(
    'icon', 'Lock',
    'document_title', 'Passport — Ananya Malhotra',
    'shared_with', 'Shared with Rohan Malhotra',
    'badge', 'View only',
    'code', 'K7XQ92MD4P',
    'expires', 'Expires in 22 hours',
    'views', '3 of 10 views used',
    'progress', 30,
    'controls', JSON_ARRAY(
      JSON_OBJECT('icon', 'KeyRound', 'label', 'Password required', 'value', 'On'),
      JSON_OBJECT('icon', 'Lock', 'label', 'Download blocked', 'value', 'On'),
      JSON_OBJECT('icon', 'History', 'label', 'Audit entry', 'value', 'Recorded')
    ),
    'revoke_label', 'Revoke access'
  ), 13),
  ('home', 'trusted', 'en', JSON_OBJECT(
    'eyebrow', 'For families and small teams',
    'title', 'Share the vault,\nnot the password.',
    'description', 'Give one person a document, not your account. Every share is scoped, timed and revocable — whether it goes to a family member or a colleague.',
    'cards', JSON_ARRAY(
      JSON_OBJECT(
        'icon', 'Users',
        'title', 'Family paperwork',
        'description', 'Send an insurance policy to a parent or a rental agreement to a landlord without making them sign up.',
        'points', JSON_ARRAY('No account needed for recipients', 'View-only by default', 'Links expire on their own')
      ),
      JSON_OBJECT(
        'icon', 'UserCheck',
        'title', 'Working teams',
        'description', 'Owners, admins, editors and viewers with approvals before anything leaves the workspace.',
        'points', JSON_ARRAY('Roles and per-document permissions', 'Approvals before external sharing', 'Audit log export for compliance')
      )
    )
  ), 14),
  ('home', 'pricing', 'en', JSON_OBJECT(
    'eyebrow', 'Simple plans',
    'title', 'Start free. Upgrade when the vault fills up.',
    'description', 'Every plan includes encrypted storage, expiry reminders and revocable sharing.',
    'monthly_suffix', '/ month',
    'yearly_suffix', 'billed yearly',
    'no_card_note', 'No card required',
    'free_label', 'Free',
    'custom_label', 'Custom',
    'currency_symbol', '₹'
  ), 15),
  ('home', 'faq_header', 'en', JSON_OBJECT(
    'eyebrow', 'Questions, answered',
    'title', 'Before you file your first document.'
  ), 16),
  ('home', 'closing', 'en', JSON_OBJECT(
    'eyebrow', 'Ready when you are',
    'title', 'Your documents deserve a *vault*.',
    'description', 'Start free. No card required.',
    'primary_cta', 'Start your vault',
    'primary_cta_url', '/signup',
    'secondary_cta', 'Sign in',
    'secondary_cta_url', '/login'
  ), 17),
  ('home', 'footer', 'en', JSON_OBJECT(
    'copyright', '© 2026 DocVault'
  ), 18);

INSERT INTO site_content_blocks (page_slug, section_key, locale, content, sort_order) VALUES
  ('privacy', 'hero', 'en', JSON_OBJECT(
    'title', 'Privacy Policy',
    'description', 'How DocVault handles, stores and protects personal information.'
  ), 1),
  ('privacy', 'body', 'en', JSON_OBJECT(
    'paragraphs', JSON_ARRAY(
      'DocVault stores the documents you upload and the account details needed to operate the service. We do not sell personal information.',
      'Documents are encrypted at rest and in transit. Access is limited to the people you explicitly share with, and every share can be revoked.',
      'You can export or delete your account data from the settings area. Audit records are retained for security and compliance.'
    )
  ), 2),
  ('terms', 'hero', 'en', JSON_OBJECT(
    'title', 'Terms of Service',
    'description', 'The terms that govern use of the DocVault platform.'
  ), 1),
  ('terms', 'body', 'en', JSON_OBJECT(
    'paragraphs', JSON_ARRAY(
      'You are responsible for the documents you upload and for keeping your account credentials secure.',
      'Share links and access codes must only be sent to people who are allowed to view the underlying document.',
      'DocVault may suspend accounts that abuse the service, attempt unauthorised access, or violate applicable law.'
    )
  ), 2);

INSERT INTO site_content_blocks (page_slug, section_key, locale, content, sort_order) VALUES
  ('home', 'roadmap', 'en', JSON_OBJECT(
    'eyebrow', 'Product roadmap',
    'title', 'What is live today,\nand what comes next.',
    'description', 'We only list what actually runs in the product here. Anything still in development is labelled as coming soon so you always know what to expect.',
    'live_label', 'Live today',
    'live_note', 'Shipped and working in your vault',
    'soon_label', 'Coming soon',
    'soon_note', 'In development — not available yet',
    'available', JSON_ARRAY(
      JSON_OBJECT('title', 'Encrypted vault', 'description', 'AES-256 encryption before anything reaches storage, plus encrypted downloads.'),
      JSON_OBJECT('title', 'Categories, search and trash', 'description', 'Folder-style categories, filters, soft delete and one-click restore.'),
      JSON_OBJECT('title', 'Expiry reminders', 'description', 'Email reminders 14 days, 7 days and 1 day before a document expires.'),
      JSON_OBJECT('title', 'Controlled share links', 'description', 'Password, expiry, view limit, download and print switches, revoke any time.'),
      JSON_OBJECT('title', 'Version history', 'description', 'Every upload, edit and restore becomes a restorable version.'),
      JSON_OBJECT('title', 'In-browser editing', 'description', 'Edit text, Markdown, Word and Excel files without leaving the vault.')
    ),
    'upcoming', JSON_ARRAY(
      JSON_OBJECT('icon', 'ScanText', 'title', 'OCR and field extraction', 'description', 'Read scanned passports, marksheets and bills, then autofill dates and identifiers.', 'status', 'Next release'),
      JSON_OBJECT('icon', 'FileSignature', 'title', 'E-signatures and redaction', 'description', 'Sign a document in the vault and black out fields before sharing.', 'status', 'Planned'),
      JSON_OBJECT('icon', 'Smartphone', 'title', 'Mobile app with scan capture', 'description', 'Photograph a document on your phone and file it straight into the right category.', 'status', 'Planned')
    )
  ), 19);

INSERT INTO site_navigation (location, label, url, sort_order, is_active) VALUES
  ('header', 'Features', '/#features', 1, TRUE),
  ('header', 'Security', '/#security', 2, TRUE),
  ('header', 'Pricing', '/#pricing', 3, TRUE),
  ('header', 'FAQ', '/#faq', 4, TRUE),
  ('header', 'Contact', '/#contact', 5, TRUE),
  ('footer', 'Privacy', '/pages/privacy', 1, TRUE),
  ('footer', 'Terms', '/pages/terms', 2, TRUE),
  ('footer', 'Security', '/#security', 3, TRUE),
  ('footer', 'Contact', '/#contact', 4, TRUE),
  ('footer', 'System states', '/states', 5, TRUE);

INSERT INTO landing_features (icon, eyebrow, title, description, sort_order, is_active) VALUES
  ('UploadCloud', 'Capture', 'Upload once. Find it anywhere.', 'Add documents in seconds with encrypted cloud storage.', 1, TRUE),
  ('FileText', 'Versioned', 'Every edit is a draft you can undo.', 'Each change is saved as a new version, so earlier copies stay restorable.', 2, TRUE),
  ('FolderOpen', 'Organize', 'A place for every document.', 'Organize with categories, tags, search, and linked records.', 3, TRUE),
  ('Bell', 'Remember', 'Renewals without the scramble.', 'Receive reminders before passports, policies, and certificates expire.', 4, TRUE),
  ('ShieldCheck', 'Protect', 'Private by design.', 'Encrypted storage and fine-grained access keep files controlled.', 5, TRUE);

INSERT INTO landing_faqs (question, answer, sort_order, is_active) VALUES
  ('Is DocVault secure?', 'DocVault uses encrypted storage, controlled sharing, audit logs, and account security features.', 1, TRUE),
  ('How much storage is included?', 'The Free plan includes 30 GB. Paid plans provide additional storage and team features.', 2, TRUE),
  ('Can I share documents securely?', 'Yes. Create password-protected links or access codes with expiry and view limits.', 3, TRUE),
  ('Does DocVault read documents?', 'Not yet. OCR and automatic field extraction are in development and labelled as coming soon; today DocVault previews text-based files and lets you edit supported documents.', 4, TRUE);


