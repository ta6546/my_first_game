# My First Game

PC(Steam) 출시를 목표로 하는 탑뷰 2D 도트 액션 로그라이크.
현실에 판타지가 섞인 세계에서, 방을 하나씩 돌파한다. 죽으면 처음부터 (부활 없음).

## 기술 스택
- **Phaser 4**: 2D 게임 엔진 (웹 기술 기반). 640x360으로 그리고 정수배로 확대
- **TypeScript**, **Vite**
- **Electron + steamworks.js** (출시 단계에서 추가 예정)

## 조작
| 입력 | 기능 |
|---|---|
| WASD | 이동 |
| 좌클릭 / J | 권총 사격 (초당 2발) |
| 우클릭 / K | 패링 |
| Space | 구르기 |
| T | 자동 조준: 가장 가까운 적을 조준 (사격은 직접) |
| B | 봇 구경: 막무가내 → 초보 → 고수 → 끄기 |

## 실행 방법
[Node.js](https://nodejs.org) (LTS 버전)를 설치한 뒤 이 폴더에서:

```bash
npm install     # 처음 한 번만
npm run dev     # 개발 서버 실행 → 브라우저에서 http://localhost:5173 열기
```

코드를 저장하면 브라우저가 자동으로 새로고침된다.

## 자동 테스트
봇 3종(막무가내, 초보, 고수)이 화면 없이 빠르게 여러 판을 플레이하고 결과를 기록한다.

```bash
npm run autotest          # 봇마다 10판
npm run autotest -- 30    # 봇마다 30판
```

결과는 `reports/autotest.md`에 저장된다. 처음 한 번은 `npm i -D playwright && npx playwright install chromium`이 필요하다.

## 폴더 구조
```
src/
  main.ts              게임 시작점 (해상도, 물리엔진)
  hud.ts               체력, 방 번호, 알림 같은 화면 위 글자 (HTML)
  art.ts               코드로 그린 임시 도트 그림
  scenes/GameScene.ts  전투, 적 AI, 방 생성. 맨 위 수치 표(P, KINDS)로 손맛 조절
  bot.ts               자동 플레이 봇 3종
  test.ts              자동 테스트 기록
tools/autotest.cjs     자동 테스트 실행기 (봇들을 돌리고 보고서 작성)
```

## 태블릿/외부에서 테스트하기
개발 중인 빌드는 claude.ai 페이지로도 올라가 있어서 브라우저만 있으면 플레이할 수 있다.
게임 화면을 한 번 탭한 뒤 키보드로 조작한다.
