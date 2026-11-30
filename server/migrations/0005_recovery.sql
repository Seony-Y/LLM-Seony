-- 비밀번호를 잊었을 때 쓰는 복구 코드의 해시. 한 번 쓰면 새 코드로 바뀐다.
ALTER TABLE users ADD COLUMN recovery TEXT;
