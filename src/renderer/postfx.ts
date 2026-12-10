import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * 校色：暗角 + 轻微暖色偏移。放在 OutputPass 之前，作用在线性 HDR 上，
 * 所以暗角不会在 tone mapping 之后被压平。
 */
const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    vignette: { value: 0.3 },
    tint: { value: new THREE.Vector3(1.03, 1.0, 0.965) },
    saturation: { value: 1.08 },
  },
  vertexShader: [
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = uv;',
    '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
    '}',
  ].join('\n'),
  fragmentShader: [
    'uniform sampler2D tDiffuse;',
    'uniform float vignette;',
    'uniform vec3 tint;',
    'uniform float saturation;',
    'varying vec2 vUv;',
    'void main() {',
    '  vec4 c = texture2D(tDiffuse, vUv);',
    '  float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));',
    '  c.rgb = mix(vec3(luma), c.rgb, saturation);',
    '  float len = length(vUv - 0.5);',
    '  float v = 1.0 - smoothstep(0.34, 0.84, len);',
    '  c.rgb *= mix(1.0 - vignette, 1.0, v);',
    '  c.rgb *= tint;',
    '  gl_FragColor = c;',
    '}',
  ].join('\n'),
};

export interface PostFx {
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  setSize(width: number, height: number): void;
  /** 关掉泛光：移动端 GPU 跑不起半浮点 MSAA + Bloom 全屏 pass（D54） */
  setBloomEnabled(enabled: boolean): void;
  dispose(): void;
}

/**
 * 后处理链：RenderPass -> UnrealBloom -> 校色 -> OutputPass（ACES + sRGB）。
 *
 * 用 `samples: 4` 的 HalfFloat 渲染目标保住 MSAA —— 否则走 composer 之后
 * 主画面会失去抗锯齿，桌椅边缘全是锯齿。
 *
 * 泛光阈值必须明显高于场景里受光表面的亮度，否则整屏会蒙一层雾；
 * 它的作用只是让日光灯、地面光斑、闪光弹这些真正过曝的东西晕开。
 */
export function createPostFx(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): PostFx {
  const size = renderer.getSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.14, 0.3, 1.5);
  const grade = new ShaderPass(GradeShader);
  const output = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(grade);
  composer.addPass(output);


  return {
    render(s, c) {
      renderPass.scene = s;
      renderPass.camera = c;
      composer.render();
    },
    setSize(width, height) {
      composer.setSize(width, height);
    },
    setBloomEnabled(enabled) {
      bloom.enabled = enabled;
    },
    dispose() {
      bloom.dispose();
      grade.dispose();
      output.dispose();
      composer.dispose();
      target.dispose();
    },
  };
}