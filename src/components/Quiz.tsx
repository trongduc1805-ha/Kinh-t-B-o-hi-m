import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Chapter, MemoryLevel, Question, SavedChapterSession, SessionMode } from '../types';
import { HelpCircle, Check, X, Volume2, VolumeX, Music, LayoutGrid } from 'lucide-react';
import { ContentRenderer } from './ContentRenderer';
import {
  clearChapterSession,
  formatIntervalLabel,
  getQuestionProgress,
  getScheduleSettings,
  getUnitSessionKey,
  previewNextIntervalMinutes,
  recordQuestionReview,
  saveChapterSession,
} from '../utils/srsStorage';
import { playSFX, setPlaybackAudioSession, unlockAudio } from '../utils/audioManager';
import { getShortChapterName, resolveCorrectAnswer } from '../utils/topicUnits';
import { speakVietnamese, stopSpeaking, TTSSnapshot, useTTSState } from '../utils/ttsManager';
import { useLongPress } from '../utils/useLongPress';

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

interface HoldToReadOptionButtonProps {
  key?: string | number;
  optionKey: string;
  text: string;
  speechId: string;
  tts: TTSSnapshot;
  buttonClass: string;
  circleClass: string;
  textClass: string;
  isLocked: boolean;
  onSelect: () => void;
  rightIcon?: React.ReactNode;
}

function HoldToReadOptionButton({
  optionKey,
  text,
  speechId,
  tts,
  buttonClass,
  circleClass,
  textClass,
  isLocked,
  onSelect,
  rightIcon,
}: HoldToReadOptionButtonProps) {
  const isActiveTTS = tts.activeId === speechId && tts.status !== 'idle';

  const longPress = useLongPress({
    onLongPress: () => {
      speakVietnamese(`${optionKey}. ${text}`, speechId);
    },
  });

  const activeStyle = isActiveTTS
    ? 'border-[#b91c1c] ring-1 ring-[#b91c1c]/25'
    : longPress.isPressing
    ? 'ring-1 ring-[#b91c1c]/30 bg-[#fef2f2]/40'
    : '';

  return (
    <button
      type="button"
      aria-disabled={isLocked}
      className={`${buttonClass} touch-callout-none ${activeStyle}`}
      {...longPress.handlers}
      onClick={() => {
        if (!isLocked) onSelect();
      }}
    >
      <span className={circleClass}>{optionKey}</span>
      <span className={textClass}>{text}</span>

      {isActiveTTS && (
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
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] text-[11px] font-semibold shrink-0 ml-auto cursor-pointer"
        >
          <Volume2 className="w-3 h-3" />
          <span>{tts.status === 'loading' ? 'Đang tải...' : 'Dừng'}</span>
        </span>
      )}

      {!isActiveTTS && rightIcon}
    </button>
  );
}

interface HoldToReadExplanationProps {
  speechId: string;
  explanationText: string;
  tts: TTSSnapshot;
}

function HoldToReadExplanation({ speechId, explanationText, tts }: HoldToReadExplanationProps) {
  const isActiveTTS = tts.activeId === speechId && tts.status !== 'idle';

  const longPress = useLongPress({
    onLongPress: () => {
      speakVietnamese(explanationText, speechId);
    },
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
      {...longPress.handlers}
      className={`mt-4 bg-[#fef2f2] border p-3.5 sm:p-4 rounded-xl touch-callout-none transition-colors ${
        isActiveTTS || longPress.isPressing
          ? 'border-[#b91c1c] ring-1 ring-[#b91c1c]/20'
          : 'border-[#fecaca]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="text-xs font-bold uppercase tracking-wider text-[#b91c1c]">
          Giải thích
        </div>
        {isActiveTTS && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              stopSpeaking();
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[#fecaca] bg-white text-[#b91c1c] text-[11px] font-semibold cursor-pointer"
          >
            <Volume2 className="w-3 h-3" />
            <span>{tts.status === 'loading' ? 'Đang tải...' : 'Đang đọc · Dừng'}</span>
          </button>
        )}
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
  
  // The option the user selected (if any)
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  // Whether the selected option is correct
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  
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
      return newQueue;
    });
  };

  const handleRateQuestion = (level: MemoryLevel) => {
    if (!currentQuestion || isCorrect === null || isExamMode) return;
    stopSpeaking();

    const effectiveLevel: MemoryLevel = !isCorrect && level > 2 ? 1 : level;
    const qChapterId = currentQuestion.chapterId ?? chapter.chapter;
    recordQuestionReview(qChapterId, currentQuestion.id, effectiveLevel, isCorrect);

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

    if (isCorrect) {
      setMasteredCount((prev) => prev + 1);
    }

    const updatedMeta: SessionMetaState = {
      ...sessionMeta,
      completedCount: sessionMeta.completedCount + 1,
      correctInSession: sessionMeta.correctInSession + (isCorrect ? 1 : 0),
      wrongInSession: sessionMeta.wrongInSession + (isCorrect ? 0 : 1),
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

    if (selectedOption) return; // Prevent multiple submittions

    setSelectedOption(key);
    
    // Resolve correct_answer or fallback source_answer
    const correctKey = resolveCorrectAnswer(currentQuestion);
    const isAnswerCorrect = key.toUpperCase() === correctKey;
    
    const timeSpentOnThis = Math.floor((Date.now() - currentQuestionStartTime) / 1000);
    setQuestionTimeSpent(prev => ({
      ...prev,
      [itemKey]: (prev[itemKey] || 0) + timeSpentOnThis
    }));

    setIsCorrect(isAnswerCorrect);

      if (isAnswerCorrect) {
        if (!isExamMode) {
          stopSpeaking();
        }
        const newStreak = streak + 1;
        setStreak(newStreak);
        setMaxStreak(prev => Math.max(prev, newStreak));
        setStreakBroken(false);
        
        if (newStreak >= 3 && !isExamMode) {
          setShowStreakPopup(true);
          const messages = ["Đang vào guồng! 🔥", "Không thể cản bước! 🚀", "Tuyệt vời! ⭐", "Quá đỉnh! 🌟", "Cháy quá! 💥"];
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
        if (streak >= 3) {
          setStreakBroken(true);
        }
        setStreak(0);
        
        if (!isSFXMuted) {
          playSFX('wrong', 0.55);
        }

        if (!isExamMode) {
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
        }
        
        setExamWrongQuestions(prev => {
          if (!prev.find(q => getItemKey(q) === itemKey)) {
            return [...prev, currentQuestion];
          }
          return prev;
        });
      }

      if (isAutoExamMode) {
        setExamAnswers(prev => ({ ...prev, [itemKey]: key }));
        autoAdvanceTimerRef.current = setTimeout(() => handleNext(isAnswerCorrect), 400);
        return;
      }

      // Record answer for review at the end
      setExamAnswers(prev => {
        if (!prev[itemKey]) {
          return { ...prev, [itemKey]: key };
        }
        return prev;
      });
    };

  // Keyboard Navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (isMockExamMode) {
        if (e.key === 'ArrowRight') {
          handleNext(false);
          return;
        }
        if (e.key === 'ArrowLeft') {
          if (mockExamIndex > 0) {
            const prevIdx = mockExamIndex - 1;
            const prevQ = queue[prevIdx];
            setMockExamIndex(prevIdx);
            setCurrentQuestion(prevQ);
            setSelectedOption(examAnswers[getItemKey(prevQ)] || null);
            setIsCorrect(null);
          }
          return;
        }
      }

      if ((!selectedOption || isMockExamMode) && currentQuestion) {
        const optionKeys = Object.keys(currentQuestion.options || {});
        let keyToSelect: string | null = null;

        if (e.key === 'a' || e.key === 'A' || e.key === '1') keyToSelect = 'A';
        if (e.key === 'b' || e.key === 'B' || e.key === '2') keyToSelect = 'B';
        if (e.key === 'c' || e.key === 'C' || e.key === '3') keyToSelect = 'C';
        if (e.key === 'd' || e.key === 'D' || e.key === '4') keyToSelect = 'D';

        if (keyToSelect && optionKeys.includes(keyToSelect)) {
          handleSelectOption(keyToSelect);
        }
      } else if (selectedOption && !isExamMode && isCorrect !== null) {
        if (e.key === '1') handleRateQuestion(1);
        else if (e.key === '2') handleRateQuestion(2);
        else if (e.key === '3' && isCorrect) handleRateQuestion(3);
        else if (e.key === '4' && isCorrect) handleRateQuestion(4);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentQuestion, selectedOption, isCorrect, isExamMode, queue, sessionMeta]);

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

            <div className="grid grid-cols-2 gap-2 py-4 my-5 border-y border-zinc-200">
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
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
              <button 
                onClick={handleBackClick}
                className="btn-primary w-full sm:w-auto px-5 py-2.5 min-h-[44px] text-xs font-semibold"
              >
                {isExamMode ? 'Chọn lại' : chapter.isTopic ? 'Quay về chủ đề' : 'Quay về chương'}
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
                          <div className="text-xs font-bold text-[#b91c1c] tabular-nums">
                            Câu {isMockExamMode ? mockExamIndex + 1 : currentQuestion.id}
                          </div>
                          {isQuestionTTSActive && (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                stopSpeaking();
                              }}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border border-[#fecaca] bg-[#fef2f2] text-[#b91c1c] text-[11px] font-semibold cursor-pointer"
                            >
                              <Volume2 className="w-3 h-3" />
                              <span>{tts.status === 'loading' ? 'Đang tải...' : 'Đang đọc · Dừng'}</span>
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

                  {/* Answer Options */}
                  <div className="space-y-2.5">
                    {Object.entries(currentQuestion.options).map(([key, text]) => {
                      if (!text) return null;
                      
                      const isSelected = selectedOption === key;
                      const correctKey = resolveCorrectAnswer(currentQuestion);
                      const isCorrectAnswerOption = key.toUpperCase() === correctKey;
                      const isLocked = isMockExamMode ? false : !!selectedOption;
                      
                      let buttonClass = "w-full text-left px-3.5 py-3 min-h-[50px] rounded-2xl transition-all duration-150 ease-out active:scale-[0.985] flex items-center gap-3 group cursor-pointer select-none border ";
                      let circleClass = "w-7 h-7 sm:w-8 sm:h-8 border flex items-center justify-center font-bold text-xs sm:text-sm shrink-0 rounded-full transition-colors duration-150 ";
                      let textClass = "text-xs sm:text-sm leading-relaxed flex-1 font-medium ";
                      
                      if (selectedOption) {
                        if (isExamMode) {
                          if (isSelected) {
                            buttonClass += "border-[#b91c1c] bg-[#fef2f2] text-[#b91c1c]";
                            circleClass += "border-[#b91c1c] bg-[#b91c1c] text-white";
                            textClass += "text-zinc-900 font-semibold";
                          } else {
                            buttonClass += "border-zinc-200 bg-white hover:border-[#b91c1c] hover:bg-[#fef2f2]/40";
                            circleClass += "border-zinc-300 text-zinc-600 bg-zinc-50 group-hover:bg-[#b91c1c] group-hover:text-white group-hover:border-[#b91c1c]";
                            textClass += "text-zinc-900";
                          }
                        } else {
                          if (isSelected && isCorrect) {
                            buttonClass += "border-green-500 bg-green-50 text-green-900";
                            circleClass += "border-green-500 bg-green-500 text-white";
                            textClass += "text-green-900 font-semibold";
                          } else if (isSelected && !isCorrect) {
                            buttonClass += "border-red-500 bg-red-50 text-red-700";
                            circleClass += "border-red-500 bg-red-600 text-white";
                            textClass += "text-red-700 font-semibold";
                          } else if (isCorrectAnswerOption) {
                            buttonClass += "border-green-500 bg-green-50/60 text-green-900";
                            circleClass += "border-green-500 bg-green-500 text-white";
                            textClass += "text-green-900 font-semibold";
                          } else {
                            buttonClass += "border-zinc-200 opacity-45 bg-zinc-50";
                            circleClass += "border-zinc-200 text-zinc-400 bg-white";
                            textClass += "text-zinc-400";
                          }
                        }
                      } else {
                        buttonClass += "border-zinc-200 bg-white hover:border-[#b91c1c] hover:bg-[#fef2f2]/40 active:bg-[#fef2f2]";
                        circleClass += "border-zinc-300 text-zinc-600 bg-zinc-50 group-hover:bg-[#b91c1c] group-hover:text-white group-hover:border-[#b91c1c]";
                        textClass += "text-zinc-900";
                      }

                      const rightIcon = !isExamMode && selectedOption && isCorrectAnswerOption
                        ? <Check strokeWidth={2.5} className="w-4 h-4 text-green-600 shrink-0 ml-auto" />
                        : !isExamMode && selectedOption && isSelected && !isCorrect
                        ? <X strokeWidth={2.5} className="w-4 h-4 text-red-600 shrink-0 ml-auto" />
                        : undefined;

                      return (
                        <HoldToReadOptionButton
                          key={key}
                          optionKey={key}
                          text={String(text)}
                          speechId={`opt_${getItemKey(currentQuestion)}_${key}`}
                          tts={tts}
                          buttonClass={buttonClass}
                          circleClass={circleClass}
                          textClass={textClass}
                          isLocked={isLocked}
                          onSelect={() => handleSelectOption(key)}
                          rightIcon={rightIcon}
                        />
                      );
                    })}
                  </div>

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
                    disabled: !isCorrect,
                    tone: 'border-sky-300 bg-sky-50/70 hover:bg-sky-100 text-sky-700',
                  },
                  {
                    level: 4,
                    title: '4 · Đã thuộc',
                    disabled: !isCorrect,
                    tone: 'border-green-300 bg-green-50/70 hover:bg-green-100 text-green-700',
                  },
                ];

                return (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
                    className="mt-4 pt-3.5 border-t border-zinc-200 pb-4"
                  >
                    <div className="mb-2">
                      <span className={`font-bold text-xs sm:text-sm ${isCorrect ? 'text-green-600' : 'text-red-600'}`}>
                        {isCorrect ? 'Đúng' : 'Sai'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {levels.map((item) => {
                        const preview = previewNextIntervalMinutes(
                          existingProgress,
                          item.level,
                          isCorrect,
                          settings
                        );
                        const intervalText =
                          item.level === 1
                            ? `Lặp lại · ${formatIntervalLabel(preview.intervalMinutes)}`
                            : formatIntervalLabel(preview.intervalMinutes);

                        return (
                          <button
                            key={item.level}
                            type="button"
                            disabled={item.disabled}
                            onClick={() => handleRateQuestion(item.level)}
                            className={`text-left px-3 py-2.5 rounded-xl border transition-all duration-150 ease-out active:scale-[0.98] cursor-pointer select-none ${
                              item.disabled
                                ? 'border-zinc-200 bg-zinc-50 text-zinc-400 opacity-45 cursor-not-allowed'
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
