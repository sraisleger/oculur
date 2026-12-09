export const landscapePortalVertexShader = /* glsl */ `
  varying vec2 vUv;
  uniform float uBass;
  uniform float uTime;
  uniform float uBassDisp;

  void main() {
    vUv = uv;
    vec3 pos = position;
    // Subtle organic breathing along depth Z driven by bass energy
    float radial = length(uv - 0.5);
    pos.z += sin(radial * 6.0 - uTime * 1.4) * uBass * 0.035 * uBassDisp;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

export const landscapePortalFragmentShader = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform sampler2D uTexture;
  uniform float uHasTexture;
  uniform float uTime;
  uniform float uLocalProgress;
  uniform float uLayerOpacity;
  uniform float uIsBottom;
  uniform float uHazeAmount;
  uniform vec3 uHazeColor;
  uniform float uUseTextureAlpha;

  // Audio spectral uniforms
  uniform float uSubBass;
  uniform float uBass;
  uniform float uLowMid;
  uniform float uHighMid;
  uniform float uTreble;
  uniform float uEnergy;
  uniform float uBeat;

  // Portal geometry uniforms
  uniform vec2 uPortalCenter;
  uniform float uPortalRadius;
  uniform int uPortalShape; // 0=circle, 1=arch, 2=rect, 3=eclipse

  // Waypoint styling & reactivity uniforms
  uniform int uShaderStyle;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  uniform vec3 uTerrainPrimary;
  uniform vec3 uTerrainRim;
  uniform vec3 uAccentGlow;
  uniform vec3 uFogColor;
  uniform float uAspect;

  uniform float uBassDisp;
  uniform float uMidWave;
  uniform float uTrebleShimmer;
  uniform float uParallaxDepth;
  uniform float uMistDensity;

  // --- Procedural Noise Utilities ---
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = rot * p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  // --- Portal Signed Distance Function (negative = inside portal) ---
  float sdPortal(vec2 uv, vec2 center, float radius, int shape) {
    vec2 p = uv - center;
    p.x *= uAspect;

    if (shape == 0 || shape == 3) {
      return length(p) - radius;
    } else if (shape == 1) {
      float w = radius * 0.78;
      float archH = radius * 0.55;
      if (p.y > 0.0) {
        return length(vec2(p.x, p.y * 0.85)) - w;
      } else {
        vec2 d = abs(vec2(p.x, p.y + archH * 0.45)) - vec2(w, archH * 0.75);
        return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
      }
    } else {
      vec2 halfSize = vec2(radius * 0.68, radius * 1.12);
      vec2 d = abs(p) - halfSize;
      return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.012;
    }
  }

  // --- GPU Procedural Landscape Synthesizer (used for AI-composed waypoints) ---
  vec3 renderProceduralLandscape(vec2 uv) {
    float horizon = 0.42 + uBass * 0.015 * uBassDisp;
    vec2 p = vec2((uv.x - 0.5) * uAspect, uv.y);

    float skyT = smoothstep(horizon - 0.08, 0.98, uv.y);
    vec3 sky = mix(uSkyHorizon, uSkyTop, pow(skyT, 0.72));

    float auroraWave = fbm(vec2(p.x * 1.9 + uTime * 0.05 * uMidWave, uv.y * 3.2 - uTime * 0.03));
    float auroraMask = smoothstep(horizon + 0.04, 0.92, uv.y) * smoothstep(0.45, 0.78, auroraWave);
    sky += uTerrainRim * auroraMask * (0.28 + uTreble * 0.45 * uTrebleShimmer);

    float stars = pow(hash(floor(uv * vec2(380.0, 220.0))), 26.0);
    sky += vec3(0.95, 0.93, 0.88) * stars * smoothstep(horizon + 0.15, 0.95, uv.y) * (0.45 + uTreble * 0.8);

    vec3 col = sky;

    for (int layer = 0; layer < 3; layer++) {
      float fl = float(layer);
      float freq = 1.6 + fl * 1.4;
      float seed = fl * 13.7 + float(uShaderStyle) * 4.1;
      float parallax = (uTime * 0.012 + uLowMid * 0.04) * (0.3 + fl * 0.35);
      float ridge = fbm(vec2(p.x * freq + seed + parallax, seed * 0.5));
      float peakScale = 0.22 - fl * 0.045 + uBass * 0.035 * uBassDisp;
      float ridgeY = horizon + (ridge - 0.42) * peakScale - fl * 0.035;

      float centerDip = exp(-pow(p.x * 2.8, 2.0)) * 0.09;
      ridgeY -= centerDip * (1.0 - fl * 0.25);

      float mask = smoothstep(ridgeY + 0.004, ridgeY - 0.004, uv.y);
      vec3 layerCol = mix(uFogColor, uTerrainPrimary, 0.35 + fl * 0.32);

      float crest = smoothstep(0.022, 0.0, abs(uv.y - ridgeY)) * (0.28 + uEnergy * 0.45);
      layerCol += uTerrainRim * crest * (1.0 - fl * 0.2);

      col = mix(col, layerCol, mask);
    }

    if (uv.y < horizon) {
      float waterDepth = (horizon - uv.y) / horizon;
      float ripple = sin(uv.y * 90.0 - uTime * (1.8 + uMidWave * 2.2) + fbm(uv * 10.0) * 3.0)
                   * (0.002 + uLowMid * 0.009 * uMidWave) * waterDepth;
      vec2 reflUv = vec2(uv.x + ripple, horizon + (horizon - uv.y) * 0.88);
      float reflAurora = fbm(vec2((reflUv.x - 0.5) * uAspect * 1.8, reflUv.y * 3.0));
      vec3 waterCol = mix(uSkyHorizon * 0.55, uTerrainPrimary * 0.8, smoothstep(0.0, 0.85, waterDepth));
      waterCol += uTerrainRim * smoothstep(0.5, 0.82, reflAurora) * 0.18 * (1.0 - waterDepth * 0.6);
      waterCol += uAccentGlow * exp(-abs(p.x) * 4.5) * (0.18 + uBeat * 0.28) * (1.0 - waterDepth * 0.5);
      col = mix(col, waterCol, smoothstep(horizon + 0.006, horizon - 0.006, uv.y));
    }

    float mist = fbm(vec2(uv.x * 3.2 - uTime * 0.03, uv.y * 4.0)) * uMistDensity;
    float mistZone = exp(-pow((uv.y - horizon + 0.04) * 7.5, 2.0));
    col = mix(col, uFogColor * 1.15, clamp(mist * mistZone * (0.55 + uBass * 0.35), 0.0, 0.65));

    float dPortal = sdPortal(uv, uPortalCenter, uPortalRadius, uPortalShape);
    float frameThickness = 0.028 + uBeat * 0.006;
    float frameMask = smoothstep(frameThickness + 0.012, frameThickness * 0.5, dPortal) * step(0.0, dPortal);
    col = mix(col, uTerrainPrimary * 0.72, frameMask * 0.78);

    return col;
  }

  void main() {
    vec2 center = uPortalCenter;

    float swayX = sin(uTime * 0.35) * 0.004 * (0.4 + uLowMid * 0.8);
    float swayY = cos(uTime * 0.27) * 0.003 * (0.4 + uHighMid * 0.7);

    vec2 centeredUv = vUv - center;
    float radialDist = length(centeredUv);
    float breath = 1.0 - (uBass * 0.018 * uBassDisp) * exp(-radialDist * 2.2);
    vec2 sampleUv = center + centeredUv * breath + vec2(swayX, swayY);

    vec3 baseColor;
    float texAlpha = 1.0;
    if (uHasTexture > 0.5) {
      vec4 texSample = texture2D(uTexture, clamp(sampleUv, 0.001, 0.999));
      vec3 texCol = texSample.rgb;

      float luma = dot(texCol, vec3(0.299, 0.587, 0.114));
      vec2 parallaxOffset = vec2(swayX, swayY) * (1.0 - luma) * 1.2 * uParallaxDepth;

      float waterMask = smoothstep(0.46, 0.12, sampleUv.y);
      float rippleWave = sin(sampleUv.y * 115.0 - uTime * (2.2 + uMidWave * 2.5) + sampleUv.x * 18.0)
                       * 0.003 * (0.2 + uLowMid * 1.3 * uMidWave) * waterMask;

      vec2 finalUv = clamp(sampleUv + parallaxOffset + vec2(rippleWave, 0.0), 0.001, 0.999);
      vec4 finalSample = texture2D(uTexture, finalUv);
      baseColor = finalSample.rgb;
      texAlpha = finalSample.a;

      float chromaShift = (0.0008 + uBeat * 0.0026) * smoothstep(0.15, 0.75, radialDist);
      float rCh = texture2D(uTexture, clamp(finalUv + vec2(chromaShift, 0.0), 0.001, 0.999)).r;
      float bCh = texture2D(uTexture, clamp(finalUv - vec2(chromaShift, 0.0), 0.001, 0.999)).b;
      baseColor.r = mix(baseColor.r, rCh, 0.5);
      baseColor.b = mix(baseColor.b, bCh, 0.5);

      float mistNoise = fbm(finalUv * 4.5 + vec2(uTime * 0.03, -uTime * 0.015));
      float mistFactor = mistNoise * uMistDensity * 0.2 * (0.5 + uTreble * uTrebleShimmer);
      baseColor = mix(baseColor, uFogColor * 1.2 + uTerrainRim * 0.12, clamp(mistFactor, 0.0, 0.28));

      baseColor *= 0.95 + uEnergy * 0.14 + uBeat * 0.08;
    } else {
      baseColor = renderProceduralLandscape(sampleUv);
    }

    // --- Fixed Physical Portal Masking (or Native Transparent PNG Alpha) ---
    // No late-stage aperture expansion pop: the portal stays locked to the physical doorway/frame
    // while pure camera zoom carries the walls cleanly past the screen corners.
    float d = sdPortal(sampleUv, center, uPortalRadius, uPortalShape);
    float feather = 0.018;
    float sdfAlpha = smoothstep(-feather * 0.5, feather * 0.5, d);

    float portalAlpha = uIsBottom > 0.5
      ? 1.0
      : (uUseTextureAlpha > 0.5 ? texAlpha : sdfAlpha);

    // Subtle doorway rim occlusion & luminous harmonic halo where the frame meets the embedded scene
    if (uIsBottom < 0.5 && uUseTextureAlpha < 0.5) {
      float innerOcclusion = smoothstep(0.0, 0.024, d) * (1.0 - smoothstep(0.024, 0.068, d));
      baseColor *= 1.0 - innerOcclusion * 0.22 * (1.0 - uLocalProgress);

      float rimGlow = exp(-abs(d) * 56.0);
      float rimIntensity = (0.10 + uBeat * 0.36 + uEnergy * 0.16) * (1.0 - smoothstep(0.75, 1.0, uLocalProgress));
      baseColor += uAccentGlow * rimGlow * rimIntensity;
    }

    // Subtle aerial perspective haze at deep distance, clearing early so embedded worlds look crisp
    if (uHazeAmount > 0.001) {
      baseColor = mix(baseColor, uHazeColor, clamp(uHazeAmount, 0.0, 0.55));
    }

    // Gentle peripheral vignette
    float vig = smoothstep(0.98, 0.28, length(vUv - 0.5));
    baseColor *= mix(0.78, 1.0, vig);

    float finalAlpha = portalAlpha * uLayerOpacity;
    gl_FragColor = vec4(baseColor, clamp(finalAlpha, 0.0, 1.0));
  }
`;

export const spectralParticleVertexShader = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  uniform float uTime;
  uniform float uEnergy;
  uniform float uBeat;
  uniform float uTreble;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    // Continuous forward drift toward camera in cyclic Z tunnel [-14, 1]
    float speed = 0.85 + uEnergy * 2.4 + uBeat * 1.5;
    pos.z = mod(pos.z + uTime * speed + aPhase * 15.0, 15.0) - 14.0;

    // Gentle spiral turbulence
    float angle = uTime * 0.25 + aPhase * 6.2831;
    pos.x += sin(angle + pos.z * 0.25) * (0.12 + uTreble * 0.22);
    pos.y += cos(angle + pos.z * 0.25) * (0.12 + uTreble * 0.22);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = aScale * (18.0 / max(1.0, -mvPosition.z)) * (0.85 + uBeat * 0.65);

    float depthFade = smoothstep(-14.0, -9.0, pos.z) * smoothstep(1.2, -1.2, pos.z);
    vAlpha = depthFade * (0.24 + uTreble * 0.45 + uBeat * 0.25);
  }
`;

export const spectralParticleFragmentShader = /* glsl */ `
  precision mediump float;
  uniform vec3 uColor;
  varying float vAlpha;

  void main() {
    float dist = length(gl_PointCoord - 0.5);
    if (dist > 0.5) discard;
    float soft = pow(1.0 - dist * 2.0, 2.2);
    gl_FragColor = vec4(uColor, soft * vAlpha);
  }
`;
