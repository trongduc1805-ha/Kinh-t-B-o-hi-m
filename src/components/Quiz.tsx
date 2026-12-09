import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Chapter, MemoryLevel, Question, SavedChapterSession, SessionMode } from '../types';
import { HelpCircle, Check, X, Volume2, VolumeX, Music, LayoutGrid, RotateCcw } from 'lucide-react';
import { ContentRenderer } from './ContentRenderer';
import {
  clearChapterSession,
  formatIntervalLabel,
  getChapterStats,
  getQuestionMasteryPolicy,
  getQuestionProgress,
  getScheduleSettings,
  getUnitSessionKey,
  previewNextIntervalMinutes,
  recordQuestionReview,
  saveChapterSession,
} from '../utils/srsStorage';
import { playSFX, setPlaybackAudioSession, unlockAudio } from '../utils/audioManager';
import { getShortChapterName, isPrecisionUnit, resolveCorrectAnswer } from '../utils/topicUnits';
import { speakVietnamese, stopSpeaking, TTSSnapshot, useTTSState } from '../utils/ttsManager';
import { useLongPress } from '../utils/useLongPress';
import { computeAnswerDifferences, DiffSegment } from '../utils/optionDiff';

interface Props {
  chapter: Chapter;
  onBack: () => void;
  studySession?: SavedChapterSession | null;
  onProgressUpdated?: () => void;
}

const shuffleQuestionOptions = (question: Question): Question => {
  if (!question.options || Object.keys(question.options).length === 0) return question;
  
  const entries = Object.entries(question.options);
  const originalKeys = entries.map(e => e[0]).sort();
  const shuffledEntries = [...entries].sort(() => Math.random() - 0.5);
  
  const newOptions: Record<string, string> = {};
  const oldCorrectAnswer = resolveCorrectAnswer(question);
  let newCorrectAnswer = oldCorrectAnswer;
  
  shuffledEntries.forEach((entry, index) => {
    const originalKey = entry[0];
    const originalText = entry[1];
    const newKey = originalKeys[index];
    
    newOptions[newKey] = originalText;
    
    if (originalKey.toUpperCase() === oldCorrectAnswer) {
      newCorrectAnswer = newKey;
    }
  });
  
  return {
    ...question,
    options: newOptions,
    correct_answer: newCorrectAnswer
  };
};

interface SessionMetaState {
  mode: SessionMode;
  modeLabel: string;
  initialTotal: number;
  completedCount: number;
  correctInSession: number;
  wrongInSession: number;
  levelCounts: Record<MemoryLevel, number>;
  startedAt: number;
}

const createDefaultSessionMeta = (total: number, studySession?: SavedChapterSession | null): SessionMetaState => ({
  mode: studySession?.mode || 'all',
  modeLabel: studySession?.modeLabel || 'Ôn tập chương',
  initialTotal: studySession?.initialTotal || total,
  completedCount: studySession?.completedCount || 0,
  correctInSession: studySession?.correctInSession || 0,
  wrongInSession: studySession?.wrongInSession || 0,
  levelCounts: studySession?.levelCounts || { 1: 0, 2: 0, 3: 0, 4: 0 },
  startedAt: studySession?.startedAt || Date.now(),
});

function AudioWaveBars({ className = '' }: { className?: string }) {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return <Volume2 className={`w-3.5 h-3.5 ${className}`} />;
  }

  return (
    <span className={`inline-flex items-end gap-[2px] h-3 ${className}`} aria-hidden="true">
      {[0, 0.14, 0.28].map((delay, idx) => (
        <motion.span
          key={idx}
          className="w-[2.5px] h-full rounded-full bg-current origin-bottom"
          animate={{ scaleY: [0.35, 1, 0.45, 0.85, 0.35] }}
          transition={{
            duration: 0.9,
            repeat: Infinity,
            delay,
            ease: 'easeInOut',
          }}
        />
      ))}
    </span>
  );
}

interface HoldToReadOptionButtonProps {
  key?: string | number;
  optionKey: string;
  shortcutNumber?: number;
  text: string;
  speechId: string;
  tts: TTSSnapshot;
  buttonClass: string;
  circleClass: string;
  textClass: string;
  isLocked: boolean;
  isKeyboardHolding?: boolean;
  shouldShake?: boolean;
  diffSegments?: DiffSegment[];
  diffTone?: 'correct' | 'wrong';
  onSelect: () => void;
  rightIcon?: React.ReactNode;
}

function HoldToReadOptionButton({
  optionKey,
  shortcutNumber,
  text,
  speechId,
  tts,
  buttonClass,
  circleClass,
  textClass,
  isLocked,
  isKeyboardHolding = false,
  shouldShake = false,
  diffSegments,
  diffTone,
  onSelect,
  rightIcon,
}: HoldToReadOptionButtonProps) {
  const prefersReducedMotion = useReducedMotion();
  const isActiveTTS = tts.activeId === speechId && tts.status !== 'idle';

  const longPress = useLongPress({
    delay: 350,
    onLongPress: () => {
      speakVietnamese(`${optionKey}. ${text}`, speechId);
    },
  });

  const isHolding = longPress.isPressing || isKeyboardHolding;

  const activeStyle = isActiveTTS
    ? 'border-[#b91c1c] ring-1 ring-[#b91c1c]/25'
    : isHolding
    ? 'border-[#b91c1c]/60 ring-2 ring-[#b91c1c]/20 bg-[#fef2f2]/45'
    : '';

  const renderContent = () => {
    if (!diffSegments || !diffTone) {
      return text;
    }

    const highlightClass =
      diffTone === 'correct'
        ? 'bg-emerald-100/90 text-emerald-950 font-semibold rounded px-1 py-0.5 underline decoration-emerald-500/75 decoration-2 underline-offset-2'
        : 'bg-red-100/90 text-red-900 font-semibold rounded px-1 py-0.5 underline decoration-red-400/80 decoration-1 underline-offset-2';

    return diffSegments.map((seg, idx) =>
      seg.highlighted ? (
        <motion.span
          key={idx}
          initial={prefersReducedMotion ? false : { opacity: 0.45 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className={highlightClass}
        >
          {seg.text}
        </motion.span>
      ) : (
        <React.Fragment key={idx}>{seg.text}</React.Fragment>
      )
    );
  };

  return (
    <motion.div
      animate={
        shouldShake && !prefersReducedMotion
          ? { x: [0, -7, 7, -5, 4, -2, 0] }
          : { x: 0 }
      }
      transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
    >
      <button
        type="button"
        aria-disabled={isLocked}
        className={`${buttonClass} touch-callout-none ${activeStyle}`}
        {...longPress.handlers}
        onClick={() => {
          if (!isLocked) onSelect();
        }}
      >
        <span className={`relative ${circleClass}`}>
          {optionKey}
          {isHolding && !prefersReducedMotion && (
            <svg
              className="absolute -inset-[3px] w-[calc(100%+6px)] h-[calc(100%+6px)] -rotate-90 pointer-events-none"
              viewBox="0 0 36 36"
            >
              <motion.circle
                cx="18"
                cy="18"
                r="16"
                fill="none"
                stroke="#b91c1c"
                strokeWidth="2.2"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.33, ease: 'linear' }}
              />
            </svg>
          )}
        </span>

        <span className={textClass}>{renderContent()}</span>

        {isActiveTTS ? (
          <span
            role="button"
            tabIndex={0}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              stopSpeaking();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                stopSpeaking();
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] text-[11px] font-semibold shrink-0 ml-auto cursor-pointer whitespace-nowrap"
          >
            {tts.status === 'speaking' ? <AudioWaveBars /> : <Volume2 className="w-3 h-3" />}
            <span>{tts.status === 'loading' ? 'Đang tải...' : 'Dừng'}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-2 shrink-0 ml-auto">
            {rightIcon}
            {!rightIcon && typeof shortcutNumber === 'number' && !isLocked && (
              <span className="hidden sm:inline-flex items-center justify-center w-5 h-5 rounded-md text-[11px] font-semibold text-zinc-400 bg-zinc-50 border border-zinc-200/80 tabular-nums">
                {shortcutNumber}
              </span>
            )}
          </span>
        )}
      </button>
    </motion.div>
  );
}

interface HoldToReadExplanationProps {
  speechId: string;
  explanationText: string;
  tts: TTSSnapshot;
}

function HoldToReadExplanation({ speechId, explanationText, tts }: HoldToReadExplanationProps) {
  const prefersReducedMotion = useReducedMotion();
  const isActiveTTS = tts.activeId === speechId && tts.status !== 'idle';

  const longPress = useLongPress({
    delay: 350,
    onLongPress: () => {
      speakVietnamese(explanationText, speechId);
    },
  });

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
      {...longPress.handlers}
      className={`mt-4 bg-[#fef2f2]/80 border p-3.5 sm:p-4 rounded-xl touch-callout-none transition-colors ${
        isActiveTTS || longPress.isPressing
          ? 'border-[#b91c1c] ring-1 ring-[#b91c1c]/20'
          : 'border-[#fecaca]'
      }`}
    >
      <div className="flex items-center justify-between gap-3 mb-2">
        <span className="text-xs font-bold tracking-wide text-[#b91c1c]">
          Giải thích
        </span>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            unlockAudio('playback');
            speakVietnamese(explanationText, speechId);
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] sm:min-h-[34px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isActiveTTS
              ? 'border-[#b91c1c] bg-[#b91c1c] text-white'
              : 'border-[#fecaca] bg-white text-[#b91c1c] hover:bg-[#fef2f2]'
          }`}
          title="Nhấn phím 0 để đọc hoặc dừng giải thích"
        >
          {isActiveTTS && tts.status === 'speaking' ? (
            <AudioWaveBars />
          ) : (
            <Volume2 className="w-3.5 h-3.5" />
          )}
          <span>
            {isActiveTTS
              ? tts.status === 'loading'
                ? 'Đang tải...'
                : 'Dừng · 0'
              : '0 · Đọc giải thích'}
          </span>
        </button>
      </div>
      <div className="text-xs sm:text-sm leading-relaxed text-zinc-800">
        <ContentRenderer content={explanationText} />
      </div>
    </motion.div>
  );
}

export default function Quiz({ chapter, onBack, studySession, onProgressUpdated }: Props) {
  const isAutoExamMode = false;
  const isMockExamMode = chapter.chapter === 999 || chapter.chapter === 1000;
  const isExamMode = isAutoExamMode || isMockExamMode;
  const unitKey = getUnitSessionKey(chapter);
  const getItemKey = (q: Question) => `${q.chapterId ?? chapter.chapter}_${q.id}`;
  const [mockExamIndex, setMockExamIndex] = useState(0);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isMobileGridOpen, setIsMobileGridOpen] = useState(false);
  const tts = useTTSState();

  // The queue of questions to answer
  const [queue, setQueue] = useState<Question[]>([]);
  // The question currently being displayed
  const [currentQuestion, setCurrentQuestion] = useState<Question | null>(null);
  
  // The option the user resolved (in mock exam: currently selected; in study mode: final resolved option)
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  // Whether the resolved attempt is correct
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  // Track wrong attempts in 2-try study mode (max 2)
  const [wrongAttempts, setWrongAttempts] = useState<string[]>([]);
  const [lastShakenOption, setLastShakenOption] = useState<string | null>(null);
  const [keyboardHoldingOption, setKeyboardHoldingOption] = useState<string | null>(null);
  
  const [showOtherWays, setShowOtherWays] = useState(false);

  // Parse questions
  const parseQuestionText = (text: string) => {
    if (!text) return { mainQuestion: "", otherWays: null };
    const splitStr = /(?=Cách hỏi\s*\d*:|cách hỏi\s*\d*:)/i;
    const parts = text.split(splitStr);
    if (parts.length > 1) {
      const mainQuestion = parts[0].trim();
      const otherWays = parts.slice(1).map(p => p.trim());
      return { mainQuestion, otherWays };
    }
    return { mainQuestion: text, otherWays: null };
  };

  const { mainQuestion, otherWays } = parseQuestionText(currentQuestion?.content || "");

  const currentQuestionSpeechId = currentQuestion ? `q_${getItemKey(currentQuestion)}` : '';
  const questionLongPress = useLongPress({
    onLongPress: () => {
      if (!currentQuestion) return;
      speakVietnamese(mainQuestion, `q_${getItemKey(currentQuestion)}`);
    },
    disabled: !currentQuestion,
  });

  useEffect(() => {
    if (!currentQuestion || isSubmitted) {
      stopSpeaking();
      return;
    }

    const { mainQuestion: textToRead } = parseQuestionText(currentQuestion.content || '');
    if (textToRead) {
      void speakVietnamese(textToRead, `q_${getItemKey(currentQuestion)}`, {
        toggle: false,
        auto: true,
      });
    }

    return () => {
      stopSpeaking();
    };
  }, [currentQuestion, mockExamIndex, isSubmitted]);

  useEffect(() => {
    return () => stopSpeaking();
  }, []);

  useEffect(() => {
    setShowOtherWays(false);
    if (containerRef.current && containerRef.current.parentElement) {
      containerRef.current.parentElement.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [currentQuestion]);

  // Audio State
  const [isMuted, setIsMuted] = useState(() => {
    return localStorage.getItem('quiz_isMuted') === 'true';
  });
  const [isSFXMuted, setIsSFXMuted] = useState(() => {
    return localStorage.getItem('quiz_isSFXMuted') === 'true';
  });
  const [volume, setVolume] = useState(0.25);

  useEffect(() => {
    localStorage.setItem('quiz_isMuted', String(isMuted));
  }, [isMuted]);

  useEffect(() => {
    localStorage.setItem('quiz_isSFXMuted', String(isSFXMuted));
  }, [isSFXMuted]);
  const audioRef = React.useRef<HTMLAudioElement>(null);

  const feedbackRef = React.useRef<HTMLDivElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const autoAdvanceTimerRef = React.useRef<NodeJS.Timeout | null>(null);

  // Scroll to explanation when answered
  useEffect(() => {
    if (selectedOption && feedbackRef.current && !isExamMode) {
      setTimeout(() => {
        feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 100);
    }
  }, [selectedOption, isExamMode]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
    }
  }, [volume]);

  // Counters & SRS Session State
  const [masteredCount, setMasteredCount] = useState(0);
  const [sessionMeta, setSessionMeta] = useState<SessionMetaState>(() =>
    createDefaultSessionMeta(chapter.questions?.length || 0, studySession)
  );
  const [initialSessionQuestions, setInitialSessionQuestions] = useState<Question[]>([]);
  const requeuedCountsRef = useRef<Map<string, number>>(new Map());
  const totalQuestions = isExamMode ? (chapter.questions?.length || 0) : sessionMeta.initialTotal;

  // Exam and Timer State
  const [examAnswers, setExamAnswers] = useState<Record<string, string>>({});
  const [examWrongQuestions, setExamWrongQuestions] = useState<Question[]>([]);
  const [timeLeft, setTimeLeft] = useState<number | null>(chapter.timeLimit || null);
  const [startTime, setStartTime] = useState<number>(Date.now());
  const [timeSpent, setTimeSpent] = useState<number>(0);

  // Question Timer State
  const [questionTimeSpent, setQuestionTimeSpent] = useState<Record<string, number>>({});
  const [currentQuestionStartTime, setCurrentQuestionStartTime] = useState<number>(Date.now());
  const [currentQuestionTimer, setCurrentQuestionTimer] = useState<number>(0);

  // Streak State
  const [streak, setStreak] = useState(0);
  const [maxStreak, setMaxStreak] = useState(0);
  const [streakBroken, setStreakBroken] = useState(false);
  const [showStreakPopup, setShowStreakPopup] = useState(false);
  const [streakPopupText, setStreakPopupText] = useState("");

  // Ref for auto-save on exit/unmount
  const latestStateRef = useRef({
    queue: [] as Question[],
    sessionMeta,
    isExamMode,
    chapterId: chapter.chapter,
    unitKey,
  });

  useEffect(() => {
    latestStateRef.current = {
      queue,
      sessionMeta,
      isExamMode,
      chapterId: chapter.chapter,
      unitKey,
    };
  }, [queue, sessionMeta, isExamMode, chapter.chapter, unitKey]);

  // Initialize the queue when the chapter or studySession changes
  useEffect(() => {
    requeuedCountsRef.current = new Map();

    let sourceQuestions: Question[] = [];
    if (!isExamMode && studySession && studySession.questionIds.length > 0) {
      const qMap = new Map<string, Question>();
      (chapter.questions || []).forEach((q) => {
        qMap.set(String(q.id), q);
      });
      sourceQuestions = studySession.questionIds
        .map((id) => qMap.get(String(id)))
        .filter((q): q is Question => Boolean(q));
    } else {
      sourceQuestions = chapter.questions || [];
    }

    if (sourceQuestions.length > 0) {
      const initialQueue = sourceQuestions.map(shuffleQuestionOptions);
      setInitialSessionQuestions(sourceQuestions);
      setQueue(initialQueue);
      setCurrentQuestion(initialQueue[0]);
      setSessionMeta(createDefaultSessionMeta(initialQueue.length, studySession));
    } else {
      setInitialSessionQuestions([]);
      setQueue([]);
      setCurrentQuestion(null);
      setSessionMeta(createDefaultSessionMeta(0, studySession));
    }
    setMasteredCount(0);
    setSelectedOption(null);
    setIsCorrect(null);
    setWrongAttempts([]);
    setLastShakenOption(null);
    setKeyboardHoldingOption(null);
    
    // Reset Exam/Timer states
    setExamAnswers({});
    setExamWrongQuestions([]);
    setTimeLeft(chapter.timeLimit || null);
    setStartTime(Date.now());
    setTimeSpent(0);
    setQuestionTimeSpent({});
    setCurrentQuestionStartTime(Date.now());
    setCurrentQuestionTimer(0);
    setMockExamIndex(0);
    setIsSubmitted(false);
    setIsMobileGridOpen(false);
  }, [chapter, studySession, isExamMode]);

  // Auto-save on page unload or unmount if SRS session still has remaining questions
  useEffect(() => {
    const persistIfActive = () => {
      const { queue: qList, sessionMeta: meta, isExamMode: exam, chapterId, unitKey: activeUnitKey } = latestStateRef.current;
      if (!exam && qList.length > 0) {
        saveChapterSession({
          unitKey: activeUnitKey,
          chapterId,
          mode: meta.mode,
          modeLabel: meta.modeLabel,
          questionIds: qList.map((q) => q.id),
          initialTotal: meta.initialTotal,
          completedCount: meta.completedCount,
          correctInSession: meta.correctInSession,
          wrongInSession: meta.wrongInSession,
          levelCounts: meta.levelCounts,
          startedAt: meta.startedAt,
          updatedAt: Date.now(),
        });
      }
    };

    window.addEventListener('beforeunload', persistIfActive);
    return () => {
      window.removeEventListener('beforeunload', persistIfActive);
      persistIfActive();
    };
  }, []);

  const handleBackClick = () => {
    stopSpeaking();
    if (!isExamMode && queue.length > 0) {
      saveChapterSession({
        unitKey,
        chapterId: chapter.chapter,
        mode: sessionMeta.mode,
        modeLabel: sessionMeta.modeLabel,
        questionIds: queue.map((q) => q.id),
        initialTotal: sessionMeta.initialTotal,
        completedCount: sessionMeta.completedCount,
        correctInSession: sessionMeta.correctInSession,
        wrongInSession: sessionMeta.wrongInSession,
        levelCounts: sessionMeta.levelCounts,
        startedAt: sessionMeta.startedAt,
        updatedAt: Date.now(),
      });
      onProgressUpdated?.();
    }
    onBack();
  };

  // Timer Effect
  useEffect(() => {
    if (isExamMode && timeLeft !== null) {
      if (timeLeft > 0 && queue.length > 0 && currentQuestion) {
        const timer = setInterval(() => setTimeLeft(prev => prev! - 1), 1000);
        return () => clearInterval(timer);
      } else if (timeLeft === 0 && currentQuestion) {
        // Time's up! End exam early.
        if (!isSFXMuted) {
          playSFX('end', volume);
        }
        
        if (isMockExamMode) {
          setIsSubmitted(true);
        } else {
          setExamWrongQuestions(prev => {
            const newWrongs = [...prev];
            queue.forEach(q => {
              if (!newWrongs.find(existing => existing.id === q.id)) {
                newWrongs.push(q);
              }
            });
            return newWrongs;
          });
          setQueue([]);
          setCurrentQuestion(null);
        }
      }
    }
  }, [isExamMode, timeLeft, queue.length, currentQuestion, isMuted, volume]);

  // Current Question Timer Effect
  useEffect(() => {
    setCurrentQuestionStartTime(Date.now());
    setCurrentQuestionTimer(0);
  }, [currentQuestion?.id]);

  useEffect(() => {
    if (currentQuestion && !selectedOption) {
      const timer = setInterval(() => {
        setCurrentQuestionTimer(Math.floor((Date.now() - currentQuestionStartTime) / 1000));
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [currentQuestion, selectedOption, currentQuestionStartTime]);

  // Calculate Time Spent when finished
  useEffect(() => {
    if (((!currentQuestion && queue.length === 0) || (isMockExamMode && isSubmitted)) && timeSpent === 0 && totalQuestions > 0) {
      setTimeSpent(Math.floor((Date.now() - startTime) / 1000));
    }
  }, [currentQuestion, queue.length, timeSpent, startTime, totalQuestions, isMockExamMode, isSubmitted]);

  // Handle mock exam submission wrong questions
  useEffect(() => {
    if (isMockExamMode && isSubmitted) {
      const wrong: Question[] = [];
      let correct = 0;
      queue.forEach(q => {
        const ans = examAnswers[getItemKey(q)];
        if (!ans || ans.toUpperCase() !== resolveCorrectAnswer(q)) {
          wrong.push(q);
        } else {
          correct++;
        }
      });
      setExamWrongQuestions(wrong);
      setMasteredCount(correct);
    }
  }, [isMockExamMode, isSubmitted, queue, examAnswers]);

  const handleNext = (isAnswerCorrect: boolean) => {
    stopSpeaking();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    if (isMockExamMode) {
      if (mockExamIndex < queue.length - 1) {
        const nextQ = queue[mockExamIndex + 1];
        setMockExamIndex(prev => prev + 1);
        setCurrentQuestion(nextQ);
        setSelectedOption(examAnswers[getItemKey(nextQ)] || null);
        setIsCorrect(null);
      }
      return;
    }

    setQueue((prevQueue) => {
      const newQueue = [...prevQueue];
      newQueue.shift();

      if (isAnswerCorrect) {
        setMasteredCount((prev) => prev + 1);
      }

      if (newQueue.length > 0) {
        setCurrentQuestion(newQueue[0]);
      } else {
        setCurrentQuestion(null);
      }

      setSelectedOption(null);
      setIsCorrect(null);
      setWrongAttempts([]);
      setLastShakenOption(null);
      setKeyboardHoldingOption(null);
      return newQueue;
    });
  };

  const handleRateQuestion = (level: MemoryLevel) => {
    if (!currentQuestion || isCorrect === null || isExamMode) return;
    stopSpeaking();

    const hadFirstAttemptMistake = wrongAttempts.length > 0;
    const countsAsCleanCorrect = isCorrect && !hadFirstAttemptMistake;
    const qChapterId = currentQuestion.chapterId ?? chapter.chapter;
    const prevProgress = getQuestionProgress(qChapterId, currentQuestion.id);
    const policy = getQuestionMasteryPolicy(prevProgress, countsAsCleanCorrect);
    const effectiveLevel: MemoryLevel =
      level > policy.maxAllowedLevel ? policy.maxAllowedLevel : level;
    recordQuestionReview(qChapterId, currentQuestion.id, effectiveLevel, countsAsCleanCorrect);

    const newQueue = [...queue];
    const currentItem = newQueue.shift();
    const qKey = String(currentQuestion.id);

    if (effectiveLevel === 1 && currentItem) {
      const timesRequeued = requeuedCountsRef.current.get(qKey) || 0;
      const alreadyInQueue = newQueue.some((q) => String(q.id) === qKey);
      if (timesRequeued < 1 && !alreadyInQueue) {
        requeuedCountsRef.current.set(qKey, timesRequeued + 1);
        const shuffledAgain = shuffleQuestionOptions(currentItem);
        const insertIndex = Math.min(3, newQueue.length);
        newQueue.splice(insertIndex, 0, shuffledAgain);
      }
    }

    if (isCorrect && policy.canMasterNow) {
      setMasteredCount((prev) => prev + 1);
    }

    const updatedMeta: SessionMetaState = {
      ...sessionMeta,
      completedCount: sessionMeta.completedCount + 1,
      correctInSession: sessionMeta.correctInSession + (countsAsCleanCorrect ? 1 : 0),
      wrongInSession: sessionMeta.wrongInSession + (countsAsCleanCorrect ? 0 : 1),
      levelCounts: {
        ...sessionMeta.levelCounts,
        [effectiveLevel]: (sessionMeta.levelCounts[effectiveLevel] || 0) + 1,
      },
    };
    setSessionMeta(updatedMeta);

    if (newQueue.length > 0) {
      saveChapterSession({
        unitKey,
        chapterId: chapter.chapter,
        mode: updatedMeta.mode,
        modeLabel: updatedMeta.modeLabel,
        questionIds: newQueue.map((q) => q.id),
        initialTotal: updatedMeta.initialTotal,
        completedCount: updatedMeta.completedCount,
        correctInSession: updatedMeta.correctInSession,
        wrongInSession: updatedMeta.wrongInSession,
        levelCounts: updatedMeta.levelCounts,
        startedAt: updatedMeta.startedAt,
        updatedAt: Date.now(),
      });
    } else {
      clearChapterSession(unitKey);
    }

    latestStateRef.current = {
      queue: newQueue,
      sessionMeta: updatedMeta,
      isExamMode,
      chapterId: chapter.chapter,
      unitKey,
    };

    onProgressUpdated?.();

    setQueue(newQueue);
    setCurrentQuestion(newQueue.length > 0 ? newQueue[0] : null);
    setSelectedOption(null);
    setIsCorrect(null);
    setWrongAttempts([]);
    setLastShakenOption(null);
    setKeyboardHoldingOption(null);
  };

  const handleSelectOption = (key: string) => {
    if (!currentQuestion) return;

    unlockAudio();

    // Play background music if not muted and paused (bypasses browser autoplay block on first gesture)
    if (audioRef.current && !isMuted && audioRef.current.paused) {
      setPlaybackAudioSession();
      audioRef.current.play().catch(() => {});
    }

    const itemKey = getItemKey(currentQuestion);

    if (isMockExamMode) {
      if (selectedOption === key) {
        // Toggle off
        setSelectedOption(null);
        setExamAnswers(prev => {
          const next = { ...prev };
          delete next[itemKey];
          return next;
        });
      } else {
        setSelectedOption(key);
        setExamAnswers(prev => ({ ...prev, [itemKey]: key }));
      }
      return;
    }

    if (selectedOption) return; // Question already resolved
    if (wrongAttempts.includes(key)) return; // Already ruled out on attempt 1

    const correctKey = resolveCorrectAnswer(currentQuestion);
    const isAnswerCorrect = key.toUpperCase() === correctKey;

    if (isAnswerCorrect) {
      stopSpeaking();
      setSelectedOption(key);
      setIsCorrect(true);

      const timeSpentOnThis = Math.floor((Date.now() - currentQuestionStartTime) / 1000);
      setQuestionTimeSpent(prev => ({
        ...prev,
        [itemKey]: (prev[itemKey] || 0) + timeSpentOnThis
      }));

      if (wrongAttempts.length === 0) {
        const newStreak = streak + 1;
        setStreak(newStreak);
        setMaxStreak(prev => Math.max(prev, newStreak));
        setStreakBroken(false);

        if (newStreak >= 3) {
          setShowStreakPopup(true);
          const messages = ["Đang vào guồng!", "Không thể cản bước!", "Tuyệt vời!", "Quá đỉnh!", "Rất chắc tay!"];
          setStreakPopupText(messages[(newStreak - 3) % messages.length]);
          setTimeout(() => setShowStreakPopup(false), 2000);
        }

        if (!isSFXMuted) {
          if (newStreak > 0 && newStreak % 5 === 0) {
            playSFX('streak5', 1.0);
          } else {
            playSFX('correct', 0.6);
          }
        }
      } else {
        // Attempt 2 succeeded after attempt 1 mistake
        if (!isSFXMuted) {
          playSFX('correct', 0.55);
        }
      }

      setExamAnswers(prev => {
        if (!prev[itemKey]) {
          return { ...prev, [itemKey]: key };
        }
        return prev;
      });
      return;
    }

    // Wrong selection path
    stopSpeaking();
    if (streak >= 3) {
      setStreakBroken(true);
    }
    setStreak(0);

    if (!isSFXMuted) {
      playSFX('wrong', 0.55);
    }

    setExamWrongQuestions(prev => {
      if (!prev.find(q => getItemKey(q) === itemKey)) {
        return [...prev, currentQuestion];
      }
      return prev;
    });

    setLastShakenOption(key);

    const nextWrongAttempts = [...wrongAttempts, key];
    setWrongAttempts(nextWrongAttempts);

    // 1st wrong attempt in study mode: notify wrong only, hold back correct answer & let user try 1 more time
    if (nextWrongAttempts.length === 1) {
      return;
    }

    // 2nd wrong attempt: resolve question, reveal & speak correct answer
    setSelectedOption(key);
    setIsCorrect(false);

    const timeSpentOnThis = Math.floor((Date.now() - currentQuestionStartTime) / 1000);
    setQuestionTimeSpent(prev => ({
      ...prev,
      [itemKey]: (prev[itemKey] || 0) + timeSpentOnThis
    }));

    const matchedEntry = Object.entries(currentQuestion.options || {}).find(
      ([k]) => k.toUpperCase() === correctKey
    );
    const resolvedKey = matchedEntry?.[0] || correctKey;
    const correctText = matchedEntry?.[1];
    if (correctText) {
      void speakVietnamese(`${resolvedKey}. ${correctText}`, `opt_${itemKey}_${resolvedKey}`, {
        toggle: false,
      });
    }

    setExamAnswers(prev => {
      if (!prev[itemKey]) {
        return { ...prev, [itemKey]: key };
      }
      return prev;
    });
  };

  const holdTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const consumedHoldKeysRef = useRef<Set<string>>(new Set());
  const latestKeyboardActionsRef = useRef({
    currentQuestion,
    selectedOption,
    isCorrect,
    isExamMode,
    isMockExamMode,
    mockExamIndex,
    queue,
    examAnswers,
    wrongAttempts,
    handleNext,
    handleSelectOption,
    handleRateQuestion,
  });

  useEffect(() => {
    latestKeyboardActionsRef.current = {
      currentQuestion,
      selectedOption,
      isCorrect,
      isExamMode,
      isMockExamMode,
      mockExamIndex,
      queue,
      examAnswers,
      wrongAttempts,
      handleNext,
      handleSelectOption,
      handleRateQuestion,
    };
  });

  // Clear hold timers when switching questions or losing window focus
  const clearAllKeyboardHoldTimers = () => {
    holdTimersRef.current.forEach((timer) => clearTimeout(timer));
    holdTimersRef.current.clear();
    consumedHoldKeysRef.current.clear();
    setKeyboardHoldingOption(null);
  };

  useEffect(() => {
    clearAllKeyboardHoldTimers();
  }, [currentQuestion?.id, mockExamIndex]);

  // Keyboard Navigation: tap 1-4 to select/rate, hold 1-4 (~320ms) to read option aloud, press 0 to read/stop explanation
  useEffect(() => {
    const HOLD_TO_READ_MS = 320;

    const getOrderedOptions = (q: Question | null) =>
      Object.entries(q?.options || {}).filter(([, text]) => Boolean(text));

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      const ctx = latestKeyboardActionsRef.current;

      if (ctx.isMockExamMode) {
        if (e.key === 'ArrowRight') {
          ctx.handleNext(false);
          return;
        }
        if (e.key === 'ArrowLeft') {
          if (ctx.mockExamIndex > 0) {
            const prevIdx = ctx.mockExamIndex - 1;
            const prevQ = ctx.queue[prevIdx];
            setMockExamIndex(prevIdx);
            setCurrentQuestion(prevQ);
            setSelectedOption(ctx.examAnswers[getItemKey(prevQ)] || null);
            setIsCorrect(null);
          }
          return;
        }
      }

      if (e.key === '0') {
        if (e.repeat) return;
        if (!ctx.isExamMode && ctx.selectedOption && ctx.currentQuestion) {
          e.preventDefault();
          unlockAudio('playback');
          const expText =
            ctx.currentQuestion.explanation && ctx.currentQuestion.explanation.trim() !== ''
              ? ctx.currentQuestion.explanation
              : `Đáp án đúng: ${resolveCorrectAnswer(ctx.currentQuestion)}.`;
          void speakVietnamese(expText, `exp_${getItemKey(ctx.currentQuestion)}`);
        }
        return;
      }

      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        if (e.repeat) return;
        if (!ctx.currentQuestion || holdTimersRef.current.has(e.key)) return;

        const orderedOpts = getOrderedOptions(ctx.currentQuestion);
        const optIndex = Number(e.key) - 1;
        const targetEntry = orderedOpts[optIndex];
        if (!targetEntry) return;

        const [optKey, optText] = targetEntry;
        const speechId = `opt_${getItemKey(ctx.currentQuestion)}_${optKey}`;

        unlockAudio('playback');
        setKeyboardHoldingOption(optKey);

        const timer = setTimeout(() => {
          holdTimersRef.current.delete(e.key);
          consumedHoldKeysRef.current.add(e.key);
          setKeyboardHoldingOption((prev) => (prev === optKey ? null : prev));
          void speakVietnamese(`${optKey}. ${optText}`, speechId);
        }, HOLD_TO_READ_MS);

        holdTimersRef.current.set(e.key, timer);
        return;
      }

      if ((!ctx.selectedOption || ctx.isMockExamMode) && ctx.currentQuestion) {
        if (e.repeat) return;
        const orderedOpts = getOrderedOptions(ctx.currentQuestion);
        const optionKeys = orderedOpts.map(([k]) => k);
        let keyToSelect: string | null = null;

        if (e.key === 'a' || e.key === 'A') keyToSelect = 'A';
        if (e.key === 'b' || e.key === 'B') keyToSelect = 'B';
        if (e.key === 'c' || e.key === 'C') keyToSelect = 'C';
        if (e.key === 'd' || e.key === 'D') keyToSelect = 'D';

        if (
          keyToSelect &&
          optionKeys.includes(keyToSelect) &&
          (ctx.isMockExamMode || !ctx.wrongAttempts.includes(keyToSelect))
        ) {
          ctx.handleSelectOption(keyToSelect);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key !== '1' && e.key !== '2' && e.key !== '3' && e.key !== '4') return;

      const timer = holdTimersRef.current.get(e.key);
      if (timer) {
        clearTimeout(timer);
        holdTimersRef.current.delete(e.key);
      }
      setKeyboardHoldingOption(null);

      if (consumedHoldKeysRef.current.has(e.key)) {
        consumedHoldKeysRef.current.delete(e.key);
        return;
      }

      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const ctx = latestKeyboardActionsRef.current;
      if (!ctx.currentQuestion) return;

      if (!ctx.selectedOption || ctx.isMockExamMode) {
        const orderedOpts = getOrderedOptions(ctx.currentQuestion);
        const targetEntry = orderedOpts[Number(e.key) - 1];
        if (!targetEntry) return;
        const [optKey] = targetEntry;
        if (ctx.isMockExamMode || !ctx.wrongAttempts.includes(optKey)) {
          ctx.handleSelectOption(optKey);
        }
      } else if (ctx.selectedOption && !ctx.isExamMode && ctx.isCorrect !== null) {
        const countsAsCleanCorrect = ctx.isCorrect && ctx.wrongAttempts.length === 0;
        const existingProgress = getQuestionProgress(
          ctx.currentQuestion.chapterId ?? chapter.chapter,
          ctx.currentQuestion.id
        );
        const policy = getQuestionMasteryPolicy(existingProgress, countsAsCleanCorrect);
        if (e.key === '1') ctx.handleRateQuestion(1);
        else if (e.key === '2') ctx.handleRateQuestion(2);
        else if (e.key === '3' && policy.maxAllowedLevel >= 3) ctx.handleRateQuestion(3);
        else if (e.key === '4' && policy.maxAllowedLevel >= 4) ctx.handleRateQuestion(4);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearAllKeyboardHoldTimers);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearAllKeyboardHoldTimers);
      clearAllKeyboardHoldTimers();
    };
  }, []);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // If there are no questions in this chapter
  const renderQuizContent = () => {
    if (totalQuestions === 0) {
      return (
        <div className="max-w-2xl mx-auto mt-4 w-full px-4">
          <div className="border border-zinc-200 rounded-xl p-8 text-center">
            <p className="text-zinc-700 font-semibold text-sm">Chưa có câu hỏi nào trong phiên này.</p>
          </div>
        </div>
      );
    }

    // If the user has completed all questions
    if ((!currentQuestion && queue.length === 0) || (isMockExamMode && isSubmitted)) {
      const isPerfect = examWrongQuestions.length === 0 && Object.keys(examAnswers).length === totalQuestions;
      
      // Calculate correct score by checking answers
      const correctScore = chapter.questions.reduce((acc, q) => {
        const ans = examAnswers[getItemKey(q)];
        if (ans && ans.toUpperCase() === resolveCorrectAnswer(q)) {
          return acc + 1;
        }
        return acc;
      }, 0);

      return (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          className="max-w-2xl mx-auto mt-2 sm:mt-4 w-full px-4 sm:px-0 pb-12"
        >
          <div className="text-center pb-6 border-b border-zinc-200 mb-6">
            <div className="w-12 h-12 bg-green-50 border border-green-200 rounded-full flex items-center justify-center mx-auto mb-3">
              <Check strokeWidth={2.5} className="w-6 h-6 text-green-600" />
            </div>
            <h2 className="text-base sm:text-lg font-bold uppercase tracking-wide text-zinc-900 mb-1">
              {isExamMode ? 'Hoàn thành bài thi' : 'Hoàn thành phiên ôn tập'}
            </h2>
            
            {isExamMode ? (
              <div className="mt-4">
                <p className="font-extrabold text-3xl sm:text-4xl text-[#b91c1c] tabular-nums">
                  {totalQuestions > 0 ? ((correctScore / totalQuestions) * 10).toFixed(2) : "0.00"} <span className="text-base text-zinc-400">/ 10</span>
                </p>
                <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-semibold mt-3 tabular-nums">
                  <span className="text-green-600">Đúng: {correctScore}</span>
                  <span className="text-red-600">Sai: {Object.keys(examAnswers).length - correctScore}</span>
                  <span className="text-zinc-500">Bỏ trống: {totalQuestions - Object.keys(examAnswers).length}</span>
                </div>
              </div>
            ) : (
              <div className="mt-2">
                <p className="text-xs sm:text-sm text-zinc-500 mb-4">
                  {sessionMeta.modeLabel}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-zinc-200 border border-zinc-200 rounded-xl overflow-hidden text-left">
                  <div className="p-3 bg-white">
                    <div className="text-[11px] font-medium text-red-700">Mức 1 · Rất khó</div>
                    <div className="text-lg font-extrabold text-red-600 tabular-nums">
                      {sessionMeta.levelCounts[1] || 0}
                    </div>
                  </div>
                  <div className="p-3 bg-white">
                    <div className="text-[11px] font-medium text-amber-700">Mức 2 · Khó</div>
                    <div className="text-lg font-extrabold text-amber-600 tabular-nums">
                      {sessionMeta.levelCounts[2] || 0}
                    </div>
                  </div>
                  <div className="p-3 bg-white">
                    <div className="text-[11px] font-medium text-sky-700">Mức 3 · Khá nhớ</div>
                    <div className="text-lg font-extrabold text-sky-600 tabular-nums">
                      {sessionMeta.levelCounts[3] || 0}
                    </div>
                  </div>
                  <div className="p-3 bg-white">
                    <div className="text-[11px] font-medium text-green-700">Mức 4 · Đã thuộc</div>
                    <div className="text-lg font-extrabold text-green-600 tabular-nums">
                      {sessionMeta.levelCounts[4] || 0}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className={`grid ${isExamMode ? 'grid-cols-2' : 'grid-cols-3'} gap-2 py-4 my-5 border-y border-zinc-200`}>
              <div>
                <div className="text-[11px] text-zinc-500">Thời gian</div>
                <div className="text-sm sm:text-base font-bold text-zinc-900 tabular-nums mt-0.5">
                  {formatTime(timeSpent)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">{isExamMode ? 'Số câu' : 'Chuỗi đúng'}</div>
                <div className="text-sm sm:text-base font-bold text-zinc-900 tabular-nums mt-0.5">
                  {isExamMode ? totalQuestions : maxStreak}
                </div>
              </div>
              {!isExamMode && (
                <div>
                  <div className="text-[11px] text-zinc-500">Tổng lượt lật</div>
                  <div className="text-sm sm:text-base font-bold text-zinc-900 tabular-nums mt-0.5">
                    {getChapterStats(chapter).totalReviews}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <button 
                onClick={handleBackClick}
                className="btn-primary w-full sm:w-auto px-5 py-2.5 min-h-[44px] text-xs font-semibold"
              >
                {isExamMode
                  ? 'Chọn lại'
                  : chapter.isTopic
                  ? isPrecisionUnit(chapter)
                    ? 'Quay về nhóm'
                    : 'Quay về cụm'
                  : 'Quay về chương'}
              </button>
              <button 
                onClick={() => {
                  requeuedCountsRef.current = new Map();
                  const restartSource = isExamMode ? chapter.questions : initialSessionQuestions;
                  const initialQueue = restartSource.map(shuffleQuestionOptions);
                  setQueue(initialQueue);
                  setCurrentQuestion(initialQueue[0] || null);
                  setSessionMeta(createDefaultSessionMeta(initialQueue.length, studySession ? {
                    ...studySession,
                    questionIds: restartSource.map((q) => q.id),
                    initialTotal: initialQueue.length,
                    completedCount: 0,
                    correctInSession: 0,
                    wrongInSession: 0,
                    levelCounts: { 1: 0, 2: 0, 3: 0, 4: 0 },
                    startedAt: Date.now(),
                  } : null));
                  setMasteredCount(0);
                  setSelectedOption(null);
                  setIsCorrect(null);
                  setWrongAttempts([]);
                  setLastShakenOption(null);
                  setKeyboardHoldingOption(null);
                  setExamAnswers({});
                  setExamWrongQuestions([]);
                  setTimeLeft(chapter.timeLimit || null);
                  setStartTime(Date.now());
                  setTimeSpent(0);
                  setStreak(0);
                  setMaxStreak(0);
                  setStreakBroken(false);
                  setMockExamIndex(0);
                  setIsSubmitted(false);
                }}
                className="btn-ghost w-full sm:w-auto px-6 py-2.5 min-h-[44px] text-xs font-semibold"
              >
                {isExamMode ? 'Làm lại từ đầu' : 'Làm lại phiên này'}
              </button>
            </div>
          </div>

          {/* Display questions for review */}
          {(isExamMode ? chapter.questions : examWrongQuestions)?.length > 0 && (
            <div className="mt-8">
              <h3 className="text-xs font-semibold tracking-wide text-zinc-500 mb-3">
                {isExamMode ? "Chi tiết bài làm" : `Câu cần xem lại (${examWrongQuestions.length})`}
              </h3>
              <div className="border border-zinc-200 rounded-2xl divide-y divide-zinc-200 bg-white overflow-hidden">
                {(isExamMode ? chapter.questions : examWrongQuestions).map((q) => {
                  const qItemKey = getItemKey(q);
                  const resolvedAns = resolveCorrectAnswer(q);
                  return (
                  <div key={qItemKey} className="p-4 text-text-primary">
                    <div className="text-xs font-bold text-[#b91c1c] mb-1">
                      {isExamMode ? `${getShortChapterName(q.chapterId ?? chapter.chapter)} · ` : ''}Câu {q.id}
                    </div>
                    <p className="font-semibold text-sm mb-3 leading-relaxed text-zinc-900">
                      <ContentRenderer content={q.content.split(/(?=Cách hỏi\s*\d*:|cách hỏi\s*\d*:)/i)[0]} className="inline" />
                    </p>
                    
                    <div className="space-y-1.5">
                      {Object.entries(q.options).map(([key, text]) => {
                        const isSelected = examAnswers[qItemKey] === key;
                        const isOptCorrect = resolvedAns === key.toUpperCase();
                        
                        let optionClass = "flex items-start gap-2.5 px-3 py-2 rounded-lg border text-xs sm:text-sm ";
                        if (isOptCorrect) optionClass += "bg-green-50 border-green-300 text-green-800 font-semibold ";
                        else if (isSelected && !isOptCorrect) optionClass += "bg-red-50 border-red-300 text-red-600 line-through font-semibold ";
                        else optionClass += "bg-white border-zinc-200 text-zinc-500 ";
                        
                        return (
                          <div key={key} className={optionClass}>
                            <span className="font-bold shrink-0">{key}.</span>
                            <span className="flex-1">{String(text)}</span>
                            {isOptCorrect && <Check className="w-4 h-4 text-green-600 shrink-0 mt-0.5" strokeWidth={2.5}/>}
                            {isSelected && !isOptCorrect && <X className="w-4 h-4 text-red-600 shrink-0 mt-0.5" strokeWidth={2.5}/>}
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-3 bg-[#fef2f2] border border-[#fecaca] p-3 rounded-lg text-xs sm:text-sm text-zinc-800">
                      <ContentRenderer 
                        content={(q.explanation && q.explanation.trim() !== "") 
                          ? q.explanation 
                          : `Đáp án đúng: ${resolvedAns}.`
                        } 
                      />
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}
        </motion.div>
      );
    }

    return (
      <div ref={containerRef} className={`${isMockExamMode && !isSubmitted ? "max-w-6xl flex flex-col md:flex-row md:items-start gap-6" : "max-w-3xl flex flex-col"} mx-auto w-full px-4 sm:px-0 pb-10`}>
          {currentQuestion && !isSubmitted && (
            <>
              {isMockExamMode && (
                <div className="hidden md:flex w-72 shrink-0 bg-white p-4 border border-zinc-200 md:sticky md:top-4 md:order-1 xl:max-h-[calc(100vh-7rem)] flex-col xl:overflow-hidden rounded-2xl">
                  <div className="flex justify-between items-center mb-3.5 border-b border-zinc-200 pb-3">
                    <p className="font-bold text-zinc-900 text-xs sm:text-sm tracking-tight">Danh sách câu hỏi</p>
                    <button 
                      onClick={() => setIsSubmitted(true)}
                      className="btn-primary py-1.5 px-3.5 text-xs"
                    >
                      Nộp bài
                    </button>
                  </div>
                  <div className="grid grid-cols-5 gap-2 overflow-y-auto scrollbar-hide pb-2">
                    {queue.map((q, idx) => {
                      const qItemKey = getItemKey(q);
                      const ans = examAnswers[qItemKey];
                      const isCurrent = idx === mockExamIndex;
                      return (
                        <button
                          key={qItemKey}
                          onClick={() => {
                            setMockExamIndex(idx);
                            setCurrentQuestion(q);
                            setSelectedOption(examAnswers[qItemKey] || null);
                            setIsCorrect(null);
                          }}
                          className={`aspect-square border rounded-xl font-bold flex items-center justify-center transition-colors cursor-pointer select-none text-xs tabular-nums
                            ${isCurrent ? 'bg-[#b91c1c] text-white border-[#b91c1c]' : 
                              ans ? 'bg-amber-300 text-zinc-900 border-amber-400' : 'bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50'}
                          `}
                        >
                          {idx + 1}
                        </button>
                      )
                    })}
                  </div>
                  <div className="mt-3 pt-3 border-t border-zinc-200 flex flex-wrap md:flex-col gap-x-4 gap-y-1.5 text-xs font-medium text-zinc-700 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="w-3.5 h-3.5 rounded bg-[#b91c1c] border border-[#b91c1c] inline-block shrink-0" />
                      <span>Đang làm</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-3.5 h-3.5 rounded bg-amber-300 border border-amber-400 inline-block shrink-0" />
                      <span>Đã chọn</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-3.5 h-3.5 rounded bg-white border border-zinc-300 inline-block shrink-0" />
                      <span>Chưa làm</span>
                    </div>
                  </div>
                </div>
              )}
              <div className={`flex-1 w-full max-w-3xl flex flex-col min-w-0 ${isMockExamMode ? 'order-1 md:order-2' : ''}`}>
              {/* Top Utility Bar */}
              <div className="flex items-center justify-between gap-2 py-2 mb-2 border-b border-zinc-100">
                <div className="flex items-center gap-2">
                  {!isExamMode && (
                    <div className={`text-xs font-semibold tabular-nums relative ${streak > 0 ? "text-[#b91c1c]" : "text-zinc-400"}`}>
                      <span>Chuỗi {streak}</span>
                      <AnimatePresence>
                        {showStreakPopup && (
                          <motion.div
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: -24 }}
                            exit={{ opacity: 0 }}
                            className="absolute -top-2 left-0 z-50 whitespace-nowrap text-[#b91c1c] font-bold text-xs pointer-events-none"
                          >
                            {streakPopupText}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}

                  {isMockExamMode && (
                    <button
                      type="button"
                      onClick={() => setIsMobileGridOpen(true)}
                      className="md:hidden inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 active:scale-95 text-xs font-semibold text-zinc-800 tabular-nums transition-all cursor-pointer"
                      aria-label="Mở danh sách câu hỏi"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 text-[#b91c1c]" />
                      <span>{mockExamIndex + 1}/{totalQuestions}</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 sm:gap-3 relative ml-auto">
                  <div className="hidden lg:flex items-center gap-1.5">
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.01"
                      value={volume}
                      onChange={(e) => {
                        setVolume(parseFloat(e.target.value));
                        if (parseFloat(e.target.value) > 0) setIsMuted(false);
                      }}
                      className="w-14 h-1 bg-zinc-200 rounded-lg appearance-none cursor-pointer accent-[#b91c1c] outline-none"
                    />
                  </div>
                  <button 
                    onClick={() => {
                      const nextMuted = !isMuted;
                      setIsMuted(nextMuted);
                      unlockAudio();
                      if (audioRef.current) {
                        if (nextMuted) {
                          audioRef.current.pause();
                        } else {
                          setPlaybackAudioSession();
                          audioRef.current.muted = false;
                          audioRef.current.volume = volume;
                          audioRef.current.play().catch(() => {});
                        }
                      }
                    }}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-zinc-100 rounded-xl transition-colors cursor-pointer relative"
                    title={isMuted ? "Bật nhạc nền" : "Tắt nhạc nền"}
                  >
                    <Music className={`w-4 h-4 ${isMuted ? "text-zinc-400" : "text-[#b91c1c]"}`} />
                    {isMuted && (
                      <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <span className="w-4 h-[1.5px] bg-zinc-400 rotate-45 block" />
                      </span>
                    )}
                  </button>

                  <button 
                    onClick={() => {
                      const nextSFXMuted = !isSFXMuted;
                      setIsSFXMuted(nextSFXMuted);
                      if (!nextSFXMuted) {
                        unlockAudio();
                      }
                    }}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-zinc-100 rounded-xl transition-colors cursor-pointer"
                    title={isSFXMuted ? "Bật âm hiệu ứng" : "Tắt âm hiệu ứng"}
                  >
                    {isSFXMuted ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4 text-[#b91c1c]" />}
                  </button>

                  {isExamMode && timeLeft !== null && (
                    <span className="text-xs sm:text-sm font-bold text-[#b91c1c] tabular-nums">
                      {formatTime(timeLeft)}
                    </span>
                  )}

                  {isMockExamMode ? (
                    <span className="hidden md:inline text-xs sm:text-sm font-semibold text-zinc-500 tabular-nums pl-2 border-l border-zinc-200">
                      <strong className="text-zinc-900">{mockExamIndex + 1}</strong>/{totalQuestions}
                    </span>
                  ) : (
                    <span className="text-xs sm:text-sm font-semibold text-zinc-500 tabular-nums pl-2 border-l border-zinc-200">
                      {isExamMode ? (
                        <>
                          <strong className="text-zinc-900">{totalQuestions - queue.length + 1}</strong>/{totalQuestions}
                        </>
                      ) : (
                        <>
                          Còn <strong className="text-zinc-900">{queue.length}</strong>
                        </>
                      )}
                    </span>
                  )}
                </div>
              </div>

              {tts.error && (
                <div className="mb-3 px-3 py-2 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-medium">
                  {tts.error}
                </div>
              )}

              {/* Question Surface (Flat on mobile, minimal 1px border on desktop) */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${getItemKey(currentQuestion)}_${mockExamIndex}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -5 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className="py-2 sm:p-6 sm:border sm:border-zinc-200 sm:rounded-2xl bg-white text-text-primary"
                >
                  {(() => {
                    const isQuestionTTSActive =
                      tts.activeId === currentQuestionSpeechId && tts.status !== 'idle';
                    return (
                      <div
                        {...questionLongPress.handlers}
                        className={`mb-4 sm:mb-5 touch-callout-none rounded-xl transition-colors ${
                          isQuestionTTSActive || questionLongPress.isPressing
                            ? 'bg-[#fef2f2]/60 ring-1 ring-[#b91c1c]/25 p-2.5 -m-2.5'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 min-w-0">
                            <span className="text-xs font-bold text-[#b91c1c] tabular-nums">
                              Câu {isMockExamMode ? mockExamIndex + 1 : currentQuestion.id}
                            </span>
                            {!isExamMode && (() => {
                              const prog = getQuestionProgress(
                                currentQuestion.chapterId ?? chapter.chapter,
                                currentQuestion.id
                              );
                              if (!prog || prog.reviewCount === 0) return null;
                              const isReinforcingNow =
                                prog.lastWasWrong ||
                                (prog.recoveryTarget !== undefined &&
                                  prog.recoveryTarget > 1 &&
                                  (prog.recoveryStreak ?? 0) < prog.recoveryTarget);
                              const target = prog.recoveryTarget ?? (prog.wrongCount >= 2 ? 3 : 2);
                              const streak = prog.recoveryStreak ?? 0;

                              return (
                                <span
                                  className={`text-[11px] font-medium tabular-nums truncate ${
                                    isReinforcingNow ? 'text-amber-700' : 'text-zinc-500'
                                  }`}
                                >
                                  Lật {prog.reviewCount}
                                  {prog.wrongCount > 0 && ` · Sai ${prog.wrongCount}`}
                                  {isReinforcingNow && ` · Củng cố ${streak}/${target}`}
                                </span>
                              );
                            })()}
                          </div>
                          {isQuestionTTSActive ? (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                stopSpeaking();
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              {tts.status === 'speaking' ? <AudioWaveBars /> : <Volume2 className="w-3 h-3" />}
                              <span>{tts.status === 'loading' ? 'Đang tải...' : 'Đang đọc · Dừng'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                unlockAudio('playback');
                                void speakVietnamese(mainQuestion, currentQuestionSpeechId, { toggle: false });
                              }}
                              aria-label="Nghe lại câu hỏi"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-zinc-400 hover:text-[#b91c1c] hover:bg-[#fef2f2]/60 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Nghe lại</span>
                            </button>
                          )}
                        </div>
                        <h1 className="font-semibold text-sm sm:text-base leading-relaxed text-zinc-900">
                          <ContentRenderer content={mainQuestion} className="inline" />
                          {otherWays && (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={() => setShowOtherWays(!showOtherWays)}
                              className="inline-flex items-center justify-center ml-1.5 text-zinc-400 hover:text-[#b91c1c] align-middle cursor-pointer"
                              title="Xem các cách hỏi khác"
                            >
                              <HelpCircle strokeWidth={2} className="w-4 h-4" />
                            </button>
                          )}
                        </h1>

                        {showOtherWays && otherWays && (
                          <div className="mt-3 bg-[#fef2f2] border border-[#fecaca] p-3 text-xs sm:text-sm text-zinc-700 rounded-xl">
                            <p className="font-bold mb-1">Các cách hỏi khác:</p>
                            <ul className="space-y-1 list-disc list-inside marker:text-[#b91c1c]">
                              {otherWays.map((way, idx) => (
                                <li key={idx} className="leading-snug"><ContentRenderer content={way} className="inline" /></li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* 1st Wrong Attempt Retry Prompt */}
                  <AnimatePresence>
                    {!isExamMode && !selectedOption && wrongAttempts.length === 1 && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="mb-3 flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-amber-300 bg-amber-50/85 text-amber-900 text-xs sm:text-sm font-semibold"
                      >
                        <RotateCcw className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>Chưa chính xác — bạn còn 1 lần chọn nữa</span>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Answer Options */}
                  {(() => {
                    const correctKey = resolveCorrectAnswer(currentQuestion);
                    const optionEntries = Object.entries(currentQuestion.options || {}).filter(
                      ([, text]) => Boolean(text)
                    );
                    const showDiff = !isExamMode && Boolean(selectedOption) && wrongAttempts.length > 0;
                    const diffResult = showDiff
                      ? computeAnswerDifferences(currentQuestion.options, correctKey, wrongAttempts)
                      : null;

                    return (
                      <>
                        <div className="space-y-2.5">
                          {optionEntries.map(([key, text], idx) => {
                            const isFinalSelected = selectedOption === key;
                            const isWrongTried = !isExamMode && wrongAttempts.includes(key);
                            const isCorrectAnswerOption = key.toUpperCase() === correctKey;
                            const isLocked = isMockExamMode
                              ? false
                              : Boolean(selectedOption) || isWrongTried;

                            let buttonClass =
                              'w-full text-left px-3.5 py-3 min-h-[50px] rounded-2xl transition-all duration-150 ease-out flex items-center gap-3 group select-none border ';
                            let circleClass =
                              'w-7 h-7 sm:w-8 sm:h-8 border flex items-center justify-center font-bold text-xs sm:text-sm shrink-0 rounded-full transition-colors duration-150 ';
                            let textClass = 'text-xs sm:text-sm leading-relaxed flex-1 font-medium ';

                            if (isExamMode) {
                              buttonClass += 'cursor-pointer active:scale-[0.985] ';
                              if (isFinalSelected) {
                                buttonClass += 'border-[#b91c1c] bg-[#fef2f2] text-[#b91c1c]';
                                circleClass += 'border-[#b91c1c] bg-[#b91c1c] text-white';
                                textClass += 'text-zinc-900 font-semibold';
                              } else {
                                buttonClass += 'border-zinc-200 bg-white hover:border-[#b91c1c] hover:bg-[#fef2f2]/40';
                                circleClass += 'border-zinc-300 text-zinc-600 bg-zinc-50 group-hover:bg-[#b91c1c] group-hover:text-white group-hover:border-[#b91c1c]';
                                textClass += 'text-zinc-900';
                              }
                            } else if (selectedOption) {
                              if (isCorrectAnswerOption) {
                                buttonClass += 'border-emerald-500 bg-emerald-50/75 text-emerald-950';
                                circleClass += 'border-emerald-600 bg-emerald-600 text-white';
                                textClass += 'text-zinc-900';
                              } else if (isWrongTried || (isFinalSelected && !isCorrect)) {
                                buttonClass += 'border-red-400 bg-red-50/75 text-red-900';
                                circleClass += 'border-red-500 bg-red-600 text-white';
                                textClass += 'text-zinc-800';
                              } else {
                                buttonClass += 'border-zinc-200 opacity-45 bg-zinc-50';
                                circleClass += 'border-zinc-200 text-zinc-400 bg-white';
                                textClass += 'text-zinc-400';
                              }
                            } else if (isWrongTried) {
                              // Wrong on attempt 1, awaiting attempt 2
                              buttonClass += 'border-red-400 bg-red-50/85 text-red-800 cursor-not-allowed';
                              circleClass += 'border-red-500 bg-red-600 text-white';
                              textClass += 'text-red-800';
                            } else {
                              buttonClass +=
                                'border-zinc-200 bg-white hover:border-[#b91c1c] hover:bg-[#fef2f2]/40 active:bg-[#fef2f2] active:scale-[0.985] cursor-pointer';
                              circleClass +=
                                'border-zinc-300 text-zinc-600 bg-zinc-50 group-hover:bg-[#b91c1c] group-hover:text-white group-hover:border-[#b91c1c]';
                              textClass += 'text-zinc-900';
                            }

                            const rightIcon =
                              !isExamMode && selectedOption && isCorrectAnswerOption ? (
                                <Check strokeWidth={2.5} className="w-4 h-4 text-emerald-600 shrink-0" />
                              ) : !isExamMode && (isWrongTried || (selectedOption && isFinalSelected && !isCorrect)) ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 shrink-0 whitespace-nowrap">
                                  {!selectedOption && <span>Sai</span>}
                                  <X strokeWidth={2.5} className="w-4 h-4 text-red-600" />
                                </span>
                              ) : undefined;

                            let diffSegments: DiffSegment[] | undefined;
                            let diffTone: 'correct' | 'wrong' | undefined;
                            if (diffResult && diffResult.hasAnyDiffHighlight) {
                              if (isCorrectAnswerOption) {
                                diffSegments = diffResult.correctSegments;
                                diffTone = 'correct';
                              } else if (isWrongTried && diffResult.wrongSegmentsByKey[key]) {
                                diffSegments = diffResult.wrongSegmentsByKey[key];
                                diffTone = 'wrong';
                              }
                            }

                            return (
                              <HoldToReadOptionButton
                                key={key}
                                optionKey={key}
                                shortcutNumber={idx < 4 ? idx + 1 : undefined}
                                text={String(text)}
                                speechId={`opt_${getItemKey(currentQuestion)}_${key}`}
                                tts={tts}
                                buttonClass={buttonClass}
                                circleClass={circleClass}
                                textClass={textClass}
                                isLocked={isLocked}
                                isKeyboardHolding={keyboardHoldingOption === key}
                                shouldShake={!selectedOption && lastShakenOption === key}
                                diffSegments={diffSegments}
                                diffTone={diffTone}
                                onSelect={() => handleSelectOption(key)}
                                rightIcon={rightIcon}
                              />
                            );
                          })}
                        </div>

                        {diffResult?.hasAnyDiffHighlight && (
                          <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: 0.2, delay: 0.05 }}
                            className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-zinc-600 px-1"
                          >
                            <span className="text-zinc-500">Điểm khác biệt:</span>
                            <span className="inline-flex items-center gap-1">
                              <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-200 border border-emerald-400" />
                              <span>Ý đúng</span>
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <span className="inline-block w-2.5 h-2.5 rounded-sm bg-red-200 border border-red-400" />
                              <span>Ý gây nhầm</span>
                            </span>
                          </motion.div>
                        )}
                      </>
                    );
                  })()}

                  {!isExamMode && selectedOption && (
                    <HoldToReadExplanation
                      speechId={`exp_${getItemKey(currentQuestion)}`}
                      explanationText={
                        currentQuestion.explanation && currentQuestion.explanation.trim() !== ''
                          ? currentQuestion.explanation
                          : `Đáp án đúng: ${resolveCorrectAnswer(currentQuestion)}.`
                      }
                      tts={tts}
                    />
                  )}

                  {!isExamMode && (
                    <div className="hidden sm:flex items-center justify-between gap-4 mt-3 px-1 text-[11px] text-zinc-400">
                      <span>
                        {selectedOption
                          ? isCorrect && wrongAttempts.length === 0
                            ? 'Nhấn 1–4 để đánh giá mức nhớ · Giữ 1–4 để nghe lại đáp án'
                            : 'Nhấn 1–2 để đánh giá mức nhớ · Giữ 1–4 để nghe lại đáp án'
                          : 'Bấm 1–4 (hoặc A–D) để chọn · Giữ 1–4 để đọc đáp án'}
                      </span>
                      {selectedOption && <span>Phím 0: đọc giải thích</span>}
                    </div>
                  )}

                  <div ref={feedbackRef} />
                </motion.div>
              </AnimatePresence>

              {/* Prev / Next Navigation for Mock Exam Mode */}
              {isMockExamMode && (
                <div className="mt-4 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={mockExamIndex <= 0}
                    onClick={() => {
                      const prevIdx = mockExamIndex - 1;
                      const prevQ = queue[prevIdx];
                      setMockExamIndex(prevIdx);
                      setCurrentQuestion(prevQ);
                      setSelectedOption(examAnswers[getItemKey(prevQ)] || null);
                      setIsCorrect(null);
                    }}
                    className="btn-ghost px-4 py-2.5 min-h-[44px] text-xs disabled:opacity-40 disabled:pointer-events-none"
                  >
                    Câu trước
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsSubmitted(true)}
                    className="md:hidden btn-primary px-4 py-2.5 min-h-[44px] text-xs"
                  >
                    Nộp bài
                  </button>

                  <button
                    type="button"
                    disabled={mockExamIndex >= queue.length - 1}
                    onClick={() => handleNext(false)}
                    className="btn-primary px-5 py-2.5 min-h-[44px] text-xs disabled:opacity-40 disabled:pointer-events-none"
                  >
                    Câu sau
                  </button>
                </div>
              )}

              {/* 4-Level Memory Self-Rating Panel */}
              {!isExamMode && selectedOption && isCorrect !== null && (() => {
                const settings = getScheduleSettings();
                const existingProgress = getQuestionProgress(
                  currentQuestion.chapterId ?? chapter.chapter,
                  currentQuestion.id
                );
                const hadFirstAttemptMistake = wrongAttempts.length > 0;
                const countsAsCleanCorrect = isCorrect && !hadFirstAttemptMistake;
                const policy = getQuestionMasteryPolicy(existingProgress, countsAsCleanCorrect);
                const isRecoveringFromPastMistake =
                  countsAsCleanCorrect && !policy.canMasterNow;

                const levels: Array<{
                  level: MemoryLevel;
                  title: string;
                  disabled: boolean;
                  tone: string;
                }> = [
                  {
                    level: 1,
                    title: '1 · Rất khó',
                    disabled: false,
                    tone: 'border-red-300 bg-red-50/70 hover:bg-red-100 text-red-700',
                  },
                  {
                    level: 2,
                    title: '2 · Khó',
                    disabled: false,
                    tone: 'border-amber-300 bg-amber-50/70 hover:bg-amber-100 text-amber-800',
                  },
                  {
                    level: 3,
                    title: '3 · Khá nhớ',
                    disabled: policy.maxAllowedLevel < 3,
                    tone: 'border-sky-300 bg-sky-50/70 hover:bg-sky-100 text-sky-700',
                  },
                  {
                    level: 4,
                    title: '4 · Đã thuộc',
                    disabled: policy.maxAllowedLevel < 4,
                    tone: 'border-green-300 bg-green-50/70 hover:bg-green-100 text-green-700',
                  },
                ];

                return (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                    className="mt-4 pt-3.5 border-t border-zinc-200 pb-4"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`font-bold text-xs sm:text-sm ${
                          countsAsCleanCorrect && policy.canMasterNow
                            ? 'text-emerald-600'
                            : isCorrect
                            ? 'text-amber-700'
                            : 'text-red-600'
                        }`}
                      >
                        {!countsAsCleanCorrect
                          ? isCorrect
                            ? 'Đúng ở lần 2 · Ưu tiên ôn lại'
                            : 'Chưa đúng'
                          : isRecoveringFromPastMistake
                          ? `Đúng lại · Củng cố ${policy.nextStreak}/${policy.nextTarget}`
                          : 'Đúng'}
                      </span>
                      {!countsAsCleanCorrect ? (
                        <span className="text-[11px] font-medium text-zinc-500">
                          Chỉ mở mức 1–2 · Cần {policy.nextTarget} lần đúng liên tiếp để thuộc
                        </span>
                      ) : isRecoveringFromPastMistake ? (
                        <span className="text-[11px] font-medium text-amber-700">
                          Từng sai trước đó · Chưa tính thuộc ngay
                        </span>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {levels.map((item) => {
                        const preview = previewNextIntervalMinutes(
                          existingProgress,
                          item.level,
                          countsAsCleanCorrect,
                          settings
                        );
                        const intervalText =
                          item.level === 4 && isRecoveringFromPastMistake
                            ? `Mở sau ${policy.nextTarget - policy.nextStreak} lần đúng`
                            : item.level === 1
                            ? `Lặp lại · ${formatIntervalLabel(preview.intervalMinutes)}`
                            : formatIntervalLabel(preview.intervalMinutes);

                        return (
                          <button
                            key={item.level}
                            type="button"
                            disabled={item.disabled}
                            onClick={() => handleRateQuestion(item.level)}
                            className={`text-left px-3 py-2.5 min-h-[54px] rounded-xl border transition-all duration-150 ease-out active:scale-[0.98] cursor-pointer select-none ${
                              item.disabled
                                ? 'border-zinc-200 bg-zinc-50 text-zinc-400 opacity-50 cursor-not-allowed'
                                : item.tone
                            }`}
                          >
                            <div className="font-bold text-xs sm:text-sm whitespace-nowrap">
                              {item.title}
                            </div>
                            <div className="text-[11px] font-semibold mt-0.5 tabular-nums opacity-90">
                              {intervalText}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                );
              })()}
            </div>
          </>
        )}

        {/* Mobile Question List Bottom Sheet for Mock Exam */}
        <AnimatePresence>
          {isMockExamMode && !isSubmitted && isMobileGridOpen && (
            <div className="fixed inset-0 z-50 md:hidden flex items-end justify-center">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="absolute inset-0 bg-black/40"
                onClick={() => setIsMobileGridOpen(false)}
              />
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                className="relative w-full bg-white border-t border-zinc-200 rounded-t-2xl max-h-[82dvh] flex flex-col overflow-hidden"
              >
                <div className="w-9 h-1 rounded-full bg-zinc-300 mx-auto mt-2.5 shrink-0" />

                <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2 shrink-0">
                  <div>
                    <p className="text-sm font-bold text-zinc-900">Danh sách câu hỏi</p>
                    <p className="text-xs text-zinc-500 tabular-nums">
                      Đã chọn {Object.keys(examAnswers).length} / {totalQuestions}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsMobileGridOpen(false)}
                    aria-label="Đóng"
                    className="p-2 rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto px-4 py-3.5 scrollbar-hide">
                  <div className="grid grid-cols-6 gap-2">
                    {queue.map((q, idx) => {
                      const qItemKey = getItemKey(q);
                      const ans = examAnswers[qItemKey];
                      const isCurrent = idx === mockExamIndex;
                      return (
                        <button
                          key={qItemKey}
                          type="button"
                          onClick={() => {
                            setMockExamIndex(idx);
                            setCurrentQuestion(q);
                            setSelectedOption(examAnswers[qItemKey] || null);
                            setIsCorrect(null);
                            setIsMobileGridOpen(false);
                          }}
                          className={`h-11 border rounded-xl font-bold flex items-center justify-center active:scale-95 transition-all cursor-pointer select-none text-xs tabular-nums ${
                            isCurrent
                              ? 'bg-[#b91c1c] text-white border-[#b91c1c]'
                              : ans
                              ? 'bg-amber-300 text-zinc-900 border-amber-400'
                              : 'bg-white border-zinc-200 text-zinc-700'
                          }`}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,16px)+14px)] border-t border-zinc-200 bg-white shrink-0 space-y-3">
                  <div className="flex items-center justify-center gap-5 text-xs font-medium text-zinc-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded bg-[#b91c1c] inline-block" />
                      Đang làm
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded bg-amber-300 border border-amber-400 inline-block" />
                      Đã chọn
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded bg-white border border-zinc-300 inline-block" />
                      Chưa làm
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileGridOpen(false);
                      setIsSubmitted(true);
                    }}
                    className="btn-primary w-full py-3"
                  >
                    Nộp bài
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const [currentSong] = useState('/song.mp3');

  // Synchronize audio with mute/volume state and gently duck music while TTS reads aloud
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;

    audioEl.volume = tts.status !== 'idle' ? Math.min(volume, 0.04) : volume;
    if (isMuted) {
      audioEl.pause();
    } else {
      setPlaybackAudioSession();
      const playPromise = audioEl.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {
          // Deferred until next user tap in iOS standalone PWA
        });
      }
    }
  }, [isMuted, volume, currentSong, tts.status]);

  // Handle gestures & app foregrounding (iOS Home Screen PWA & switching back from another app)
  useEffect(() => {
    const resumeBgAudioIfEnabled = () => {
      unlockAudio('playback');
      if (audioRef.current && !isMuted && audioRef.current.paused) {
        setPlaybackAudioSession();
        audioRef.current.play().catch(() => {});
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        resumeBgAudioIfEnabled();
      }
    };

    document.addEventListener('click', resumeBgAudioIfEnabled, { passive: true });
    document.addEventListener('touchstart', resumeBgAudioIfEnabled, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pageshow', resumeBgAudioIfEnabled);

    return () => {
      document.removeEventListener('click', resumeBgAudioIfEnabled);
      document.removeEventListener('touchstart', resumeBgAudioIfEnabled);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pageshow', resumeBgAudioIfEnabled);
    };
  }, [isMuted]);

  return (
    <>
      <audio
        ref={audioRef}
        src={currentSong}
        loop
        muted={isMuted}
        preload="auto"
        playsInline
        className="hidden"
      />
      {renderQuizContent()}
    </>
  );
}
