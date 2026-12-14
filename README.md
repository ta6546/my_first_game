# My First Game

PC(Steam) 출시를 목표로 하는 좀비 생존 게임.
3D 세계에 2D 픽셀 그림 캐릭터를 세운 2.5D 게임. 카메라는 플레이어 등 뒤에서 낮게 깔린 3인칭이고, Q/E로 좌우로만 돈다. 멀리 있는 것은 흐릿하게 보인다.

## 기술 스택
- **Three.js**: 3D 렌더링 (웹 기술 기반). 캐릭터, 나무는 2D 그림(빌보드), 건물, 차는 단순한 3D 도형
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
  main.ts          게임 시작점, 조명, 플레이어, 좀비, HUD, 매 프레임 갱신
  controls.ts      키보드/마우스 입력과 등 뒤 3인칭 카메라 (Q/E 회전)
  post.ts          거리 흐림 (멀리 있는 것일수록 뭉개지는 효과)
  world.ts         맵 (도로, 집, 차, 나무, 상자)과 충돌 처리
  textures.ts      코드로 그린 픽셀 아트와 텍스처
public/            이미지, 사운드 등 에셋
```

## 태블릿/외부에서 테스트하기
개발 중인 빌드는 claude.ai 페이지로도 올라가 있어서 브라우저만 있으면 플레이할 수 있다.
게임 화면을 한 번 탭한 뒤 키보드로 조작한다.
