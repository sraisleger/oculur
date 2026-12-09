import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type {
  AudioSpectralData,
  EngineTelemetry,
  JourneyPacing,
  ShaderTerrainStyle,
  WaypointNode,
} from '../types/visualizer';
import {
  landscapePortalFragmentShader,
  landscapePortalVertexShader,
  spectralParticleFragmentShader,
  spectralParticleVertexShader,
} from './PortalShaders';

interface SceneGraphEngineProps {
  waypoints: WaypointNode[];
  sampleAudio: () => AudioSpectralData;
  isPlaying: boolean;
  pacing: JourneyPacing;
  isDepthLocked: boolean;
  targetJumpDepth: number | null;
  onJumpComplete: () => void;
  onTelemetry: (telemetry: EngineTelemetry) => void;
}

const STYLE_TO_INT: Record<ShaderTerrainStyle, number> = {
  fjord: 0,
  cavern: 1,
  monolith: 2,
  archipelago: 3,
  nebula: 4,
  aurora_ridge: 5,
  crystalline_ocean: 6,
  volcanic_basin: 7,
};

const PORTAL_TO_INT = {
  circle: 0,
  arch: 1,
  rect: 2,
  eclipse: 3,
};

const PACING_MULTIPLIER: Record<JourneyPacing, number> = {
  contemplative: 0.042,
  balanced: 0.072,
  kinetic: 0.115,
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createUniforms() {
  return {
    uTexture: { value: null as THREE.Texture | null },
    uHasTexture: { value: 0 },
    uTime: { value: 0 },
    uLocalProgress: { value: 0 },
    uLayerOpacity: { value: 1 },
    uIsBottom: { value: 0 },
    uHazeAmount: { value: 0 },
    uHazeColor: { value: new THREE.Color('#19222C') },
    uUseTextureAlpha: { value: 0 },

    uSubBass: { value: 0 },
    uBass: { value: 0 },
    uLowMid: { value: 0 },
    uHighMid: { value: 0 },
    uTreble: { value: 0 },
    uEnergy: { value: 0 },
    uBeat: { value: 0 },

    uPortalCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uPortalRadius: { value: 0.14 },
    uPortalShape: { value: 0 },

    uShaderStyle: { value: 0 },
    uSkyTop: { value: new THREE.Color('#121926') },
    uSkyHorizon: { value: new THREE.Color('#C98F5B') },
    uTerrainPrimary: { value: new THREE.Color('#0F131A') },
    uTerrainRim: { value: new THREE.Color('#79B3A9') },
    uAccentGlow: { value: new THREE.Color('#E2B86B') },
    uFogColor: { value: new THREE.Color('#18212E') },
    uAspect: { value: 16 / 9 },

    uBassDisp: { value: 0.7 },
    uMidWave: { value: 0.6 },
    uTrebleShimmer: { value: 0.7 },
    uParallaxDepth: { value: 0.8 },
    uMistDensity: { value: 0.5 },
  };
}

export const SceneGraphEngine: React.FC<SceneGraphEngineProps> = ({
  waypoints,
  sampleAudio,
  isPlaying,
  pacing,
  isDepthLocked,
  targetJumpDepth,
  onJumpComplete,
  onTelemetry,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglUnsupported, setWebglUnsupported] = useState(false);

  // Latest props kept in refs so RAF loop never tears down Three.js context
  const waypointsRef = useRef(waypoints);
  waypointsRef.current = waypoints;
  const sampleAudioRef = useRef(sampleAudio);
  sampleAudioRef.current = sampleAudio;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const pacingRef = useRef(pacing);
  pacingRef.current = pacing;
  const isDepthLockedRef = useRef(isDepthLocked);
  isDepthLockedRef.current = isDepthLocked;
  const targetJumpRef = useRef(targetJumpDepth);
  targetJumpRef.current = targetJumpDepth;
  const onJumpCompleteRef = useRef(onJumpComplete);
  onJumpCompleteRef.current = onJumpComplete;
  const onTelemetryRef = useRef(onTelemetry);
  onTelemetryRef.current = onTelemetry;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglUnsupported(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setClearColor(0x08090c, 1);
    renderer.domElement.className = 'block w-full h-full';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      45,
      Math.max(0.1, container.clientWidth / Math.max(1, container.clientHeight)),
      0.1,
      100
    );
    camera.position.set(0, 0, 5.0);

    // Texture cache & transparent PNG alpha detection cache
    const textureLoader = new THREE.TextureLoader();
    const textureCache = new Map<string, THREE.Texture>();
    const alphaCache = new Map<string, boolean>();
    const loadingTextures = new Set<string>();

    const detectImageAlpha = (img: HTMLImageElement): boolean => {
      try {
        const probe = document.createElement('canvas');
        probe.width = 32;
        probe.height = 32;
        const ctx = probe.getContext('2d');
        if (!ctx) return false;
        ctx.drawImage(img, 0, 0, 32, 32);
        const pixels = ctx.getImageData(0, 0, 32, 32).data;
        for (let i = 3; i < pixels.length; i += 4) {
          if (pixels[i] < 245) return true;
        }
      } catch {
        return false;
      }
      return false;
    };

    const getTextureForUrl = (url: string | null): { texture: THREE.Texture | null; hasAlpha: boolean } => {
      if (!url) return { texture: null, hasAlpha: false };
      const cached = textureCache.get(url);
      if (cached) {
        return { texture: cached, hasAlpha: alphaCache.get(url) ?? false };
      }
      if (!loadingTextures.has(url)) {
        loadingTextures.add(url);
        textureLoader.load(
          url,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.magFilter = THREE.LinearFilter;
            tex.generateMipmaps = true;
            textureCache.set(url, tex);
            const imgEl = tex.image as HTMLImageElement | undefined;
            alphaCache.set(url, imgEl ? detectImageAlpha(imgEl) : false);
          },
          undefined,
          () => {
            loadingTextures.delete(url);
          }
        );
      }
      return { texture: null, hasAlpha: false };
    };

    // Pre-warm initial waypoint textures
    waypointsRef.current.forEach((wp) => {
      if (wp.imageUrl) getTextureForUrl(wp.imageUrl);
    });

    // Three active scene-graph planes in the single WebGL engine (Parent -> Child -> Grandchild):
    // All distant nodes beyond Grandchild are culled cleanly.
    const planeGeo = new THREE.PlaneGeometry(1, 1, 24, 24);

    const parentMat = new THREE.ShaderMaterial({
      vertexShader: landscapePortalVertexShader,
      fragmentShader: landscapePortalFragmentShader,
      uniforms: createUniforms(),
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const childMat = new THREE.ShaderMaterial({
      vertexShader: landscapePortalVertexShader,
      fragmentShader: landscapePortalFragmentShader,
      uniforms: createUniforms(),
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const grandchildMat = new THREE.ShaderMaterial({
      vertexShader: landscapePortalVertexShader,
      fragmentShader: landscapePortalFragmentShader,
      uniforms: createUniforms(),
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });

    const grandchildMesh = new THREE.Mesh(planeGeo, grandchildMat);
    grandchildMesh.renderOrder = 1;
    const childMesh = new THREE.Mesh(planeGeo, childMat);
    childMesh.renderOrder = 2;
    const parentMesh = new THREE.Mesh(planeGeo, parentMat);
    parentMesh.renderOrder = 3;

    scene.add(grandchildMesh);
    scene.add(childMesh);
    scene.add(parentMesh);

    // 3D Volumetric Spectral Particle Field flowing through portal depth
    const particleCount = 720;
    const pPositions = new Float32Array(particleCount * 3);
    const pScales = new Float32Array(particleCount);
    const pPhases = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      const r = 0.25 + Math.random() * 2.8;
      const theta = Math.random() * Math.PI * 2;
      pPositions[i * 3] = Math.cos(theta) * r * 1.4;
      pPositions[i * 3 + 1] = Math.sin(theta) * r;
      pPositions[i * 3 + 2] = -Math.random() * 14.0;
      pScales[i] = 0.6 + Math.random() * 1.8;
      pPhases[i] = Math.random();
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    particleGeo.setAttribute('aScale', new THREE.BufferAttribute(pScales, 1));
    particleGeo.setAttribute('aPhase', new THREE.BufferAttribute(pPhases, 1));

    const particleMat = new THREE.ShaderMaterial({
      vertexShader: spectralParticleVertexShader,
      fragmentShader: spectralParticleFragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uBeat: { value: 0 },
        uTreble: { value: 0 },
        uColor: { value: new THREE.Color('#E2B86B') },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const particlePoints = new THREE.Points(particleGeo, particleMat);
    particlePoints.renderOrder = 4;
    scene.add(particlePoints);

    // Helper to compute cover dimensions for 16:9 plane at camera z=5
    const getPlaneCoverSize = () => {
      const vFovRad = THREE.MathUtils.degToRad(camera.fov);
      const frustumH = 2 * camera.position.z * Math.tan(vFovRad / 2);
      const frustumW = frustumH * camera.aspect;
      const targetAspect = 16 / 9;
      if (camera.aspect > targetAspect) {
        return { width: frustumW, height: frustumW / targetAspect };
      }
      return { width: frustumH * targetAspect, height: frustumH };
    };

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    const applyNodeUniforms = (
      mat: THREE.ShaderMaterial,
      node: WaypointNode,
      audio: AudioSpectralData,
      time: number,
      localProgress: number,
      opacity: number,
      isBottom: boolean,
      hazeAmount: number,
      hazeHex: string
    ) => {
      const u = mat.uniforms;
      const { texture, hasAlpha } = getTextureForUrl(node.imageUrl);
      u.uTexture.value = texture;
      u.uHasTexture.value = texture ? 1.0 : 0.0;
      u.uUseTextureAlpha.value = hasAlpha ? 1.0 : 0.0;
      u.uTime.value = time;
      u.uLocalProgress.value = localProgress;
      u.uLayerOpacity.value = opacity;
      u.uIsBottom.value = isBottom ? 1.0 : 0.0;
      u.uHazeAmount.value = hazeAmount;
      u.uHazeColor.value.set(hazeHex);

      u.uSubBass.value = audio.subBass;
      u.uBass.value = audio.bass;
      u.uLowMid.value = audio.lowMid;
      u.uHighMid.value = audio.highMid;
      u.uTreble.value = audio.treble;
      u.uEnergy.value = audio.energy;
      u.uBeat.value = audio.beatImpulse;

      u.uPortalCenter.value.set(node.portalCenter.x, node.portalCenter.y);
      u.uPortalRadius.value = node.portalRadius;
      u.uPortalShape.value = PORTAL_TO_INT[node.portalShape];

      u.uShaderStyle.value = STYLE_TO_INT[node.shaderStyle];
      u.uSkyTop.value.set(node.palette.skyTop);
      u.uSkyHorizon.value.set(node.palette.skyHorizon);
      u.uTerrainPrimary.value.set(node.palette.terrainPrimary);
      u.uTerrainRim.value.set(node.palette.terrainRim);
      u.uAccentGlow.value.set(node.palette.accentGlow);
      u.uFogColor.value.set(node.palette.fogColor);
      u.uAspect.value = 16 / 9;

      u.uBassDisp.value = node.reactivity.bassDisplacement;
      u.uMidWave.value = node.reactivity.midWaveSpeed;
      u.uTrebleShimmer.value = node.reactivity.trebleShimmer;
      u.uParallaxDepth.value = node.reactivity.parallaxDepth;
      u.uMistDensity.value = node.reactivity.mistDensity;
    };

    let rafId = 0;
    let worldDepth = 0;
    let elapsedTime = 0;
    let lastFrameTime = performance.now();
    let lastTelemetryTime = 0;
    let fpsAccumulator = 0;
    let fpsFrames = 0;
    let currentFps = 60;
    let smoothZoomVel = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
      lastFrameTime = now;

      fpsAccumulator += dt;
      fpsFrames++;
      if (fpsAccumulator >= 0.5) {
        currentFps = Math.round(fpsFrames / fpsAccumulator);
        fpsAccumulator = 0;
        fpsFrames = 0;
      }

      const nodes = waypointsRef.current;
      if (nodes.length === 0) return;

      const audio = sampleAudioRef.current();
      const motionScale = prefersReducedMotion ? 0.15 : 1.0;
      elapsedTime += dt * (0.65 + audio.energy * 0.55) * motionScale;

      const count = nodes.length;
      const currentActiveIdx = ((Math.floor(worldDepth) % count) + count) % count;
      const activeNode = nodes[currentActiveIdx];

      // Handle smooth jump if user clicked a waypoint node on the rail
      const jumpTarget = targetJumpRef.current;
      let instantVelocity = 0;

      if (jumpTarget !== null) {
        const diff = jumpTarget - worldDepth;
        if (Math.abs(diff) < 0.004) {
          worldDepth = jumpTarget;
          onJumpCompleteRef.current();
        } else {
          const step = diff * Math.min(1, dt * 5.2);
          worldDepth += step;
          instantVelocity = Math.abs(step / Math.max(0.001, dt));
        }
      } else if (!isDepthLockedRef.current && !prefersReducedMotion) {
        // Music-driven autonomous camera velocity (no manual zoom hijacking)
        const baseRate = PACING_MULTIPLIER[pacingRef.current];
        const musicalBoost = isPlayingRef.current
          ? (0.45 + audio.energy * 1.45 + audio.beatImpulse * 1.15) * activeNode.reactivity.zoomAcceleration
          : 0.16; // slow contemplative ambient drift while paused
        instantVelocity = baseRate * musicalBoost;
        worldDepth += instantVelocity * dt;
      }

      smoothZoomVel = smoothZoomVel * 0.88 + instantVelocity * 0.12;

      // Compute active Parent, Child, and Culled counts in hierarchical tree
      const activeIdx = ((Math.floor(worldDepth) % count) + count) % count;
      const childIdx = (activeIdx + 1) % count;
      const grandchildIdx = (activeIdx + 2) % count;
      const localProgress = worldDepth - Math.floor(worldDepth);

      const parentNode = nodes[activeIdx];
      const childNode = nodes[childIdx];
      const grandchildNode = nodes[grandchildIdx];
      const lookaheadIdx = (activeIdx + 3) % count;

      // Pre-warm textures ahead of camera depth
      if (grandchildNode?.imageUrl) getTextureForUrl(grandchildNode.imageUrl);
      if (nodes[lookaheadIdx]?.imageUrl) getTextureForUrl(nodes[lookaheadIdx].imageUrl);

      const { width: planeW, height: planeH } = getPlaneCoverSize();

      const getMaxExtent = (node: WaypointNode) =>
        node.portalShape === 'rect' ? node.portalRadius * 1.15 : node.portalRadius;

      const getMinHalfSpan = (node: WaypointNode) =>
        node.portalShape === 'rect' ? node.portalRadius * 0.68 : node.portalRadius;

      // Pure zoom magnification so Parent's physical doorway clears all 4 corners of 16:9 without fake hole expansion
      const parentTargetScale = 1.15 / Math.max(0.05, getMinHalfSpan(parentNode));
      const parentScale = Math.pow(parentTargetScale, localProgress);

      // Child starts sized to fill Parent's portal cutout completely from p=0.0 and arrives smoothly at 1.0
      const childStartScale = Math.min(0.65, Math.max(0.16, getMaxExtent(parentNode) * 2.18));
      const childScale = Math.pow(childStartScale, 1.0 - localProgress);

      // Grandchild sits pre-embedded inside Child's vanishing point for a pixel-identical p=1.0 handoff
      const grandchildStartScale = Math.min(0.65, Math.max(0.16, getMaxExtent(childNode) * 2.18));
      const grandchildScale = childScale * grandchildStartScale;

      const offParentX = (parentNode.portalCenter.x - 0.5) * planeW;
      const offParentY = (parentNode.portalCenter.y - 0.5) * planeH;
      const offChildX = (childNode.portalCenter.x - 0.5) * planeW;
      const offChildY = (childNode.portalCenter.y - 0.5) * planeH;

      const alignParent = smoothstep(0.0, 0.42, localProgress);

      // Subtle music-reactive camera sway
      const camDriftX = Math.sin(elapsedTime * 0.55) * 0.03 * (0.3 + audio.lowMid) * motionScale;
      const camDriftY = Math.cos(elapsedTime * 0.42) * 0.02 * (0.3 + audio.highMid) * motionScale;
      camera.position.x = camDriftX;
      camera.position.y = camDriftY;
      camera.fov = 45 + audio.beatImpulse * 1.3 * motionScale;
      camera.updateProjectionMatrix();

      // Parent plane
      const parentPosX = -offParentX * parentScale * alignParent;
      const parentPosY = -offParentY * parentScale * alignParent;
      parentMesh.scale.set(planeW * parentScale, planeH * parentScale, 1);
      parentMesh.position.set(parentPosX, parentPosY, 0);

      // Child plane embedded directly inside Parent's portal aperture from frame 1
      const childPosX = offParentX * parentScale * (1 - alignParent);
      const childPosY = offParentY * parentScale * (1 - alignParent);
      childMesh.scale.set(planeW * childScale, planeH * childScale, 1);
      childMesh.position.set(childPosX, childPosY, -0.04);

      // Grandchild plane embedded inside Child's portal aperture
      const grandchildPosX = childPosX + offChildX * childScale;
      const grandchildPosY = childPosY + offChildY * childScale;
      grandchildMesh.scale.set(planeW * grandchildScale, planeH * grandchildScale, 1);
      grandchildMesh.position.set(grandchildPosX, grandchildPosY, -0.08);

      // Parent remains 100% opaque until its physical portal walls have passed all 4 screen corners
      const parentOpacity = 1.0 - smoothstep(0.92, 1.0, localProgress);

      // Whisper-light atmospheric depth haze that clears early (by p=0.35) so embedded scenes read vividly
      const childHaze = 0.14 * (1.0 - smoothstep(0.0, 0.35, localProgress));
      const grandchildHaze = 0.24 - 0.1 * smoothstep(0.35, 1.0, localProgress);

      applyNodeUniforms(
        parentMat,
        parentNode,
        audio,
        elapsedTime,
        localProgress,
        parentOpacity,
        false,
        0.0,
        parentNode.palette.fogColor
      );
      applyNodeUniforms(
        childMat,
        childNode,
        audio,
        elapsedTime,
        0.0,
        1.0,
        false,
        childHaze,
        parentNode.palette.fogColor
      );
      applyNodeUniforms(
        grandchildMat,
        grandchildNode,
        audio,
        elapsedTime,
        0.0,
        1.0,
        true,
        grandchildHaze,
        childNode.palette.fogColor
      );

      // Sync volumetric particles with active palette & spectral treble
      particleMat.uniforms.uTime.value = elapsedTime;
      particleMat.uniforms.uEnergy.value = audio.energy;
      particleMat.uniforms.uBeat.value = audio.beatImpulse;
      particleMat.uniforms.uTreble.value = audio.treble;
      particleMat.uniforms.uColor.value.set(parentNode.palette.accentGlow);
      particlePoints.visible = !prefersReducedMotion;

      renderer.render(scene, camera);

      // Throttle React HUD telemetry updates (~12Hz)
      if (now - lastTelemetryTime > 85) {
        lastTelemetryTime = now;
        const renderedIndices = Array.from(new Set([activeIdx, childIdx, grandchildIdx]));
        onTelemetryRef.current({
          worldDepth,
          activeNodeIndex: activeIdx,
          childNodeIndex: childIdx,
          localProgress,
          renderedNodeIndices: renderedIndices,
          culledCount: Math.max(0, count - renderedIndices.length),
          instantZoomVelocity: smoothZoomVel,
          fps: currentFps,
        });
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      planeGeo.dispose();
      parentMat.dispose();
      childMat.dispose();
      grandchildMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
      textureCache.forEach((tex) => tex.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const activeWaypoint = waypoints[0];

  return (
    <div ref={containerRef} className="relative w-full h-full bg-[#08090C] overflow-hidden">
      {(contextLost || webglUnsupported) && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#08090C]/95 p-8 text-center">
          {activeWaypoint?.imageUrl && (
            <img
              src={activeWaypoint.imageUrl}
              alt={activeWaypoint.title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
          )}
          <div className="relative z-10 max-w-md space-y-3 bg-[#0B0D12]/80 backdrop-blur-md border border-white/10 rounded-2xl p-6">
            <h2 className="font-display text-2xl text-[#F4F4F0]">
              {contextLost ? 'Restoring WebGL Viewport' : 'WebGL Rendering Unavailable'}
            </h2>
            <p className="text-sm text-[#9CA3AF]">
              {contextLost
                ? 'The GPU context was interrupted and is re-initializing the scene graph.'
                : 'Your browser does not currently expose a hardware WebGL context for real-time portal shaders.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
