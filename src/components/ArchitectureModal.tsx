import React from 'react';
import { Compass, X } from 'lucide-react';

interface ArchitectureModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ArchitectureModal: React.FC<ArchitectureModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const pillars = [
    {
      index: '01',
      title: 'Single WebGL Context',
      body: 'Every landscape node and nested portal shares one Three.js WebGL renderer and camera frustum instead of stacking nested DOM canvases.',
    },
    {
      index: '02',
      title: 'Music-Driven Camera Pilot',
      body: 'Instead of manual mouse-wheel zooming, bass energy, beat onsets, and selected pacing continuously drive forward world-depth velocity.',
    },
    {
      index: '03',
      title: 'Portal Thresholds & Viewport Culling',
      body: 'Only the active parent landscape and its nested child portal render each frame. Distant nodes stay culled until the camera crosses the aperture threshold.',
    },
    {
      index: '04',
      title: 'Hybrid AI Landscape Synthesis',
      body: 'Curated high-resolution landscapes pair with Gemini-composed GPU terrain shaders that displace ridges, mist, and water ripples to live FFT bands.',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="architecture-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#0E1117]/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <Compass className="w-4 h-4 text-[#E2B86B] shrink-0" aria-hidden="true" />
            <h2 id="architecture-modal-title" className="font-display text-2xl font-medium text-[#F4F4F0] truncate">
              Infinite-Zoom Engine Architecture
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close architecture overview"
            className="w-10 h-10 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F4F4F0] hover:bg-white/5 transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto custom-scrollbar">
          <div className="divide-y divide-white/8">
            {pillars.map((item) => (
              <div key={item.index} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                <h3 className="text-sm font-medium text-[#F4F4F0]">
                  {item.index}. {item.title}
                </h3>
                <p className="text-sm leading-relaxed text-[#9CA3AF]">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
