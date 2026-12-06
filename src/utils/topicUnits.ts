import { Chapter, Question } from '../types';

const SHORT_CHAPTER_NAMES: Record<number, string> = {
  1: 'Khái niệm, đối tượng, phương pháp và ý nghĩa',
  2: 'Cơ sở, quá trình hình thành và phát triển',
  3: 'Độc lập dân tộc và Chủ nghĩa xã hội',
  4: 'Đảng Cộng sản và Nhà nước của dân',
  5: 'Đại đoàn kết dân tộc và đoàn kết quốc tế',
  6: 'Văn hóa, đạo đức và con người',
};

export function getShortChapterName(chapterNum: number, rawTitle?: string): string {
  if (SHORT_CHAPTER_NAMES[chapterNum]) {
    return SHORT_CHAPTER_NAMES[chapterNum];
  }
  if (!rawTitle) return `Chương ${chapterNum}`;
  return rawTitle.replace(/^CHƯƠNG\s*[IVXLCDM\d]+[\s:\-.]*/i, '').trim() || `Chương ${chapterNum}`;
}

export function resolveCorrectAnswer(q: Question): string {
  return (q.correct_answer || q.source_reference?.source_answer || '').trim().toUpperCase();
}

export function getQuestionTopic(q: Question): string {
  return (q.cluster_title || q.knowledge_area || q.source_reference?.topic || 'Khác').trim();
}

export function buildClusterUnitsForChapter(chapter: Chapter): Chapter[] {
  const grouped = new Map<
    string,
    { id: string; title: string; order: number; questions: Question[] }
  >();

  (chapter.questions || []).forEach((q) => {
    const clusterId = (q.cluster_id || '').trim() || `khac_${getQuestionTopic(q)}`;
    const clusterTitle = (q.cluster_title || '').trim() || getQuestionTopic(q);
    const clusterOrder =
      typeof q.cluster_order === 'number' ? q.cluster_order : Number.MAX_SAFE_INTEGER;

    if (!grouped.has(clusterId)) {
      grouped.set(clusterId, {
        id: clusterId,
        title: clusterTitle,
        order: clusterOrder,
        questions: [],
      });
    }
    grouped.get(clusterId)!.questions.push(q);
  });

  return Array.from(grouped.values())
    .filter((entry) => entry.questions.length > 0)
    .sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      return a.id.localeCompare(b.id, 'vi');
    })
    .map((entry) => {
      const sortedQuestions = [...entry.questions].sort(
        (a, b) =>
          (a.order_in_cluster ?? Number.MAX_SAFE_INTEGER) -
          (b.order_in_cluster ?? Number.MAX_SAFE_INTEGER)
      );
      const displayName = qHasRealClusterId(entry.id)
        ? `${entry.id} · ${entry.title}`
        : entry.title;

      return {
        chapter: chapter.chapter,
        unitKey: `cluster_${chapter.chapter}_${entry.id}`,
        isTopic: true,
        parentChapter: chapter.chapter,
        clusterId: entry.id,
        topicName: displayName,
        chapter_title: displayName,
        questions: sortedQuestions,
      };
    });
}

function qHasRealClusterId(id: string): boolean {
  return Boolean(id && !id.startsWith('khac_'));
}

export const buildTopicUnitsForChapter = buildClusterUnitsForChapter;
