import { defineConfig } from 'vite';

// base: './' 로 두어야 나중에 데스크톱 앱(Electron)으로 감쌀 때 상대 경로로 파일을 찾을 수 있다.
export default defineConfig({
  base: './',
  server: { host: true, port: 5173 },
  build: { chunkSizeWarningLimit: 2000 }, // Phaser 엔진 자체가 커서 경고 기준을 올려 둔다.
});
