-- 구글 계정의 고유 id(sub). 이메일은 바뀔 수 있어 이것으로 찾는다. 구글로만 가입하면 password가 비어 있다.
ALTER TABLE users ADD COLUMN google TEXT;
CREATE UNIQUE INDEX users_google ON users (google);
