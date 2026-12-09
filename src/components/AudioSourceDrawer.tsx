import React, { useRef, useState } from 'react';
import { Mic, Music, Upload, X } from 'lucide-react';
import { TRACK_PRESETS } from '../audio/AudioEngine';
import type { AudioSourceMode, TrackPreset } from '../types/visualizer';

interface AudioSourceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeMode: AudioSourceMode;
  activePreset: TrackPreset;
  uploadedTitle: string;
  onSelectPreset: (preset: TrackPreset) => void;
  onUploadFile: (file: File) => Promise<void>;
  onStartMicrophone: () => Promise<void>;
}

export const AudioSourceDrawer: React.FC<AudioSourceDrawerProps> = ({
  isOpen,
  onClose,
  activeMode,
  activePreset,
  uploadedTitle,
  onSelectPreset,
  onUploadFile,
  onStartMicrophone,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    setIsBusy(true);
    try {
      await onUploadFile(file);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to decode selected audio file.');
    } finally {
      setIsBusy(false);
      e.target.value = '';
    }
  };

  const handleMic = async () => {
    setErrorMessage(null);
    setIsBusy(true);
    try {
      await onStartMicrophone();
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Microphone access was denied or unavailable in this browser context.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-end bg-black/55 backdrop-blur-xs p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audio-source-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-full flex flex-col bg-[#0E1117]/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <Music className="w-4 h-4 text-[#E2B86B] shrink-0" aria-hidden="true" />
            <h2 id="audio-source-title" className="font-display text-2xl font-medium text-[#F4F4F0] truncate">
              Audio Source
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audio source drawer"
            className="w-10 h-10 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F4F4F0] hover:bg-white/5 transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B86B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-y-auto custom-scrollbar">
          <div className="space-y-3">
            <h3 className="text-xs font-medium text-[#9CA3AF]">Generative Synth Tracks</h3>
            <div className="space-y-2">
              {TRACK_PRESETS.map((preset) => {
                const isSelected = activeMode === 'synth' && activePreset.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      onSelectPreset(preset);
                      onClose();
                    }}
                    className={`w-full text-left rounded-xl p-4 border transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B86B] ${
                      isSelected
                        ? 'bg-white/8 border-[#E2B86B]/60 text-[#F4F4F0]'
                        : 'bg-white/3 border-white/8 text-[#D1D5DB] hover:bg-white/6'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium">{preset.title}</span>
                      <span className="font-mono-tabular text-xs text-[#E2B86B] shrink-0">
                        {preset.bpm} BPM
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#9CA3AF] leading-relaxed">{preset.moodDescription}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-white/10">
            <h3 className="text-xs font-medium text-[#9CA3AF]">External Music & Live Input</h3>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className={`flex items-center justify-between gap-3 w-full rounded-xl px-4 py-3.5 border text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B86B] ${
                  activeMode === 'file'
                    ? 'bg-white/8 border-[#E2B86B]/60 text-[#F4F4F0]'
                    : 'bg-white/3 border-white/10 text-[#D1D5DB] hover:bg-white/6'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Upload className="w-4 h-4 text-[#E2B86B] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      {activeMode === 'file' && uploadedTitle ? uploadedTitle : 'Upload Audio File'}
                    </div>
                    <div className="text-xs text-[#9CA3AF]">MP3, WAV, FLAC, OGG, or M4A</div>
                  </div>
                </div>
                <span className="text-xs text-[#E2B86B] whitespace-nowrap shrink-0">Browse</span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={handleMic}
                className={`flex items-center justify-between gap-3 w-full rounded-xl px-4 py-3.5 border text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#E2B86B] ${
                  activeMode === 'microphone'
                    ? 'bg-white/8 border-[#E2B86B]/60 text-[#F4F4F0]'
                    : 'bg-white/3 border-white/10 text-[#D1D5DB] hover:bg-white/6'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Mic className="w-4 h-4 text-[#E2B86B] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium">Use Microphone</div>
                    <div className="text-xs text-[#9CA3AF]">Visualize live room audio or instruments</div>
                  </div>
                </div>
                <span className="text-xs text-[#E2B86B] whitespace-nowrap shrink-0">
                  {activeMode === 'microphone' ? 'Active' : 'Connect'}
                </span>
              </button>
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
        </div>
      </div>
    </div>
  );
};
