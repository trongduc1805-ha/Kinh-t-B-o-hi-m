export type SFXType = 'correct' | 'wrong' | 'streak5' | 'end';
export type AudioSessionMode = 'ambient' | 'playback';

const SFX_URLS: Record<SFXType, string> = {
  correct: '/true.mp3',
  wrong: '/false.mp3',
  streak5: '/streak5.mp3',
  end: '/end.mp3',
};

let audioCtx: AudioContext | null = null;
let audioCtxGeneration = 0;
const bufferCache = new Map<SFXType, AudioBuffer>();
const loadingPromises = new Map<SFXType, Promise<AudioBuffer | null>>();
let unlockedOnce = false;
let globalListenersAttached = false;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

/**
 * Configures iOS WebKit AudioSession (iOS 16.4+/17+/18+) to 'ambient'
 * so app sound effects and background music mix with Spotify / Apple Music.
 */
export function setAmbientAudioSession(): void {
  setAudioSessionMode('ambient');
}

/**
 * Configures iOS WebKit AudioSession to 'playback' for explicit voice playback (TTS),
 * ensuring spoken questions/answers still play clearly even if the iPhone Silent switch is on.
 */
export function setPlaybackAudioSession(): void {
  setAudioSessionMode('playback');
}

export function setAudioSessionMode(mode: AudioSessionMode): void {
  try {
    const nav = navigator as Navigator & {
      audioSession?: { type: string };
    };
    if (nav.audioSession && nav.audioSession.type !== mode) {
      nav.audioSession.type = mode;
    }
  } catch {
    // Ignore when AudioSession API is unavailable
  }
}

function attachStateListener(ctx: AudioContext): void {
  ctx.onstatechange = () => {
    if (ctx.state === 'running') {
      unlockedOnce = true;
    } else {
      unlockedOnce = false;
    }
  };
}

export function getAudioContextGeneration(): number {
  return audioCtxGeneration;
}

export function getAudioContext(): AudioContext | null {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) return null;
  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new AudioCtx();
    audioCtxGeneration++;
    unlockedOnce = false;
    attachStateListener(audioCtx);
  }
  return audioCtx;
}

let legacySilentAudioUnlocked = false;
const TINY_SILENT_WAV =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function triggerSilentPulse(ctx: AudioContext): void {
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    if (ctx.state === 'running') {
      unlockedOnce = true;
    }
  } catch {
    // Ignore silent unlock failure
  }

  if (
    !legacySilentAudioUnlocked &&
    typeof navigator !== 'undefined' &&
    !('audioSession' in navigator) &&
    /iPad|iPhone|iPod/i.test(navigator.userAgent)
  ) {
    legacySilentAudioUnlocked = true;
    try {
      const a = new Audio(TINY_SILENT_WAV);
      a.setAttribute('playsinline', '');
      a.volume = 0.01;
      a.play().catch(() => {
        legacySilentAudioUnlocked = false;
      });
    } catch {
      legacySilentAudioUnlocked = false;
    }
  }
}

async function recreateAudioContext(): Promise<AudioContext | null> {
  const AudioCtx = getAudioContextConstructor();
  if (!AudioCtx) return null;

  if (audioCtx) {
    try {
      audioCtx.onstatechange = null;
      await audioCtx.close().catch(() => {});
    } catch {
      // Ignore close failure
    }
  }

  bufferCache.clear();
  loadingPromises.clear();
  unlockedOnce = false;

  audioCtx = new AudioCtx();
  audioCtxGeneration++;
  attachStateListener(audioCtx);

  triggerSilentPulse(audioCtx);
  try {
    await Promise.race([audioCtx.resume().catch(() => {}), wait(320)]);
  } catch {
    // Ignore resume error
  }

  return audioCtx;
}

/**
 * Awaits AudioContext resume and recovers from iOS standalone PWA 'interrupted' state
 * by recreating the AudioContext if resume stalls.
 */
export async function ensureAudioContextRunning(
  mode: AudioSessionMode = 'playback'
): Promise<AudioContext | null> {
  setAudioSessionMode(mode);
  const ctx = getAudioContext();
  if (!ctx) return null;

  if (ctx.state === 'running') {
    unlockedOnce = true;
    return ctx;
  }

  triggerSilentPulse(ctx);
  try {
    await Promise.race([ctx.resume().catch(() => {}), wait(320)]);
  } catch {
    // Ignore resume error
  }

  if ((ctx.state as string) === 'running') {
    unlockedOnce = true;
    return ctx;
  }

  // On iOS standalone PWA, an 'interrupted' AudioContext may refuse to resume until recreated
  return recreateAudioContext();
}

export function decodeAudioDataCompat(ctx: AudioContext, arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    try {
      const maybePromise = ctx.decodeAudioData(
        arrayBuffer,
        (decoded) => resolve(decoded),
        (err) => reject(err)
      );
      if (maybePromise && typeof (maybePromise as Promise<AudioBuffer>).then === 'function') {
        (maybePromise as Promise<AudioBuffer>).then(resolve, reject);
      }
    } catch (err) {
      reject(err);
    }
  });
}

async function loadSFXBuffer(type: SFXType): Promise<AudioBuffer | null> {
  const cached = bufferCache.get(type);
  if (cached) return cached;

  const existing = loadingPromises.get(type);
  if (existing) return existing;

  const ctx = getAudioContext();
  if (!ctx) return null;
  const targetGeneration = audioCtxGeneration;

  const promise = (async () => {
    try {
      const response = await fetch(SFX_URLS[type]);
      if (!response.ok) return null;
      const arrayBuffer = await response.arrayBuffer();
      if (arrayBuffer.byteLength === 0) return null;

      const activeCtx = getAudioContext();
      if (!activeCtx) return null;
      const decoded = await decodeAudioDataCompat(activeCtx, arrayBuffer);
      if (audioCtxGeneration === targetGeneration) {
        bufferCache.set(type, decoded);
      }
      return decoded;
    } catch {
      return null;
    } finally {
      loadingPromises.delete(type);
    }
  })();

  loadingPromises.set(type, promise);
  return promise;
}

export function preloadAllSFX(): void {
  (Object.keys(SFX_URLS) as SFXType[]).forEach((type) => {
    void loadSFXBuffer(type);
  });
}

/**
 * Unlocks/resumes Web Audio API synchronously inside a user gesture (critical for iOS Home Screen PWA
 * and recovering from iOS 'interrupted' state after switching back from another app).
 */
export function unlockAudio(mode?: AudioSessionMode): void {
  if (mode) {
    setAudioSessionMode(mode);
  }
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state !== 'running') {
    ctx.resume().catch(() => {});
  }

  if (!unlockedOnce || ctx.state !== 'running') {
    triggerSilentPulse(ctx);
  }

  preloadAllSFX();
}

function playDecodedBuffer(ctx: AudioContext, buffer: AudioBuffer, volume: number): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gainNode = ctx.createGain();
  gainNode.gain.value = Math.max(0, Math.min(1, volume));

  source.connect(gainNode);
  gainNode.connect(ctx.destination);
  source.start(0);
}

/**
 * Plays a quiz sound effect via Web Audio API so it works reliably in iOS standalone PWAs
 * and awaits context recovery if returning from iOS 'interrupted' state.
 */
export function playSFX(type: SFXType, volume = 0.7): void {
  setPlaybackAudioSession();
  const ctx = getAudioContext();
  if (!ctx) return;

  const cached = bufferCache.get(type);
  if (cached && ctx.state === 'running') {
    try {
      playDecodedBuffer(ctx, cached, volume);
    } catch {
      // Ignore playback error
    }
    return;
  }

  void (async () => {
    const readyCtx = await ensureAudioContextRunning('playback');
    if (!readyCtx) return;

    const buffer = bufferCache.get(type) || (await loadSFXBuffer(type));
    if (!buffer) return;

    try {
      playDecodedBuffer(readyCtx, buffer, volume);
    } catch {
      // Ignore playback error
    }
  })();
}

export function initGlobalAudioUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};
  setPlaybackAudioSession();

  if (globalListenersAttached) {
    return () => {};
  }
  globalListenersAttached = true;

  const handleGesture = () => {
    unlockAudio('playback');
  };

  const handleVisibilityOrFocus = () => {
    if (document.visibilityState === 'visible') {
      setPlaybackAudioSession();
      if (audioCtx && audioCtx.state !== 'running') {
        void ensureAudioContextRunning('playback');
      }
    }
  };

  document.addEventListener('touchstart', handleGesture, { passive: true, capture: true });
  document.addEventListener('touchend', handleGesture, { passive: true, capture: true });
  document.addEventListener('pointerdown', handleGesture, { passive: true, capture: true });
  document.addEventListener('click', handleGesture, { passive: true, capture: true });
  document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  window.addEventListener('pageshow', handleVisibilityOrFocus);
  window.addEventListener('focus', handleVisibilityOrFocus);

  return () => {
    globalListenersAttached = false;
    document.removeEventListener('touchstart', handleGesture, { capture: true });
    document.removeEventListener('touchend', handleGesture, { capture: true });
    document.removeEventListener('pointerdown', handleGesture, { capture: true });
    document.removeEventListener('click', handleGesture, { capture: true });
    document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    window.removeEventListener('pageshow', handleVisibilityOrFocus);
    window.removeEventListener('focus', handleVisibilityOrFocus);
  };
}
