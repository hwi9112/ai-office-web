# ai-office-web (Public · GitHub Pages)

`ai-office-relay`와 연결되는 모바일 최적화(390px 대응) AI 비서실 대시보드입니다. **비밀값은 프런트에 포함하지 않습니다.**

## 보안 원칙
- Google 로그인 게이트 통과 후 발급받은 24시간 HMAC 세션 토큰을 **`sessionStorage`에만** 저장합니다.
- `RELAY_SHARED_KEY`는 프런트 코드·저장소에 절대 넣지 않습니다.

## 설정 방법
`config.js`에 아래 **공개 값 2개**만 채워 푸시하면 GitHub Pages에서 동작합니다.
- `RELAY_BASE_URL`: 배포한 `ai-office-relay` HTTPS 주소
- `GOOGLE_CLIENT_ID`: Google Cloud OAuth 2.0 Web Client ID (승인된 JS 출처에 `https://hwi9112.github.io` 등록)
