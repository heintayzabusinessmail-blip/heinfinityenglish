import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  History,
  Laptop,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  ClassLessonDoc,
  ClassSession,
  ContentLessonDoc,
  LessonBlock,
  Quiz,
  ReusableRubric,
  UserProfile,
  VersionSnapshot,
} from '../types/hq';
import {
  getLessonTeacherNotes,
  resetClassLessonToMaster,
  saveClassLesson,
  saveContentLesson,
  saveLessonTeacherNotes,
} from '../services/firestoreService';
import {
  cleanUnitTitle,
  computeClassLessonDiff,
  createBlankLessonBlock,
  parseCanonicalLessonCode,
} from '../utils/contentStudio';
import { sanitizeId } from '../utils/myanmar';
import { isAutomaticFirestorePaused } from '../utils/firestoreQuotaGuard';
import { LessonBlockEditor, LessonBlockStudentView } from './LessonBlockEditor';

interface ClassLessonPrepareModalProps {
  open?: boolean;
  cohort: ClassCohort;
  session?: ClassSession;
  sessionNumber?: number;
  lessonCode?: string;
  lessonTitle?: string;
  masterLesson?: ContentLessonDoc | null;
  existingClassLesson?: ClassLessonDoc | null;
  classLesson?: ClassLessonDoc | null;
  classStudents: UserProfile[];
  quizzes: Quiz[];
  rubrics: ReusableRubric[];
  versionHistory?: VersionSnapshot[];
  initialTab?: 'edit' | 'preview';
  initialPreviewAsStudent?: boolean;
  actor: { uid: string; email: string; role: string; displayName?: string; trustedTeacher?: boolean };
  onClose: () => void;
  onSaved?: (savedClassLesson: ClassLessonDoc | null) => void;
  onToast?: (msg: string) => void;
}

export const ClassLessonPrepareModal: React.FC<ClassLessonPrepareModalProps> = ({
  cohort,
  session,
  sessionNumber,
  lessonCode: lessonCodeProp,
  lessonTitle,
  masterLesson,
  existingClassLesson: existingClassLessonProp,
  classLesson,
  classStudents,
  quizzes,
  rubrics,
  versionHistory = [],
  initialTab: initialTabProp = 'edit',
  initialPreviewAsStudent,
  actor,
  onClose,
  onSaved,
  onToast,
}) => {
  const existingClassLesson = existingClassLessonProp ?? classLesson ?? null;
  const lessonCode =
    lessonCodeProp ||
    session?.lessonCode ||
    existingClassLesson?.lessonCode ||
    masterLesson?.lessonCode ||
    '';
  const initialTab = initialPreviewAsStudent ? 'preview' : initialTabProp;
  const parsedCode = useMemo(() => parseCanonicalLessonCode(lessonCode), [lessonCode]);
  const classLessonId = useMemo(
    () => sanitizeId(existingClassLesson?.id || `cl_${cohort.id}_${lessonCode}`),
    [existingClassLesson?.id, cohort.id, lessonCode]
  );

  const defaultCustomised = useMemo(() => {
    if (existingClassLesson) return Boolean(existingClassLesson.isCustomised);
    if (cohort.classLessonMode === 'customised_per_class' || cohort.classLessonMode === 'teacher_prepared_only') {
      return true;
    }
    return false;
  }, [existingClassLesson, cohort.classLessonMode]);

  const buildInitialDraft = (): ContentLessonDoc => {
    const cleanExistingBlocks = (existingClassLesson?.blocks || []).filter(
      (b) => b.type !== 'teacher_note'
    );
    const cleanMasterBlocks = (masterLesson?.blocks || []).filter(
      (b) => b.type !== 'teacher_note' && !/_b_(?:goals|quiz)$/i.test(b.id || '')
    );
    const baseBlocks: LessonBlock[] =
      existingClassLesson && cleanExistingBlocks.length > 0
        ? cleanExistingBlocks
        : cleanMasterBlocks.length > 0
        ? cleanMasterBlocks
        : [createBlankLessonBlock('slides', 1)];

    return {
      id: classLessonId,
      nodeType: 'lesson',
      lessonCode: lessonCode || masterLesson?.lessonCode || 'LESSON',
      levelId:
        parsedCode?.levelId ||
        existingClassLesson?.levelId ||
        masterLesson?.levelId ||
        cohort.levelId ||
        'B1',
      courseId:
        parsedCode?.courseId ||
        masterLesson?.courseId ||
        cohort.courseId ||
        `course_${(cohort.levelId || 'b1').toLowerCase()}`,
      unitNumber:
        parsedCode?.unitNumber ||
        existingClassLesson?.unitNumber ||
        masterLesson?.unitNumber ||
        1,
      title:
        existingClassLesson?.title ||
        masterLesson?.title ||
        lessonTitle ||
        session?.topic ||
        lessonCode,
      summary:
        existingClassLesson?.summary ||
        masterLesson?.summary ||
        cleanUnitTitle(parsedCode?.unitNumber || 1, masterLesson?.summary || ''),
      skill: existingClassLesson?.skill || masterLesson?.skill || 'Mixed',
      order: masterLesson?.order || sessionNumber || session?.sessionNumber || 1,
      status: 'published',
      blocks: JSON.parse(JSON.stringify(baseBlocks)).filter(
        (b: LessonBlock) => b.type !== 'teacher_note'
      ),
      visibilityScope: 'chosen_classes',
      assignedClassIds: [cohort.id],
      assignedStudentIds: [],
      points: masterLesson?.points || 20,
      attemptsAllowed: masterLesson?.attemptsAllowed || 0,
      completionRequirement: 'view',
      completionMinPct: 0,
      tags: masterLesson?.tags || [],
      authorUid: actor.uid,
      authorName: actor.displayName || (actor.role === 'owner' ? 'Teacher Hein' : actor.email),
      teacherIds: Array.from(
        new Set([...(cohort.teacherIds || []), actor.uid].filter((v): v is string => Boolean(v)))
      ),
      createdAt: existingClassLesson?.createdAt || new Date().toISOString(),
      updatedAt: existingClassLesson?.updatedAt || new Date().toISOString(),
    };
  };

  const [activeTab, setActiveTab] = useState<'edit' | 'preview'>(initialTab);
  const [isCustomised, setIsCustomised] = useState<boolean>(defaultCustomised);
  const [draftLesson, setDraftLesson] = useState<ContentLessonDoc>(buildInitialDraft);
  const [undoStack, setUndoStack] = useState<ContentLessonDoc[]>([]);
  const [teacherNotes, setTeacherNotes] = useState<string>('');
  const [dirty, setDirty] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showDiffModal, setShowDiffModal] = useState<boolean>(false);
  const [showVersionDrawer, setShowVersionDrawer] = useState<boolean>(false);

  // Student preview controls (B6: choose student + time slider Before class / During class / After class)
  const [previewStudentUid, setPreviewStudentUid] = useState<string>(
    classStudents[0]?.uid || cohort.studentIds?.[0] || ''
  );
  const [previewStage, setPreviewStage] = useState<'before_class' | 'during_class' | 'after_class'>(
    'during_class'
  );
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'phone'>('desktop');

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const draftRef = useRef(draftLesson);
  draftRef.current = draftLesson;
  const notesRef = useRef(teacherNotes);
  notesRef.current = teacherNotes;
  const isCustomisedRef = useRef(isCustomised);
  isCustomisedRef.current = isCustomised;

  // Load staff-only teacher notes from /lessonTeacherNotes
  useEffect(() => {
    let cancelled = false;
    const loadNotes = async () => {
      const classNoteId = `tn_class_${cohort.id}_${lessonCode}`;
      const classNote = await getLessonTeacherNotes(classNoteId);
      if (!cancelled && classNote?.notesText) {
        setTeacherNotes(classNote.notesText);
        return;
      }
      if (masterLesson?.id) {
        const masterNote = await getLessonTeacherNotes(`tn_master_${masterLesson.id}`);
        if (!cancelled && masterNote?.notesText) {
          setTeacherNotes(masterNote.notesText);
        }
      }
    };
    void loadNotes();
    return () => {
      cancelled = true;
    };
  }, [cohort.id, lessonCode, masterLesson?.id]);

  const autoSaveFailuresRef = useRef(0);
  const nextAutoSaveAllowedAtRef = useRef(0);

  const handleDraftChange = (updated: ContentLessonDoc) => {
    setUndoStack((prev) => [...prev.slice(-15), draftLesson]);
    // If the user edits while in "Using master" mode, automatically switch to "Customised for this class"
    if (!isCustomised) {
      setIsCustomised(true);
    }
    autoSaveFailuresRef.current = 0;
    nextAutoSaveAllowedAtRef.current = 0;
    setDraftLesson(updated);
    setDirty(true);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    autoSaveFailuresRef.current = 0;
    nextAutoSaveAllowedAtRef.current = 0;
    setDraftLesson(prev);
    setDirty(true);
  };

  const performSave = async (isAutoSave = false, notifyStudents = !isAutoSave) => {
    if (saving) return;
    if (isAutoSave) {
      if (isAutomaticFirestorePaused()) return;
      if (autoSaveFailuresRef.current >= 3) return;
      if (Date.now() < nextAutoSaveAllowedAtRef.current) return;
    } else {
      autoSaveFailuresRef.current = 0;
      nextAutoSaveAllowedAtRef.current = 0;
    }
    setSaving(true);
    try {
      const curDraft = draftRef.current;
      const curNotes = notesRef.current;
      const curCustomised = isCustomisedRef.current;

      const saved = await saveClassLesson({
        classLesson: {
          id: classLessonId,
          classId: cohort.id,
          className: cohort.name,
          masterLessonId: masterLesson?.id || lessonCode,
          lessonCode,
          levelId: curDraft.levelId,
          unitNumber: curDraft.unitNumber,
          sessionId: session?.id,
          sessionNumber: sessionNumber || session?.sessionNumber,
          title: curDraft.title,
          summary: curDraft.summary,
          skill: curDraft.skill,
          isCustomised: curCustomised,
          lastSyncedMasterAt: masterLesson?.updatedAt || new Date().toISOString(),
          blocks: curDraft.blocks,
          teacherIds: curDraft.teacherIds || [actor.uid],
          studentIds: cohort.studentIds || [],
          updatedByUid: actor.uid,
          updatedByName: actor.displayName || (actor.role === 'owner' ? 'Teacher Hein' : actor.email),
        },
        cohort,
        teacherNotesText: curNotes,
        recordVersion: !isAutoSave,
        notifyStudents,
        actor,
      });

      autoSaveFailuresRef.current = 0;
      nextAutoSaveAllowedAtRef.current = 0;
      setDirty(false);
      const nextMsg = isAutoSave
        ? `Autosaved at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : 'Saved & synced live to Student Portal!';
      setStatusMessage(nextMsg);
      if (!isAutoSave) onToast?.(nextMsg);
      onSaved?.(saved);
    } catch (err) {
      if (isAutoSave) {
        autoSaveFailuresRef.current += 1;
        // Exponential backoff: 45s -> 90s -> 180s, stop after 3 failed autosaves until user edits/clicks Save
        const waitMs = 45_000 * Math.pow(2, autoSaveFailuresRef.current - 1);
        nextAutoSaveAllowedAtRef.current = Date.now() + waitMs;
      }
      setStatusMessage(err instanceof Error ? err.message : 'Failed to save class lesson');
    } finally {
      setSaving(false);
    }
  };

  // B3: Autosave at most every 45 seconds when dirty (paused on safety brake; max 3 retries on error)
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (dirtyRef.current && !isAutomaticFirestorePaused() && autoSaveFailuresRef.current < 3) {
        void performSave(true, false);
      }
    }, 45_000);
    return () => window.clearInterval(interval);
  }, []);

  const canEditMaster = actor.role === 'owner' || Boolean(actor.trustedTeacher);

  const handleSaveBackToMaster = async () => {
    if (!canEditMaster) return;
    setSaving(true);
    try {
      const masterId = sanitizeId(masterLesson?.id || lessonCode);
      await saveContentLesson(
        {
          ...(masterLesson || draftLesson),
          id: masterId,
          lessonCode,
          levelId: draftLesson.levelId,
          unitNumber: draftLesson.unitNumber,
          title: draftLesson.title,
          summary: draftLesson.summary,
          skill: draftLesson.skill,
          blocks: draftLesson.blocks,
          status: 'published',
        },
        actor,
        true
      );
      await saveLessonTeacherNotes({
        id: `tn_master_${masterId}`,
        lessonId: masterId,
        lessonCode,
        notes: teacherNotes,
        teacherIds: draftLesson.teacherIds || [actor.uid],
        actor,
      });
      setStatusMessage('Updated Master Lesson in Content Studio!');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not update master lesson');
    } finally {
      setSaving(false);
    }
  };

  const diffPreview = useMemo(() => {
    if (!masterLesson) return null;
    return computeClassLessonDiff(masterLesson.blocks || [], draftLesson.blocks || []);
  }, [masterLesson, draftLesson.blocks]);

  const handlePullFromMaster = async () => {
    if (!masterLesson) return;
    const clonedBlocks = JSON.parse(JSON.stringify(masterLesson.blocks || [])).filter(
      (b: LessonBlock) => b.type !== 'teacher_note'
    );
    const updated: ContentLessonDoc = {
      ...draftLesson,
      title: masterLesson.title,
      summary: masterLesson.summary,
      blocks: clonedBlocks,
    };
    setUndoStack((prev) => [...prev.slice(-15), draftLesson]);
    setDraftLesson(updated);
    setShowDiffModal(false);
    setDirty(true);
    setStatusMessage('Pulled latest blocks from Master Lesson. Click Save to publish to class.');
  };

  const handleResetToMaster = async () => {
    setSaving(true);
    try {
      await resetClassLessonToMaster({ classLessonId, actor });
      setIsCustomised(false);
      if (masterLesson) {
        setDraftLesson({
          ...draftLesson,
          title: masterLesson.title,
          summary: masterLesson.summary,
          blocks: JSON.parse(JSON.stringify(masterLesson.blocks || [])).filter(
            (b: LessonBlock) => b.type !== 'teacher_note'
          ),
        });
      }
      setDirty(false);
      setStatusMessage('Reset to live Master Lesson (auto-sync enabled).');
      onSaved?.(null);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to reset to master');
    } finally {
      setSaving(false);
    }
  };

  const lessonSnapshots = useMemo(
    () =>
      versionHistory
        .filter((v) => v.entityId === classLessonId || v.entityId === masterLesson?.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [versionHistory, classLessonId, masterLesson?.id]
  );

  const selectedPreviewStudent = useMemo(
    () => classStudents.find((s) => s.uid === previewStudentUid) || classStudents[0],
    [classStudents, previewStudentUid]
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] rounded-3xl shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-5 py-4 bg-white dark:bg-[#1F1A1D] border-b border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md bg-[#8A1F31] text-white text-xs font-bold tracking-wide">
                {lessonCode}
              </span>
              {session && (
                <span className="text-xs font-semibold text-[#6E6468] dark:text-[#A99EA2]">
                  Session #{sessionNumber || session.sessionNumber || 1} · {session.date} ({session.startTimeMmt})
                </span>
              )}
              <span className="text-xs font-medium text-[#6E6468]">· {cohort.name}</span>

              {/* B1: Status Badge: "Using master" vs "Customised for this class" */}
              {isCustomised ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#FFF2EC] text-[#8A1F31] border border-[#8A1F31]/30 text-xs font-semibold">
                  <Sparkles className="w-3 h-3" /> Customised for this class
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#EEF7F1] text-[#1E633D] border border-[#2E8B57]/30 text-xs font-semibold">
                  <CheckCircle2 className="w-3 h-3" /> Using master (Live auto-sync)
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
              {draftLesson.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch between Editor and Preview as Student */}
            <div className="inline-flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] p-1">
              <button
                type="button"
                onClick={() => setActiveTab('edit')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'edit'
                    ? 'bg-[#8A1F31] text-white'
                    : 'text-[#6E6468] hover:text-[#1F1A1C]'
                }`}
              >
                Prepare Lesson
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'preview'
                    ? 'bg-[#8A1F31] text-white'
                    : 'text-[#6E6468] hover:text-[#1F1A1C]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" /> Preview as student
              </button>
            </div>

            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="hq-btn-secondary text-xs py-1.5 px-2.5 disabled:opacity-40 cursor-pointer"
              title="Undo last change"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Undo
            </button>

            <button
              type="button"
              onClick={() => setShowVersionDrawer((v) => !v)}
              className="hq-btn-secondary text-xs py-1.5 px-2.5 cursor-pointer"
              title="Version history"
            >
              <History className="w-3.5 h-3.5" /> History ({lessonSnapshots.length})
            </button>

            <button
              type="button"
              onClick={() => void performSave(false, true)}
              disabled={saving}
              className="hq-btn-primary text-xs py-1.5 px-3.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving…' : 'Save & Publish Live'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-[#6E6468] hover:bg-[#FAF5F4] cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Action Bar: Customise / Update from master / Reset to master */}
        <div className="px-5 py-2.5 bg-[#FFF2EC]/70 dark:bg-[#1E171A] border-b border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {!isCustomised ? (
              <button
                type="button"
                onClick={() => {
                  setIsCustomised(true);
                  setDirty(true);
                  setStatusMessage(
                    'Created class-only copy. Edits here now change ONLY this class.'
                  );
                }}
                className="px-3 py-1.5 rounded-xl bg-[#8A1F31] text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#701827]"
              >
                <Copy className="w-3.5 h-3.5" /> Customise for this class
              </button>
            ) : (
              <>
                {masterLesson && (
                  <button
                    type="button"
                    onClick={() => setShowDiffModal(true)}
                    className="px-3 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#8A1F31]" /> Update from master
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleResetToMaster()}
                  className="px-3 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] font-medium text-[#C4342D] hover:bg-[#FCEBEA] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset to master
                </button>
              </>
            )}

            {canEditMaster && (
              <button
                type="button"
                onClick={() => void handleSaveBackToMaster()}
                disabled={saving}
                className="px-3 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] font-medium text-[#6E6468] hover:text-[#1F1A1C] inline-flex items-center gap-1.5 cursor-pointer"
                title="Save these blocks as the default Master Lesson for all classes of this level"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#8A1F31]" /> Save to Master ({lessonCode})
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {statusMessage && (
              <span className="text-xs font-medium text-[#2E8B57] flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> {statusMessage}
              </span>
            )}
            <span className="text-[11px] text-[#6E6468]">Autosaves every 10s</span>
          </div>
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'edit' ? (
            <>
              {/* Lesson Title & Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white dark:bg-[#1F1A1D] p-4 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-[#6E6468] mb-1">
                    Lesson Title
                  </label>
                  <input
                    type="text"
                    value={draftLesson.title}
                    onChange={(e) => handleDraftChange({ ...draftLesson, title: e.target.value })}
                    className="hq-input text-sm font-semibold"
                    placeholder="e.g. Talk about how you communicate"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#6E6468] mb-1">
                    Main Skill Focus
                  </label>
                  <select
                    value={draftLesson.skill}
                    onChange={(e) =>
                      handleDraftChange({
                        ...draftLesson,
                        skill: e.target.value as ContentLessonDoc['skill'],
                      })
                    }
                    className="hq-input text-xs"
                  >
                    <option value="Mixed">Mixed Skills</option>
                    <option value="Speaking">Speaking</option>
                    <option value="Listening">Listening</option>
                    <option value="Reading">Reading</option>
                    <option value="Writing">Writing</option>
                    <option value="Grammar">Grammar</option>
                    <option value="Vocabulary">Vocabulary</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-[#6E6468] mb-1">
                    Student Summary / Unit Subtitle
                  </label>
                  <input
                    type="text"
                    value={draftLesson.summary}
                    onChange={(e) => handleDraftChange({ ...draftLesson, summary: e.target.value })}
                    className="hq-input text-xs"
                    placeholder="e.g. Unit 1 · Communicating — Can-do goals, slides, audio, and practice set"
                  />
                </div>
              </div>

              {/* Staff-Only Teacher Notes (B2 & B8: stored in separate /lessonTeacherNotes document, never sent to students) */}
              <div className="rounded-2xl border border-[#EED9A7] dark:border-[#4F4024] bg-[#FFFDF5] dark:bg-[#241E18] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#8F5B14] dark:text-[#FFD23F] flex items-center gap-1.5">
                    <Lock className="w-4 h-4" />
                    <span>
                      TEACHER NOTES (Teachers &amp; Owner only — stored in separate staff-only document, never shown to students)
                    </span>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={teacherNotes}
                  onChange={(e) => {
                    setTeacherNotes(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="Write private teaching notes, timing reminders, CCQs, board plan, or specific notes for this class…"
                  className="hq-input text-xs bg-white dark:bg-[#1A1612]"
                />
              </div>

              {/* Drag-and-Drop Block Editor */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    Lesson Blocks ({draftLesson.blocks.length}) — Drag to reorder · Set visibility (Before / During / After class / Always / Hidden) · Assign per student
                  </h3>
                </div>
                <LessonBlockEditor
                  lesson={draftLesson}
                  quizzes={quizzes}
                  rubrics={rubrics}
                  classId={cohort.id}
                  classStudents={classStudents}
                  session={session}
                  lessonStatus={draftLesson.status}
                  onPublishLesson={() => handleDraftChange({ ...draftLesson, status: 'published' })}
                  onChange={handleDraftChange}
                />
              </div>
            </>
          ) : (
            /* B6: Preview as Student with Student Selector & Time Slider */
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#8A1F31]" />
                    <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      Previewing as student:
                    </span>
                    <select
                      value={previewStudentUid}
                      onChange={(e) => setPreviewStudentUid(e.target.value)}
                      className="hq-input text-xs py-1.5 max-w-[220px]"
                    >
                      {classStudents.length === 0 ? (
                        <option value="">Any student in {cohort.name}</option>
                      ) : (
                        classStudents.map((s) => (
                          <option key={s.uid} value={s.uid}>
                            {s.displayName || s.email} ({s.timeZone || 'Asia/Yangon'})
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {/* Time Slider / Toggle: Before class / During class / After class */}
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#8A1F31]" />
                    <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                      Session time stage:
                    </span>
                    <div className="inline-flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#151214] p-0.5">
                      {(
                        [
                          { id: 'before_class', label: '1. Before class' },
                          { id: 'during_class', label: '2. During class' },
                          { id: 'after_class', label: '3. After class' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setPreviewStage(st.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            previewStage === st.id
                              ? 'bg-[#8A1F31] text-white'
                              : 'text-[#6E6468] hover:text-[#1F1A1C]'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="inline-flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] p-0.5 bg-[#FCF8F7] dark:bg-[#151214]">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                      previewDevice === 'desktop' ? 'bg-white shadow-2xs text-[#1F1A1C]' : 'text-[#6E6468]'
                    }`}
                  >
                    <Laptop className="w-3.5 h-3.5" /> Desktop
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('phone')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                      previewDevice === 'phone' ? 'bg-white shadow-2xs text-[#1F1A1C]' : 'text-[#6E6468]'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" /> Mobile
                  </button>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B]">
                <LessonBlockStudentView
                  lesson={draftLesson}
                  quizzes={quizzes}
                  studentName={selectedPreviewStudent?.displayName || 'Student'}
                  studentUid={selectedPreviewStudent?.uid || previewStudentUid}
                  studentTimeZone={selectedPreviewStudent?.timeZone || 'Asia/Yangon'}
                  session={session}
                  sessionStage={previewStage}
                  sessionStartTimeUtc={typeof session?.startAtUtc === 'string' ? session.startAtUtc : undefined}
                  sessionDateIso={session?.date}
                  sessionStartTimeMmt={session?.startTimeMmt}
                  classNameLabel={cohort.name}
                  deviceFrame={previewDevice}
                  isPreview={true}
                />
              </div>
            </div>
          )}
        </div>

        {/* Version History Drawer */}
        {showVersionDrawer && (
          <div className="border-t border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-4 max-h-56 overflow-y-auto space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#1F1A1C] dark:text-[#F4EDEF]">
                Saved Versions ({lessonSnapshots.length}) — Click Restore to revert to any earlier version
              </span>
              <button
                type="button"
                onClick={() => setShowVersionDrawer(false)}
                className="text-xs text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
              >
                Close
              </button>
            </div>
            {lessonSnapshots.length === 0 ? (
              <p className="text-xs text-[#6E6468]">No version snapshots recorded for this lesson yet.</p>
            ) : (
              <div className="space-y-1.5">
                {lessonSnapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B] text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                        {new Date(snap.createdAt).toLocaleString()}
                      </span>
                      <span className="text-[#6E6468] ml-2">
                        by {snap.changedByEmail} ({snap.reason || 'Save'})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const parsed = JSON.parse(snap.snapshotJson) as Partial<ContentLessonDoc>;
                          if (Array.isArray(parsed.blocks)) {
                            handleDraftChange({
                              ...draftLesson,
                              title: parsed.title || draftLesson.title,
                              summary: parsed.summary || draftLesson.summary,
                              blocks: parsed.blocks,
                            });
                            setShowVersionDrawer(false);
                            setStatusMessage(`Restored snapshot from ${new Date(snap.createdAt).toLocaleTimeString()}`);
                          }
                        } catch {
                          // ignore malformed JSON
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#8A1F31] text-white font-semibold cursor-pointer"
                    >
                      Restore version
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Diff Preview Modal ("Update from master") */}
        {showDiffModal && masterLesson && diffPreview && (
          <div className="fixed inset-0 z-60 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-[#8A1F31]" />
                  Update from Master Lesson ({lessonCode})
                </h3>
                <button
                  type="button"
                  onClick={() => setShowDiffModal(false)}
                  className="text-xs text-[#6E6468] cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-xs text-[#6E6468] dark:text-[#A99EA2]">
                Preview of differences between the current Master Lesson and this class’s customised copy:
              </p>
              <div className="space-y-2 text-xs max-h-60 overflow-y-auto p-3 rounded-xl bg-[#FCF8F7] dark:bg-[#151214] border border-[#EFE5E3] dark:border-[#2E272B]">
                <div className="text-[#1E633D] font-semibold">
                  + New blocks in Master ({diffPreview.added.length}):{' '}
                  {diffPreview.added.map((b) => b.title || b.type).join(', ') || 'None'}
                </div>
                <div className="text-[#8F5B14] font-semibold">
                  ~ Modified blocks ({diffPreview.updated.length}):{' '}
                  {diffPreview.updated.map((u) => u.master.title || u.master.type).join(', ') || 'None'}
                </div>
                <div className="text-[#8A1F31] font-semibold">
                  • Class-only custom blocks ({diffPreview.keptClassOnly.length}):{' '}
                  {diffPreview.keptClassOnly.map((b) => b.title || b.type).join(', ') || 'None'}
                </div>
                {diffPreview.added.length === 0 &&
                  diffPreview.updated.length === 0 &&
                  diffPreview.keptClassOnly.length === 0 && (
                    <div className="text-[#6E6468] flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4" /> This class copy already matches the Master Lesson blocks.
                    </div>
                  )}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDiffModal(false)}
                  className="hq-btn-secondary text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handlePullFromMaster()}
                  className="hq-btn-primary text-xs cursor-pointer"
                >
                  Pull changes from Master
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
