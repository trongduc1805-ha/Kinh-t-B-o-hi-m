import React, { useCallback, useRef, useState } from 'react';
import { unlockAudio } from './audioManager';

interface UseLongPressOptions {
  onLongPress: () => void;
  delay?: number;
  disabled?: boolean;
}

export function useLongPress({
  onLongPress,
  delay = 400,
  disabled = false,
}: UseLongPressOptions) {
  const [isPressing, setIsPressing] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggeredRef = useRef(false);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsPressing(false);
  }, []);

  const onTouchStart = useCallback(() => {
    if (disabled) return;
    // iOS standalone PWA reliably treats touchstart/touchend as audio user activations
    unlockAudio('playback');
  }, [disabled]);

  const onTouchEnd = useCallback(() => {
    if (disabled) return;
    unlockAudio('playback');
    clearTimer();
  }, [clearTimer, disabled]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      // Unlock Web Audio synchronously inside user gesture so delayed async TTS playback works on iOS Safari
      unlockAudio('playback');

      triggeredRef.current = false;
      startPointRef.current = { x: e.clientX, y: e.clientY };
      setIsPressing(true);

      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        triggeredRef.current = true;
        setIsPressing(false);
        try {
          navigator.vibrate?.(12);
        } catch {
          // Ignore unsupported vibration
        }
        onLongPress();
      }, delay);
    },
    [delay, disabled, onLongPress]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!startPointRef.current || !timerRef.current) return;
      const dx = e.clientX - startPointRef.current.x;
      const dy = e.clientY - startPointRef.current.y;
      if (Math.hypot(dx, dy) > 10) {
        clearTimer();
      }
    },
    [clearTimer]
  );

  const onPointerUp = useCallback(() => {
    clearTimer();
  }, [clearTimer]);

  const onPointerCancel = useCallback(() => {
    clearTimer();
  }, [clearTimer]);

  const onPointerLeave = useCallback(() => {
    clearTimer();
  }, [clearTimer]);

  const onClickCapture = useCallback((e: React.MouseEvent) => {
    if (triggeredRef.current) {
      triggeredRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      // Prevent native touch-hold context menu on press-and-hold TTS targets
      if (isPressing || triggeredRef.current) {
        e.preventDefault();
      }
    },
    [isPressing]
  );

  return {
    isPressing,
    handlers: {
      onTouchStart,
      onTouchEnd,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onPointerLeave,
      onClickCapture,
      onContextMenu,
    },
  };
}
