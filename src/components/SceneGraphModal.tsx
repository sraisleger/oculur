import React, { useRef, useState } from 'react';
import { ImagePlus, Layers, X } from 'lucide-react';
import type { AudioSpectralData, EngineTelemetry, WaypointNode } from '../types/visualizer';

interface SceneGraphModalProps {
  isOpen: boolean;
  onClose: () => void;
  waypoints: WaypointNode[];
  telemetry: EngineTelemetry;
  spectralSnapshot: AudioSpectralData | null;
  onJumpToWaypoint: (index: number) => void;
  onReplaceWaypointImage: (index: number, file: File) => void;
}

export const SceneGraphModal: React.FC<SceneGraphModalProps> = ({
  isOpen,
  onClose,
  waypoints,
  telemetry,
  spectralSnapshot,
  onJumpToWaypoint,
  onReplaceWaypointImage,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [targetIdx, setTargetIdx] = useState<number | null>(null);

  if (!isOpen) return null;

  const portalPct = Math.round(telemetry.localProgress * 100);
  const activeNode = waypoints[telemetry.activeNodeIndex];
  const childNode = waypoints[telemetry.childNodeIndex];

  const bandRows = [
    { label: 'Sub-Bass (20–80 Hz)', value: spectralSnapshot?.subBass ?? 0, role: 'Horizon breath & scale surge' },
    { label: 'Bass (80–250 Hz)', value: spectralSnapshot?.bass ?? 0, role: 'Portal rim pulse & zoom drive' },
    { label: 'Low-Mid (250–800 Hz)', value: spectralSnapshot?.lowMid ?? 0, role: 'Water ripples & camera drift' },
    { label: 'Treble (3.5–16 kHz)', value: spectralSnapshot?.treble ?? 0, role: 'Particle velocity & mist shimmer' },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-end bg-black/55 backdrop-blur-xs p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scene-graph-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-full flex flex-col bg-[#0E1117]/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <Layers className="w-4 h-4 text-[#E2B86B] shrink-0" aria-hidden="true" />
            <h2 id="scene-graph-title" className="font-display text-2xl font-medium text-[#F4F4F0] truncate">
              Hierarchical Scene Graph
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scene graph inspector"
            className="w-10 h-10 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F4F4F0] hover:bg-white/5 transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto custom-scrollbar">
          <div className="space-y-2">
            <p className="text-sm leading-relaxed text-[#B6BAC3]">
              Instead of nesting stacked HTML canvases, Oculus runs inside one single WebGL context. Only the active
              parent frame and its immediate child portal are drawn each frame; all other world depths are culled until
              the camera crosses the portal threshold.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 py-4 border-y border-white/10">
            <div>
              <div className="text-xs text-[#9CA3AF]">Rendered Planes</div>
              <div className="mt-1 font-mono-tabular text-lg font-medium text-[#F4F4F0]">
                {telemetry.renderedNodeIndices.length} of {waypoints.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9CA3AF]">Culled Nodes</div>
              <div className="mt-1 font-mono-tabular text-lg font-medium text-[#F4F4F0]">
                {telemetry.culledCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#9CA3AF]">Portal Threshold</div>
              <div className="mt-1 font-mono-tabular text-lg font-medium text-[#E2B86B]">
                {portalPct}%
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#9CA3AF]">
              <span>
                {activeNode?.title} → {childNode?.title}
              </span>
              <span className="font-mono-tabular">LOD Swap at 100%</span>
            </div>
            <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#E2B86B] transition-[width] duration-75"
                style={{ width: `${portalPct}%` }}
              />
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-medium text-[#F4F4F0]">Spectral Camera Modulation</h3>
            <div className="space-y-2.5">
              {bandRows.map((band) => (
                <div key={band.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#D1D5DB]">{band.label}</span>
                    <span className="text-[#9CA3AF]">{band.role}</span>
                  </div>
                  <div className="h-1 w-full bg-white/8 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#E2B86B]/85 transition-[width] duration-75"
                      style={{ width: `${Math.min(100, Math.round(band.value * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-[#F4F4F0]">Node Culling Tree</h3>
              <span className="text-xs text-[#9CA3AF]">Supports transparent PNG portals</span>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file && targetIdx !== null) {
                  onReplaceWaypointImage(targetIdx, file);
                }
                e.target.value = '';
                setTargetIdx(null);
              }}
            />
            <div className="divide-y divide-white/8 border border-white/10 rounded-xl overflow-hidden">
              {waypoints.map((wp, idx) => {
                const isParent = idx === telemetry.activeNodeIndex;
                const isChild = idx === telemetry.childNodeIndex;
                const isGrandchild = telemetry.renderedNodeIndices.includes(idx) && !isParent && !isChild;
                const stateLabel = isParent
                  ? 'Active Parent'
                  : isChild
                    ? 'Embedded Child'
                    : isGrandchild
                      ? 'Pre-Embedded'
                      : 'Culled';

                return (
                  <div
                    key={wp.id}
                    className={`flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                      isParent
                        ? 'bg-white/8 text-[#F4F4F0]'
                        : isChild || isGrandchild
                          ? 'bg-white/3 text-[#D1D5DB]'
                          : 'bg-transparent text-[#9CA3AF]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onJumpToWaypoint(idx)}
                      className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-[#E2B86B] rounded-md"
                    >
                      <div className="text-sm font-medium truncate">
                        {String(idx + 1).padStart(2, '0')}. {wp.title}
                      </div>
                      <div className="text-xs text-[#9CA3AF] truncate">
                        {wp.portalShape} portal · {wp.source === 'ai-composed' ? 'AI Procedural GLSL' : 'Image Layer'}
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-mono-tabular whitespace-nowrap ${
                          isParent ? 'text-[#E2B86B]' : isChild ? 'text-[#D1D5DB]' : 'text-[#6B7280]'
                        }`}
                      >
                        {stateLabel}
                      </span>
                      <button
                        type="button"
                        title="Upload custom PNG or JPG portal layer"
                        aria-label={`Replace image for ${wp.title}`}
                        onClick={() => {
                          setTargetIdx(idx);
                          fileInputRef.current?.click();
                        }}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F4F4F0] hover:bg-white/10 transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
