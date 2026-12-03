# Leaf

폰과 웹에서 쓰는 로컬 우선 개인 비서입니다. 일정, 할 일, 기억을 정리하고 또리와 이야기하며 때가 되면 알려줍니다. 앱을 열면 먼저 로그인하고, 기록은 기기에 먼저 저장된 뒤 계정별로 Cloudflare(Workers + D1)로 동기화됩니다.

## Features

- 앱을 열면 첫 화면에서 로그인하거나 가입 (로그인 전에는 다른 기능을 쓸 수 없음)
- 처음 로그인한 뒤 이름, 알림, 위치를 차례로 맞추는 안내 (설정에서 다시 보기)
- 한 줄 입력 해석과 확인 카드 (오전·오후 없이 말한 시각은 짐작했다고 알리고 카드에서 고름)
- 말로 입력하기 (Android는 시스템 음성 입력, 웹은 지원하는 브라우저에서)
- 상황(시간, 날씨, 일정 수)에 따라 바뀌는 3D 방과 비서의 말. 손가락으로 밀어 방을 돌리고, 날씨마다 우산, 목도리, 바람개비를 듦
- 일정, 할 일, 기억 고치기와 반복(매일, 평일, 매주, 매월). 할 일은 오른쪽으로 밀면 끝냄, 왼쪽으로 밀면 내일로
- 일정 알림, 할 일 알림(아침 8시, 저녁 6시), 아침 7시 보고와 일정에 맞춘 날씨 한마디. 일정 알림은 "10분 뒤 다시", 할 일이 하나면 "끝냄" 버튼. 앱을 열지 않고 처리 (Android)
- 달력 창 (한 달의 일정, 할 일, 일기를 함께 보고 고른 날로 바로 추가)
- 비서 일기, 기억, 휴지통, 백업 내보내기와 가져오기
- 전화, 문자, 카카오톡 초안 (Android, 마지막은 사용자가 직접 누름)
- 맡긴 일, 끝낸 일, 하루 한 번 출석으로 쌓이는 친밀도. 단계마다 방에 물건이 생기고 말투가 편해짐 (하트 버튼의 친밀도 창에서 얻은 물건을 방에 둘지, 비서 몸 색을 고르고, 방에서 누르면 반응)
- 홈 화면 위젯. 시간과 날씨에 맞춘 방 그림, 🎤 버튼으로 바로 말로 입력, 할 일 위젯에서 오늘 할 일 체크 (Android, 체크는 앱을 열 때 기록에 반영)
- 앱 설치 없이 화면만 자동 업데이트 (Android)
- 다른 앱에서 공유한 글을 일정이나 기억으로 받기 (Android)
- 묻는 말에 일정, 할 일, 기억에서 찾아 답하기
- 일정과 관련된 기억을 30분 전에 미리 알리기 (Android)
- 생일, 기념일이 적힌 기억은 해마다 사흘 전과 그날 아침에 알리기 (Android)
- 장소가 있는 일정은 지금 자리에서 차로 걸리는 시간을 보고 나설 시간 알리기. 장소는 카카오 검색 후보에서 고름 (Android, 서버와 위치 권한 필요)
- 또리와 대화 (로그인 시 Cloudflare Workers AI. 일정·할 일·기억과 지난 대화를 함께 보냄. 대화는 7일 뒤 지움)
- 대화에 나온 약속과 할 일을 AI가 카드로 제안 (저장은 사용자가 직접 누름)
- 그날 대화를 담아 쓰는 비서 일기 (연결이 안 되면 정해진 글을 먼저 남기고 나중에 다시 씀. 빠진 날은 일주일 전까지 채움. 앱을 열지 않은 날은 서버가 밤 10시 반에 씀)
- 온디바이스 AI 대화 (Android, 연결이 안 될 때 직접 고르면. 모델은 설정의 "폰 AI 내려받기"로 원하는 사람만 받음)

## Requirements

- Node.js 24 이상
- JDK 21
- Android SDK 36
- Android NDK 29.0.13113456
- CMake 3.31.6
- ARM64, Android 13(API 33) 이상 기기
- Git LFS

모델 파일 `android/app/src/main/assets/models/qwen3-1.7b-q4.gguf`는 약 1.36GB이며 Git LFS로 관리합니다. 저장소를 복제한 뒤 `git lfs pull`로 모델을 받아야 합니다.

## Server

Worker 하나가 API, 웹 화면, 매일 새벽 3시(한국 시각) 백업과 밤 10시 반 일기를 맡습니다. 일기는 최근 일주일 안에 앱을 쓴 계정 중 그날 일기가 없는 계정에 앱과 같은 방식으로 쓰고, AI가 실패하면 정해진 글을 남겨 두었다가 앱이 나중에 다시 씁니다.

```powershell
npx wrangler login
npm run server:deploy                            # D1과 KV를 만들고 배포
npx wrangler d1 migrations apply DB --remote
npx wrangler secret put KAKAO_REST_KEY           # 출발 알림을 쓸 때만. 카카오 개발자 앱의 REST API 키
```

출발 알림은 카카오 로컬(장소 검색)과 카카오모빌리티(자동차 길찾기)를 씁니다. 카카오 개발자 콘솔에서 앱을 만들고 두 API를 켠 뒤 REST API 키를 넣습니다. 키가 없으면 출발 알림만 빠집니다.

배포 주소를 `.env`의 `VITE_SERVER_URL`에 넣고 폰 앱을 다시 빌드합니다.

### 계정

누구나 이메일과 비밀번호로 가입해 쓰며, 기록은 계정마다 나뉩니다. 비밀번호는 PBKDF2로 해시하고, 로그인하면 받는 토큰은 서버에 해시만 둡니다. 180일 동안 쓰지 않으면 다시 로그인해야 합니다. 로그아웃하면 그 기기의 기록을 지우고, 비밀번호를 바꾸면 다른 기기는 다시 로그인해야 합니다. 탈퇴하면 서버의 기록, 이력, 백업까지 지웁니다.

로그인 실패는 이메일마다 한 시간에 10번, IP마다 50번까지, 가입은 IP마다 하루 10번까지 받습니다. AI 대화와 장소·길찾기는 계정마다 하루 500번까지 씁니다. 한도는 `server/index.ts` 위쪽의 상수에서 고칩니다. 이메일 인증은 하지 않습니다.

비밀번호를 잊으면 메일 대신 복구 코드를 씁니다. 가입할 때 한 번 보여주는 복구 코드와 이메일로 새 비밀번호를 정하며, 쓴 코드는 새 코드로 바뀌고 모든 기기가 로그아웃됩니다. 코드는 설정에서 새로 받을 수 있습니다. 코드까지 잃어버린 사람은 관리자가 임시 비밀번호를 만들어 줍니다. 서버에 관리자 API를 두지 않고, `wrangler`에 로그인한 PC에서 D1을 직접 고칩니다. 이메일만으로는 본인인지 알 수 없으니 아는 사람인지 확인한 뒤에 해 줍니다.

```powershell
npm run reset-password -- 메일주소            # 로컬 DB는 --local
```

#### 구글 로그인

이메일 대신 구글 계정으로도 가입하고 로그인합니다. 서버가 구글 공개 키로 ID 토큰의 서명, 발급자, 대상(웹 클라이언트 ID), 만료, 이메일 확인 여부를 직접 확인하며, 계정은 이메일이 아니라 구글 계정 id(`sub`)로 찾습니다. 구글로만 가입한 계정에는 비밀번호와 복구 코드가 없고, 탈퇴할 때는 구글로 한 번 더 확인합니다.

같은 이메일로 비밀번호 계정이 있으면 구글 로그인을 받지 않습니다. 이메일 인증이 없어 남이 그 주소로 먼저 가입했을 수 있기 때문입니다. 그 계정에 구글을 이으려면 이메일로 로그인한 뒤 설정의 "구글 계정 연결"을 누릅니다.

Google Cloud 콘솔의 OAuth 클라이언트에서 설정합니다.

- **웹 애플리케이션** 클라이언트: 승인된 JavaScript 원본에 배포 주소(`https://assistant.<계정>.workers.dev`)와, 로컬에서 시험할 때는 `http://localhost:8787`을 넣습니다. 이 ID를 `.env`의 `VITE_GOOGLE_WEB_CLIENT_ID`와 `wrangler.jsonc`의 `vars.GOOGLE_CLIENT_ID`에 넣습니다. 비밀 값이 아니며 앱에도 들어갑니다.
- **Android** 클라이언트: 패키지 이름 `com.seony.assistant`와 APK를 서명한 키의 SHA-1을 넣습니다. 앱 코드에는 쓰지 않지만 없으면 폰에서 구글 로그인이 열리지 않습니다. SHA-1은 `android` 폴더에서 `./gradlew signingReport`로 봅니다. 서명 키가 PC마다 다르면 각각 넣습니다.

둘 다 같은 프로젝트에 있어야 합니다. 폰 앱은 기기의 구글 계정을 고르는 창(Credential Manager)을 쓰므로 새 APK를 설치해야 하고, 그 전의 앱에서는 구글 버튼이 보이지 않습니다.

계정 이전에 쓰던 기록은 `ACCESS_KEY`가 서버에 남아 있는 동안, 그 키를 저장해 둔 기기에서 처음 가입하는 계정이 이어받습니다. 이어받은 뒤에는 `npx wrangler secret delete ACCESS_KEY`로 지웁니다.

같은 기록을 여러 기기에서 고치면 나중에 고친 값이 남고, 서버에 있던 이전 값은 `record_history`에 보관됩니다. 백업은 최근 이틀 안에 앱을 쓴 계정마다 하루 한 번 만들어 30일 동안 보관하며, 로그인한 토큰으로 `GET /api/backups`를 부르면 목록을, `GET /api/backups/날짜`를 부르면 파일을 받아 앱의 "백업 가져오기"에 쓸 수 있습니다. 가져오기는 지금 기록보다 최근인 것과 없는 것만 되살립니다. 계정마다 KV에 하루 한 번 쓰므로, 무료 플랜에서는 백업할 계정이 수십 개를 넘으면 한도에 걸립니다.

로컬에서는 `npx wrangler d1 migrations apply DB --local` 뒤에 `npx wrangler dev`로 서버를 띄우면 `npm run dev`가 연결합니다.

## Screen Update

`npm run server:deploy`는 웹 화면과 함께 폰 앱이 받을 서명된 화면 묶음을 올립니다. 폰 앱은 이를 내려받아 다음에 열 때 적용하고, 두 번 연속 열리지 않으면 이전 화면으로 돌아갑니다.

서명 키는 `~/.assistant/update-key.pem`에 있으며 저장소에 넣지 않습니다. 잃어버리면 새 키의 공개 키를 `WebBundles.kt`에 넣고 앱을 다시 설치해야 합니다. 네이티브 기능을 바꿔 새 화면이 옛 앱에서 돌 수 없게 되면 `AppUpdatePlugin.kt`의 `NATIVE_API`와 `scripts/release.mjs`의 `REQUIRES`를 함께 올립니다.

## Development

```powershell
npm install; npm run dev
npm test
```

프로덕션 웹 자산을 만들고 Android 프로젝트에 동기화합니다.

```powershell
npm run android:sync
```

## Android Package

```powershell
$env:JAVA_HOME=(Get-ChildItem 'C:\Program Files\Microsoft' -Directory -Filter 'jdk-21*' | Select-Object -First 1 -ExpandProperty FullName); Push-Location android; try { .\gradlew.bat assembleDebug } finally { Pop-Location }
```

생성된 APK는 `android/app/build/outputs/apk/debug/app-debug.apk`에 있습니다. 위 명령은 모델을 넣어 약 1.4GB가 되고, 처음 쓸 때 앱 저장소로 한 번 더 복사하므로 폰에서는 그 두 배를 차지합니다.

다른 사람에게 줄 APK는 모델을 빼고 빌드합니다(약 64MB). 폰 AI가 필요한 사람은 설정의 "폰 AI 내려받기"로 Hugging Face의 [unsloth/Qwen3-1.7B-GGUF](https://huggingface.co/unsloth/Qwen3-1.7B-GGUF) Q4_K_M(약 1.1GB, Apache 2.0)을 받습니다. 끊기면 이어 받고, 다 받으면 SHA-256을 확인합니다. 모델이 든 APK에서는 이 버튼이 보이지 않습니다. 모델 포함 여부를 바꿀 때는 아래의 clean 작업이 필요합니다.

```powershell
.\gradlew.bat :app:cleanPackageDebug :app:cleanMergeDebugAssets :app:cleanCompressDebugAssets :app:assembleDebug -PnoModel
```

## Architecture

```text
src/
  app/                     # 화면과 사용자 흐름
  features/assistant/      # 입력 해석, 비서의 말, 로컬 LLM 브리지
  features/recall/         # 기억 찾기
  features/room/           # 3D 방 (Three.js)
  features/records/        # IndexedDB 저장, 동기화, 백업
  features/notify/         # 로컬 알림
  features/device/         # 문자, 전화
  features/online/         # 날씨
server/                    # Worker API, D1 스키마, 백업
android/
  app/                     # Capacitor Android 앱과 네이티브 플러그인
  llama.cpp/               # bdcbaaf6 기반 Android 추론 빌드 필수 소스
```

패키지 ID는 `com.seony.assistant`입니다. 날씨와 동기화에만 인터넷을 사용합니다.

## Credits

- 날씨: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0)
- 동네 이름: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
