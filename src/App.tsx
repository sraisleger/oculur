import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, Pause, Play, Unlock, Volume2, VolumeX } from 'lucide-react';
import { AudioEngine, TRACK_PRESETS } from './audio/AudioEngine';
import { AudioSourceDrawer } from './components/AudioSourceDrawer';
import { ArchitectureModal } from './components/ArchitectureModal';
import { ComposeWaypointModal } from './components/ComposeWaypointModal';
import { SceneGraphModal } from './components/SceneGraphModal';
import { DEFAULT_WAYPOINTS } from './data/defaultWaypoints';
import { SceneGraphEngine } from './engine/SceneGraphEngine';
import type {
  AudioSourceMode,
  AudioSpectralData,
  EngineTelemetry,
  JourneyPacing,
  TrackPreset,
  WaypointNode,
} from './types/visualizer';

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function App() {
  const audioEngineRef = useRef<AudioEngine | null>(null);
  if (!audioEngineRef.current) {
    audioEngineRef.current = new AudioEngine();
  }

  const [waypoints, setWaypoints] = useState<WaypointNode[]>(DEFAULT_WAYPOINTS);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioMode, setAudioMode] = useState<AudioSourceMode>('synth');
  const [activePreset, setActivePreset] = useState<TrackPreset>(TRACK_PRESETS[0]);
  const [uploadedTitle, setUploadedTitle] = useState('');
  const [volume, setVolume] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);
  const [pacing, setPacing] = useState<JourneyPacing>('balanced');
  const [isDepthLocked, setIsDepthLocked] = useState(false);
  const [targetJumpDepth, setTargetJumpDepth] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [isSceneGraphOpen, setIsSceneGraphOpen] = useState(false);
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [isAudioDrawerOpen, setIsAudioDrawerOpen] = useState(false);
  const [isArchitectureOpen, setIsArchitectureOpen] = useState(false);

  const [telemetry, setTelemetry] = useState<EngineTelemetry>({
    worldDepth: 0,
    activeNodeIndex: 0,
    childNodeIndex: 1,
    localProgress: 0,
    renderedNodeIndices: [0, 1],
    culledCount: DEFAULT_WAYPOINTS.length - 2,
    instantZoomVelocity: 0,
    fps: 60,
  });

  const [spectralSnapshot, setSpectralSnapshot] = useState<AudioSpectralData | null>(null);
  const [playbackTime, setPlaybackTime] = useState({ current: 0, duration: TRACK_PRESETS[0].durationSeconds });
  const latestSpectralRef = useRef<AudioSpectralData | null>(null);

  useEffect(() => {
    const engine = audioEngineRef.current;
    return () => {
      engine?.dispose();
    };
  }, []);

  const sampleAudio = useCallback(() => {
    const data = audioEngineRef.current!.sampleSpectralData();
    latestSpectralRef.current = data;
    return data;
  }, []);

  const handleTelemetry = useCallback((next: EngineTelemetry) => {
    setTelemetry(next);
    if (latestSpectralRef.current) {
      // Clone small scalar summary + slice of 32 bars for React UI
      setSpectralSnapshot({
        ...latestSpectralRef.current,
        spectrumBins: new Float32Array(latestSpectralRef.current.spectrumBins),
        waveform: new Float32Array(latestSpectralRef.current.waveform),
      });
    }
    if (audioEngineRef.current) {
      setPlaybackTime(audioEngineRef.current.getPlaybackTime());
    }
  }, []);

  const handleTogglePlay = async () => {
    setAudioError(null);
    try {
      const playing = await audioEngineRef.current!.togglePlay();
      setIsPlaying(playing);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Unable to start audio playback.');
    }
  };

  const handleSelectPreset = async (preset: TrackPreset) => {
    setAudioError(null);
    setActivePreset(preset);
    setAudioMode('synth');
    await audioEngineRef.current!.selectPreset(preset, true);
    setIsPlaying(true);
  };

  const handleUploadFile = async (file: File) => {
    setAudioError(null);
    const title = await audioEngineRef.current!.loadAudioFile(file);
    setUploadedTitle(title);
    setAudioMode('file');
    setIsPlaying(true);
  };

  const handleStartMicrophone = async () => {
    setAudioError(null);
    await audioEngineRef.current!.startMicrophone();
    setAudioMode('microphone');
    setIsPlaying(true);
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    setIsMuted(val === 0);
    audioEngineRef.current!.setVolume(val);
  };

  const handleToggleMute = () => {
    if (isMuted) {
      const restored = volume > 0.05 ? volume : 0.8;
      setVolume(restored);
      setIsMuted(false);
      audioEngineRef.current!.setVolume(restored);
    } else {
      setIsMuted(true);
      audioEngineRef.current!.setVolume(0);
    }
  };

  const handleJumpToWaypoint = useCallback(
    (targetIdx: number) => {
      const count = waypoints.length;
      if (count === 0) return;
      const currentCycleBase = Math.floor(telemetry.worldDepth / count) * count;
      let candidate = currentCycleBase + targetIdx;
      // Pick closest equivalent depth cycle so transition glides cleanly
      if (candidate - telemetry.worldDepth < -count / 2) {
        candidate += count;
      } else if (candidate - telemetry.worldDepth > count / 2) {
        candidate -= count;
      }
      setTargetJumpDepth(Math.max(0, candidate));
    },
    [telemetry.worldDepth, waypoints.length]
  );

  const handleWaypointCreated = (newNode: WaypointNode) => {
    const insertIdx = telemetry.activeNodeIndex + 1;
    setWaypoints((prev) => {
      const next = [...prev];
      next.splice(insertIdx, 0, newNode);
      return next.map((wp, i) => ({ ...wp, index: i }));
    });
    // Smoothly glide camera into the newly composed landscape
    const currentCycleBase = Math.floor(telemetry.worldDepth / waypoints.length) * (waypoints.length + 1);
    setTargetJumpDepth(Math.max(0, currentCycleBase + insertIdx));
  };

  const handleReplaceWaypointImage = useCallback((index: number, file: File) => {
    const objectUrl = URL.createObjectURL(file);
    setWaypoints((prev) =>
      prev.map((wp, idx) =>
        idx === index
          ? {
              ...wp,
              imageUrl: objectUrl,
              portalCenter: { x: 0.5, y: 0.5 },
              subtitle: `${file.name.replace(/\.[^/.]+$/, '')} · Custom Layer`,
            }
          : wp
      )
    );
  }, []);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('audio/')) {
      try {
        await handleUploadFile(file);
      } catch (err) {
        setAudioError(err instanceof Error ? err.message : 'Could not load dropped audio file.');
      }
    }
  };

  const activeWaypoint = waypoints[telemetry.activeNodeIndex] ?? waypoints[0];
  const childWaypoint = waypoints[telemetry.childNodeIndex] ?? waypoints[0];

  const activeTrackLabel = useMemo(() => {
    if (audioMode === 'file') return uploadedTitle || 'Uploaded Audio';
    if (audioMode === 'microphone') return 'Live Microphone Input';
    return activePreset.title;
  }, [activePreset.title, audioMode, uploadedTitle]);

  const activeTrackMeta = useMemo(() => {
    if (audioMode === 'file') return 'Local Audio File';
    if (audioMode === 'microphone') return 'Live Spectral Feed';
    return `${activePreset.bpm} BPM`;
  }, [activePreset.bpm, audioMode]);

  const spectrumBars = useMemo(() => {
    const bins = spectralSnapshot?.spectrumBins;
    const bars: number[] = [];
    for (let i = 0; i < 28; i++) {
      const raw = bins ? bins[i * 2] ?? 0 : 0.04;
      bars.push(Math.max(0.08, Math.min(1, raw * 1.25)));
    }
    return bars;
  }, [spectralSnapshot]);

  return (
    <div
      className="relative w-screen h-screen overflow-hidden bg-[#08090C] select-none"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Primary Single-Canvas WebGL Viewport */}
      <main className="absolute inset-0 z-0">
        <SceneGraphEngine
          waypoints={waypoints}
          sampleAudio={sampleAudio}
          isPlaying={isPlaying}
          pacing={pacing}
          isDepthLocked={isDepthLocked}
          targetJumpDepth={targetJumpDepth}
          onJumpComplete={() => setTargetJumpDepth(null)}
          onTelemetry={handleTelemetry}
        />
      </main>

      {/* Atmospheric contrast scrims for legible editorial overlays */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-28 z-10 bg-gradient-to-b from-[#08090C]/75 via-[#08090C]/30 to-transparent"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-64 z-10 bg-gradient-to-t from-[#08090C]/92 via-[#08090C]/55 to-transparent"
        aria-hidden="true"
      />

      {/* Top Bar Contract: [Brand title] — [4 nav links] — [1 primary CTA] */}
      <header className="relative z-20 flex items-center justify-between gap-8 px-6 md:px-10 py-5">
        <a
          href="#journey"
          onClick={(e) => {
            e.preventDefault();
            handleJumpToWaypoint(0);
          }}
          className="font-display text-2xl font-semibold tracking-tight text-[#F4F4F0] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
        >
          Oculus
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#D1D5DB]">
          <button
            type="button"
            onClick={() => setIsSceneGraphOpen(true)}
            className="hover:text-[#F4F4F0] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
          >
            Scene Graph
          </button>
          <button
            type="button"
            onClick={() => setIsAudioDrawerOpen(true)}
            className="hover:text-[#F4F4F0] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
          >
            Audio Source
          </button>
          <button
            type="button"
            onClick={() => setIsArchitectureOpen(true)}
            className="hover:text-[#F4F4F0] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
          >
            Architecture
          </button>
          <button
            type="button"
            onClick={() => handleJumpToWaypoint((telemetry.activeNodeIndex + 1) % waypoints.length)}
            className="hover:text-[#F4F4F0] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
          >
            Next Portal
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setIsComposeOpen(true)}
            className="px-4 py-2 text-xs font-semibold text-[#08090C] bg-[#E2B86B] hover:bg-[#EBC783] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-white"
          >
            Compose Scene
          </button>
        </div>
      </header>

      {/* Drag-and-Drop Overlay for Local Audio */}
      {isDragOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#08090C]/80 backdrop-blur-md border-2 border-dashed border-[#E2B86B]/60 m-4 rounded-2xl pointer-events-none">
          <div className="text-center space-y-2">
            <h2 className="font-display text-3xl text-[#F4F4F0]">Drop Audio to Visualize</h2>
            <p className="text-sm text-[#9CA3AF]">MP3, WAV, FLAC, or OGG routed directly into the WebGL FFT engine</p>
          </div>
        </div>
      )}

      {/* Editorial Waypoint Caption + Media & Waypoint Rail */}
      <div className="fixed inset-x-0 bottom-0 z-20 px-4 md:px-10 pb-5 md:pb-7 space-y-4 pointer-events-none">
        {/* Active Scene Narrative Caption */}
        {activeWaypoint && (
          <div className="max-w-2xl space-y-1.5 pointer-events-auto">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#D1D5DB] font-mono-tabular">
              <span>Depth {String(telemetry.activeNodeIndex + 1).padStart(2, '0')}</span>
              <span aria-hidden="true">·</span>
              <span>{activeWaypoint.subtitle}</span>
              <span aria-hidden="true">·</span>
              <span>Next: {childWaypoint?.title}</span>
            </div>
            <h1
              className="font-display text-3xl md:text-4xl font-medium text-[#F4F4F0] leading-tight"
              style={{ textWrap: 'balance' }}
            >
              {activeWaypoint.title}
            </h1>
            <p className="text-sm text-[#B6BAC3] leading-relaxed max-w-xl hidden sm:block">
              {activeWaypoint.atmosphericNote}
            </p>
          </div>
        )}

        {audioError && (
          <div
            role="alert"
            className="max-w-md rounded-xl border border-red-400/30 bg-[#0E1117]/90 px-4 py-2.5 text-xs text-red-200 pointer-events-auto"
          >
            {audioError}
          </div>
        )}

        {/* Unified Media Player & Hierarchical Waypoint Rail */}
        <section
          aria-label="Audio playback and waypoint navigation"
          className="pointer-events-auto bg-[#0B0D12]/80 backdrop-blur-xl border border-white/10 rounded-2xl p-4 space-y-3.5"
        >
          {/* Row 1: Playback, Track Info, Live FFT Bars, Pacing, Volume */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pause music' : 'Play music'}
                className="w-11 h-11 flex items-center justify-center rounded-xl bg-[#E2B86B] hover:bg-[#EBC783] text-[#08090C] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-white"
              >
                {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={() => setIsAudioDrawerOpen(true)}
                className="text-left min-w-0 group focus-visible:outline-2 focus-visible:outline-[#E2B86B] rounded-lg px-1 py-0.5"
              >
                <div className="text-sm font-medium text-[#F4F4F0] group-hover:text-[#E2B86B] transition-colors truncate max-w-[180px] sm:max-w-[240px]">
                  {activeTrackLabel}
                </div>
                <div className="flex items-center gap-2 text-xs text-[#9CA3AF] font-mono-tabular">
                  <span>{activeTrackMeta}</span>
                  {audioMode !== 'microphone' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {formatTime(playbackTime.current)} / {formatTime(playbackTime.duration)}
                      </span>
                    </>
                  )}
                </div>
              </button>
            </div>

            {/* Real-time 28-band spectral monitor */}
            <div className="hidden lg:flex items-end gap-1 h-7 px-2" aria-hidden="true">
              {spectrumBars.map((val, idx) => (
                <div
                  key={idx}
                  className="w-1 rounded-full bg-[#E2B86B]/75 transition-[height] duration-75"
                  style={{ height: `${Math.round(val * 26)}px`, opacity: 0.4 + val * 0.6 }}
                />
              ))}
            </div>

            {/* Pacing selector + Depth Lock + Volume */}
            <div className="flex items-center gap-3 flex-wrap sm:flex-nowrap">
              <div
                className="flex items-center gap-1 p-1 bg-white/5 border border-white/8 rounded-xl"
                role="group"
                aria-label="Music-driven zoom pacing"
              >
                {(['contemplative', 'balanced', 'kinetic'] as JourneyPacing[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPacing(mode)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg capitalize transition-colors whitespace-nowrap shrink-0 ${
                      pacing === mode
                        ? 'bg-white/14 text-[#F4F4F0]'
                        : 'text-[#9CA3AF] hover:text-[#F4F4F0]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setIsDepthLocked((prev) => !prev)}
                aria-pressed={isDepthLocked}
                title={isDepthLocked ? 'Resume music-driven portal progression' : 'Hold camera in current waypoint'}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E2B86B] ${
                  isDepthLocked
                    ? 'bg-[#E2B86B]/15 border-[#E2B86B]/50 text-[#E2B86B]'
                    : 'bg-white/4 border-white/10 text-[#D1D5DB] hover:bg-white/8'
                }`}
              >
                {isDepthLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                <span>{isDepthLocked ? 'Held' : 'Auto Pilot'}</span>
              </button>

              {audioMode !== 'microphone' && (
                <div className="hidden sm:flex items-center gap-2 pl-1">
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F4F4F0] transition-colors"
                  >
                    {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => handleVolumeChange(Number(e.target.value))}
                    aria-label="Playback volume"
                    className="oculus-slider w-20"
                  />
                </div>
              )}

              {/* Mobile compact triggers */}
              <div className="flex md:hidden items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsAudioDrawerOpen(true)}
                  className="px-3 py-2 text-xs font-medium text-[#D1D5DB] bg-white/5 border border-white/10 rounded-lg whitespace-nowrap shrink-0"
                >
                  Tracks
                </button>
                <button
                  type="button"
                  onClick={() => setIsSceneGraphOpen(true)}
                  className="px-3 py-2 text-xs font-medium text-[#D1D5DB] bg-white/5 border border-white/10 rounded-lg whitespace-nowrap shrink-0"
                >
                  Graph
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: Hierarchical Waypoint Journey Chain */}
          <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pt-1 border-t border-white/8">
            {waypoints.map((wp, idx) => {
              const isActive = idx === telemetry.activeNodeIndex;
              const isNext = idx === telemetry.childNodeIndex;

              return (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() => handleJumpToWaypoint(idx)}
                  className={`relative flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-left transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#E2B86B] ${
                    isActive
                      ? 'bg-white/10 text-[#F4F4F0]'
                      : isNext
                        ? 'bg-white/4 text-[#D1D5DB] hover:bg-white/8'
                        : 'text-[#9CA3AF] hover:text-[#F4F4F0] hover:bg-white/4'
                  }`}
                >
                  <span
                    className={`font-mono-tabular text-xs ${
                      isActive ? 'text-[#E2B86B]' : 'text-[#6B7280]'
                    }`}
                  >
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="text-xs font-medium">{wp.title}</span>
                  {isActive && (
                    <span
                      className="absolute inset-x-3 bottom-0.5 h-[2px] bg-[#E2B86B]/90 rounded-full origin-left"
                      style={{ transform: `scaleX(${Math.max(0.08, telemetry.localProgress)})` }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Drawers & Modals */}
      <SceneGraphModal
        isOpen={isSceneGraphOpen}
        onClose={() => setIsSceneGraphOpen(false)}
        waypoints={waypoints}
        telemetry={telemetry}
        spectralSnapshot={spectralSnapshot}
        onJumpToWaypoint={(idx) => {
          handleJumpToWaypoint(idx);
          setIsSceneGraphOpen(false);
        }}
        onReplaceWaypointImage={handleReplaceWaypointImage}
      />

      <ComposeWaypointModal
        isOpen={isComposeOpen}
        onClose={() => setIsComposeOpen(false)}
        audioMood={activePreset.moodDescription}
        onWaypointCreated={handleWaypointCreated}
      />

      <AudioSourceDrawer
        isOpen={isAudioDrawerOpen}
        onClose={() => setIsAudioDrawerOpen(false)}
        activeMode={audioMode}
        activePreset={activePreset}
        uploadedTitle={uploadedTitle}
        onSelectPreset={handleSelectPreset}
        onUploadFile={handleUploadFile}
        onStartMicrophone={handleStartMicrophone}
      />

      <ArchitectureModal isOpen={isArchitectureOpen} onClose={() => setIsArchitectureOpen(false)} />
    </div>
  );
}
