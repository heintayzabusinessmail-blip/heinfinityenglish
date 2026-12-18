import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Globe,
  GripVertical,
  HelpCircle,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ClassCohort,
  WebsiteCourse,
  WebsiteCourseCurrency,
  WebsiteCourseCtaTargetType,
  WebsiteCourseFormat,
  WebsiteCourseLevelLabel,
  WebsiteCourseStatus,
} from '../types/hq';
import {
  buildWebsiteCourseCtaHref,
  DEFAULT_WEBSITE_COURSES,
  formatWebsiteCourseFormatLabel,
  formatWebsiteCoursePrice,
  formatWebsiteCourseScheduleDisplay,
  WEBSITE_COURSE_CURRENCIES,
  WEBSITE_COURSE_FORMATS,
  WEBSITE_COURSE_LEVEL_LABELS,
  WEBSITE_COURSE_WEEKDAYS,
} from '../utils/websiteCourses';
import { DEFAULT_SCHOOL_TIMEZONE } from '../utils/worldTime';
import { sanitizeId } from '../utils/myanmar';

interface WebsiteCoursesWorkspaceProps {
  websiteCourses: WebsiteCourse[];
  classes: ClassCohort[];
  schoolTimeZone?: string;
  onSaveCourse: (params: {
    course: WebsiteCourse;
    alsoUpdateClassPrice?: boolean;
  }) => Promise<WebsiteCourse>;
  onDeleteCourse: (courseId: string) => Promise<void>;
  onReorderCourses: (ordered: WebsiteCourse[]) => Promise<void>;
  onResetToDefault: () => Promise<WebsiteCourse[]>;
  onToast: (msg: string) => void;
}

const PREVIEW_TIMEZONES = [
  { label: 'Myanmar (Asia/Yangon · MMT)', tz: 'Asia/Yangon' },
  { label: 'Thailand / Vietnam (Asia/Bangkok · ICT)', tz: 'Asia/Bangkok' },
  { label: 'Singapore / Malaysia (Asia/Singapore · SGT)', tz: 'Asia/Singapore' },
  { label: 'Japan / Korea (Asia/Tokyo · JST)', tz: 'Asia/Tokyo' },
];

function createEmptyWebsiteCourse(nextOrder: number, schoolTimeZone: string): WebsiteCourse {
  const nowIso = new Date().toISOString();
  return {
    id: sanitizeId(`wc_${Date.now()}`),
    title: 'New English Course',
    titleMy: '',
    description: 'Interactive small-group live speaking and grammar course.',
    descriptionMy: '',
    levelLabel: 'B1',
    format: 'Group',
    durationWeeks: 12,
    badgeText: '',
    badgeTextMy: '',
    scheduleDays: ['Mon', 'Wed'],
    startTimeMmt: '19:30',
    schoolTimeZone: schoolTimeZone || DEFAULT_SCHOOL_TIMEZONE,
    flexibleSchedule: false,
    priceAmount: 140000,
    currency: 'MMK',
    isFree: false,
    priceNote: '',
    priceNoteMy: '',
    buttonText: 'Join this course',
    buttonTextMy: 'ဤသင်တန်းတက်ရန်',
    ctaTargetType: 'enroll_form',
    ctaJoinCode: '',
    ctaExternalUrl: '',
    linkedClassId: '',
    visible: true,
    status: 'published',
    displayOrder: nextOrder,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export const WebsiteCoursesWorkspace: React.FC<WebsiteCoursesWorkspaceProps> = ({
  websiteCourses,
  classes,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  onSaveCourse,
  onDeleteCourse,
  onReorderCourses,
  onResetToDefault,
  onToast,
}) => {
  const { t, i18n } = useTranslation();
  const currentLang: 'en' | 'my' = i18n.language?.startsWith('my') ? 'my' : 'en';

  const sortedCourses = useMemo(
    () =>
      [...websiteCourses].sort(
        (a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999)
      ),
    [websiteCourses]
  );

  const [selectedId, setSelectedId] = useState<string>(() => sortedCourses[0]?.id || '');
  const [form, setForm] = useState<WebsiteCourse>(() =>
    sortedCourses[0]
      ? { ...sortedCourses[0] }
      : createEmptyWebsiteCourse(1, schoolTimeZone)
  );
  const [alsoUpdateClassPrice, setAlsoUpdateClassPrice] = useState(false);
  const [savingMode, setSavingMode] = useState<'published' | 'draft' | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [previewTz, setPreviewTz] = useState<string>(DEFAULT_SCHOOL_TIMEZONE);
  const [previewLang, setPreviewLang] = useState<'en' | 'my'>(currentLang);

  // Sync preview language when global language switch changes
  useEffect(() => {
    setPreviewLang(currentLang);
  }, [currentLang]);

  // Select first course when list loads if current selectedId is missing
  useEffect(() => {
    if (sortedCourses.length === 0) return;
    const found = sortedCourses.find((c) => c.id === selectedId);
    if (!found) {
      setSelectedId(sortedCourses[0].id);
      setForm({ ...sortedCourses[0] });
      setAlsoUpdateClassPrice(false);
    }
  }, [sortedCourses, selectedId]);

  const handleSelectCourse = (course: WebsiteCourse) => {
    setSelectedId(course.id);
    setForm({ ...course });
    setAlsoUpdateClassPrice(false);
    setConfirmDeleteId(null);
  };

  const handleAddCourse = () => {
    const nextOrder = sortedCourses.length + 1;
    const fresh = createEmptyWebsiteCourse(nextOrder, schoolTimeZone);
    setSelectedId(fresh.id);
    setForm(fresh);
    setAlsoUpdateClassPrice(false);
    setConfirmDeleteId(null);
  };

  const handleDuplicateCourse = async (course: WebsiteCourse) => {
    const nowIso = new Date().toISOString();
    const copy: WebsiteCourse = {
      ...course,
      id: sanitizeId(`${course.id}_copy_${Date.now().toString(36).slice(-4)}`),
      title: `${course.title} (Copy)`,
      titleMy: course.titleMy ? `${course.titleMy} (မိတ္တူ)` : '',
      displayOrder: sortedCourses.length + 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const saved = await onSaveCourse({ course: copy, alsoUpdateClassPrice: false });
    setSelectedId(saved.id);
    setForm({ ...saved });
    onToast(t('websiteCourses.duplicatedToast', { title: course.title }));
  };

  const handleToggleVisibleQuick = async (course: WebsiteCourse) => {
    const updated: WebsiteCourse = {
      ...course,
      visible: !course.visible,
      updatedAt: new Date().toISOString(),
    };
    const saved = await onSaveCourse({ course: updated, alsoUpdateClassPrice: false });
    if (form.id === course.id) {
      setForm({ ...saved });
    }
    onToast(
      saved.visible
        ? t('websiteCourses.shownOnWebsiteToast', { title: saved.title })
        : t('websiteCourses.hiddenFromWebsiteToast', { title: saved.title })
    );
  };

  const handleMoveOrder = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= sortedCourses.length) return;
    const next = [...sortedCourses];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    const reindexed = next.map((c, idx) => ({ ...c, displayOrder: idx + 1 }));
    await onReorderCourses(reindexed);
    if (form.id === moved.id) {
      setForm((prev) => ({ ...prev, displayOrder: targetIndex + 1 }));
    }
    onToast(t('websiteCourses.reorderedToast'));
  };

  const handleDropOnCard = async (targetCourseId: string) => {
    if (!draggedId || draggedId === targetCourseId) {
      setDraggedId(null);
      return;
    }
    const fromIdx = sortedCourses.findIndex((c) => c.id === draggedId);
    const toIdx = sortedCourses.findIndex((c) => c.id === targetCourseId);
    if (fromIdx === -1 || toIdx === -1) {
      setDraggedId(null);
      return;
    }
    const next = [...sortedCourses];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    const reindexed = next.map((c, idx) => ({ ...c, displayOrder: idx + 1 }));
    setDraggedId(null);
    await onReorderCourses(reindexed);
    if (form.id === moved.id) {
      setForm((prev) => ({ ...prev, displayOrder: toIdx + 1 }));
    }
    onToast(t('websiteCourses.reorderedToast'));
  };

  const handleSaveForm = async (targetStatus: WebsiteCourseStatus) => {
    if (!form.title.trim()) {
      onToast(t('websiteCourses.titleRequiredToast'));
      return;
    }
    setSavingMode(targetStatus);
    try {
      const nextCourse: WebsiteCourse = {
        ...form,
        status: targetStatus,
        isFree: form.isFree || form.format === 'Free community',
        priceAmount:
          form.isFree || form.format === 'Free community'
            ? 0
            : Math.max(0, Number(form.priceAmount) || 0),
        updatedAt: new Date().toISOString(),
      };
      const saved = await onSaveCourse({
        course: nextCourse,
        alsoUpdateClassPrice,
      });
      setSelectedId(saved.id);
      setForm({ ...saved });
      setAlsoUpdateClassPrice(false);
      onToast(
        targetStatus === 'published'
          ? t('websiteCourses.savedPublishedToast', { title: saved.title })
          : t('websiteCourses.savedDraftToast', { title: saved.title })
      );
    } finally {
      setSavingMode(null);
    }
  };

  const handleResetCurrentOrAll = async () => {
    const matchingDefault = DEFAULT_WEBSITE_COURSES.find((d) => d.id === form.id);
    if (matchingDefault && !confirmResetAll) {
      const saved = await onSaveCourse({
        course: {
          ...matchingDefault,
          displayOrder: form.displayOrder || matchingDefault.displayOrder,
          updatedAt: new Date().toISOString(),
        },
        alsoUpdateClassPrice: false,
      });
      setForm({ ...saved });
      onToast(t('websiteCourses.resetSingleToast', { title: saved.title }));
      return;
    }
    const resetList = await onResetToDefault();
    setConfirmResetAll(false);
    if (resetList[0]) {
      setSelectedId(resetList[0].id);
      setForm({ ...resetList[0] });
    }
    onToast(t('websiteCourses.resetAllToast'));
  };

  const handleConfirmDelete = async (courseId: string) => {
    const deletingTitle =
      sortedCourses.find((c) => c.id === courseId)?.title || courseId;
    await onDeleteCourse(courseId);
    setConfirmDeleteId(null);
    const remaining = sortedCourses.filter((c) => c.id !== courseId);
    if (remaining[0]) {
      setSelectedId(remaining[0].id);
      setForm({ ...remaining[0] });
    }
    onToast(t('websiteCourses.deletedToast', { title: deletingTitle }));
  };

  const toggleWeekday = (day: string) => {
    setForm((prev) => {
      const exists = prev.scheduleDays.includes(day);
      const nextDays = exists
        ? prev.scheduleDays.filter((d) => d !== day)
        : WEBSITE_COURSE_WEEKDAYS.filter(
            (d) => prev.scheduleDays.includes(d) || d === day
          );
      return {
        ...prev,
        scheduleDays: nextDays,
      };
    });
  };

  // Live preview computed values (matches LandingPage card 1:1)
  const previewSchedule = useMemo(
    () => formatWebsiteCourseScheduleDisplay(form, previewTz, schoolTimeZone),
    [form, previewTz, schoolTimeZone]
  );
  const previewPrice = useMemo(
    () => formatWebsiteCoursePrice(form, previewLang),
    [form, previewLang]
  );
  const previewTitle =
    previewLang === 'my' && form.titleMy?.trim()
      ? form.titleMy.trim()
      : form.title || 'Course Title';
  const previewDescription =
    previewLang === 'my' && form.descriptionMy?.trim()
      ? form.descriptionMy.trim()
      : form.description || '';
  const previewBadge =
    previewLang === 'my' && form.badgeTextMy?.trim()
      ? form.badgeTextMy.trim()
      : (form.badgeText || '').trim();
  const previewButtonText =
    previewLang === 'my' && form.buttonTextMy?.trim()
      ? form.buttonTextMy.trim()
      : (form.buttonText || '').trim() || t('landing.joinCourse');
  const previewCta = useMemo(() => buildWebsiteCourseCtaHref(form), [form]);
  const linkedClassObj = useMemo(
    () => classes.find((c) => c.id === form.linkedClassId) || null,
    [classes, form.linkedClassId]
  );

  return (
    <div className="space-y-6">
      {/* Short How-To Box required by spec */}
      <div className="rounded-2xl border border-[#8A1F31]/25 bg-[#FFF6F3] dark:bg-[#23191D] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#8A1F31] text-white flex items-center justify-center shrink-0 mt-0.5">
            <HelpCircle className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-[#8A1F31] dark:text-[#FF9EB0]">
              {t('websiteCourses.howToTitle')}
            </div>
            <p className="text-xs sm:text-sm font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
              {t('websiteCourses.howToSteps')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleAddCourse}
            className="hq-btn-primary text-xs py-2 px-3.5"
          >
            <Plus className="w-4 h-4" />
            {t('websiteCourses.addCourse')}
          </button>
          {confirmResetAll ? (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#8A1F31]/40 bg-white dark:bg-[#1F1A1D] px-2.5 py-1.5 text-xs">
              <span className="font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                {t('websiteCourses.confirmResetAllPrompt')}
              </span>
              <button
                type="button"
                onClick={handleResetCurrentOrAll}
                className="px-2 py-1 rounded-lg bg-[#8A1F31] text-white font-semibold cursor-pointer"
              >
                {t('common.confirm')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="px-2 py-1 rounded-lg text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
              >
                {t('common.cancel')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmResetAll(true)}
              className="hq-btn-secondary text-xs py-2 px-3"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('websiteCourses.resetToDefault')}
            </button>
          )}
        </div>
      </div>

      {/* Course Cards List with Drag-to-Reorder, Show/Hide Switch, Duplicate, and Delete */}
      <div className="hq-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-lg font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
              {t('websiteCourses.listHeading')} ({sortedCourses.length})
            </h2>
            <p className="text-xs text-[#6E6468] dark:text-[#A89CA0]">
              {t('websiteCourses.listSubheading')}
            </p>
          </div>
          <a
            href="/#courses"
            target="_blank"
            rel="noopener noreferrer"
            className="hq-btn-ghost text-xs"
          >
            <Globe className="w-3.5 h-3.5 text-[#8A1F31]" />
            {t('websiteCourses.openLandingCourses')}
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="divide-y divide-[#EFE5E3] dark:divide-[#2E272B] rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] overflow-hidden">
          {sortedCourses.length === 0 && (
            <div className="p-6 text-center text-sm text-[#6E6468] dark:text-[#A89CA0] bg-white dark:bg-[#1E191C]">
              {currentLang === 'my'
                ? 'လက်ရှိတွင် ဝက်ဘ်ဆိုက် ပင်မစာမျက်နှာပေါ်၌ ပြသထားသော သင်တန်းကတ်များ မရှိသေးပါ။ သင်တန်းအသစ်ထည့်လိုပါက အပေါ်ရှိ “Add course” ကို နှိပ်၍ ထည့်သွင်းနိုင်ပါသည်။'
                : 'No course cards are currently shown on the public landing page. Click “Add course” above whenever you want to publish a real class.'}
            </div>
          )}
          {sortedCourses.map((course, idx) => {
            const isSelected = course.id === form.id;
            const priceInfo = formatWebsiteCoursePrice(course, currentLang);
            const schedInfo = formatWebsiteCourseScheduleDisplay(
              course,
              schoolTimeZone,
              schoolTimeZone
            );
            const displayTitle =
              currentLang === 'my' && course.titleMy?.trim()
                ? course.titleMy
                : course.title;

            return (
              <div
                key={course.id}
                draggable
                onDragStart={() => setDraggedId(course.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOnCard(course.id)}
                className={`p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors ${
                  isSelected
                    ? 'bg-[#FFF4F0] dark:bg-[#281C20]'
                    : 'bg-white dark:bg-[#1E191C] hover:bg-[#FAF5F4] dark:hover:bg-[#231D20]'
                }`}
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div
                    className="cursor-grab active:cursor-grabbing text-[#9A8F93] hover:text-[#1F1A1C] dark:hover:text-white pt-1 sm:pt-0"
                    title={t('websiteCourses.dragToReorder')}
                  >
                    <GripVertical className="w-4 h-4" />
                  </div>

                  <span className="w-6 h-6 rounded-lg bg-[#F4ECEA] dark:bg-[#2E272B] text-xs font-mono font-bold flex items-center justify-center shrink-0">
                    {idx + 1}
                  </span>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#8A1F31]/10 text-[#8A1F31] dark:bg-[#E0596F]/20 dark:text-[#FF9EB0]">
                        {course.levelLabel}
                      </span>
                      <span className="text-xs font-medium text-[#6E6468] dark:text-[#A89CA0]">
                        {formatWebsiteCourseFormatLabel(course.format, currentLang)} ·{' '}
                        {course.durationWeeks} {t('websiteCourses.weeksUnit')}
                      </span>
                      {course.badgeText && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#FFD23F]/30 text-[#7A5200] dark:text-[#FFD23F]">
                          {currentLang === 'my' && course.badgeTextMy?.trim()
                            ? course.badgeTextMy
                            : course.badgeText}
                        </span>
                      )}
                      {course.status === 'draft' && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          {t('websiteCourses.draftBadge')}
                        </span>
                      )}
                      {!course.visible && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {t('websiteCourses.hiddenBadge')}
                        </span>
                      )}
                    </div>

                    <div className="font-heading text-sm sm:text-base font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
                      {displayTitle}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E6468] dark:text-[#A89CA0]">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#8A1F31] dark:text-[#E0596F]" />
                        {schedInfo.primaryLine}
                      </span>
                      <span className="font-mono font-semibold text-[#8A1F31] dark:text-[#E0596F]">
                        {priceInfo.priceLabel}
                        {priceInfo.noteLabel ? ` (${priceInfo.noteLabel})` : ''}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row Actions: Show/Hide Switch, Reorder Up/Down, Edit, Duplicate, Delete */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleVisibleQuick(course)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                      course.visible
                        ? 'border-emerald-600/30 bg-emerald-50/80 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-[#E6DAD6] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[#6E6468] dark:text-[#A89CA0]'
                    }`}
                    title={t('websiteCourses.toggleShowHide')}
                  >
                    {course.visible ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>{t('websiteCourses.shown')}</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{t('websiteCourses.hidden')}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveOrder(idx, -1)}
                    className="p-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] text-[#6E6468] hover:text-[#1F1A1C] disabled:opacity-35 cursor-pointer"
                    title={t('websiteCourses.moveUp')}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === sortedCourses.length - 1}
                    onClick={() => handleMoveOrder(idx, 1)}
                    className="p-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] text-[#6E6468] hover:text-[#1F1A1C] disabled:opacity-35 cursor-pointer"
                    title={t('websiteCourses.moveDown')}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectCourse(course)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      isSelected
                        ? 'bg-[#8A1F31] text-white'
                        : 'border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31]'
                    }`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    {t('common.edit')}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDuplicateCourse(course)}
                    className="px-2.5 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#5C5256] dark:text-[#C4B9BD] hover:text-[#1F1A1C] inline-flex items-center gap-1 cursor-pointer"
                    title={t('websiteCourses.duplicate')}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('websiteCourses.duplicate')}</span>
                  </button>

                  {confirmDeleteId === course.id ? (
                    <div className="inline-flex items-center gap-1 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 px-2 py-1 text-xs">
                      <button
                        type="button"
                        onClick={() => handleConfirmDelete(course.id)}
                        className="px-2 py-0.5 rounded bg-red-700 text-white font-semibold cursor-pointer"
                      >
                        {t('common.delete')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-1.5 py-0.5 text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(course.id)}
                      className="p-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      title={t('common.delete')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Split Editor Form (Left 7 cols) + Live Landing Page Card Preview (Right 5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Course Editor Form */}
        <div className="lg:col-span-7 hq-card p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE5E3] dark:border-[#2E272B] pb-4">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                {t('websiteCourses.editorKicker')}
              </span>
              <h3 className="font-heading text-xl font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
                {form.title || t('websiteCourses.newCourse')}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.visible}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, visible: e.target.checked }))
                  }
                  className="rounded border-[#D5C7C3] text-[#8A1F31] focus:ring-[#8A1F31]"
                />
                <span>{t('websiteCourses.showOnWebsite')}</span>
              </label>
            </div>
          </div>

          {/* 1. Level, Format, Weeks, Badge & Display Order */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="hq-label">{t('websiteCourses.levelLabel')}</label>
              <select
                value={form.levelLabel}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    levelLabel: e.target.value as WebsiteCourseLevelLabel,
                  }))
                }
                className="hq-input"
              >
                {WEBSITE_COURSE_LEVEL_LABELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="hq-label">{t('websiteCourses.formatLabel')}</label>
              <select
                value={form.format}
                onChange={(e) => {
                  const nextFormat = e.target.value as WebsiteCourseFormat;
                  setForm((prev) => ({
                    ...prev,
                    format: nextFormat,
                    ...(nextFormat === 'Free community'
                      ? { isFree: true, priceAmount: 0 }
                      : {}),
                  }));
                }}
                className="hq-input"
              >
                {WEBSITE_COURSE_FORMATS.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {formatWebsiteCourseFormatLabel(fmt, currentLang)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="hq-label">{t('websiteCourses.numberOfWeeks')}</label>
              <input
                type="number"
                min={1}
                max={104}
                value={form.durationWeeks}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    durationWeeks: Math.max(1, Number(e.target.value) || 1),
                  }))
                }
                className="hq-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="hq-label">{t('websiteCourses.badgeTextEn')}</label>
              <input
                type="text"
                value={form.badgeText || ''}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, badgeText: e.target.value }))
                }
                placeholder="e.g. Flagship"
                className="hq-input"
              />
            </div>
            <div>
              <label className="hq-label">{t('websiteCourses.badgeTextMy')}</label>
              <input
                type="text"
                value={form.badgeTextMy || ''}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, badgeTextMy: e.target.value }))
                }
                placeholder="ဥပမာ - အဓိကသင်တန်း"
                className="hq-input"
              />
            </div>
            <div>
              <label className="hq-label">{t('websiteCourses.displayOrder')}</label>
              <input
                type="number"
                min={1}
                max={999}
                value={form.displayOrder}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    displayOrder: Math.max(1, Number(e.target.value) || 1),
                  }))
                }
                className="hq-input"
              />
            </div>
          </div>

          {/* 2. English & Myanmar Title and Short Description */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <div className="space-y-3">
              <div>
                <label className="hq-label">{t('websiteCourses.titleEn')}</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="Empower B2 General English, 12 weeks"
                  className="hq-input"
                />
              </div>
              <div>
                <label className="hq-label">{t('websiteCourses.descriptionEn')}</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Short description shown on the course card..."
                  className="hq-input"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="hq-label">{t('websiteCourses.titleMy')}</label>
                <input
                  type="text"
                  value={form.titleMy || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, titleMy: e.target.value }))
                  }
                  placeholder={t('websiteCourses.myanmarFallbackHint')}
                  className="hq-input"
                />
              </div>
              <div>
                <label className="hq-label">{t('websiteCourses.descriptionMy')}</label>
                <textarea
                  rows={3}
                  value={form.descriptionMy || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, descriptionMy: e.target.value }))
                  }
                  placeholder={t('websiteCourses.myanmarFallbackHint')}
                  className="hq-input"
                />
              </div>
            </div>
          </div>

          {/* 3. Schedule: Days (Mon-Sun), Start Time (Asia/Yangon), Flexible Schedule */}
          <div className="space-y-4 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                {t('websiteCourses.scheduleSectionTitle')} (Asia/Yangon)
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.flexibleSchedule}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      flexibleSchedule: e.target.checked,
                    }))
                  }
                  className="rounded border-[#D5C7C3] text-[#8A1F31] focus:ring-[#8A1F31]"
                />
                <span>{t('websiteCourses.flexibleScheduleOption')}</span>
              </label>
            </div>

            {!form.flexibleSchedule ? (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-8 space-y-1.5">
                  <label className="hq-label">{t('websiteCourses.daysOfWeek')}</label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEBSITE_COURSE_WEEKDAYS.map((day) => {
                      const active = form.scheduleDays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => toggleWeekday(day)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#8A1F31] text-white border-[#8A1F31]'
                              : 'bg-white dark:bg-[#1F1A1D] text-[#5C5256] dark:text-[#C4B9BD] border-[#EFE5E3] dark:border-[#2E272B]'
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <label className="hq-label">
                    {t('websiteCourses.startTimeYangon')}
                  </label>
                  <input
                    type="time"
                    value={form.startTimeMmt}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        startTimeMmt: e.target.value || '19:30',
                      }))
                    }
                    className="hq-input font-mono"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[#FAF5F4] dark:bg-[#231D20] p-3 text-xs text-[#5C5256] dark:text-[#C4B9BD]">
                {t('websiteCourses.flexibleSchedulePreviewNote')}
              </div>
            )}
          </div>

          {/* 4. Price Amount, Currency (MMK, THB, USD, SGD, IDR), Free Option, Price Note */}
          <div className="space-y-4 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                {t('websiteCourses.pricingSectionTitle')}
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isFree}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      isFree: e.target.checked,
                      priceAmount: e.target.checked ? 0 : prev.priceAmount,
                    }))
                  }
                  className="rounded border-[#D5C7C3] text-[#8A1F31] focus:ring-[#8A1F31]"
                />
                <span>{t('websiteCourses.freeOptionLabel')}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="sm:col-span-2">
                <label className="hq-label">{t('websiteCourses.priceAmount')}</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  disabled={form.isFree}
                  value={form.isFree ? 0 : form.priceAmount}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      priceAmount: Math.max(0, Number(e.target.value) || 0),
                      isFree: false,
                    }))
                  }
                  className="hq-input font-mono"
                />
              </div>

              <div>
                <label className="hq-label">{t('websiteCourses.currency')}</label>
                <select
                  value={form.currency}
                  disabled={form.isFree}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      currency: e.target.value as WebsiteCourseCurrency,
                    }))
                  }
                  className="hq-input font-mono"
                >
                  {WEBSITE_COURSE_CURRENCIES.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="hq-label">{t('websiteCourses.priceNoteEn')}</label>
                <input
                  type="text"
                  value={form.priceNote || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, priceNote: e.target.value }))
                  }
                  placeholder="e.g. 20 hours"
                  className="hq-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="hq-label">{t('websiteCourses.priceNoteMy')}</label>
                <input
                  type="text"
                  value={form.priceNoteMy || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, priceNoteMy: e.target.value }))
                  }
                  placeholder="ဥပမာ - နာရီ ၂၀"
                  className="hq-input"
                />
              </div>
            </div>
          </div>

          {/* 5. CTA Button Text, Destination, and Optional Linked Class */}
          <div className="space-y-4 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
            <div className="text-xs font-bold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
              {t('websiteCourses.ctaAndClassSectionTitle')}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="hq-label">{t('websiteCourses.buttonTextEn')}</label>
                <input
                  type="text"
                  value={form.buttonText}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, buttonText: e.target.value }))
                  }
                  placeholder="Join this course"
                  className="hq-input"
                />
              </div>
              <div>
                <label className="hq-label">{t('websiteCourses.buttonTextMy')}</label>
                <input
                  type="text"
                  value={form.buttonTextMy || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, buttonTextMy: e.target.value }))
                  }
                  placeholder="ဤသင်တန်းတက်ရန်"
                  className="hq-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="hq-label">{t('websiteCourses.whereButtonGoes')}</label>
                <select
                  value={form.ctaTargetType}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      ctaTargetType: e.target.value as WebsiteCourseCtaTargetType,
                    }))
                  }
                  className="hq-input"
                >
                  <option value="enroll_form">
                    {t('websiteCourses.ctaTargetEnrollForm')}
                  </option>
                  <option value="join_code">
                    {t('websiteCourses.ctaTargetJoinCode')}
                  </option>
                  <option value="external_link">
                    {t('websiteCourses.ctaTargetExternalLink')}
                  </option>
                </select>
              </div>

              {form.ctaTargetType === 'join_code' && (
                <div>
                  <label className="hq-label">{t('websiteCourses.classJoinCode')}</label>
                  <input
                    type="text"
                    value={form.ctaJoinCode || ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        ctaJoinCode: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="e.g. B2-EVE-4M9P"
                    className="hq-input font-mono"
                  />
                </div>
              )}

              {form.ctaTargetType === 'external_link' && (
                <div>
                  <label className="hq-label">{t('websiteCourses.externalUrl')}</label>
                  <input
                    type="url"
                    value={form.ctaExternalUrl || ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        ctaExternalUrl: e.target.value,
                      }))
                    }
                    placeholder="https://t.me/..."
                    className="hq-input"
                  />
                </div>
              )}
            </div>

            {/* Optional Linked Class */}
            <div className="space-y-2">
              <label className="hq-label">{t('websiteCourses.linkedClassLabel')}</label>
              <select
                value={form.linkedClassId || ''}
                onChange={(e) => {
                  const nextClassId = e.target.value;
                  const chosen = classes.find((c) => c.id === nextClassId);
                  setForm((prev) => ({
                    ...prev,
                    linkedClassId: nextClassId,
                    ...(chosen && prev.ctaTargetType === 'join_code' && !prev.ctaJoinCode
                      ? { ctaJoinCode: chosen.joinCode }
                      : {}),
                  }));
                }}
                className="hq-input"
              >
                <option value="">{t('websiteCourses.noLinkedClass')}</option>
                {classes.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name} ({cls.levelId} · {cls.joinCode} ·{' '}
                    {(cls.priceMmk || 0).toLocaleString()} MMK)
                  </option>
                ))}
              </select>

              {linkedClassObj && (
                <label className="inline-flex items-center gap-2 text-xs text-[#5C5256] dark:text-[#C4B9BD] pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoUpdateClassPrice}
                    onChange={(e) => setAlsoUpdateClassPrice(e.target.checked)}
                    className="rounded border-[#D5C7C3] text-[#8A1F31] focus:ring-[#8A1F31]"
                  />
                  <span>
                    {t('websiteCourses.alsoUpdateClassPrice', {
                      className: linkedClassObj.name,
                      currentClassPrice: `${(linkedClassObj.priceMmk || 0).toLocaleString()} MMK`,
                    })}
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* 6. Action Buttons: Save, Save as draft, Reset to default */}
          <div className="pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingMode !== null}
                onClick={() => handleSaveForm('published')}
                className="hq-btn-primary text-xs sm:text-sm py-2.5 px-5"
              >
                <Save className="w-4 h-4" />
                {savingMode === 'published'
                  ? t('common.saving')
                  : t('common.save')}
              </button>

              <button
                type="button"
                disabled={savingMode !== null}
                onClick={() => handleSaveForm('draft')}
                className="hq-btn-secondary text-xs sm:text-sm py-2.5 px-4"
              >
                {savingMode === 'draft'
                  ? t('common.saving')
                  : t('websiteCourses.saveAsDraft')}
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetCurrentOrAll}
              className="hq-btn-ghost text-xs py-2 px-3"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('websiteCourses.resetToDefault')}
            </button>
          </div>
        </div>

        {/* Right: Live Landing Page Card Preview */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
          <div className="hq-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F]" />
                <span className="text-xs font-bold uppercase tracking-wider text-[#8A1F31] dark:text-[#E0596F]">
                  {t('websiteCourses.livePreviewHeading')}
                </span>
              </div>

              {/* Preview Language Switch (EN | မြန်မာ) */}
              <div className="inline-flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-0.5 bg-[#FAF5F4] dark:bg-[#1A1618] text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewLang('en')}
                  className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                    previewLang === 'en'
                      ? 'bg-[#8A1F31] text-white'
                      : 'text-[#6E6468] dark:text-[#A89CA0]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLang('my')}
                  className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                    previewLang === 'my'
                      ? 'bg-[#8A1F31] text-white'
                      : 'text-[#6E6468] dark:text-[#A89CA0]'
                  }`}
                >
                  မြန်မာ
                </button>
              </div>
            </div>

            {/* Visitor Time Zone Simulator in Preview */}
            <div>
              <label className="hq-label">
                {t('websiteCourses.previewVisitorTimeZone')}
              </label>
              <select
                value={previewTz}
                onChange={(e) => setPreviewTz(e.target.value)}
                className="hq-input text-xs"
              >
                {PREVIEW_TIMEZONES.map((item) => (
                  <option key={item.tz} value={item.tz}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Exact Landing Page Card Render */}
            <article className="hq-card p-6 flex flex-col justify-between gap-5 border-2 border-[#8A1F31]/25">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F]">
                    <span>{form.levelLabel}</span>
                    <span aria-hidden="true" className="mx-1.5 text-[#B4A7AB]">
                      ·
                    </span>
                    <span className="text-[#5C5256] dark:text-[#B9AEB2]">
                      {formatWebsiteCourseFormatLabel(form.format, previewLang)}
                    </span>
                    <span aria-hidden="true" className="mx-1.5 text-[#B4A7AB]">
                      ·
                    </span>
                    <span className="text-[#5C5256] dark:text-[#B9AEB2] tabular-nums">
                      {form.durationWeeks} {t('websiteCourses.weeksUnit')}
                    </span>
                  </div>

                  {previewBadge && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#8A1F31]/10 text-[#8A1F31] dark:bg-[#E0596F]/20 dark:text-[#FF9EB0]">
                      {previewBadge}
                    </span>
                  )}
                </div>

                <h3 className="font-heading text-lg font-semibold leading-snug text-[#1F1A1C] dark:text-[#F4EDEF]">
                  {previewTitle}
                </h3>

                <p className="text-sm text-[#5C5256] dark:text-[#B9AEB2] leading-relaxed">
                  {previewDescription}
                </p>
              </div>

              <div className="pt-4 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-3 text-xs">
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1.5 font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">
                    <Clock className="w-3.5 h-3.5 text-[#8A1F31] dark:text-[#E0596F] shrink-0" />
                    <span>{previewSchedule.primaryLine}</span>
                  </div>
                  {previewSchedule.secondaryLine && (
                    <div className="text-[11px] text-[#6E6468] dark:text-[#A89CA0] pl-5">
                      {previewSchedule.secondaryLine}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1 gap-2">
                  <div>
                    <span className="text-base font-semibold text-[#8A1F31] dark:text-[#E0596F] tabular-nums font-mono">
                      {previewPrice.priceLabel}
                    </span>
                    {previewPrice.noteLabel && (
                      <span className="ml-1.5 text-xs text-[#6E6468] dark:text-[#A89CA0]">
                        · {previewPrice.noteLabel}
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    {previewButtonText}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            </article>

            {/* Preview Destination & Visibility Summary */}
            <div className="rounded-xl bg-[#FAF5F4] dark:bg-[#231D20] p-3 text-xs space-y-1 text-[#5C5256] dark:text-[#C4B9BD]">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{t('websiteCourses.buttonTargetPreview')}:</span>
                <code className="text-[11px] font-mono text-[#8A1F31] dark:text-[#FF9EB0]">
                  {previewCta.href}
                </code>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold">{t('websiteCourses.visibilityStatus')}:</span>
                <span className="inline-flex items-center gap-1 font-semibold">
                  {form.visible && form.status === 'published' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700 dark:text-emerald-400">
                        {t('websiteCourses.liveOnLandingPage')}
                      </span>
                    </>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-400">
                      {t('websiteCourses.notShownOnLandingPage')}
                    </span>
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
