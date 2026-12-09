import React from 'react';
import { Chapter } from '../types';
import { getChapterStats, getSavedSession, getUnitSessionKey } from '../utils/srsStorage';
import { buildChapterSubUnits, getShortChapterName, isPrecisionUnit } from '../utils/topicUnits';

export type BrowseMode = 'chapter' | 'topic';

interface Props {
  chapters: Chapter[];
  browseMode?: BrowseMode;
  onSelectChapter: (chapter: Chapter) => void;
  selectedChapter?: Chapter | null;
  progressVersion?: number;
}

export default function ChapterList({
  chapters,
  browseMode = 'chapter',
  onSelectChapter,
  selectedChapter,
  progressVersion = 0,
}: Props) {
  const now = Date.now();
  void progressVersion;

  const selectedKey = selectedChapter ? getUnitSessionKey(selectedChapter) : null;

  if (browseMode === 'topic') {
    const orderedForTopics = [
      ...chapters.filter((c) => c.unitKind === 'precision_collection'),
      ...chapters.filter((c) => c.unitKind !== 'precision_collection'),
    ];

    return (
      <div className="flex flex-col w-full space-y-4">
        {orderedForTopics.map((chapter) => {
          const topicUnits = buildChapterSubUnits(chapter);
          const shortChTitle = getShortChapterName(chapter.chapter, chapter.chapter_title);

          return (
            <div key={getUnitSessionKey(chapter)} className="flex flex-col">
              <div className="px-1 pb-1.5 text-[11px] font-semibold tracking-wide text-zinc-500 truncate">
                {shortChTitle}
              </div>
              <nav className="flex flex-col w-full border border-zinc-200 rounded-2xl divide-y divide-zinc-200 bg-white overflow-hidden">
                {topicUnits.map((topicUnit) => {
                  const unitKey = getUnitSessionKey(topicUnit);
                  const isSelected = selectedKey === unitKey;
                  const stats = getChapterStats(topicUnit, now);
                  const savedSession = getSavedSession(unitKey);
                  const isPrecision = isPrecisionUnit(topicUnit);

                  return (
                    <button
                      type="button"
                      key={unitKey}
                      onClick={() => onSelectChapter(topicUnit)}
                      className={`w-full text-left px-4 py-3.5 min-h-[56px] cursor-pointer flex items-center justify-between gap-3 transition-colors active:scale-[0.995] ${
                        isSelected
                          ? 'bg-[#b91c1c] text-white'
                          : 'bg-white text-zinc-800 hover:bg-[#fef2f2]/60 active:bg-[#fef2f2]'
                      }`}
                    >
                      <div className="flex flex-col min-w-0 flex-1">
                        <span
                          className={`text-xs sm:text-sm font-semibold leading-snug line-clamp-2 ${
                            isSelected ? 'text-white' : 'text-zinc-900'
                          }`}
                        >
                          {topicUnit.topicName}
                        </span>
                        <span
                          className={`text-xs font-medium mt-0.5 tabular-nums truncate ${
                            isSelected ? 'text-red-100' : 'text-zinc-500'
                          }`}
                        >
                          {isPrecision && 'Tổng hợp toàn bộ · '}
                          {stats.mastered}/{stats.total}
                          {stats.due > 0 && ` · Ôn ${stats.due}`}
                          {savedSession && ` · Đang dở`}
                        </span>
                      </div>
                      <span
                        className={`text-xs font-bold tabular-nums shrink-0 ${
                          isSelected ? 'text-red-100' : 'text-zinc-400'
                        }`}
                      >
                        {stats.total}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>
          );
        })}

        {(!chapters || chapters.length === 0) && (
          <div className="p-6 text-center text-xs font-medium text-zinc-500 border border-zinc-200 rounded-2xl">
            Chưa có dữ liệu
          </div>
        )}
      </div>
    );
  }

  return (
    <nav className="flex flex-col w-full border border-zinc-200 rounded-2xl divide-y divide-zinc-200 bg-white overflow-hidden">
      {chapters.map((chapter) => {
        const unitKey = getUnitSessionKey(chapter);
        const isSelected = selectedKey === unitKey;
        const stats = getChapterStats(chapter, now);
        const savedSession = getSavedSession(unitKey);
        const shortTitle = getShortChapterName(chapter.chapter, chapter.chapter_title);
        const isPrecisionHub = chapter.unitKind === 'precision_collection';

        return (
          <button
            type="button"
            key={unitKey}
            onClick={() => onSelectChapter(chapter)}
            className={`w-full text-left px-4 py-3.5 min-h-[58px] cursor-pointer flex items-center justify-between gap-3 transition-colors active:scale-[0.995] ${
              isSelected
                ? 'bg-[#b91c1c] text-white'
                : 'bg-white text-zinc-800 hover:bg-[#fef2f2]/60 active:bg-[#fef2f2]'
            }`}
          >
            <div className="flex flex-col min-w-0 flex-1">
              <span
                className={`text-xs sm:text-sm font-semibold leading-snug line-clamp-2 ${
                  isSelected ? 'text-white' : 'text-zinc-900'
                }`}
              >
                {shortTitle}
              </span>
              <span
                className={`text-xs font-medium mt-1 tabular-nums truncate ${
                  isSelected ? 'text-red-100' : 'text-zinc-500'
                }`}
              >
                {isPrecisionHub && 'Ngày · Đại hội · Sự kiện · Nhân vật · Số liệu · '}
                {stats.mastered}/{stats.total}
                {stats.due > 0 && ` · Ôn ${stats.due}`}
                {savedSession && ` · Đang dở`}
              </span>
            </div>
            <span
              className={`text-xs font-bold tabular-nums shrink-0 ${
                isSelected ? 'text-red-100' : 'text-zinc-400'
              }`}
            >
              {stats.total}
            </span>
          </button>
        );
      })}
      {(!chapters || chapters.length === 0) && (
        <div className="p-6 text-center text-xs font-medium text-zinc-500">
          Chưa có dữ liệu
        </div>
      )}
    </nav>
  );
}
