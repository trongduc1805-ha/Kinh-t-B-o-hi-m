import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Chapter, Question } from '../types';
import {
  Check,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { ContentRenderer } from './ContentRenderer';
import { getShortChapterName, resolveCorrectAnswer } from '../utils/topicUnits';
import { playSFX, unlockAudio } from '../utils/audioManager';

interface Props {
  topic: Chapter;
  onStartTest: (questions: Question[]) => void;
}

const APPLE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const parseQuestionPrompt = (text: string): string => {
  if (!text) return '';
  const splitStr = /(?=Cách hỏi\s*\d*:|cách hỏi\s*\d*:)/i;
  return text.split(splitStr)[0].trim();
};

export default function TopicFlashcards({ topic, onStartTest }: Props) {
  const initialDeck = useMemo(() => topic.questions || [], [topic]);

  const [deck, setDeck] = useState<Question[]>(initialDeck);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [knownIds, setKnownIds] = useState<Set<string>>(() => new Set());
  const [unknownIds, setUnknownIds] = useState<Set<string>>(() => new Set());
  const [isCompleted, setIsCompleted] = useState(false);

  useEffect(() => {
    setDeck(initialDeck);
    setCurrentIndex(0);
    setIsFlipped(false);
    setKnownIds(new Set());
    setUnknownIds(new Set());
    setIsCompleted(false);
  }, [initialDeck]);

  const total = deck.length;
  const currentCard = !isCompleted && total > 0 ? deck[currentIndex] : null;
  const getCardKey = (q: Question) => `${q.chapterId ?? topic.chapter}_${q.id}`;

  const handleFlip = useCallback(() => {
    unlockAudio();
    setIsFlipped((prev) => !prev);
  }, []);

  const goToIndex = useCallback(
    (nextIndex: number) => {
      if (nextIndex < 0 || nextIndex >= total) return;
      setIsFlipped(false);
      setCurrentIndex(nextIndex);
    },
    [total]
  );

  const advanceOrFinish = useCallback(
    (nextIdx: number) => {
      if (nextIdx >= total) {
        setIsCompleted(true);
        setIsFlipped(false);
      } else {
        setIsFlipped(false);
        setCurrentIndex(nextIdx);
      }
    },
    [total]
  );

  const handleMark = useCallback(
    (known: boolean) => {
      if (!currentCard) return;
      unlockAudio();
      const isSFXMuted = localStorage.getItem('quiz_isSFXMuted') === 'true';
      if (!isSFXMuted) {
        playSFX(known ? 'correct' : 'wrong', 0.45);
      }

      const key = getCardKey(currentCard);
      if (known) {
        setKnownIds((prev) => {
          const next = new Set(prev);
          next.add(key);
          return next;
        });
        setUnknownIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      } else {
        setUnknownIds((prev) => {
          const next = new Set(prev);
          next.add(key);
          return next;
        });
        setKnownIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }

      advanceOrFinish(currentIndex + 1);
    },
    [currentCard, currentIndex, advanceOrFinish]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (isCompleted || !currentCard) return;

      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        handleFlip();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToIndex(currentIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (currentIndex + 1 < total) {
          goToIndex(currentIndex + 1);
        }
      } else if (isFlipped && e.key === '1') {
        handleMark(false);
      } else if (isFlipped && e.key === '2') {
        handleMark(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCompleted, currentCard, currentIndex, total, isFlipped, handleFlip, goToIndex, handleMark]);

  const handleLaunchTest = () => {
    const shuffled = [...initialDeck].sort(() => Math.random() - 0.5);
    onStartTest(shuffled);
  };

  const handleReviewUnknown = () => {
    const filtered = initialDeck.filter((q) => unknownIds.has(getCardKey(q)));
    if (filtered.length === 0) return;
    setDeck(filtered);
    setCurrentIndex(0);
    setIsFlipped(false);
    setIsCompleted(false);
  };

  const handleRestartAll = () => {
    setDeck(initialDeck);
    setCurrentIndex(0);
    setIsFlipped(false);
    setKnownIds(new Set());
    setUnknownIds(new Set());
    setIsCompleted(false);
  };

  const chapterSubtitle = getShortChapterName(topic.chapter);
  const topicTitle = topic.topicName || topic.chapter_title || 'Chủ đề';
  const progressPct = total > 0 ? Math.round(((currentIndex + (isCompleted ? 1 : 0)) / total) * 100) : 0;

  if (total === 0) {
    return (
      <div className="max-w-2xl mx-auto w-full px-4 sm:px-2 py-6">
        <div className="border border-zinc-200 rounded-2xl p-8 text-center">
          <p className="text-sm font-medium text-zinc-500">Chưa có thẻ nào trong chủ đề này.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto w-full px-4 sm:px-2 py-1 pb-12">
      {/* Topic Title & Action Bar */}
      <div className="flex items-start justify-between gap-3 py-1 mb-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-zinc-500 truncate mb-0.5">
            {chapterSubtitle}
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-zinc-900 tracking-tight leading-snug">
            {topicTitle}
          </h1>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
          {!isCompleted && (
            <span className="text-xs sm:text-sm font-semibold text-zinc-500 tabular-nums">
              <strong className="text-zinc-900">{currentIndex + 1}</strong> / {total}
            </span>
          )}
          <button
            type="button"
            onClick={handleLaunchTest}
            className="px-3.5 py-1.5 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#b91c1c] hover:bg-[#fee2e2] active:scale-[0.98] text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
          >
            Làm bài test
          </button>
        </div>
      </div>

      {/* Thin Apple Progress Bar */}
      <div className="h-1 w-full bg-zinc-100 rounded-full overflow-hidden mb-5">
        <div
          className="h-full bg-[#b91c1c] transition-all duration-300 ease-out"
          style={{ width: `${Math.min(100, progressPct)}%` }}
        />
      </div>

      {isCompleted ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: APPLE_EASE }}
          className="border border-zinc-200 rounded-2xl bg-white p-6 sm:p-8 text-center"
        >
          <div className="w-11 h-11 rounded-full bg-green-50 border border-green-200 flex items-center justify-center mx-auto mb-3.5">
            <Check strokeWidth={2.5} className="w-5 h-5 text-green-600" />
          </div>

          <h2 className="text-lg sm:text-xl font-bold text-zinc-900 tracking-tight mb-5">
            Hoàn thành Flashcard
          </h2>

          <div className="grid grid-cols-2 gap-px bg-zinc-200 border border-zinc-200 rounded-xl overflow-hidden mb-6 max-w-xs mx-auto">
            <div className="bg-white py-3 px-4">
              <div className="text-[11px] font-medium text-zinc-500">Đã nhớ</div>
              <div className="text-xl font-bold text-green-600 tabular-nums mt-0.5">
                {knownIds.size}
              </div>
            </div>
            <div className="bg-white py-3 px-4">
              <div className="text-[11px] font-medium text-zinc-500">Chưa nhớ</div>
              <div className="text-xl font-bold text-amber-600 tabular-nums mt-0.5">
                {unknownIds.size}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 max-w-xs mx-auto">
            <button
              type="button"
              onClick={handleLaunchTest}
              className="btn-primary w-full py-3 min-h-[48px]"
            >
              Làm bài test ({initialDeck.length} câu)
            </button>

            {unknownIds.size > 0 && (
              <button
                type="button"
                onClick={handleReviewUnknown}
                className="btn-ghost w-full py-2.5 min-h-[44px] text-xs"
              >
                Ôn lại {unknownIds.size} thẻ chưa nhớ
              </button>
            )}

            <button
              type="button"
              onClick={handleRestartAll}
              className="py-2.5 min-h-[44px] text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition-colors cursor-pointer"
            >
              Học lại từ đầu
            </button>
          </div>
        </motion.div>
      ) : (
        currentCard && (() => {
          const correctKey = resolveCorrectAnswer(currentCard);
          const correctText =
            currentCard.options?.[correctKey] ||
            Object.entries(currentCard.options || {}).find(
              ([k]) => k.toUpperCase() === correctKey
            )?.[1] ||
            correctKey;

          const prompt = parseQuestionPrompt(currentCard.content);
          const hasExplanation = Boolean(currentCard.explanation && currentCard.explanation.trim() !== '');

          return (
            <div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${getCardKey(currentCard)}_${currentIndex}`}
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -14 }}
                  transition={{ duration: 0.2, ease: APPLE_EASE }}
                  style={{ perspective: 1200 }}
                >
                  <motion.div
                    onClick={handleFlip}
                    animate={{ rotateY: isFlipped ? 180 : 0 }}
                    whileTap={{ scale: 0.992 }}
                    transition={{ duration: 0.42, ease: APPLE_EASE }}
                    style={{ transformStyle: 'preserve-3d' }}
                    className="grid cursor-pointer select-none"
                  >
                    {/* Front Face */}
                    <div
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        pointerEvents: isFlipped ? 'none' : 'auto',
                      }}
                      className="col-start-1 row-start-1 min-h-[250px] sm:min-h-[300px] border border-zinc-200 rounded-2xl bg-white p-6 sm:p-8 flex items-center"
                    >
                      <div className="text-base sm:text-lg font-semibold leading-relaxed text-zinc-900 w-full">
                        <ContentRenderer content={prompt} />
                      </div>
                    </div>

                    {/* Back Face */}
                    <div
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        transform: 'rotateY(180deg)',
                        pointerEvents: isFlipped ? 'auto' : 'none',
                      }}
                      className="col-start-1 row-start-1 min-h-[250px] sm:min-h-[300px] border border-[#fecaca] rounded-2xl bg-white p-6 sm:p-8 flex flex-col justify-center"
                    >
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#b91c1c] mb-2.5">
                        <Check strokeWidth={2.5} className="w-3.5 h-3.5" />
                        <span>Đáp án</span>
                      </div>

                      <div className="text-base sm:text-lg font-bold leading-relaxed text-zinc-900">
                        {correctText}
                      </div>

                      {hasExplanation && (
                        <div className="mt-4 pt-4 border-t border-zinc-100 text-xs sm:text-sm leading-relaxed text-zinc-600">
                          <ContentRenderer content={currentCard.explanation!} />
                        </div>
                      )}
                    </div>
                  </motion.div>
                </motion.div>
              </AnimatePresence>

              {/* Action & Stepper Controls */}
              <div className="mt-4 space-y-3">
                <AnimatePresence mode="wait">
                  {isFlipped ? (
                    <motion.div
                      key="rating_actions"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 4 }}
                      transition={{ duration: 0.2, delay: 0.08, ease: APPLE_EASE }}
                      className="grid grid-cols-2 gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleMark(false)}
                        className="py-3 px-4 rounded-xl border border-amber-300 bg-amber-50/70 hover:bg-amber-100/80 active:scale-[0.985] text-amber-800 text-sm font-semibold transition-all cursor-pointer"
                      >
                        Chưa nhớ
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMark(true)}
                        className="py-3 px-4 rounded-xl bg-[#b91c1c] hover:bg-[#991b1b] active:scale-[0.985] text-white text-sm font-semibold transition-all cursor-pointer"
                      >
                        Đã nhớ
                      </button>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="flip_prompt"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16, ease: APPLE_EASE }}
                    >
                      <button
                        type="button"
                        onClick={handleFlip}
                        className="btn-ghost w-full py-3 text-sm"
                      >
                        Xem đáp án
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    disabled={currentIndex <= 0}
                    onClick={() => goToIndex(currentIndex - 1)}
                    aria-label="Thẻ trước"
                    className="min-w-[44px] min-h-[44px] rounded-xl border border-zinc-200 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 disabled:opacity-35 disabled:pointer-events-none active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft strokeWidth={2.25} className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    disabled={currentIndex >= total - 1}
                    onClick={() => goToIndex(currentIndex + 1)}
                    aria-label="Thẻ sau"
                    className="min-w-[44px] min-h-[44px] rounded-xl border border-zinc-200 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 disabled:opacity-35 disabled:pointer-events-none active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight strokeWidth={2.25} className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })()
      )}
    </div>
  );
}
