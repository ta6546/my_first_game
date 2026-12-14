# My First Game

PC(Steam) 출시를 목표로 하는 2D 게임.

## 기술 스택
- **Phaser 4**: 2D 게임 엔진 (웹 기술 기반)
- **TypeScript**: 오류를 미리 잡아 주는 JavaScript
- **Vite**: 개발 서버와 빌드 도구
- **Electron + steamworks.js** (출시 단계에서 추가 예정): 게임을 Windows/Mac/Linux 실행 파일로 감싸고 Steam 업적, 클라우드 세이브 등을 연동

## 실행 방법
[Node.js](https://nodejs.org) (LTS 버전)를 설치한 뒤 이 폴더에서:

```bash
npm install     # 처음 한 번만
npm run dev     # 개발 서버 실행 → 브라우저에서 http://localhost:5173 열기
```

코드를 저장하면 브라우저가 자동으로 새로고침된다.

## 폴더 구조
```
src/
  main.ts          게임 시작점 (해상도, 물리엔진, 장면 등록)
  config.ts        공통 설정값
  scenes/          게임 화면(장면)들
public/            이미지, 사운드 등 에셋
```

## 태블릿/외부에서 테스트하기
개발 중인 빌드는 claude.ai 페이지로도 올라가 있어서 브라우저만 있으면 플레이할 수 있다.
게임 화면을 한 번 탭한 뒤 키보드로 조작한다.
