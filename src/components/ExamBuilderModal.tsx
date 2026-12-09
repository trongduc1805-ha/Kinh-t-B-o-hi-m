import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import { Chapter, Question } from '../types';
import { X } from 'lucide-react';
import { buildClusterUnitsForChapter, getShortChapterName } from '../utils/topicUnits';
import { getUnitSessionKey } from '../utils/srsStorage';

interface Props {
  chapters: Chapter[];
  onStartExam: (examChapter: Chapter) => void;
  onClose: () => void;
}

type BuilderMode = 'chapter' | 'topic';

const APPLE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export default function ExamBuilderModal({ chapters, onStartExam, onClose }: Props) {
  const sourceChapters = useMemo(
    () => chapters.filter((c) => c.unitKind !== 'precision_collection'),
    [chapters]
  );

  const totalTarget = 80;
  const totalAvailable = sourceChapters.reduce((sum, c) => sum + (c.questions?.length || 0), 0);

  const [builderMode, setBuilderMode] = useState<BuilderMode>('chapter');
  const [structure, setStructure] = useState<Record<string, number>>({});
  const [timeLimitOption, setTimeLimitOption] = useState<number>(60);

  const allUnits = useMemo(() => {
    if (builderMode === 'chapter') {
      return sourceChapters;
    }
    return sourceChapters.flatMap((c) => buildClusterUnitsForChapter(c));
  }, [sourceChapters, builderMode]);

  useEffect(() => {
    const defaultStruct: Record<string, number> = {};
    if (allUnits.length === 0 || totalAvailable === 0) {
      setStructure(defaultStruct);
      return;
    }

    const target = Math.min(totalTarget, totalAvailable);
    const shares = allUnits.map((unit) => {
      const key = getUnitSessionKey(unit);
      const qLen = unit.questions?.length || 0;
      const exact = (qLen / totalAvailable) * target;
      const base = Math.min(qLen, Math.floor(exact));
      return {
        key,
        qLen,
        count: base,
        remainder: exact - Math.floor(exact),
      };
    });

    let currentSum = shares.reduce((s, item) => s + item.count, 0);
    const sortedByRemainder = [...shares].sort((a, b) => b.remainder - a.remainder);
    while (currentSum < target) {
      let added = false;
      for (const item of sortedByRemainder) {
        if (currentSum >= target) break;
        if (item.count < item.qLen) {
          item.count += 1;
          currentSum += 1;
          added = true;
        }
      }
      if (!added) break;
    }

    shares.forEach((item) => {
      defaultStruct[item.key] = item.count;
    });
    setStructure(defaultStruct);
  }, [allUnits, builderMode, totalAvailable]);

  const updateCount = (unitKey: string, maxAvailable: number, delta: number) => {
    setStructure((prev) => {
      const current = prev[unitKey] || 0;
      const next = Math.max(0, Math.min(maxAvailable, current + delta));
      return { ...prev, [unitKey]: next };
    });
  };

  const totalSelected = Object.values(structure).reduce((sum: number, count) => sum + (count as number), 0);

  const handleStart = () => {
    let examQuestions: Question[] = [];

    allUnits.forEach((unit) => {
      const key = getUnitSessionKey(unit);
      const count = structure[key] || 0;
      if (count > 0 && unit.questions && unit.questions.length > 0) {
        const shuffled = [...unit.questions].sort(() => 0.5 - Math.random());
        examQuestions = [...examQuestions, ...shuffled.slice(0, count)];
      }
    });

    examQuestions = examQuestions.sort(() => 0.5 - Math.random());

    const examChapter: Chapter = {
      chapter: 999,
      chapter_title: `Đề thi (${examQuestions.length} câu)`,
      timeLimit: timeLimitOption > 0 ? timeLimitOption * 60 : undefined,
      questions: examQuestions,
    };

    onStartExam(examChapter);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 16, scale: 0.985 }}
        transition={{ duration: 0.24, ease: APPLE_EASE }}
        className="relative w-full max-w-[460px] bg-white border border-zinc-200 rounded-t-2xl sm:rounded-2xl flex flex-col max-h-[90vh] overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 border-b border-zinc-200 shrink-0 bg-white space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-zinc-900">
              Tạo đề thi tùy chỉnh
            </h2>
            <button
              onClick={onClose}
              aria-label="Đóng"
              className="p-2 -mr-1 rounded-xl text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition-colors cursor-pointer"
            >
              <X strokeWidth={2} className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-2 p-1 bg-zinc-100 rounded-xl border border-zinc-200/80 relative">
            {(['chapter', 'topic'] as const).map((mode) => {
              const active = builderMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setBuilderMode(mode)}
                  className={`relative py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer z-10 ${
                    active ? 'text-[#b91c1c]' : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="examBuilderTab"
                      transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                      className="absolute inset-0 bg-white rounded-lg border border-zinc-200 -z-10"
                    />
                  )}
                  {mode === 'chapter' ? 'Theo chương' : 'Theo cụm'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 scrollbar-hide">
          <div className="border border-zinc-200 rounded-2xl divide-y divide-zinc-200 bg-white overflow-hidden">
            {allUnits.map((unit) => {
              const key = getUnitSessionKey(unit);
              const count = structure[key] || 0;
              const maxAvailable = unit.questions?.length || 0;
              const label = unit.isTopic
                ? unit.topicName
                : getShortChapterName(unit.chapter, unit.chapter_title);

              return (
                <div
                  key={key}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    {unit.isTopic && (
                      <p className="text-[11px] font-medium text-zinc-400 truncate">
                        {getShortChapterName(unit.chapter)}
                      </p>
                    )}
                    <p className="text-sm font-semibold text-zinc-900 truncate">
                      {label}
                    </p>
                    <p className="text-xs text-zinc-400 tabular-nums">
                      {maxAvailable} câu
                    </p>
                  </div>

                  {/* Stepper */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateCount(key, maxAvailable, -1)}
                      disabled={count <= 0}
                      className="w-9 h-9 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 active:scale-95 text-zinc-700 disabled:opacity-30 disabled:pointer-events-none flex items-center justify-center font-bold cursor-pointer text-sm transition-transform duration-100"
                    >
                      -
                    </button>
                    <span className="w-7 text-center text-sm font-bold text-zinc-900 tabular-nums">
                      {count}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCount(key, maxAvailable, 1)}
                      disabled={count >= maxAvailable}
                      className="w-9 h-9 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 active:scale-95 text-zinc-700 disabled:opacity-30 disabled:pointer-events-none flex items-center justify-center font-bold cursor-pointer text-sm transition-transform duration-100"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-zinc-200 bg-white shrink-0 space-y-3 pb-[calc(env(safe-area-inset-bottom,16px)+16px)]">
          <div className="flex items-center justify-between text-xs sm:text-sm">
            <span className="text-zinc-500 font-medium">Tổng câu</span>
            <span className="font-bold text-[#b91c1c] tabular-nums">{totalSelected} câu</span>
          </div>

          <div className="flex items-center justify-between text-xs sm:text-sm">
            <span className="text-zinc-500 font-medium">Thời gian</span>
            <select
              value={timeLimitOption}
              onChange={(e) => setTimeLimitOption(Number(e.target.value))}
              className="text-xs sm:text-sm font-semibold text-zinc-800 bg-zinc-50 border border-zinc-200 rounded-lg px-2.5 py-1.5 outline-none cursor-pointer focus:border-[#b91c1c]"
            >
              <option value={0}>Không giới hạn</option>
              <option value={15}>15 phút</option>
              <option value={30}>30 phút</option>
              <option value={45}>45 phút</option>
              <option value={60}>60 phút</option>
              <option value={90}>90 phút</option>
              <option value={120}>120 phút</option>
            </select>
          </div>

          <button
            onClick={handleStart}
            disabled={totalSelected === 0}
            className="btn-primary w-full py-3 disabled:opacity-50 disabled:pointer-events-none"
          >
            Bắt đầu làm bài
          </button>
        </div>
      </motion.div>
    </div>
  );
}
