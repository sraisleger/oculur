import React, { useState } from 'react';
import { Compass, Loader2, X } from 'lucide-react';
import type { PortalShape, WaypointNode } from '../types/visualizer';

interface ComposeWaypointModalProps {
  isOpen: boolean;
  onClose: () => void;
  audioMood: string;
  onWaypointCreated: (waypoint: WaypointNode) => void;
}

const PROMPT_SUGGESTIONS = [
  'Submerged obsidian temple beneath pale emerald aurora',
  'Wind-carved red sandstone canyon at twilight storm',
  'Minimalist glacial ice arch reflecting amber horizon',
  'Misty nocturnal cedar ridge above mirror alpine lake',
];

const PORTAL_OPTIONS: { value: 'auto' | PortalShape; label: string }[] = [
  { value: 'auto', label: 'Auto Match' },
  { value: 'circle', label: 'Oculus Circle' },
  { value: 'arch', label: 'Cathedral Arch' },
  { value: 'rect', label: 'Monolith Gate' },
  { value: 'eclipse', label: 'Eclipse Ring' },
];

export const ComposeWaypointModal: React.FC<ComposeWaypointModalProps> = ({
  isOpen,
  onClose,
  audioMood,
  onWaypointCreated,
}) => {
  const [prompt, setPrompt] = useState('');
  const [portalShape, setPortalShape] = useState<'auto' | PortalShape>('auto');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (trimmed.length < 3) {
      setErrorMessage('Describe the landscape or atmosphere you want Gemini to compose.');
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);

    try {
      const res = await fetch('/api/compose-waypoint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          audioMood,
          portalShape,
        }),
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || 'Could not compose waypoint scene.');
      }

      const data = payload.waypoint;
      const newNode: WaypointNode = {
        id: `wp-ai-${Date.now()}`,
        index: 0,
        title: data.title,
        subtitle: data.subtitle,
        atmosphericNote: data.atmosphericNote,
        imageUrl: null, // Rendered dynamically on the GPU via GLSL procedural terrain shader
        shaderStyle: data.shaderStyle,
        portalShape: data.portalShape,
        portalCenter: data.portalCenter,
        portalRadius: data.portalRadius,
        palette: data.palette,
        reactivity: data.reactivity,
        source: 'ai-composed',
        prompt: trimmed,
      };

      onWaypointCreated(newNode);
      setPrompt('');
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to reach AI scene composer.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compose-waypoint-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#0E1117]/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <Compass className="w-4 h-4 text-[#E2B86B] shrink-0" aria-hidden="true" />
            <h2 id="compose-waypoint-title" className="font-display text-2xl font-medium text-[#F4F4F0] truncate">
              Compose Waypoint Scene
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close compose waypoint dialog"
            className="w-10 h-10 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F4F4F0] hover:bg-white/5 transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <p className="text-sm text-[#B6BAC3] leading-relaxed">
            Describe a world to synthesize into the scene graph. Gemini composes a custom GPU terrain shader,
            atmospheric palette, and audio-reactivity curve tuned to your current track.
          </p>

          <div className="space-y-2">
            <label htmlFor="waypoint-prompt" className="block text-xs font-medium text-[#D1D5DB]">
              Landscape & Atmosphere
            </label>
            <textarea
              id="waypoint-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g., Sunken basalt archways in a mist-covered amber sea..."
              className="w-full rounded-xl bg-white/5 border border-white/12 px-4 py-3 text-sm text-[#F4F4F0] placeholder:text-[#6B7280] focus:outline-none focus:border-[#E2B86B] resize-none"
            />
            <div className="flex flex-wrap gap-2 pt-1">
              {PROMPT_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setPrompt(suggestion)}
                  className="text-left text-xs text-[#9CA3AF] hover:text-[#F4F4F0] bg-white/4 hover:bg-white/8 border border-white/8 rounded-lg px-2.5 py-1.5 transition-colors"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#D1D5DB]">Portal Aperture Geometry</span>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 p-1 bg-white/4 rounded-xl border border-white/8">
              {PORTAL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPortalShape(opt.value)}
                  className={`px-2.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    portalShape === opt.value
                      ? 'bg-[#E2B86B] text-[#08090C]'
                      : 'text-[#9CA3AF] hover:text-[#F4F4F0]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
            >
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-medium text-[#9CA3AF] hover:text-[#F4F4F0] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isGenerating}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#08090C] bg-[#E2B86B] hover:bg-[#EBC783] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-white"
            >
              {isGenerating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isGenerating ? 'Composing Scene...' : 'Compose Waypoint'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
