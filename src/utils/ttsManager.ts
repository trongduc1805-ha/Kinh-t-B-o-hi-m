import { useEffect, useState } from 'react';
import {
  decodeAudioDataCompat,
  ensureAudioContextRunning,
  getAudioContextGeneration,
  setPlaybackAudioSession,
  unlockAudio,
} from './audioManager';

export type TTSStatus = 'idle' | 'loading' | 'speaking';

export interface TTSSnapshot {
  activeId: string | null;
  status: TTSStatus;
  error: string | null;
}

interface TTSApiResponse {
  format?: string;
  chunks?: string[];
  error?: string;
}

interface CachedSpeechEntry {
  base64Chunks: string[];
  decodedGeneration?: number;
  decodedBuffers?: AudioBuffer[];
}

const MAX_CLIENT_CACHE = 60;
const speechCache = new Map<string, CachedSpeechEntry>();

let currentSnapshot: TTSSnapshot = {
  activeId: null,
  status: 'idle',
  error: null,
};

let activeRequestId = 0;
let activeAbortController: AbortController | null = null;
let activeSourceNodes: AudioBufferSourceNode[] = [];
let activeFallbackAudio: HTMLAudioElement | null = null;
let isSpeechSynthesisActive = false;
let errorClearTimer: ReturnType<typeof setTimeout> | null = null;

const listeners = new Set<(snap: TTSSnapshot) => void>();

function emit(next: TTSSnapshot) {
  currentSnapshot = next;
  listeners.forEach((fn) => fn(currentSnapshot));
}

function cacheSpeechEntry(key: string, entry: CachedSpeechEntry) {
  if (speechCache.has(key)) {
    speechCache.delete(key);
  } else if (speechCache.size >= MAX_CLIENT_CACHE) {
    const oldest = speechCache.keys().next().value;
    if (oldest !== undefined) speechCache.delete(oldest);
  }
  speechCache.set(key, entry);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stopSpeaking(): void {
  activeRequestId++;

  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }

  if (activeSourceNodes.length > 0) {
    for (const node of activeSourceNodes) {
      try {
        node.onended = null;
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already-stopped source
      }
    }
    activeSourceNodes = [];
  }

  if (activeFallbackAudio) {
    try {
      activeFallbackAudio.pause();
      activeFallbackAudio.src = '';
    } catch {
      // Ignore audio cleanup error
    }
    activeFallbackAudio = null;
  }

  if (isSpeechSynthesisActive && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore unsupported speechSynthesis cancel
    }
    isSpeechSynthesisActive = false;
  }

  if (currentSnapshot.activeId !== null || currentSnapshot.status !== 'idle') {
    emit({ activeId: null, status: 'idle', error: null });
  }
}

function setTemporaryError(message: string) {
  if (errorClearTimer) {
    clearTimeout(errorClearTimer);
  }
  emit({ activeId: null, status: 'idle', error: message });
  errorClearTimer = setTimeout(() => {
    if (currentSnapshot.error === message) {
      emit({ ...currentSnapshot, error: null });
    }
  }, 3800);
}

function scheduleBuffersOnRunningContext(
  ctx: AudioContext,
  buffers: AudioBuffer[],
  id: string,
  requestId: number
) {
  setPlaybackAudioSession();

  const gain = ctx.createGain();
  gain.gain.value = 1.0;
  gain.connect(ctx.destination);

  // Use a slightly larger initial lead-in on iOS so audio route activation doesn't clip the first syllable
  let nextStartTime = ctx.currentTime + 0.04;
  const scheduled: AudioBufferSourceNode[] = [];

  buffers.forEach((buffer, index) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);

    if (index === buffers.length - 1) {
      source.onended = () => {
        if (activeRequestId === requestId) {
          activeSourceNodes = [];
          emit({ activeId: null, status: 'idle', error: null });
        }
      };
    }

    source.start(nextStartTime);
    nextStartTime += buffer.duration;
    scheduled.push(source);
  });

  activeSourceNodes = scheduled;
  emit({ activeId: id, status: 'speaking', error: null });
}

async function decodeAndPlayChunks(
  entry: CachedSpeechEntry,
  id: string,
  requestId: number
): Promise<void> {
  const ctx = await ensureAudioContextRunning('playback');
  if (activeRequestId !== requestId) return;

  if (ctx && ctx.state === 'running') {
    const generation = getAudioContextGeneration();
    let buffers = entry.decodedBuffers;

    if (!buffers || entry.decodedGeneration !== generation) {
      buffers = await Promise.all(
        entry.base64Chunks.map((b64) => decodeAudioDataCompat(ctx, base64ToArrayBuffer(b64)))
      );
      if (activeRequestId !== requestId) return;
      entry.decodedBuffers = buffers;
      entry.decodedGeneration = generation;
    }

    if (buffers.length > 0) {
      scheduleBuffersOnRunningContext(ctx, buffers, id, requestId);
      return;
    }
  }

  await playChunksWithFallbackAudio(entry.base64Chunks, id, requestId);
}

function tryBrowserSpeechFallback(text: string, id: string, requestId: number): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  try {
    setPlaybackAudioSession();
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'vi-VN';
    utterance.rate = 1.0;

    const voices = synth.getVoices();
    const viVoice = voices.find((v) => v.lang.toLowerCase().startsWith('vi'));
    if (viVoice) {
      utterance.voice = viVoice;
    }

    utterance.onend = () => {
      isSpeechSynthesisActive = false;
      if (activeRequestId === requestId) {
        emit({ activeId: null, status: 'idle', error: null });
      }
    };

    utterance.onerror = () => {
      isSpeechSynthesisActive = false;
      if (activeRequestId === requestId) {
        setTemporaryError('Không thể đọc văn bản lúc này.');
      }
    };

    isSpeechSynthesisActive = true;
    emit({ activeId: id, status: 'speaking', error: null });
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

async function playChunksWithFallbackAudio(
  base64Chunks: string[],
  id: string,
  requestId: number
): Promise<void> {
  setPlaybackAudioSession();
  emit({ activeId: id, status: 'speaking', error: null });

  for (const b64 of base64Chunks) {
    if (activeRequestId !== requestId) return;
    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(`data:audio/mpeg;base64,${b64}`);
      audio.setAttribute('playsinline', '');
      activeFallbackAudio = audio;
      audio.onended = () => resolve();
      audio.onerror = () => reject(new Error('Audio playback failed'));
      audio.play().catch(reject);
    });
  }

  activeFallbackAudio = null;
  if (activeRequestId === requestId) {
    emit({ activeId: null, status: 'idle', error: null });
  }
}

export async function speakVietnamese(
  rawText: string,
  id: string,
  options?: { toggle?: boolean; auto?: boolean }
): Promise<void> {
  const shouldToggle = options?.toggle ?? true;
  const isAuto = options?.auto ?? false;
  const cleaned = cleanTextForSpeech(rawText);
  if (!cleaned) return;

  if (currentSnapshot.activeId === id && currentSnapshot.status !== 'idle') {
    if (shouldToggle) {
      stopSpeaking();
    }
    return;
  }

  stopSpeaking();
  unlockAudio('playback');

  const requestId = ++activeRequestId;
  if (errorClearTimer) {
    clearTimeout(errorClearTimer);
    errorClearTimer = null;
  }

  const cached = speechCache.get(cleaned);
  if (cached && cached.base64Chunks.length > 0) {
    try {
      await decodeAndPlayChunks(cached, id, requestId);
      return;
    } catch (err: unknown) {
      if (isAuto && err instanceof DOMException && err.name === 'NotAllowedError') {
        if (activeRequestId === requestId) {
          emit({ activeId: null, status: 'idle', error: null });
        }
        return;
      }
      if (activeRequestId === requestId && tryBrowserSpeechFallback(cleaned, id, requestId)) {
        return;
      }
      if (activeRequestId === requestId) {
        setTemporaryError('Không thể phát âm thanh trên thiết bị.');
      }
      return;
    }
  }

  const controller = new AbortController();
  activeAbortController = controller;
  emit({ activeId: id, status: 'loading', error: null });

  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleaned }),
      signal: controller.signal,
    });

    if (activeRequestId !== requestId) return;

    const data = (await res.json().catch(() => ({}))) as TTSApiResponse;

    if (!res.ok || !Array.isArray(data.chunks) || data.chunks.length === 0) {
      if (tryBrowserSpeechFallback(cleaned, id, requestId)) return;
      if (!isAuto) {
        setTemporaryError(data.error || 'Không thể đọc văn bản lúc này.');
      } else {
        emit({ activeId: null, status: 'idle', error: null });
      }
      return;
    }

    const entry: CachedSpeechEntry = { base64Chunks: data.chunks };
    cacheSpeechEntry(cleaned, entry);
    await decodeAndPlayChunks(entry, id, requestId);
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    if (activeRequestId === requestId) {
      if (isAuto && err instanceof DOMException && err.name === 'NotAllowedError') {
        emit({ activeId: null, status: 'idle', error: null });
        return;
      }
      if (tryBrowserSpeechFallback(cleaned, id, requestId)) return;
      if (!isAuto) {
        setTemporaryError('Lỗi kết nối dịch vụ đọc tiếng Việt.');
      } else {
        emit({ activeId: null, status: 'idle', error: null });
      }
    }
  } finally {
    if (activeAbortController === controller) {
      activeAbortController = null;
    }
  }
}

export function useTTSState(): TTSSnapshot {
  const [snapshot, setSnapshot] = useState<TTSSnapshot>(currentSnapshot);

  useEffect(() => {
    listeners.add(setSnapshot);
    return () => {
      listeners.delete(setSnapshot);
    };
  }, []);

  return snapshot;
}
