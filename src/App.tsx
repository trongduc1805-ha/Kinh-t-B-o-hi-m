/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import ChapterList, { BrowseMode } from './components/ChapterList';
import ChapterDashboard from './components/ChapterDashboard';
import TopicFlashcards from './components/TopicFlashcards';
import Quiz from './components/Quiz';
import ExamBuilderModal from './components/ExamBuilderModal';
import { Chapter, Question, SavedChapterSession } from './types';
import questionsData from './data/questions.json';
import { ChevronLeft } from 'lucide-react';
import { initGlobalAudioUnlock } from './utils/audioManager';
import { getShortChapterName, resolveCorrectAnswer } from './utils/topicUnits';
import { getUnitSessionKey, saveChapterSession } from './utils/srsStorage';

const APPLE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

type TopicStage = 'flashcard' | 'dashboard' | 'quiz';

export default function App() {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [browseMode, setBrowseMode] = useState<BrowseMode>('chapter');
  const [selectedChapter, setSelectedChapter] = useState<Chapter | null>(null);
  const [topicStage, setTopicStage] = useState<TopicStage>('flashcard');
  const [enteredTopicFromChapter, setEnteredTopicFromChapter] = useState<number | null>(null);
  const [activeStudySession, setActiveStudySession] = useState<SavedChapterSession | null>(null);
  const [progressVersion, setProgressVersion] = useState(0);
  const [isExamModalOpen, setIsExamModalOpen] = useState(false);

  const bumpProgress = () => setProgressVersion((v) => v + 1);

  useEffect(() => {
    return initGlobalAudioUnlock();
  }, []);

  useEffect(() => {
    const rawData = questionsData as any[];

    if (Array.isArray(rawData) && rawData.length > 0 && Array.isArray(rawData[0]?.questions)) {
      const processedChapters: Chapter[] = rawData.map((ch, idx) => {
        const chapterNum = ch.chapter ?? idx + 1;
        return {
          ...ch,
          chapter: chapterNum,
          unitKey: `ch_${chapterNum}`,
          chapter_title: getShortChapterName(chapterNum, ch.chapter_title),
          questions: (ch.questions || []).map((q: any) => ({
            ...q,
            chapterId: q.chapterId ?? chapterNum,
            correct_answer: resolveCorrectAnswer(q),
          })),
        };
      });

      setChapters(processedChapters);
    }
  }, []);

  const handleSelectChapter = (chapter: Chapter, fromChapterNum: number | null = null) => {
    setSelectedChapter(chapter);
    setActiveStudySession(null);
    setEnteredTopicFromChapter(chapter.isTopic ? fromChapterNum : null);
    setTopicStage(chapter.isTopic ? 'flashcard' : 'dashboard');
  };

  const handleStartExam = (examChapter: Chapter) => {
    setIsExamModalOpen(false);
    setActiveStudySession(null);
    setEnteredTopicFromChapter(null);
    setSelectedChapter(examChapter);
    setTopicStage('quiz');
  };

  const handleBackFromTopic = () => {
    if (enteredTopicFromChapter !== null) {
      const parent = chapters.find((c) => c.chapter === enteredTopicFromChapter) || null;
      setActiveStudySession(null);
      setEnteredTopicFromChapter(null);
      setSelectedChapter(parent);
      setTopicStage('dashboard');
      return;
    }
    setActiveStudySession(null);
    setSelectedChapter(null);
  };

  const handleStartTopicTest = (topicUnit: Chapter, orderedQuestions: Question[]) => {
    const unitKey = getUnitSessionKey(topicUnit);
    const session: SavedChapterSession = {
      unitKey,
      chapterId: topicUnit.chapter,
      mode: 'all',
      modeLabel: 'Bài test chủ đề',
      questionIds: orderedQuestions.map((q) => q.id),
      initialTotal: orderedQuestions.length,
      completedCount: 0,
      correctInSession: 0,
      wrongInSession: 0,
      levelCounts: { 1: 0, 2: 0, 3: 0, 4: 0 },
      startedAt: Date.now(),
      updatedAt: Date.now(),
    };
    saveChapterSession(session);
    bumpProgress();
    setActiveStudySession(session);
    setTopicStage('quiz');
  };

  const renderBrowseToggle = (layoutSuffix: string) => (
    <div className="grid grid-cols-2 p-1 bg-zinc-100 rounded-xl border border-zinc-200/80 relative">
      {(['chapter', 'topic'] as const).map((mode) => {
        const active = browseMode === mode;
        return (
          <button
            key={mode}
            type="button"
            onClick={() => setBrowseMode(mode)}
            className={`relative py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer z-10 ${
              active ? 'text-[#b91c1c]' : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            {active && (
              <motion.span
                layoutId={`browsePill_${layoutSuffix}`}
                transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                className="absolute inset-0 bg-white rounded-lg border border-zinc-200 -z-10"
              />
            )}
            {mode === 'chapter' ? 'Theo chương' : 'Theo chủ đề'}
          </button>
        );
      })}
    </div>
  );

  const isQuizView = Boolean(
    selectedChapter && (selectedChapter.chapter >= 900 || activeStudySession || (selectedChapter.isTopic && topicStage === 'quiz'))
  );
  const isFlashcardView = Boolean(
    selectedChapter && selectedChapter.isTopic && topicStage === 'flashcard' && !activeStudySession
  );

  const canGoBackDesktop = Boolean(
    selectedChapter && (selectedChapter.isTopic || isQuizView)
  );

  const handleHeaderBack = () => {
    if (!selectedChapter) return;
    if (isQuizView) {
      setActiveStudySession(null);
      if (selectedChapter.chapter >= 900) {
        setSelectedChapter(null);
      } else if (selectedChapter.isTopic) {
        setTopicStage('dashboard');
      }
      bumpProgress();
      return;
    }
    if (selectedChapter.isTopic) {
      handleBackFromTopic();
      return;
    }
    setSelectedChapter(null);
  };

  const viewKey = selectedChapter
    ? `${getUnitSessionKey(selectedChapter)}_${isQuizView ? 'quiz' : isFlashcardView ? 'flashcard' : 'dash'}`
    : 'home';

  return (
    <div className="h-dvh w-full flex flex-col overflow-hidden bg-white text-zinc-900">
      <header className="min-h-14 sm:min-h-16 bg-white border-b border-zinc-200 flex items-center px-4 md:px-6 shrink-0 pt-[env(safe-area-inset-top,0px)]">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 w-full py-2">
          <img
            src="/assets/aistudio/Ho_Chi_Minh_0.svg_d6121cf9.webp"
            alt="Tư tưởng Hồ Chí Minh"
            className="h-8 sm:h-10 w-8 sm:w-10 object-cover shrink-0"
          />
          {selectedChapter && (
            <button
              type="button"
              onClick={handleHeaderBack}
              aria-label="Quay lại"
              className={`${
                canGoBackDesktop ? 'inline-flex' : 'inline-flex md:hidden'
              } items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] sm:w-9 sm:h-9 -ml-2 sm:ml-0 rounded-xl text-zinc-700 hover:text-[#b91c1c] hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer shrink-0`}
            >
              <ChevronLeft strokeWidth={2.25} className="w-5 h-5" />
            </button>
          )}
          <span className="font-bold text-sm sm:text-base md:text-lg tracking-tight text-zinc-900 min-w-0 flex-1 block truncate">
            {selectedChapter ? (
              selectedChapter.chapter === 1000 ? (
                <span className="truncate block">LUYỆN ĐỀ CHUẨN</span>
              ) : selectedChapter.chapter === 2000 ? (
                <span className="truncate block">{selectedChapter.chapter_title?.toUpperCase()}</span>
              ) : selectedChapter.chapter === 999 ? (
                <span className="truncate block">ĐỀ THI TÙY CHỈNH</span>
              ) : selectedChapter.chapter === 998 ? (
                <span className="truncate block">ÔN LẠI CÂU SAI</span>
              ) : selectedChapter.isTopic ? (
                <span className="truncate block font-semibold text-zinc-800">
                  {selectedChapter.topicName || selectedChapter.chapter_title}
                </span>
              ) : (
                <span className="truncate block font-semibold text-zinc-800">
                  {selectedChapter.chapter_title}
                </span>
              )
            ) : (
              <span className="truncate block font-extrabold tracking-wide uppercase">
                TƯ TƯỞNG HỒ CHÍ MINH
              </span>
            )}
          </span>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden bg-white">
        {/* Desktop Sidebar */}
        {(!selectedChapter || selectedChapter.chapter < 999) && (
          <aside className="w-72 lg:w-80 border-r border-zinc-200 p-4 lg:p-5 flex flex-col shrink-0 hidden md:flex overflow-hidden bg-white">
            <div className="mb-3.5 shrink-0 space-y-2.5">
              <button
                onClick={() => setIsExamModalOpen(true)}
                className="btn-primary w-full py-2.5 text-sm"
              >
                Tạo đề thi tùy chỉnh
              </button>
              {renderBrowseToggle('desktop')}
            </div>

            <div className="flex-1 overflow-y-auto scrollbar-hide">
              <ChapterList
                chapters={chapters}
                browseMode={browseMode}
                onSelectChapter={(unit) => handleSelectChapter(unit, null)}
                selectedChapter={selectedChapter}
                progressVersion={progressVersion}
              />
            </div>
          </aside>
        )}

        {/* Main Content Area */}
        <main className="flex-1 flex flex-col overflow-hidden bg-white">
          <AnimatePresence mode="wait">
            {selectedChapter ? (
              <motion.div
                key={viewKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: APPLE_EASE }}
                className="flex-1 overflow-y-auto px-0 sm:px-6 lg:px-10 py-2 sm:py-6"
              >
                {isQuizView ? (
                  <Quiz
                    chapter={selectedChapter}
                    studySession={activeStudySession}
                    onProgressUpdated={bumpProgress}
                    onBack={() => {
                      setActiveStudySession(null);
                      if (selectedChapter.chapter >= 900) {
                        setSelectedChapter(null);
                      } else if (selectedChapter.isTopic) {
                        setTopicStage('dashboard');
                      }
                      bumpProgress();
                    }}
                  />
                ) : isFlashcardView ? (
                  <TopicFlashcards
                    topic={selectedChapter}
                    onStartTest={(ordered) => handleStartTopicTest(selectedChapter, ordered)}
                  />
                ) : (
                  <ChapterDashboard
                    chapter={selectedChapter}
                    progressVersion={progressVersion}
                    onProgressChange={bumpProgress}
                    onSelectTopic={(topicUnit) => handleSelectChapter(topicUnit, selectedChapter.chapter)}
                    onStartFlashcards={
                      selectedChapter.isTopic
                        ? () => {
                            setActiveStudySession(null);
                            setTopicStage('flashcard');
                          }
                        : undefined
                    }
                    onStartSession={(session) => {
                      bumpProgress();
                      setActiveStudySession(session);
                      setTopicStage('quiz');
                    }}
                  />
                )}
              </motion.div>
            ) : (
              <motion.div
                key="empty_or_mobile"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: APPLE_EASE }}
                className="flex-1 flex flex-col overflow-hidden"
              >
                {/* Mobile Chapter / Topic List View */}
                <div className="flex-1 flex flex-col w-full h-full overflow-hidden md:hidden px-4 pt-4">
                  <div className="w-full flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom,16px)+20px)] space-y-3">
                    <button
                      onClick={() => setIsExamModalOpen(true)}
                      className="btn-primary w-full py-3"
                    >
                      Tạo đề thi tùy chỉnh
                    </button>

                    {renderBrowseToggle('mobile')}

                    <ChapterList
                      chapters={chapters}
                      browseMode={browseMode}
                      onSelectChapter={(unit) => handleSelectChapter(unit, null)}
                      selectedChapter={selectedChapter}
                      progressVersion={progressVersion}
                    />
                  </div>
                </div>

                {/* Desktop Welcome Screen with Portrait Logo */}
                <div className="hidden md:flex flex-1 flex-col items-center justify-center px-8 bg-white text-center">
                  <img
                    src="/assets/aistudio/Ho_Chi_Minh_0.svg_d6121cf9.webp"
                    alt="Tư tưởng Hồ Chí Minh"
                    className="w-24 h-24 object-cover mb-4"
                  />
                  <h2 className="text-lg font-bold tracking-tight text-zinc-900">
                    Tư tưởng Hồ Chí Minh
                  </h2>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      <AnimatePresence>
        {isExamModalOpen && (
          <ExamBuilderModal
            chapters={chapters}
            onStartExam={handleStartExam}
            onClose={() => setIsExamModalOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
