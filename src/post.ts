import * as THREE from 'three';

// 거리 흐림 (피사계 심도, Depth of Field)
// 장면을 한 번 그림(색 + 깊이)으로 그린 뒤, 카메라에서 먼 픽셀일수록 주변 픽셀과 섞어 뭉갠다.

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */ `
#include <packing>
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float near, far, focusStart, focusEnd, maxRadius;
varying vec2 vUv;

float distAt(vec2 uv) {
  return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far);
}
float blurAt(vec2 uv) {
  return smoothstep(focusStart, focusEnd, distAt(uv));
}

void main() {
  float b = blurAt(vUv);
  vec4 sum = texture2D(tColor, vUv);
  float total = 1.0;
  if (b > 0.01) {
    // 해바라기 씨앗 배열로 원 안의 점들을 고르게 샘플링
    for (int i = 1; i < 24; i++) {
      float fi = float(i);
      float r = sqrt(fi / 24.0) * b * maxRadius;
      float a = fi * 2.39996;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * r * texel;
      // 가까운(선명한) 물체가 먼 배경 쪽으로 번지지 않게, 흐린 픽셀만 섞는다
      float w = blurAt(uv);
      sum += texture2D(tColor, uv) * w;
      total += w;
    }
  }
  gl_FragColor = sum / total;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class DepthBlur {
  enabled = true;
  private rt: THREE.WebGLRenderTarget;
  private mat: THREE.ShaderMaterial;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private size = new THREE.Vector2();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1) });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: this.rt.depthTexture },
        texel: { value: new THREE.Vector2() },
        near: { value: 0.1 },
        far: { value: 200 },
        focusStart: { value: 12 },
        focusEnd: { value: 32 },
        maxRadius: { value: 7 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
  }

  /** 이 거리까지는 선명하고, 거기서 blurRange만큼 더 가면 완전히 흐려진다 */
  setFocus(sharpUntil: number, blurRange: number) {
    this.mat.uniforms.focusStart.value = sharpUntil;
    this.mat.uniforms.focusEnd.value = sharpUntil + blurRange;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (!this.enabled) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }
    this.renderer.getDrawingBufferSize(this.size);
    if (this.rt.width !== this.size.x || this.rt.height !== this.size.y) this.rt.setSize(this.size.x, this.size.y);
    const u = this.mat.uniforms;
    u.texel.value.set(1 / this.size.x, 1 / this.size.y);
    u.near.value = camera.near;
    u.far.value = camera.far;
    // 고해상도 화면에서도 같은 정도로 흐려지게
    u.maxRadius.value = 7 * this.renderer.getPixelRatio();

    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
  }
}
