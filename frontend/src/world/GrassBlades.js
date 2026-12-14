import * as THREE from 'three';

// ─────────────────────────────────────────────────────────────────────────────
// Stylized Grass Blades — ported from stylized-components/src/components/grassField
//
// Renders wind-animated, backlit, multi-segment instanced grass blades on top
// of exposed Grass Cubes (GRASS) in each voxel chunk.
// ─────────────────────────────────────────────────────────────────────────────

const MAX_ROCKS = 24;
const MAX_SHADOW_TAPS = 4;

const GROUND_MASK_UNIFORMS = /* glsl */ `
  uniform vec3  uDirtColor;
  uniform float uDirtScale;
  uniform float uDirtCoverage;
  uniform float uDirtSoftness;
  uniform float uDirtWarp;
`;

const GROUND_MASK_GLSL = /* glsl */ `
  float _gmHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
  }

  float _gmNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(_gmHash(i),                  _gmHash(i + vec2(1.0, 0.0)), u.x),
      mix(_gmHash(i + vec2(0.0, 1.0)), _gmHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float _gmFbm(vec2 p) {
    float v = 0.0, a = 0.5, n = 0.0;
    for (int i = 0; i < 4; i++) {
      v += a * _gmNoise(p);
      n += a;
      p = p * 2.03 + vec2(3.1, 7.7);
      a *= 0.5;
    }
    return v / max(n, 0.001);
  }

  float groundDirt(vec2 worldXZ) {
    if (uDirtCoverage <= 0.001) return 0.0;
    vec2 p = worldXZ * uDirtScale;
    if (uDirtWarp > 0.001) {
      vec2 w = vec2(_gmFbm(p + vec2(11.3, 2.7)), _gmFbm(p + vec2(5.9, 17.1)));
      p += (w - 0.5) * uDirtWarp;
    }
    float n = _gmFbm(p);
    float threshold = 1.0 - uDirtCoverage;
    return smoothstep(threshold - uDirtSoftness, threshold + uDirtSoftness, n);
  }
`;

const GRASS_BLADE_UNIFORMS = /* glsl */ `
  uniform float uTime;
  uniform float uWindStrength;
  uniform float uWindSpeed;
  uniform float uWindFreq;
  uniform float uWindTurb;
  uniform float uWindLean;
  uniform vec2  uWindDir;

  varying float vBH;
  varying vec3  vWorldPos;
  varying vec3  vBladeN;
  varying float vDirt;
  varying float vPatch;
  uniform float uPatchScale;
  varying float vRockInfl;

  uniform float uWindFixLocal;

  uniform float uDirtCut;
  uniform float uShadowSampleY;
  uniform float uShadowRadius;
  uniform float uGrassFadeStart;
  uniform float uGrassFadeEnd;
  uniform vec3  uPlayerPos;

  #ifdef USE_SHADOWMAP
    varying vec4 vGrassShCoord[ GRASS_SHADOW_TAPS ];
  #endif

  uniform vec4  uRocks[ MAX_ROCKS ];
  uniform int   uRockCount;
  uniform float uRockRadiusMul;
  uniform float uRockFalloff;
  uniform float uRockFlatten;
  uniform float uRockBend;
`;

const GRASS_BLADE_VERTEX = /* glsl */ `
  #include <begin_vertex>

  vec2 baseXZ = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz;
  vDirt = groundDirt(baseXZ);
  vPatch = _gmFbm(baseXZ * uPatchScale);

  float rockInfl = 0.0;
  vec2  rockAway = vec2(1.0, 0.0);
  for (int i = 0; i < MAX_ROCKS; i++) {
    if (i >= uRockCount) break;
    vec4  rock = uRocks[i];
    vec2  d    = baseXZ - rock.xz;
    float dist = length(d);
    float rad  = rock.w * uRockRadiusMul;
    float infl = 1.0 - smoothstep(rad, rad + uRockFalloff, dist);
    if (infl > rockInfl) {
      rockInfl = infl;
      rockAway = dist > 1e-4 ? d / dist : vec2(1.0, 0.0);
    }
  }
  vRockInfl = rockInfl;

  float _gDist = length(baseXZ - uPlayerPos.xz);
  float _distFade = 1.0 - smoothstep(uGrassFadeStart, uGrassFadeEnd, _gDist);
  float shrink = (1.0 - uDirtCut * vDirt) * (1.0 - uRockFlatten * rockInfl) * _distFade;
  transformed.y *= shrink;

  vBH = position.y * shrink;
  float hMask = vBH * vBH;

  vec3 wPos = (instanceMatrix * vec4(position, 1.0)).xyz;
  vWorldPos = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;

  float primary = sin(dot(wPos.xz, uWindDir) * uWindFreq + uTime * uWindSpeed);
  float second  = sin(dot(wPos.xz, uWindDir) * uWindFreq * 2.6 + uTime * uWindSpeed * 1.8 + 1.3) * 0.35;
  vec2  perp    = vec2(-uWindDir.y, uWindDir.x);
  float turb    = sin(dot(wPos.xz, perp) * uWindFreq * 1.9 + uTime * uWindSpeed * 0.7 + 2.6) * uWindTurb;
  float swing   = (primary + second + turb) * uWindStrength * hMask;
  float lean    = uWindLean * hMask;

  mat3 instRot = mat3(
    normalize(vec3(instanceMatrix[0])),
    normalize(vec3(instanceMatrix[1])),
    normalize(vec3(instanceMatrix[2]))
  );
  vec3 windWrong = vec3(uWindDir.x, 0.0, uWindDir.y);
  vec3 windRight = transpose(instRot) * windWrong;
  vec3 windLocal = mix(windWrong, windRight, uWindFixLocal);
  transformed += windLocal * (swing + lean);

  if (rockInfl > 0.001) {
    vec3 awayLocal = transpose(instRot) * vec3(rockAway.x, 0.0, rockAway.y);
    transformed += awayLocal * (uRockBend * rockInfl * hMask);
  }

  vBladeN = normalize(mat3(modelMatrix) * instRot * normal);
`;

const GRASS_SHADOW_VERTEX = /* glsl */ `
  #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP )
    vec4 worldPosition = vec4( 1e6, 1e6, 1e6, 1.0 );
  #endif

  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    vec3 _shBase = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
    vec3 _shTip  = ( modelMatrix * instanceMatrix * vec4( 0.0, 1.0, 0.0, 1.0 ) ).xyz;
    vec3 _shCenter = mix( _shBase, _shTip, uShadowSampleY );

    float _rot = fract( sin( dot( _shBase.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.2831853;

    for ( int _k = 0; _k < GRASS_SHADOW_TAPS; _k++ ) {
      float _a   = _rot + 6.2831853 * ( float( _k ) + 0.5 ) / float( GRASS_SHADOW_TAPS );
      vec2  _off = vec2( cos( _a ), sin( _a ) ) * uShadowRadius;
      vGrassShCoord[ _k ] = directionalShadowMatrix[ 0 ] * vec4( _shCenter + vec3( _off.x, 0.0, _off.y ), 1.0 );
    }
  #endif
`;

const DEBUG_FRAGMENT_UNIFORMS = /* glsl */ `
  varying float vRockInfl;
  uniform int   uDebugChannel;
`;

const DEBUG_VIEW_FRAGMENT = /* glsl */ `
  if ( uDebugChannel == 1 ) {
    gl_FragColor.rgb = vec3( vBH );
  } else if ( uDebugChannel == 2 ) {
    gl_FragColor.rgb = vec3( vDirt );
  } else if ( uDebugChannel == 3 ) {
    gl_FragColor.rgb = vec3( vRockInfl );
  } else if ( uDebugChannel == 4 ) {
    gl_FragColor.rgb = vec3( _shadow );
  } else if ( uDebugChannel == 5 ) {
    gl_FragColor.rgb = _trans;
  } else if ( uDebugChannel == 6 ) {
    gl_FragColor.rgb = normalize( vBladeN ) * 0.5 + 0.5;
  }
`;

function bladeHalfWidth(t) {
  return 0.5 * Math.pow(1 - t, 1.2);
}

export function makeBladeGeometry(segments = 3) {
  const seg = Math.max(1, Math.round(segments));
  const positions = new Float32Array((seg * 2 + 1) * 3);
  for (let i = 0; i < seg; i++) {
    const t = i / seg;
    const w = bladeHalfWidth(t);
    positions[i * 6 + 0] = -w;
    positions[i * 6 + 1] = t;
    positions[i * 6 + 3] = w;
    positions[i * 6 + 4] = t;
  }
  positions[seg * 6 + 1] = 1;

  const indices = [];
  for (let i = 0; i < seg - 1; i++) {
    const l = i * 2;
    const r = l + 1;
    const nl = l + 2;
    const nr = l + 3;
    indices.push(l, nl, r, r, nl, nr);
  }
  const lastL = (seg - 1) * 2;
  indices.push(lastL, seg * 2, lastL + 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createGrassBladeUniforms() {
  return {
    uTime: { value: 0 },

    uWindStrength: { value: 0.12 },
    uWindSpeed: { value: 1.4 },
    uWindFreq: { value: 0.45 },
    uWindTurb: { value: 0.3 },
    uWindLean: { value: 0.35 },
    uWindDir: { value: new THREE.Vector2(1, 0.35).normalize() },

    // Tuned to blend smoothly with the voxel Grass Block top texture (#62a040)
    uGrassBottom: { value: new THREE.Color('#4f862c') },
    uGrassTop: { value: new THREE.Color('#86c232') },
    uBrightness: { value: 0.95 },
    uGradStart: { value: 0.12 },
    uGradEnd: { value: 1.0 },
    uGradPower: { value: 1.5 },

    uPatchLush: { value: new THREE.Color('#5a9830') },
    uPatchDry: { value: new THREE.Color('#b0aa44') },
    uPatchStrength: { value: 0.28 },
    uPatchScale: { value: 0.12 },
    uPatchBias: { value: 1.6 },

    uShadowStrength: { value: 0.55 },
    uShadowSamples: { value: 4 },
    uShadowSampleY: { value: 0.4 },
    uShadowRadius: { value: 0.3 },

    uDirtColor: { value: new THREE.Color('#86624a') },
    uDirtScale: { value: 0.4 },
    uDirtCoverage: { value: 0.0 },
    uDirtSoftness: { value: 0.06 },
    uDirtWarp: { value: 0.2 },
    uDirtCut: { value: 1.0 },
    uDirtBlend: { value: 0.8 },

    uRocks: {
      value: Array.from({ length: MAX_ROCKS }, () => new THREE.Vector4())
    },
    uRockCount: { value: 0 },
    uRockRadiusMul: { value: 1.0 },
    uRockFalloff: { value: 0.35 },
    uRockFlatten: { value: 0.85 },
    uRockBend: { value: 0.25 },

    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uTransColor: { value: new THREE.Color('#c1e54d') },
    uTransStrength: { value: 1.1 },
    uTransPower: { value: 3.0 },
    uTransTip: { value: 0.6 },
    uTransShadow: { value: 1.0 },

    uDebugChannel: { value: 0 },
    uWindFixLocal: { value: 1 },
    uGrassFadeStart: { value: 24.0 },
    uGrassFadeEnd: { value: 34.0 },
    uPlayerPos: { value: new THREE.Vector3() }
  };
}

export function makeBladeMaterial(u) {
  const mat = new THREE.MeshLambertMaterial({
    side: THREE.DoubleSide,
    transparent: false,
    depthWrite: true
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      #define MAX_ROCKS ${MAX_ROCKS}
      #define GRASS_SHADOW_TAPS ${MAX_SHADOW_TAPS}
      ${GROUND_MASK_UNIFORMS}
      ${GROUND_MASK_GLSL}
      ${GRASS_BLADE_UNIFORMS}`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      GRASS_BLADE_VERTEX
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      GRASS_SHADOW_VERTEX
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
      transformedNormal = normalize( mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ) );`
    );

    shader.fragmentShader =
      `#define GRASS_SHADOW_TAPS ${MAX_SHADOW_TAPS}
      varying float vBH;
      varying vec3  vWorldPos;
      varying vec3  vBladeN;
      varying float vDirt;
      varying float vPatch;
      ${DEBUG_FRAGMENT_UNIFORMS}
      uniform vec3  uGrassBottom;
      uniform vec3  uGrassTop;
      uniform float uBrightness;
      uniform float uGradStart;
      uniform float uGradEnd;
      uniform float uGradPower;
      uniform vec3  uDirtColor;
      uniform float uDirtBlend;
      uniform vec3  uPatchLush;
      uniform vec3  uPatchDry;
      uniform float uPatchStrength;
      uniform float uPatchBias;
      uniform int   uShadowSamples;
      uniform float uShadowStrength;
      uniform vec3  uSunDir;
      uniform vec3  uSunColor;
      uniform vec3  uTransColor;
      uniform float uTransStrength;
      uniform float uTransPower;
      uniform float uTransTip;
      uniform float uTransShadow;
      #ifdef USE_SHADOWMAP
        varying vec4 vGrassShCoord[ GRASS_SHADOW_TAPS ];
      #endif\n` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
      normal = normalize( mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 ) );`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      `float _gT = clamp( ( vBH - uGradStart ) / max( uGradEnd - uGradStart, 0.001 ), 0.0, 1.0 );
      _gT = pow( _gT, uGradPower );
      vec3 _bladeCol = mix( uGrassBottom, uGrassTop, _gT );

      float _pt = pow( clamp( vPatch, 0.0, 1.0 ), uPatchBias );
      _bladeCol = mix( _bladeCol, mix( uPatchLush, uPatchDry, _pt ), uPatchStrength );
      _bladeCol = mix( _bladeCol, uDirtColor, vDirt * uDirtBlend );

      vec4 diffuseColor = vec4( _bladeCol * uBrightness, opacity );`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
      {
        float _shadow = 1.0;
        #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
          DirectionalLightShadow _dls = directionalLightShadows[ 0 ];
          float _sSum = 0.0;
          int   _sN   = 0;
          for ( int _k = 0; _k < GRASS_SHADOW_TAPS; _k++ ) {
            if ( _k >= uShadowSamples ) break;
            _sSum += getShadow(
              directionalShadowMap[ 0 ],
              _dls.shadowMapSize,
              _dls.shadowIntensity,
              _dls.shadowBias,
              _dls.shadowRadius,
              vGrassShCoord[ _k ]
            );
            _sN++;
          }
          _shadow = _sSum / float( max( _sN, 1 ) );
        #endif

        gl_FragColor.rgb *= ( 1.0 - uShadowStrength * ( 1.0 - _shadow ) );

        vec3  _L    = normalize( uSunDir );
        vec3  _V    = normalize( cameraPosition - vWorldPos );
        float _back = pow( max( dot( _V, -_L ), 0.0 ), uTransPower );
        float _thin = mix( 1.0, vBH, uTransTip );
        float _edge = 1.0 - abs( dot( normalize( vBladeN ), _L ) );
        float _sh   = mix( 1.0, _shadow, uTransShadow );

        vec3 _trans = uTransColor * uSunColor * uTransStrength
                    * _back * _thin * _edge * _sh;

        gl_FragColor.rgb += _trans;

        ${DEBUG_VIEW_FRAGMENT}
      }`
    );
  };

  return mat;
}

function hashBlockSeed(wx, wy, wz) {
  let h =
    Math.imul(wx | 0, 374761393) ^
    Math.imul(wy | 0, 668265263) ^
    Math.imul(wz | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Manages the shared stylized grass blade geometry, shader material, uniforms,
 * and per-chunk InstancedMesh scattering for exposed Grass Cubes.
 */
export class GrassBlades {
  constructor(options = {}) {
    this.bladesPerBlock = options.bladesPerBlock ?? 14;
    this.minWidth = options.minWidth ?? 0.055;
    this.maxWidth = options.maxWidth ?? 0.085;
    this.minLength = options.minLength ?? 0.18;
    this.maxLength = options.maxLength ?? 0.34;
    this.tiltMax = options.tiltMax ?? 0.18;

    this.uniforms = createGrassBladeUniforms();
    this.geometry = makeBladeGeometry(options.segments ?? 3);
    this.material = makeBladeMaterial(this.uniforms);

    this._dummy = new THREE.Object3D();
    this._sunPos = new THREE.Vector3();
    this._sunTarget = new THREE.Vector3();
  }

  /**
   * Builds an InstancedMesh of grass blades covering the top face of each
   * exposed Grass Cube in `grassTops` (flat [wx, topY, wz, ...] array).
   */
  buildChunkMesh(grassTops) {
    const blockCount = grassTops.length / 3;
    if (blockCount === 0) return null;

    const totalBlades = blockCount * this.bladesPerBlock;
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, totalBlades);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    // Prevent raycasting from hitting individual grass blades
    mesh.raycast = () => {};

    const dummy = this._dummy;
    const wSpan = this.maxWidth - this.minWidth;
    const lSpan = this.maxLength - this.minLength;
    let instanceIdx = 0;

    for (let b = 0; b < blockCount; b++) {
      const wx = grassTops[b * 3];
      const topY = grassTops[b * 3 + 1];
      const wz = grassTops[b * 3 + 2];

      let s = hashBlockSeed(wx, topY, wz) || 1;
      const rng = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };

      for (let i = 0; i < this.bladesPerBlock; i++) {
        const px = wx + 0.04 + rng() * 0.92;
        const pz = wz + 0.04 + rng() * 0.92;
        // Sink base slightly into the cube top so sloped/tilted blades never float
        dummy.position.set(px, topY - 0.01, pz);
        dummy.rotation.set(
          (rng() - 0.5) * 2 * this.tiltMax,
          rng() * Math.PI * 2,
          (rng() - 0.5) * this.tiltMax * 0.5
        );
        dummy.scale.set(
          this.minWidth + rng() * wSpan,
          this.minLength + rng() * lSpan,
          1
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(instanceIdx++, dummy.matrix);
      }
    }

    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  update(dt) {
    if (dt > 0) {
      this.uniforms.uTime.value += dt;
    }
  }

  syncEnvironment(sunLight, rainAmount = 0) {
    if (sunLight) {
      sunLight.getWorldPosition(this._sunPos);
      sunLight.target.getWorldPosition(this._sunTarget);
      this.uniforms.uSunDir.value.subVectors(this._sunPos, this._sunTarget).normalize();
      this.uniforms.uSunColor.value
        .copy(sunLight.color)
        .multiplyScalar(sunLight.intensity);
    }

    const storm = Math.max(0, Math.min(1, rainAmount));
    this.uniforms.uWindStrength.value = 0.12 + storm * 0.16;
    this.uniforms.uWindSpeed.value = 1.4 + storm * 0.9;
  }
}
