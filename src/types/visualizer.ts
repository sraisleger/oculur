export type PortalShape = 'circle' | 'arch' | 'rect' | 'eclipse';

export type ShaderTerrainStyle =
  | 'fjord'
  | 'cavern'
  | 'monolith'
  | 'archipelago'
  | 'nebula'
  | 'aurora_ridge'
  | 'crystalline_ocean'
  | 'volcanic_basin';

export interface WaypointPalette {
  skyTop: string;
  skyHorizon: string;
  terrainPrimary: string;
  terrainRim: string;
  accentGlow: string;
  fogColor: string;
}

export interface WaypointReactivity {
  bassDisplacement: number;
  midWaveSpeed: number;
  trebleShimmer: number;
  zoomAcceleration: number;
  parallaxDepth: number;
  mistDensity: number;
}

export interface WaypointNode {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  atmosphericNote: string;
  imageUrl: string | null;
  shaderStyle: ShaderTerrainStyle;
  portalShape: PortalShape;
  /** Normalized UV coordinates (0..1, bottom-left origin) */
  portalCenter: { x: number; y: number };
  /** Normalized portal half-size in UV height space */
  portalRadius: number;
  palette: WaypointPalette;
  reactivity: WaypointReactivity;
  source: 'curated' | 'ai-composed';
  prompt?: string;
}

export interface AudioSpectralData {
  subBass: number;
  bass: number;
  lowMid: number;
  highMid: number;
  treble: number;
  energy: number;
  beatImpulse: number;
  centroid: number;
  spectrumBins: Float32Array;
  waveform: Float32Array;
}

export type AudioSourceMode = 'synth' | 'file' | 'microphone';

export type JourneyPacing = 'contemplative' | 'balanced' | 'kinetic';

export interface TrackPreset {
  id: string;
  title: string;
  composer: string;
  bpm: number;
  durationSeconds: number;
  moodDescription: string;
  rootMidi: number;
  scaleIntervals: number[];
}

export interface EngineTelemetry {
  worldDepth: number;
  activeNodeIndex: number;
  childNodeIndex: number;
  localProgress: number;
  renderedNodeIndices: number[];
  culledCount: number;
  instantZoomVelocity: number;
  fps: number;
}
