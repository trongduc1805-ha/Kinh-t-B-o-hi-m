import { Chapter, ChapterUnitKind, Question } from '../types';

export const PRECISION_CHAPTER_ID = 7;

const SHORT_CHAPTER_NAMES: Record<number, string> = {
  1: 'Khái niệm, đối tượng, phương pháp và ý nghĩa',
  2: 'Cơ sở, quá trình hình thành và phát triển',
  3: 'Độc lập dân tộc và Chủ nghĩa xã hội',
  4: 'Đảng Cộng sản và Nhà nước của dân',
  5: 'Đại đoàn kết dân tộc và đoàn kết quốc tế',
  6: 'Văn hóa, đạo đức và con người',
  7: 'Ghi nhớ chính xác',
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

function sortQuestionsByClusterOrder(questions: Question[]): Question[] {
  return [...questions].sort((a, b) => {
    const clusterDiff =
      (a.cluster_order ?? Number.MAX_SAFE_INTEGER) -
      (b.cluster_order ?? Number.MAX_SAFE_INTEGER);
    if (clusterDiff !== 0) return clusterDiff;
    return (
      (a.order_in_cluster ?? Number.MAX_SAFE_INTEGER) -
      (b.order_in_cluster ?? Number.MAX_SAFE_INTEGER)
    );
  });
}

function qHasRealClusterId(id: string): boolean {
  return Boolean(id && !id.startsWith('khac_'));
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
        unitKind: 'cluster' as ChapterUnitKind,
        isTopic: true,
        parentChapter: chapter.chapter,
        clusterId: entry.id,
        topicName: displayName,
        chapter_title: displayName,
        questions: sortedQuestions,
      };
    });
}

export type PrecisionGroupKind =
  | 'precision_date'
  | 'precision_congress'
  | 'precision_event'
  | 'precision_person'
  | 'precision_fact';

const PRECISION_GROUP_META: Record<
  PrecisionGroupKind,
  { title: string; keySuffix: string }
> = {
  precision_date: {
    title: 'Mốc ngày, tháng, năm',
    keySuffix: 'date',
  },
  precision_congress: {
    title: 'Đại hội',
    keySuffix: 'congress',
  },
  precision_event: {
    title: 'Sự kiện & Tác phẩm',
    keySuffix: 'event',
  },
  precision_person: {
    title: 'Nhân vật & Tác giả',
    keySuffix: 'person',
  },
  precision_fact: {
    title: 'Số liệu & Trích dẫn',
    keySuffix: 'fact',
  },
};

function stripAlternativeQuestionForms(text: string): string {
  return (text || '').split(/(?=Cách hỏi\s*\d*:|cách hỏi\s*\d*:)/i)[0].trim();
}

function isDateLikeOption(option: string): boolean {
  const s = option.trim();
  return (
    /^(ngày|tháng|năm|từ(\s+ngày|\s+năm|\s+những)?|trước(\s+ngày)?|sau(\s+ngày)?|khoảng|cuối|đầu|mùa)?\s*(\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{1,2}[-/]\d{4}|\d{4}\s*[–\-]\s*\d{4}|\d{4}|thế kỷ)/i.test(
      s
    ) ||
    /^(năm|tháng|ngày)\s+\d+/i.test(s) ||
    /^thời kỳ\s+(trước|sau|từ|\d)/i.test(s)
  );
}

function isCongressLikeOption(option: string): boolean {
  const s = option.trim();
  return (
    /đại hội\s*(đảng|đại biểu|toàn quốc|lần thứ|quốc tế|[IVX]+|\d+)/i.test(s) ||
    /văn kiện\s+đại hội/i.test(s)
  );
}

function isWorkOrEventLikeOption(option: string): boolean {
  const s = option.trim();
  return /^(bản án|đường cách mệnh|chánh cương|chính cương|di chúc|thường thức chính trị|tuyên ngôn|đời sống mới|lịch sử nước ta|đạo đức cách mạng|cương lĩnh|hội nghị|lời kêu gọi|thư gửi|yêu sách|quốc tế cộng sản|hội liên hiệp|mặt trận|phong trào)/i.test(
    s
  );
}

function isPersonLikeOption(option: string): boolean {
  const s = option.trim();
  return /^(hồ chí minh|nguyễn ái quốc|c\.?\s*mác|v\.?\s*i\.?\s*lênin|lênin|ph\.?\s*ăngghen|ăngghen|phan bội châu|phan châu trinh|hoàng hoa thám|phan văn trường|quản trọng|nhà thơ thanh tịnh|thanh tịnh|tôn trung sơn|trần phú|lê hồng phong|trường chinh|phạm văn đồng|võ nguyên giáp|phan đình phùng)/i.test(
    s
  );
}

/**
 * Classifies a question into one of the precision-memorization groups
 * when it directly asks about dates/time periods, Congresses, events/works,
 * historical figures/authors, or exact numeric/quoted facts.
 */
export function classifyPrecisionGroup(q: Question): PrecisionGroupKind | null {
  const stem = stripAlternativeQuestionForms(q.content);
  if (!stem) return null;

  const opts = Object.values(q.options || {})
    .filter(Boolean)
    .map((s) => String(s).trim());
  const ansKey = resolveCorrectAnswer(q);
  const ansText = q.options && q.options[ansKey] ? String(q.options[ansKey]).trim() : '';

  const dateOptionCount = opts.filter(isDateLikeOption).length;
  const congressOptionCount = opts.filter(isCongressLikeOption).length;
  const workOptionCount = opts.filter(isWorkOrEventLikeOption).length;
  const personOptionCount = opts.filter(isPersonLikeOption).length;

  // 1. Exact quoted fill-in-the-blank & exact numeric/detail fact questions
  const isFillInBlank =
    /(điền\s+(cụm\s+từ|từ|nội\s+dung)|bổ\s+sung\s+vào\s+chỗ\s+trống|vào\s+chỗ\s+trống|điền\s+vào\s+(nhận\s+định|chỗ\s+trống))/i.test(
      stem
    ) || /(\.{4,}|…{2,})/.test(stem);
  if (isFillInBlank) {
    return 'precision_fact';
  }

  // Exclude pure conceptual contrast/synthesis prompts
  if (
    /điểm\s+khác\s+biệt\s+giữa|khác\s+(với|nhau).*ở\s+điểm\s+nào|theo\s+sự\s+thay\s+đổi\s+trọng\s+tâm\s+nào|như\s+thế\s+nào\??$/i.test(
      stem
    )
  ) {
    return null;
  }

  // 2. Direct Congress question (Đại hội)
  const stemAsksCongress =
    /đại hội\s*(đại biểu\s*)?(toàn quốc\s*)?(đảng\s*)?(quốc tế\s*)?(lần\s*thứ\s*)?(nào|thứ mấy|mấy)/i.test(
      stem
    ) ||
    /văn kiện\s+đại hội\s+nào/i.test(stem) ||
    /đại hội\s+[IVX\d,\s và]+khác nhau/i.test(stem) ||
    (congressOptionCount >= 3 &&
      /(đại hội|văn kiện|ở đâu|khẳng định|nêu|đánh giá|tôn vinh|nhận thức|được đưa ra)/i.test(
        stem
      ));

  if (stemAsksCongress) return 'precision_congress';

  // 3. Direct Historical Figure / Author question (Nhân vật & Tác giả)
  const stemAsksPerson =
    /(của\s+ai|do\s+ai|ai\s+là|ai\s+đã|ai\s+viết|ai\s+nói|ai\s+chấp\s+bút|ai\s+khẳng\s+định|tác giả\s+của|nhà\s+tư\s+tưởng\s+nào|thuộc\s+về\s+ai)/i.test(
      stem
    ) ||
    (personOptionCount >= 3 &&
      !/(gắn với tổ chức nào|khoảng thời gian từ)/i.test(stem));

  if (stemAsksPerson) return 'precision_person';

  // 4. Direct Event / Conference / Movement / Work / Document question (Sự kiện & Tác phẩm)
  const stemAsksEventOrWork =
    /sự kiện\s*(lịch sử\s*)?(nào|gì)/i.test(stem) ||
    /(tác phẩm|văn kiện|bài viết|bài báo|lời kêu gọi|tuyên ngôn|chỉ thị|cương lĩnh)\s*(cụ thể\s*|của\s+hồ\s+chí\s+minh)?\s*(nào|gì)/i.test(
      stem
    ) ||
    /luận điểm nào trích trong tác phẩm/i.test(stem) ||
    /(trích|nằm|nêu|viết|dẫn|xuất hiện)\s+(từ|trong|ở|tại)\s+(tác phẩm|văn kiện|bài viết|sự kiện|hội nghị)\s+(lịch sử\s+)?nào/i.test(
      stem
    ) ||
    /ở\s+tác phẩm\s+nào/i.test(stem) ||
    /phong trào\s+(yêu nước\s+)?nào/i.test(stem) ||
    /nhận định về phong trào/i.test(stem) ||
    /(tổ chức nào\s+(ra đời|là hình thức)|gắn với tổ chức nào)/i.test(stem) ||
    /về khoảng thời gian từ \d{4}/i.test(stem) ||
    (/hội nghị(\s+trung ương(\s+đảng)?)?\s+nào/i.test(stem) && !isDateLikeOption(ansText)) ||
    (workOptionCount >= 2 && congressOptionCount >= 2 && /khi nào\??$/i.test(stem)) ||
    (workOptionCount >= 3 && /(nào|gì)\??$/i.test(stem));

  if (stemAsksEventOrWork) return 'precision_event';

  // 5. Direct Date / Month / Year / Time Period question (Mốc ngày, tháng, năm)
  const stemAsksDate =
    /(vào\s+)?(ngày|tháng|năm|thời gian|khoảng thời gian|mốc thời gian)\s*(nào|bao nhiêu)/i.test(
      stem
    ) ||
    /\s+khi nào\??$/i.test(stem) ||
    /(diễn ra|ra đời|xuất hiện|thành lập|được viết|viết|nói|đưa ra|ký kết|xuất bản|bắt đầu|xâm lược|khẳng định.*từ|mất)\s+(vào\s+)?(khi nào|năm nào|ngày nào|tháng nào|thời gian nào)/i.test(
      stem
    ) ||
    /thời kỳ nào/i.test(stem) ||
    /mốc nào\s+sau đây/i.test(stem) ||
    (dateOptionCount >= 3 && /(khi nào|năm|tháng|ngày|thời gian|thời kỳ|giai đoạn|hội nghị)/i.test(stem));

  if (stemAsksDate || (isDateLikeOption(ansText) && dateOptionCount >= 3)) {
    return 'precision_date';
  }

  // 6. Exact numeric counts, specific imagery, or specific country/place facts
  const stemAsksExactFact =
    /(gồm\s+mấy|hợp nhất\s+mấy|bao nhiêu\s+(điểm|đạo luật|tổ chức)|hình tượng nào|nước nào sau đây không thuộc|tỉnh nào|địa danh)/i.test(
      stem
    ) || /^\d+\s*(điểm|tổ chức|đạo luật)$/i.test(ansText);

  if (stemAsksExactFact) {
    return 'precision_fact';
  }

  return null;
}

const PRECISION_ORDER: PrecisionGroupKind[] = [
  'precision_date',
  'precision_congress',
  'precision_event',
  'precision_person',
  'precision_fact',
];

export function buildPrecisionUnitsForPool(
  questions: Question[],
  parentChapterNum = PRECISION_CHAPTER_ID
): Chapter[] {
  const buckets: Record<PrecisionGroupKind, Question[]> = {
    precision_date: [],
    precision_congress: [],
    precision_event: [],
    precision_person: [],
    precision_fact: [],
  };

  const orderedQuestions = [...questions].sort((a, b) => {
    const chDiff = (a.chapterId ?? 0) - (b.chapterId ?? 0);
    if (chDiff !== 0) return chDiff;
    const clusterDiff =
      (a.cluster_order ?? Number.MAX_SAFE_INTEGER) -
      (b.cluster_order ?? Number.MAX_SAFE_INTEGER);
    if (clusterDiff !== 0) return clusterDiff;
    return (
      (a.order_in_cluster ?? Number.MAX_SAFE_INTEGER) -
      (b.order_in_cluster ?? Number.MAX_SAFE_INTEGER)
    );
  });

  for (const q of orderedQuestions) {
    const kind = classifyPrecisionGroup(q);
    if (kind) {
      buckets[kind].push(q);
    }
  }

  return PRECISION_ORDER
    .filter((kind) => buckets[kind].length > 0)
    .map((kind) => {
      const meta = PRECISION_GROUP_META[kind];
      return {
        chapter: parentChapterNum,
        unitKey: `precision_all_${meta.keySuffix}`,
        unitKind: kind,
        isTopic: true,
        parentChapter: parentChapterNum,
        topicName: meta.title,
        chapter_title: meta.title,
        questions: buckets[kind],
      };
    });
}

export function buildPrecisionUnitsForChapter(chapter: Chapter): Chapter[] {
  return buildPrecisionUnitsForPool(
    sortQuestionsByClusterOrder(chapter.questions || []),
    chapter.chapter
  );
}

export function buildPrecisionCollectionChapter(sourceChapters: Chapter[]): Chapter | null {
  const allQuestions = sourceChapters.flatMap((c) => c.questions || []);
  const groups = buildPrecisionUnitsForPool(allQuestions, PRECISION_CHAPTER_ID);
  if (groups.length === 0) return null;

  const combinedQuestions = groups.flatMap((g) => g.questions);

  return {
    chapter: PRECISION_CHAPTER_ID,
    unitKey: 'ch_precision',
    unitKind: 'precision_collection',
    isTopic: false,
    chapter_title: 'Ghi nhớ chính xác',
    questions: combinedQuestions,
  };
}

export function buildChapterSubUnits(chapter: Chapter): Chapter[] {
  if (chapter.unitKind === 'precision_collection') {
    return buildPrecisionUnitsForPool(chapter.questions || [], chapter.chapter);
  }
  return buildClusterUnitsForChapter(chapter);
}

export function isPrecisionUnit(unit?: Pick<Chapter, 'unitKind'> | null): boolean {
  return Boolean(
    unit?.unitKind &&
      unit.unitKind.startsWith('precision_') &&
      unit.unitKind !== 'precision_collection'
  );
}

export const buildTopicUnitsForChapter = buildClusterUnitsForChapter;
