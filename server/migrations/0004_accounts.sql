-- 계정. 이메일이 비어 있는 행은 계정 이전에 쓰던 기록의 주인이며, 예전 비밀 키로 가입하면 이어받는다.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  password TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO users (id) SELECT id FROM server_info;
DROP TABLE server_info;

-- 토큰은 해시만 둔다.
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  used_at TEXT NOT NULL
);

CREATE INDEX sessions_user ON sessions (user_id);

-- 로그인 실패, 가입, AI 호출 횟수를 시간 칸(slot)마다 센다.
CREATE TABLE limits (
  name TEXT NOT NULL,
  slot TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (name, slot)
);

-- 기록 id는 기기가 정하고 설정처럼 모두 같은 id도 있으므로 계정과 함께 기본 키로 삼는다.
DROP TRIGGER records_keep_history;
DROP TRIGGER records_purge_history;

CREATE TABLE records_new (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  seq INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

INSERT INTO records_new (user_id, id, kind, data, created_at, updated_at, deleted_at, seq)
SELECT (SELECT id FROM users), id, kind, data, created_at, updated_at, deleted_at, seq FROM records;

DROP TABLE records;
ALTER TABLE records_new RENAME TO records;
CREATE INDEX records_seq ON records (user_id, seq);

ALTER TABLE record_history ADD COLUMN user_id TEXT;
UPDATE record_history SET user_id = (SELECT id FROM users);
DROP INDEX record_history_lookup;
CREATE INDEX record_history_lookup ON record_history (user_id, id, replaced_at);

CREATE TRIGGER records_keep_history BEFORE UPDATE ON records
WHEN old.kind <> 'talk'
BEGIN
  INSERT INTO record_history (user_id, id, data, updated_at, deleted_at)
  VALUES (old.user_id, old.id, old.data, old.updated_at, old.deleted_at);
END;

CREATE TRIGGER records_purge_history AFTER UPDATE ON records
WHEN json_extract(new.data, '$.purged') = 1
BEGIN
  DELETE FROM record_history WHERE user_id = new.user_id AND id = new.id;
END;
