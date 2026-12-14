import * as THREE from 'three';

// ─────────────────────────────────────────────────────────────────────────────
// Stylized Water Material — ported from stylized-components/src/components/waterFloor
//
// Cel-shaded / anime water using Voronoi F1 − SmoothF1 in world space,
// injected into MeshLambertMaterial so it supports InstancedMesh, day/night
// lighting, and scene fog seamlessly on 3D Water Cubes.
// ─────────────────────────────────────────────────────────────────────────────

const WATER_VERTEX_UNIFORMS = /* glsl */ `
  varying vec3 vWaterWorldPos;
  varying vec3 vWaterWorldNormal;
`;

const WATER_VERTEX_INJECT = /* glsl */ `
  #include <worldpos_vertex>
  #ifdef USE_INSTANCING
    vec4 _wPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    vec3 _wNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  #else
    vec4 _wPos = modelMatrix * vec4(transformed, 1.0);
    vec3 _wNorm = normalize(mat3(modelMatrix) * normal);
  #endif
  vWaterWorldPos = _wPos.xyz;
  vWaterWorldNormal = _wNorm;
`;

const WATER_FRAGMENT_UNIFORMS = /* glsl */ `
  uniform float uTime;
  uniform float uScale;
  uniform float uSmoothness;
  uniform float uEdgeThreshold;
  uniform float uEdgeSoftness;
  uniform float uFlowX;
  uniform float uFlowZ;
  uniform float uCellSpeed;
  uniform float uNoiseScale;
  uniform float uNoiseFlowSpeed;
  uniform float uDistortAmount;
  uniform vec3  uDeepColor;
  uniform vec3  uMidColor;
  uniform float uMidPos;
  uniform vec3  uHighlight;
  uniform float uOpacity;
  uniform float uDeepOpacity;
  uniform float uWorleyFadeDist;
  uniform float uWorleyMaxDist;

  uniform vec2  uRippleCenters[8];
  uniform float uRippleTimes[8];
  uniform int   uRippleCount;
  uniform float uRippleSpeed;
  uniform float uRippleWidth;
  uniform float uRippleStrength;
  uniform float uRippleDecay;
  uniform int   uRippleRings;
  uniform float uRippleSpacing;

  varying vec3 vWaterWorldPos;
  varying vec3 vWaterWorldNormal;

  vec2 _wHash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }

  float _wSmin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
    return min(a, b) - h * h * h * k / 6.0;
  }

  vec2 _wCellPt(vec2 seed) {
    return 0.5 + 0.5 * sin(uTime * uCellSpeed + 6.2831 * seed);
  }

  float _wVoronoiF1(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float md = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 n  = vec2(float(x), float(y));
        vec2 pt = _wCellPt(_wHash2(i + n));
        md = min(md, length(n + pt - f));
      }
    }
    return md;
  }

  float _wVoronoiSF1(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float res = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 n  = vec2(float(x), float(y));
        vec2 pt = _wCellPt(_wHash2(i + n));
        res = _wSmin(res, length(n + pt - f), uSmoothness);
      }
    }
    return res;
  }

  float _wNHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float _wVnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(_wNHash(i),                  _wNHash(i + vec2(1.0, 0.0)), f.x),
      mix(_wNHash(i + vec2(0.0, 1.0)), _wNHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float _wFbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 2; i++) {
      v += a * _wVnoise(p);
      p *= 2.0;
      a *= 0.5;
    }
    return v;
  }
`;

const WATER_FRAGMENT_COLOR = /* glsl */ `
  vec3 _an = abs(vWaterWorldNormal);
  vec2 _wCoord = vWaterWorldPos.xz;
  if (_an.x > _an.y && _an.x > _an.z) {
    _wCoord = vWaterWorldPos.zy;
  } else if (_an.z > _an.y && _an.z > _an.x) {
    _wCoord = vWaterWorldPos.xy;
  }

  float _camDist = length(vWaterWorldPos - cameraPosition);
  float _t = 0.0;
  if (_camDist < uWorleyMaxDist) {
    vec2 _noiseUV   = _wCoord * uNoiseScale + vec2(uTime * uNoiseFlowSpeed, 0.0);
    float _noiseFac = _wFbm(_noiseUV);
    vec2 _distort   = vec2(_noiseFac - 0.5) * uDistortAmount;

    vec2 _wUV = _wCoord * uScale + vec2(uFlowX, uFlowZ) * uTime + _distort;

    float _f1   = _wVoronoiF1(_wUV);
    float _sf1  = _wVoronoiSF1(_wUV);
    float _edge = _f1 - _sf1;

    _t = smoothstep(
      uEdgeThreshold - uEdgeSoftness,
      uEdgeThreshold + uEdgeSoftness,
      _edge
    );
    float _worleyFade = 1.0 - smoothstep(uWorleyFadeDist, uWorleyMaxDist, _camDist);
    _t *= _worleyFade;
  }

  float _safeMP = max(uMidPos, 1e-4);
  float _seg0   = clamp(_t / _safeMP, 0.0, 1.0);
  float _seg1   = clamp((_t - _safeMP) / max(1.0 - _safeMP, 1e-4), 0.0, 1.0);
  float _inSeg1 = step(_safeMP, _t);
  vec3 _wCol    = mix(
    mix(uDeepColor, uMidColor, _seg0),
    mix(uMidColor,  uHighlight, _seg1),
    _inSeg1
  );

  float _rippleAcc = 0.0;
  if (_an.y > 0.5) {
    for (int i = 0; i < 8; i++) {
      float _isOn    = step(float(i), float(uRippleCount) - 0.5);
      float _elapsed = max(uTime - uRippleTimes[i], 0.0);
      float _d       = length(vWaterWorldPos.xz - uRippleCenters[i]);

      for (int r = 0; r < 4; r++) {
        float _rIsOn    = step(float(r), float(uRippleRings) - 0.5);
        float _re       = max(_elapsed - float(r) * uRippleSpacing, 0.0);
        float _ringR    = _re * uRippleSpeed;
        float _ringDist = abs(_d - _ringR);
        float _ring     = 1.0 - smoothstep(0.0, uRippleWidth, _ringDist);
        float _fade     = exp(-_re * uRippleDecay);
        _rippleAcc     += _ring * _fade * _isOn * _rIsOn;
      }
    }
  }
  float _ripple = clamp(_rippleAcc * uRippleStrength, 0.0, 1.0);
  _wCol = mix(_wCol, uHighlight, _ripple);

  float _wAlpha = mix(uDeepOpacity, 1.0, max(_t, _ripple)) * uOpacity;
  vec4 diffuseColor = vec4(_wCol, _wAlpha);
`;

export function createWaterUniforms() {
  return {
    uTime: { value: 0 },
    uScale: { value: 0.48 },
    uSmoothness: { value: 0.46 },
    uEdgeThreshold: { value: 0.09 },
    uEdgeSoftness: { value: 0.07 },
    uFlowX: { value: 0.07 },
    uFlowZ: { value: -0.23 },
    uCellSpeed: { value: 0.55 },
    uNoiseScale: { value: 0.87 },
    uNoiseFlowSpeed: { value: 0.11 },
    uDistortAmount: { value: 0.26 },
    uDeepColor: { value: new THREE.Color('#27a3d8') },
    uMidColor: { value: new THREE.Color('#59c0e8') },
    uMidPos: { value: 0.31 },
    uHighlight: { value: new THREE.Color('#ffffff') },
    uOpacity: { value: 0.92 },
    uDeepOpacity: { value: 0.52 },
    uWorleyFadeDist: { value: 24.0 },
    uWorleyMaxDist: { value: 36.0 },

    uRippleCenters: { value: Array.from({ length: 8 }, () => new THREE.Vector2()) },
    uRippleTimes: { value: new Array(8).fill(-100) },
    uRippleCount: { value: 0 },
    uRippleSpeed: { value: 1.8 },
    uRippleWidth: { value: 0.12 },
    uRippleStrength: { value: 4.5 },
    uRippleDecay: { value: 1.8 },
    uRippleRings: { value: 2 },
    uRippleSpacing: { value: 0.85 }
  };
}

export class StylizedWater {
  constructor() {
    this.uniforms = createWaterUniforms();
    this._rippleCursor = 0;

    this.material = new THREE.MeshLambertMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>\n${WATER_VERTEX_UNIFORMS}`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        WATER_VERTEX_INJECT
      );

      shader.fragmentShader =
        `${WATER_FRAGMENT_UNIFORMS}\n` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader.replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        WATER_FRAGMENT_COLOR
      );
    };
  }

  update(dt) {
    if (dt > 0) {
      this.uniforms.uTime.value += dt;
    }
  }

  triggerRipple(x, z) {
    const idx = this._rippleCursor % 8;
    this._rippleCursor++;
    this.uniforms.uRippleCenters.value[idx].set(x, z);
    this.uniforms.uRippleTimes.value[idx] = this.uniforms.uTime.value;
    if (this.uniforms.uRippleCount.value < 8) {
      this.uniforms.uRippleCount.value++;
    }
  }
}
