-- Import once into an empty MariaDB database. All DATETIME values are UTC.
SET NAMES utf8mb4;

CREATE TABLE users (
  id INT PRIMARY KEY AUTO_INCREMENT,
  public_id VARCHAR(64) NOT NULL UNIQUE,
  age_range VARCHAR(64) CHECK (age_range IN ('under_20','20_29','30_39','40_49','50_59','60_plus')),
  gender VARCHAR(64) CHECK (gender IN ('male','female','other','prefer_not_to_say')),
  sex VARCHAR(64),
  avatar JSON NOT NULL,
  notify_mood TINYINT NOT NULL DEFAULT 1 CHECK (notify_mood IN (0,1)),
  consent_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  legacy_staff TINYINT NOT NULL DEFAULT 0 CHECK (legacy_staff IN (0,1)),
  INDEX (legacy_staff, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE sessions (
  token_hash CHAR(64) PRIMARY KEY,
  user_id INT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  expires_at DATETIME NOT NULL,
  INDEX (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE results (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  assessment_id VARCHAR(64) NOT NULL,
  answers JSON NOT NULL,
  sex VARCHAR(64),
  score INT NOT NULL,
  max_score INT NOT NULL,
  level VARCHAR(64) NOT NULL,
  band_label TEXT NOT NULL,
  crisis TINYINT NOT NULL DEFAULT 0 CHECK (crisis IN (0,1)),
  domains JSON NOT NULL DEFAULT '[]',
  created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  profile_gender VARCHAR(24),
  INDEX results_user (user_id, created_at), INDEX results_created (created_at, assessment_id),
  INDEX (assessment_id, created_at), INDEX (user_id, assessment_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE moods (
  user_id INT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  day DATE NOT NULL,
  mood INT NOT NULL CHECK (mood BETWEEN 0 AND 4),
  PRIMARY KEY (user_id, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE assessment_attempts (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  assessment_id VARCHAR(64) NOT NULL,
  started_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  completed_at DATETIME,
  result_id INT,
  FOREIGN KEY (result_id) REFERENCES results(id) ON DELETE SET NULL ON UPDATE CASCADE,
  UNIQUE (result_id), INDEX attempts_started (started_at, assessment_id),
  INDEX attempts_user (user_id, assessment_id, completed_at, started_at), INDEX (assessment_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- Assessments added by administrators. The built-in assessments stay in shared/assessments.ts.
CREATE TABLE custom_assessments (
  id VARCHAR(32) PRIMARY KEY,
  definition LONGTEXT NOT NULL,
  created_by VARCHAR(40),
  created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP())
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE usage_events (
  id INT PRIMARY KEY AUTO_INCREMENT,
  user_id INT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  type VARCHAR(64) NOT NULL,
  device VARCHAR(64),
  created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  INDEX usage_created (created_at, type), INDEX usage_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE assessment_settings (
  assessment_id VARCHAR(64) PRIMARY KEY,
  enabled TINYINT NOT NULL DEFAULT 1 CHECK (enabled IN (0,1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE app_settings (
  `key` VARCHAR(80) PRIMARY KEY,
  value TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE admin_audit (
  id INT PRIMARY KEY AUTO_INCREMENT,
  admin_id INT,
  FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  action VARCHAR(64) NOT NULL,
  detail TEXT,
  actor VARCHAR(40),
  created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  INDEX (created_at), INDEX audit_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE legacy_identities (
  user_id INT PRIMARY KEY,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  email VARCHAR(320), password_hash TEXT, display_name TEXT, role VARCHAR(64),
  UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE legacy_audit_details (
  audit_id INT PRIMARY KEY, detail TEXT,
  FOREIGN KEY (audit_id) REFERENCES admin_audit(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE visits (
  id INT PRIMARY KEY AUTO_INCREMENT,
  token_hash CHAR(64) NOT NULL UNIQUE,
  visitor_hash CHAR(64) NOT NULL,
  started_at DATETIME NOT NULL,
  last_seen_at DATETIME NOT NULL,
  registered TINYINT NOT NULL DEFAULT 0 CHECK (registered IN (0,1)),
  INDEX visits_started (started_at, visitor_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE visit_monthly (
  month CHAR(7) PRIMARY KEY, visits INT NOT NULL, unique_visitors INT NOT NULL,
  registered_visits INT NOT NULL, registered_visitors INT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- Staff sign-in accounts. Respondents never appear here: they stay anonymous. 'staff' reads analytics and exports
-- reports (the same access as the shared ANALYST_PASSWORD). 'admin' can also manage accounts and settings.
CREATE TABLE staff_users (
  id INT PRIMARY KEY AUTO_INCREMENT,
  username VARCHAR(32) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('admin','staff')),
  active TINYINT NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at DATETIME NOT NULL DEFAULT (UTC_TIMESTAMP()),
  last_login_at DATETIME,
  created_by VARCHAR(40),
  INDEX (role, active), INDEX (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE admin_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  role VARCHAR(64) NOT NULL CHECK (role IN ('admin','analyst')),
  staff_user_id INT,
  FOREIGN KEY (staff_user_id) REFERENCES staff_users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  expires_at DATETIME NOT NULL,
  INDEX (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO app_settings (`key`, value) VALUES
  ('tracking_started_at', UTC_TIMESTAMP()), ('stats_started_at', UTC_TIMESTAMP()), ('min_group_size', '5');
