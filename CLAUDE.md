# 작업 규칙 (이 프로젝트에서 Claude가 지킬 것)

- 대화는 한국어로. 토큰을 아낀다: 짧고 핵심만.
- **만들기 전에 허락받기**: 사용자가 "시작해주세요"처럼 분명하게 허락했을 때만 코드를 만든다. "다음 단계 가봅시다" 같은 말은 개발 순서 이야기일 수 있으니, 애매하면 먼저 묻는다.
- 사용자는 낮에는 태블릿 + 키보드(마우스 없음), 저녁에는 PC로 테스트한다. 키보드만으로도 할 수 있어야 한다.
- **요청한 것만 만든다.** 효과, 소리, 연출 등 덧붙이고 싶은 것은 만들지 말고 제안만 한다.
- 새 아이디어는 바로 만들지 않고 `docs/기획메모.md`에 먼저 적는다.
- 무엇을 먼저 만들지 정할 때는 `docs/개발순서.md`를 따른다. 단계마다 "답할 질문 1개 + 성공 기준"을 먼저 정한다.

## 개발 기록 아티팩트 (기능이 바뀔 때마다 함께 고친다)

- 원본: `docs/devlog/index.html` (+ `docs/devlog/img/`)
- 아티팩트 slug `a7686bd0-40de-4671-86a0-1a07e604344a` (https://claude.ai/artifact/MfzRCu2rK4K5RMXubRoXmj)
- 기능을 추가하거나 바꾸면: 기능 목록, 버전 기록, 단계 진행도, 다음에 할 것을 고치고 다시 올린다.

## 게임 빌드 아티팩트

- slug `9020498f-bf6e-42aa-8b00-3c06bf739de0` (https://claude.ai/artifact/JoF9NHqJkzYpogfjvXJKUK)
- `npm run build` 후 `dist/index.html`과 `dist/assets/index-*.js`를 mode replace로 올린다.
