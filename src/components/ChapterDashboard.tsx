import React, { useState, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Chapter,
  SavedChapterSession,
  SessionMode,
  SRSScheduleSettings,
} from '../types';
import {
  buildSessionQuestions,
  clearChapterSession,
  DEFAULT_SCHEDULE_SETTINGS,
  getChapterStats,
  getSavedSession,
  getScheduleSettings,
  getSessionModeLabel,
  getUnitSessionKey,
  resetChapterProgress,
  resetScheduleSettings,
  saveChapterSession,
  saveScheduleSettings,
} from '../utils/srsStorage';
import { buildChapterSubUnits, getShortChapterName, isPrecisionUnit } from '../utils/topicUnits';
import { X } from 'lucide-react';

interface Props {
  chapter: Chapter;
  onStartSession: (session: SavedChapterSession) => void;
  onSelectTopic?: (topicUnit: Chapter) => void;
  progressVersion: number;
  onProgressChange: () => void;
}

const NEW_LIMIT_OPTIONS = [
  { value: 0, label: '0' },
  { value: 5, label: '5' },
  { value: 10, label: '10' },
  { value: 15, label: '15' },
  { value: 20, label: '20' },
  { value: -1, label: 'Tất cả' },
];

export default function ChapterDashboard({
  chapter,
  onStartSession,
  onSelectTopic,
  progressVersion,
  onProgressChange,
}: Props) {
  const [newLimit, setNewLimit] = useState<number>(10);
  const [now, setNow] = useState<number>(() => Date.now());
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [confirmResetChapter, setConfirmResetChapter] = useState(false);

  const [draftSettings, setDraftSettings] = useState<SRSScheduleSettings>(() =>
    getScheduleSettings()
  );

  const unitKey = getUnitSessionKey(chapter);

  useEffect(() => {
    setConfirmResetChapter(false);
    setNow(Date.now());
  }, [unitKey, progressVersion]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(interval);
  }, []);

  const stats = useMemo(
    () => getChapterStats(chapter, now),
    [chapter, now, progressVersion]
  );

  const savedSession = useMemo(
    () => getSavedSession(unitKey),
    [unitKey, progressVersion]
  );

  const smartQuestions = useMemo(
    () => buildSessionQuestions(chapter, 'smart', newLimit, now),
    [chapter, newLimit, now, progressVersion]
  );

  const smartBreakdown = useMemo(() => {
    const onlyPriority = buildSessionQuestions(chapter, 'smart', 0, now);
    const priorityCount = onlyPriority.length;
    const newCount = Math.max(0, smartQuestions.length - priorityCount);
    return { priorityCount, newCount, total: smartQuestions.length };
  }, [chapter, smartQuestions, now, progressVersion]);

  const subUnits = useMemo(
    () => (chapter.isTopic ? [] : buildChapterSubUnits(chapter)),
    [chapter]
  );

  const isPrecision = isPrecisionUnit(chapter);

  const displayTitle = chapter.isTopic
    ? chapter.topicName || chapter.chapter_title || (isPrecision ? 'Nhóm ghi nhớ' : 'Cụm')
    : getShortChapterName(chapter.chapter, chapter.chapter_title);

  const launchMode = (mode: SessionMode, customLimit = newLimit) => {
    const questions = buildSessionQuestions(chapter, mode, customLimit, Date.now());
    if (questions.length === 0) return;

    const session: SavedChapterSession = {
      unitKey,
      chapterId: chapter.chapter,
      mode,
      modeLabel: getSessionModeLabel(mode, Boolean(chapter.isTopic)),
      questionIds: questions.map((q) => q.id),
      initialTotal: questions.length,
      completedCount: 0,
      correctInSession: 0,
      wrongInSession: 0,
      levelCounts: { 1: 0, 2: 0, 3: 0, 4: 0 },
      startedAt: Date.now(),
      updatedAt: Date.now(),
    };

    saveChapterSession(session);
    onProgressChange();
    onStartSession(session);
  };

  const handleDiscardSavedSession = () => {
    clearChapterSession(unitKey);
    onProgressChange();
  };

  const handleOpenSettings = () => {
    setDraftSettings(getScheduleSettings());
    setIsSettingsOpen(true);
  };

  const handleApplyPreset = (preset: 'urgent' | 'cram' | 'relaxed') => {
    if (preset === 'urgent') {
      setDraftSettings({
        level1Minutes: 3,
        level2Minutes: 10,
        level3Minutes: 30,
        level4StartMinutes: 60,
        level4MaxMinutes: 180,
      });
    } else if (preset === 'cram') {
      setDraftSettings({
        level1Minutes: 1,
        level2Minutes: 5,
        level3Minutes: 15,
        level4StartMinutes: 30,
        level4MaxMinutes: 60,
      });
    } else {
      setDraftSettings({
        level1Minutes: 5,
        level2Minutes: 15,
        level3Minutes: 45,
        level4StartMinutes: 120,
        level4MaxMinutes: 360,
      });
    }
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    saveScheduleSettings(draftSettings);
    setIsSettingsOpen(false);
    onProgressChange();
  };

  const handleResetSettings = () => {
    const defaults = resetScheduleSettings();
    setDraftSettings(defaults);
    onProgressChange();
  };

  const handleConfirmResetChapter = () => {
    resetChapterProgress(chapter);
    setConfirmResetChapter(false);
    onProgressChange();
  };

  const masteredPct = stats.total > 0 ? Math.round((stats.mastered / stats.total) * 100) : 0;
  const unmasteredPct = stats.total > 0 ? Math.round((stats.unmastered / stats.total) * 100) : 0;

  const filterModes: Array<{
    mode: SessionMode;
    title: string;
    count: number;
    tone: 'blue' | 'sky' | 'amber' | 'red' | 'green' | 'neutral';
  }> = [
    { mode: 'due', title: 'Câu đến hạn ôn', count: stats.due, tone: 'blue' },
    { mode: 'unseen', title: 'Câu chưa học', count: stats.unseen, tone: 'amber' },
    { mode: 'wrong', title: 'Vừa trả lời sai', count: stats.wrong, tone: 'red' },
    { mode: 'reinforcing', title: 'Từng sai · Cần củng cố', count: stats.reinforcing, tone: 'amber' },
    { mode: 'unmastered', title: 'Câu chưa thuộc', count: stats.unmastered, tone: 'amber' },
    {
      mode: 'all',
      title: chapter.isTopic
        ? isPrecision
          ? 'Toàn bộ nhóm'
          : 'Toàn bộ cụm'
        : 'Toàn bộ chương',
      count: stats.total,
      tone: 'neutral',
    },
    { mode: 'level1', title: 'Mức 1 · Rất khó', count: stats.level1, tone: 'red' },
    { mode: 'level2', title: 'Mức 2 · Khó', count: stats.level2, tone: 'amber' },
    { mode: 'level3', title: 'Mức 3 · Khá nhớ', count: stats.level3, tone: 'sky' },
    { mode: 'level4', title: 'Mức 4 · Đã thuộc', count: stats.level4, tone: 'green' },
  ];

  const toneCountClasses: Record<string, string> = {
    blue: 'text-[#b91c1c]',
    sky: 'text-sky-600',
    amber: 'text-amber-600',
    red: 'text-red-600',
    green: 'text-green-600',
    neutral: 'text-zinc-900',
  };

  return (
    <div className="max-w-3xl mx-auto w-full px-4 sm:px-2 py-2 pb-14">
      {/* Title & Schedule Action Row */}
      <div className="flex items-start justify-between gap-3 mb-5">
        <div className="min-w-0 flex-1">
          {chapter.isTopic && (
            <div className="text-xs font-medium text-zinc-500 mb-1 truncate">
              {getShortChapterName(chapter.chapter)}
            </div>
          )}
          <h1 className="text-lg sm:text-2xl font-bold text-zinc-900 tracking-tight leading-snug">
            {displayTitle}
          </h1>
        </div>

        <button
          type="button"
          onClick={handleOpenSettings}
          className="text-xs font-semibold text-[#b91c1c] hover:underline py-2 px-1 cursor-pointer shrink-0 whitespace-nowrap"
        >
          Lịch ôn
        </button>
      </div>

      {/* Resume Interrupted Session */}
      {savedSession && (
        <div className="mb-5 bg-[#fef2f2] border border-[#fecaca] rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#b91c1c] truncate">
              {savedSession.modeLabel}
            </div>
            <p className="text-xs text-zinc-600 mt-0.5 tabular-nums">
              Còn <strong className="text-zinc-900">{savedSession.questionIds.length}</strong> / {savedSession.initialTotal} câu
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDiscardSavedSession}
              className="btn-ghost px-3.5 py-2 text-xs min-h-[40px]"
            >
              Bỏ
            </button>
            <button
              type="button"
              onClick={() => onStartSession(savedSession)}
              className="btn-primary px-4 py-2 text-xs min-h-[40px]"
            >
              Tiếp tục
            </button>
          </div>
        </div>
      )}

      {/* Unboxed 5-Metric Progress Strip */}
      <div className="py-4 border-y border-zinc-200">
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-y-3 gap-x-2 mb-3">
          <div>
            <div className="text-[11px] font-medium text-zinc-500">Tổng câu</div>
            <div className="text-lg sm:text-xl font-extrabold text-zinc-900 tabular-nums">{stats.total}</div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-zinc-500">Chưa học</div>
            <div className="text-lg sm:text-xl font-extrabold text-zinc-500 tabular-nums">{stats.unseen}</div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-amber-700">Chưa thuộc</div>
            <div className="text-lg sm:text-xl font-extrabold text-amber-600 tabular-nums">{stats.unmastered}</div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-green-700">Đã thuộc</div>
            <div className="text-lg sm:text-xl font-extrabold text-green-600 tabular-nums">{stats.mastered}</div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-[#b91c1c]">Đến hạn ôn</div>
            <div className="text-lg sm:text-xl font-extrabold text-[#b91c1c] tabular-nums">{stats.due}</div>
          </div>
        </div>

        <div className="h-1.5 w-full bg-zinc-100 rounded-full overflow-hidden flex">
          <div className="bg-green-500 transition-all duration-300" style={{ width: `${masteredPct}%` }} />
          <div
            className="bg-[#b91c1c] transition-all duration-300"
            style={{ width: `${Math.max(0, Math.min(100 - masteredPct, unmasteredPct))}%` }}
          />
        </div>

        {stats.totalReviews > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-zinc-500 tabular-nums">
            <span>
              Tổng lượt lật: <strong className="font-semibold text-zinc-800">{stats.totalReviews}</strong>
            </span>
            {stats.reinforcing > 0 && (
              <span className="text-amber-700 font-medium">
                {stats.reinforcing} câu từng sai cần đúng liên tiếp để thuộc hẳn
              </span>
            )}
          </div>
        )}
      </div>

      {/* Primary Action Section */}
      <div className="py-4 border-b border-zinc-200">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-sm font-bold text-zinc-900">Phiên ôn ưu tiên</span>
          <span className="text-xs text-zinc-500 tabular-nums">
            {smartBreakdown.priorityCount} ôn · {smartBreakdown.newCount} mới
          </span>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pb-1 mb-3">
          <span className="text-xs text-zinc-500 shrink-0 mr-1">Câu mới:</span>
          {NEW_LIMIT_OPTIONS.map((opt) => {
            const active = newLimit === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setNewLimit(opt.value)}
                className={`px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap tabular-nums shrink-0 ${
                  active
                    ? 'bg-[#b91c1c] text-white border-[#b91c1c]'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={smartBreakdown.total === 0}
          onClick={() => launchMode('smart', newLimit)}
          className="btn-primary w-full py-3 min-h-[48px] text-sm disabled:opacity-45 disabled:pointer-events-none"
        >
          {smartBreakdown.total > 0
            ? `Bắt đầu ôn (${smartBreakdown.total} câu)`
            : 'Chưa có câu đến hạn'}
        </button>
      </div>

      {/* Clean Filter List */}
      <div className="py-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-zinc-200 border border-zinc-200 rounded-2xl overflow-hidden">
          {filterModes.map((item) => {
            const disabled = item.count === 0;
            return (
              <button
                key={item.mode}
                type="button"
                disabled={disabled}
                onClick={() => launchMode(item.mode)}
                className={`bg-white text-left px-4 py-3.5 min-h-[48px] flex items-center justify-between gap-3 transition-colors ${
                  disabled
                    ? 'opacity-45 cursor-not-allowed'
                    : 'hover:bg-[#fef2f2]/60 active:bg-[#fef2f2] cursor-pointer'
                }`}
              >
                <span className="text-sm font-semibold text-zinc-900 truncate">{item.title}</span>
                <span
                  className={`text-sm font-bold tabular-nums shrink-0 ${
                    disabled ? 'text-zinc-400' : toneCountClasses[item.tone]
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Clusters or Precision Memory Groups inside Chapter */}
      {!chapter.isTopic && subUnits.length > 0 && onSelectTopic && (
        <div className="pb-4">
          <div className="text-xs font-semibold tracking-wide text-zinc-500 mb-2">
            {chapter.unitKind === 'precision_collection'
              ? `Các nhóm ghi nhớ (${subUnits.length})`
              : `Cụm trong chương (${subUnits.length})`}
          </div>
          <div className="border border-zinc-200 rounded-2xl divide-y divide-zinc-200 bg-white overflow-hidden">
            {subUnits.map((subUnit) => {
              const tKey = getUnitSessionKey(subUnit);
              const tStats = getChapterStats(subUnit, now);
              const subIsPrecision = isPrecisionUnit(subUnit);
              return (
                <button
                  key={tKey}
                  type="button"
                  onClick={() => onSelectTopic(subUnit)}
                  className="w-full text-left px-4 py-3.5 min-h-[54px] flex items-center justify-between gap-3 hover:bg-[#fef2f2]/60 active:bg-[#fef2f2] transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-zinc-900 truncate">
                      {subUnit.topicName}
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5 tabular-nums truncate">
                      {subIsPrecision && 'Tổng hợp toàn bộ · '}
                      {tStats.mastered}/{tStats.total}
                      {tStats.due > 0 && ` · Ôn ${tStats.due}`}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-zinc-400 tabular-nums shrink-0">
                    {tStats.total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Reset Chapter / Topic Progress */}
      <div className="pt-2">
        {!confirmResetChapter ? (
          <button
            type="button"
            onClick={() => setConfirmResetChapter(true)}
            className="text-xs font-medium text-zinc-400 hover:text-red-600 py-1.5 transition-colors cursor-pointer"
          >
            {chapter.isTopic
              ? isPrecision
                ? 'Đặt lại tiến độ nhóm'
                : 'Đặt lại tiến độ cụm'
              : 'Đặt lại tiến độ phần này'}
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-red-600">
              {chapter.isTopic
                ? isPrecision
                  ? 'Xóa tiến độ nhóm này?'
                  : 'Xóa tiến độ cụm này?'
                : 'Xóa tiến độ phần này?'}
            </span>
            <button
              type="button"
              onClick={handleConfirmResetChapter}
              className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
            >
              Xóa
            </button>
            <button
              type="button"
              onClick={() => setConfirmResetChapter(false)}
              className="px-3.5 py-1.5 rounded-xl bg-zinc-100 text-zinc-700 text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
            >
              Hủy
            </button>
          </div>
        )}
      </div>

      {/* Schedule Settings Modal (all in minutes) */}
      <AnimatePresence>
        {isSettingsOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="absolute inset-0 bg-black/40"
              onClick={() => setIsSettingsOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.985 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative bg-white border border-zinc-200 rounded-t-2xl sm:rounded-2xl w-full max-w-md p-5 sm:p-6 max-h-[90vh] overflow-y-auto pb-[calc(env(safe-area-inset-bottom,16px)+20px)]"
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-zinc-900">Lịch hỏi lại (phút)</h3>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 mb-4">
                <button
                  type="button"
                  onClick={() => handleApplyPreset('cram')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-50 text-zinc-700 border border-zinc-200 active:scale-[0.97] transition-transform cursor-pointer"
                >
                  Siêu tốc (1–60p)
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset('urgent')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#fef2f2] text-[#b91c1c] border border-[#fecaca] active:scale-[0.97] transition-transform cursor-pointer"
                >
                  Gấp (3–180p)
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyPreset('relaxed')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-zinc-50 text-zinc-700 border border-zinc-200 active:scale-[0.97] transition-transform cursor-pointer"
                >
                  Vừa (5–360p)
                </button>
              </div>

              <form onSubmit={handleSaveSettings} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Mức 1 (phút)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={draftSettings.level1Minutes}
                      onChange={(e) =>
                        setDraftSettings((prev) => ({
                          ...prev,
                          level1Minutes: Number(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-zinc-300 focus:border-[#b91c1c] outline-none text-sm font-semibold tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Mức 2 (phút)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={draftSettings.level2Minutes}
                      onChange={(e) =>
                        setDraftSettings((prev) => ({
                          ...prev,
                          level2Minutes: Number(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-zinc-300 focus:border-[#b91c1c] outline-none text-sm font-semibold tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Mức 3 (phút)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={draftSettings.level3Minutes}
                      onChange={(e) =>
                        setDraftSettings((prev) => ({
                          ...prev,
                          level3Minutes: Number(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-zinc-300 focus:border-[#b91c1c] outline-none text-sm font-semibold tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Mức 4 đầu (phút)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={draftSettings.level4StartMinutes}
                      onChange={(e) =>
                        setDraftSettings((prev) => ({
                          ...prev,
                          level4StartMinutes: Number(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-zinc-300 focus:border-[#b91c1c] outline-none text-sm font-semibold tabular-nums"
                    />
                  </div>

                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Mức 4 tối đa (phút)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={2880}
                      value={draftSettings.level4MaxMinutes}
                      onChange={(e) =>
                        setDraftSettings((prev) => ({
                          ...prev,
                          level4MaxMinutes: Number(e.target.value),
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-zinc-300 focus:border-[#b91c1c] outline-none text-sm font-semibold tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={handleResetSettings}
                    className="text-xs font-semibold text-zinc-500 hover:text-zinc-800 py-1.5 cursor-pointer"
                  >
                    Mặc định
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsSettingsOpen(false)}
                      className="btn-ghost px-3.5 py-2 text-xs"
                    >
                      Hủy
                    </button>
                    <button type="submit" className="btn-primary px-4 py-2 text-xs">
                      Lưu
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
