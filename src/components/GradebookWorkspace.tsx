import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  FileText,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  AttendanceRecord,
  Certificate,
  ClassCohort,
  Course,
  ExamSkillBreakdown,
  Grade,
  GradeAssessmentType,
  GradeCategory,
  ReportCard,
  RubricConfig,
  UnitProgress,
  UserProfile,
} from '../types/hq';
import {
  calculateStudentGradeSummary,
  generateCertificateId,
  getDefaultRubricForLevel,
  getScoreTone,
} from '../utils/assessment';
import { StatusChip } from './StatusChip';
import { PrintableReportCard } from './PrintableReportCard';
import { PrintableCertificate } from './PrintableCertificate';
import { AiFeedbackAssistant } from './AiFeedbackAssistant';

interface GradebookWorkspaceProps {
  classes: ClassCohort[];
  courses: Course[];
  students: UserProfile[];
  grades: Grade[];
  unitProgress: UnitProgress[];
  attendance: AttendanceRecord[];
  rubrics: RubricConfig[];
  reportCards: ReportCard[];
  certificates: Certificate[];
  actorName: string;
  canDeleteGrades?: boolean;
  onSaveGrade: (
    grade: Omit<Grade, 'id' | 'scorePct' | 'recordedAt' | 'updatedAt'> & { id?: string }
  ) => Promise<void>;
  onDeleteGrade?: (grade: Grade) => Promise<void>;
  onSaveReportCard: (report: Omit<ReportCard, 'id' | 'issuedAt'> & { id?: string }) => Promise<ReportCard>;
  onIssueCertificate: (cert: Omit<Certificate, 'issuedAt' | 'revoked'>) => Promise<Certificate>;
}

const ASSESSMENT_PRESETS: {
  type: GradeAssessmentType;
  category: GradeCategory;
  defaultMax: number;
  has5Skills?: boolean;
}[] = [
  { type: 'Weekly Reflection', category: 'continuous', defaultMax: 10 },
  { type: 'Weekly Assignment', category: 'continuous', defaultMax: 10 },
  { type: 'In-Class Quiz', category: 'continuous', defaultMax: 10 },
  { type: 'Writing', category: 'continuous', defaultMax: 20 },
  { type: 'Speaking', category: 'continuous', defaultMax: 20 },
  { type: 'Progress Test', category: 'progress_test', defaultMax: 100 },
  { type: 'Midterm', category: 'midterm', defaultMax: 100, has5Skills: true },
  { type: 'Final', category: 'final', defaultMax: 100, has5Skills: true },
];

function scoreCellClasses(pct: number | null): string {
  if (pct === null) {
    return 'bg-[#1B1B1F]/5 dark:bg-white/5 text-[#6E6468] dark:text-neutral-400 border-[#1B1B1F]/10 dark:border-white/10';
  }
  const tone = getScoreTone(pct);
  if (tone === 'green') {
    return 'bg-[#2E8B57]/18 text-[#14532D] dark:text-[#7BE0A8] border-[#2E8B57] font-bold';
  }
  if (tone === 'gold') {
    return 'bg-[#FFF6E0] dark:bg-[#B7791F]/15 text-[#1F1A1C] dark:text-[#E0596F] border-[#B48A00] font-bold';
  }
  return 'bg-[#C4342D]/18 text-[#9E1F19] dark:text-[#FF948E] border-[#C4342D] font-bold';
}

export const GradebookWorkspace: React.FC<GradebookWorkspaceProps> = ({
  classes,
  courses,
  students,
  grades,
  unitProgress,
  attendance,
  rubrics,
  reportCards,
  certificates,
  actorName,
  canDeleteGrades = false,
  onSaveGrade,
  onDeleteGrade,
  onSaveReportCard,
  onIssueCertificate,
}) => {
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || '');

  // Record / Edit Score modal state
  const [showAddScore, setShowAddScore] = useState(false);
  const [editingGradeId, setEditingGradeId] = useState<string | null>(null);
  const [formStudentId, setFormStudentId] = useState('');
  const [formType, setFormType] = useState<GradeAssessmentType>('Progress Test');
  const [formTitle, setFormTitle] = useState('');
  const [formScore, setFormScore] = useState(80);
  const [formMaxScore, setFormMaxScore] = useState(100);
  const [formSkills, setFormSkills] = useState<ExamSkillBreakdown>({
    listening: 16,
    reading: 16,
    grammar: 16,
    vocabulary: 16,
    speaking: 16,
  });
  const [formFeedback, setFormFeedback] = useState('');
  const [savingScore, setSavingScore] = useState(false);

  // Report Card editor modal state
  const [editingReportStudent, setEditingReportStudent] = useState<UserProfile | null>(null);
  const [rcTermLabel, setRcTermLabel] = useState('Term 4 · 2026');
  const [rcComment, setRcComment] = useState('');
  const [rcNextLevel, setRcNextLevel] = useState('');
  const [rcAchievedCanDos, setRcAchievedCanDos] = useState<string[]>([]);
  const [savingReport, setSavingReport] = useState(false);

  // Print Preview modals
  const [viewingReport, setViewingReport] = useState<ReportCard | null>(null);
  const [viewingCertificate, setViewingCertificate] = useState<Certificate | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) || classes[0] || null,
    [classes, selectedClassId]
  );

  const rubricConfig = useMemo(() => {
    if (!selectedClass) return getDefaultRubricForLevel('B2');
    return (
      rubrics.find((r) => r.levelId === selectedClass.levelId) ||
      getDefaultRubricForLevel(selectedClass.levelId)
    );
  }, [selectedClass, rubrics]);

  const classStudents = useMemo(() => {
    if (!selectedClass) return [];
    return selectedClass.studentIds.map((uid) => {
      const found = students.find((u) => u.uid === uid);
      return (
        found || {
          uid,
          email: '',
          displayName: `Student (${uid.slice(0, 6)})`,
          role: 'student' as const,
          status: 'Active' as const,
          createdAt: '',
          updatedAt: '',
        }
      );
    });
  }, [selectedClass, students]);

  const classGrades = useMemo(
    () => (selectedClass ? grades.filter((g) => g.classId === selectedClass.id) : []),
    [grades, selectedClass]
  );

  const assessmentColumns = useMemo(() => {
    const map = new Map<string, { title: string; assessmentType: GradeAssessmentType; maxScore: number }>();
    classGrades.forEach((g) => {
      const key = `${g.assessmentType}::${g.title}`;
      if (!map.has(key)) {
        map.set(key, { title: g.title, assessmentType: g.assessmentType, maxScore: g.maxScore });
      }
    });
    return Array.from(map.entries()).map(([key, meta]) => ({ key, ...meta }));
  }, [classGrades]);

  const rows = useMemo(() => {
    if (!selectedClass) return [];
    return classStudents.map((stu) => {
      const stuGrades = classGrades.filter((g) => g.studentId === stu.uid);
      const stuProgress = unitProgress.filter(
        (u) => u.studentId === stu.uid && u.levelId === selectedClass.levelId
      );
      const stuAtt = attendance.filter(
        (a) => a.studentId === stu.uid && a.classId === selectedClass.id
      );
      const summary = calculateStudentGradeSummary({
        grades: stuGrades,
        unitProgress: stuProgress,
        attendance: stuAtt,
        rubricConfig,
      });
      const existingReport = reportCards.find(
        (r) => r.studentId === stu.uid && r.classId === selectedClass.id
      );
      const existingCert = certificates.find(
        (c) => c.studentId === stu.uid && c.classId === selectedClass.id && !c.revoked
      );
      return {
        student: stu,
        grades: stuGrades,
        summary,
        reportCard: existingReport,
        certificate: existingCert,
      };
    });
  }, [selectedClass, classStudents, classGrades, unitProgress, attendance, rubricConfig, reportCards, certificates]);

  const selectedPreset = ASSESSMENT_PRESETS.find((p) => p.type === formType) || ASSESSMENT_PRESETS[5];

  const openAddScoreModal = (preselectStudentUid?: string) => {
    setEditingGradeId(null);
    setFormStudentId(preselectStudentUid || classStudents[0]?.uid || '');
    setFormType('Progress Test');
    setFormTitle('Progress Test 2 (Units 4–6)');
    setFormScore(80);
    setFormMaxScore(100);
    setFormSkills({ listening: 16, reading: 16, grammar: 16, vocabulary: 16, speaking: 16 });
    setFormFeedback('');
    setShowAddScore(true);
  };

  const openEditScoreModal = (grade: Grade) => {
    setEditingGradeId(grade.id);
    setFormStudentId(grade.studentId);
    setFormType(grade.assessmentType);
    setFormTitle(grade.title);
    setFormScore(grade.score);
    setFormMaxScore(grade.maxScore);
    setFormSkills(
      grade.skillBreakdown || {
        listening: 16,
        reading: 16,
        grammar: 16,
        vocabulary: 16,
        speaking: 16,
      }
    );
    setFormFeedback(grade.feedback || '');
    setShowAddScore(true);
  };

  const handleTypeChange = (nextType: GradeAssessmentType) => {
    setFormType(nextType);
    const preset = ASSESSMENT_PRESETS.find((p) => p.type === nextType);
    if (preset) {
      setFormMaxScore(preset.defaultMax);
      if (preset.has5Skills) {
        setFormTitle(`${selectedClass?.levelId || ''} ${nextType} Exam (5 Skills × 20)`.trim());
        setFormScore(80);
      } else {
        setFormScore(Math.round(preset.defaultMax * 0.8));
        setFormTitle(`${nextType} — ${selectedClass?.levelId || ''}`.trim());
      }
    }
  };

  const handleSaveScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClass || !formStudentId || !formTitle.trim()) return;
    const stu = classStudents.find((s) => s.uid === formStudentId);
    if (!stu) return;

    const computedScore = selectedPreset.has5Skills
      ? Number(formSkills.listening) +
        Number(formSkills.reading) +
        Number(formSkills.grammar) +
        Number(formSkills.vocabulary) +
        Number(formSkills.speaking)
      : Number(formScore);

    setSavingScore(true);
    try {
      await onSaveGrade({
        ...(editingGradeId ? { id: editingGradeId } : {}),
        studentId: stu.uid,
        studentName: stu.displayName,
        guardianUid: stu.guardianUid || '',
        classId: selectedClass.id,
        className: selectedClass.name,
        levelId: selectedClass.levelId,
        teacherIds: selectedClass.teacherIds,
        category: selectedPreset.category,
        assessmentType: formType,
        title: formTitle.trim(),
        score: computedScore,
        maxScore: selectedPreset.has5Skills ? 100 : formMaxScore,
        skillBreakdown: selectedPreset.has5Skills ? formSkills : undefined,
        feedback: formFeedback.trim(),
      });
      setStatusNotice(
        `${editingGradeId ? 'Updated' : 'Saved'} ${formTitle.trim()} (${computedScore}/${selectedPreset.has5Skills ? 100 : formMaxScore}) for ${stu.displayName}.`
      );
      setEditingGradeId(null);
      setShowAddScore(false);
    } finally {
      setSavingScore(false);
    }
  };

  const openReportEditor = (row: (typeof rows)[number]) => {
    setEditingReportStudent(row.student);
    setRcTermLabel(row.reportCard?.termLabel || `Term 4 · 2026 (${selectedClass?.levelId || ''})`);
    setRcComment(
      row.reportCard?.teacherComment ||
        `${row.student.displayName} demonstrated dedicated effort and clear growth in speaking fluency and grammar accuracy this term.`
    );
    setRcNextLevel(
      row.reportCard?.nextLevelRecommendation ||
        (row.summary.passed ? 'Ready to advance to the next CEFR level' : 'Recommended: continue consolidating current level')
    );
    setRcAchievedCanDos(
      row.reportCard?.achievedCanDos?.length
        ? row.reportCard.achievedCanDos
        : rubricConfig.canDoStatements
    );
  };

  const handleSaveReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClass || !editingReportStudent) return;
    const row = rows.find((r) => r.student.uid === editingReportStudent.uid);
    if (!row) return;

    setSavingReport(true);
    try {
      const saved = await onSaveReportCard({
        id: row.reportCard?.id,
        studentId: row.student.uid,
        studentName: row.student.displayName,
        guardianUid: row.student.guardianUid || '',
        classId: selectedClass.id,
        className: selectedClass.name,
        levelId: selectedClass.levelId,
        teacherIds: selectedClass.teacherIds,
        termLabel: rcTermLabel.trim() || 'Term Report',
        attendancePct: row.summary.attendancePct,
        continuousPct: row.summary.continuousPct ?? 0,
        progressTestsPct: row.summary.progressTestsPct ?? 0,
        midtermPct: row.summary.midtermPct ?? 0,
        finalPct: row.summary.finalPct ?? 0,
        weightedTotalPct: row.summary.weightedTotalPct,
        passed: row.summary.passed,
        speakingRubricAvg: row.summary.speakingRubricAvg,
        writingRubricAvg: row.summary.writingRubricAvg,
        achievedCanDos: rcAchievedCanDos,
        teacherComment: rcComment.trim(),
        nextLevelRecommendation: rcNextLevel.trim(),
        issuedBy: actorName,
      });
      setEditingReportStudent(null);
      setViewingReport(saved);
      setStatusNotice(`Report Card issued for ${row.student.displayName}.`);
    } finally {
      setSavingReport(false);
    }
  };

  const handleIssueCert = async (row: (typeof rows)[number]) => {
    if (!selectedClass) return;
    const course = courses.find((c) => c.id === selectedClass.courseId);
    const certId = generateCertificateId(selectedClass.levelId);
    const created = await onIssueCertificate({
      id: certId,
      studentId: row.student.uid,
      studentName: row.student.displayName,
      guardianUid: row.student.guardianUid || '',
      classId: selectedClass.id,
      className: selectedClass.name,
      courseTitle: course?.title || selectedClass.name,
      levelId: selectedClass.levelId,
      teacherIds: selectedClass.teacherIds,
      weightedTotalPct: row.summary.weightedTotalPct,
      attendancePct: row.summary.attendancePct,
      gradeLabel: row.summary.gradeLabel,
      issuedBy: actorName || 'Teacher Hein (CELTA & TESOL)',
    });
    setViewingCertificate(created);
    setStatusNotice(`Issued official Certificate ${created.id} for ${row.student.displayName}!`);
  };

  if (!selectedClass) {
    return (
      <div className="hq-card p-6 text-center text-sm text-[#6E6468]">
        No classes available yet. Create or assign a class first to open the Gradebook.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Class Selector */}
      <div className="hq-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8A1F31] dark:text-[#FF8FA3]">
              Color-Coded Gradebook &amp; Reports
            </p>
            <h3 className="text-lg sm:text-xl font-bold mt-0.5">
              {selectedClass.name} · CEFR {selectedClass.levelId}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedClass.id}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="hq-input py-2 w-56 text-xs font-bold"
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.levelId} · {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => openAddScoreModal()}
              className="hq-btn-primary text-xs"
            >
              <Plus className="w-4 h-4" />
              Record Score / Exam
            </button>
          </div>
        </div>

        {/* Weighting + Color Legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#6E6468] dark:text-neutral-400">Weighting:</span>
            <StatusChip label={`Continuous ${rubricConfig.weights.continuous}%`} tone="neutral" />
            <StatusChip label={`Progress ${rubricConfig.weights.progressTests}%`} tone="neutral" />
            <StatusChip label={`Midterm ${rubricConfig.weights.midterm}%`} tone="neutral" />
            <StatusChip label={`Final ${rubricConfig.weights.final}%`} tone="crimson" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-bold text-[#14532D] dark:text-[#7BE0A8]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#2E8B57]" /> ≥80%
            </span>
            <span className="inline-flex items-center gap-1 font-bold text-[#854D0E] dark:text-[#E0596F]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FFD23F] border border-[#EFE5E3] dark:border-[#2E272B]" /> 60–79%
            </span>
            <span className="inline-flex items-center gap-1 font-bold text-[#9E1F19] dark:text-[#FF948E]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#C4342D]" /> &lt;60%
            </span>
          </div>
        </div>
      </div>

      {statusNotice && (
        <div className="rounded-xl border border-[#2E8B57]/35 bg-[#2E8B57]/12 px-4 py-3 text-xs sm:text-sm font-bold text-[#1E633D] dark:text-[#7BE0A8] flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusNotice}
          </span>
          <button type="button" onClick={() => setStatusNotice(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Desktop Color-Coded Gradebook Table */}
      <div className="hidden md:block hq-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#1B1B1F] text-white text-left">
                <th className="px-4 py-3 font-semibold sticky left-0 bg-[#1B1B1F] z-10 min-w-[170px]">
                  Student
                </th>
                <th className="px-3 py-3 text-center font-semibold">Att %</th>
                <th className="px-3 py-3 text-center font-semibold">
                  Cont ({rubricConfig.weights.continuous}%)
                </th>
                <th className="px-3 py-3 text-center font-semibold">
                  Prog ({rubricConfig.weights.progressTests}%)
                </th>
                <th className="px-3 py-3 text-center font-semibold">
                  Mid ({rubricConfig.weights.midterm}%)
                </th>
                <th className="px-3 py-3 text-center font-semibold">
                  Final ({rubricConfig.weights.final}%)
                </th>
                <th className="px-3 py-3 text-center font-semibold bg-[#8A1F31]">Total %</th>
                <th className="px-4 py-3 text-right font-semibold">Report &amp; Certificate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1B1F]/10 dark:divide-white/10">
              {rows.map((row) => (
                <tr
                  key={row.student.uid}
                  className="hover:bg-[#FFF2EC]/50 dark:hover:bg-white/5 transition-colors"
                >
                  <td className="px-4 py-3 sticky left-0 bg-white dark:bg-[#1F1A1D] font-bold">
                    <div>{row.student.displayName}</div>
                    <div className="text-[10px] text-[#6E6468] dark:text-neutral-400">
                      {row.grades.length} recorded marks
                    </div>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-block px-2 py-1 rounded-lg border ${scoreCellClasses(
                        row.summary.attendancePct
                      )}`}
                    >
                      {row.summary.attendancePct}%
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-block px-2 py-1 rounded-lg border ${scoreCellClasses(
                        row.summary.continuousPct
                      )}`}
                    >
                      {row.summary.continuousPct !== null ? `${row.summary.continuousPct}%` : '—'}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-block px-2 py-1 rounded-lg border ${scoreCellClasses(
                        row.summary.progressTestsPct
                      )}`}
                    >
                      {row.summary.progressTestsPct !== null
                        ? `${row.summary.progressTestsPct}%`
                        : '—'}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-block px-2 py-1 rounded-lg border ${scoreCellClasses(
                        row.summary.midtermPct
                      )}`}
                    >
                      {row.summary.midtermPct !== null ? `${row.summary.midtermPct}%` : '—'}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-block px-2 py-1 rounded-lg border ${scoreCellClasses(
                        row.summary.finalPct
                      )}`}
                    >
                      {row.summary.finalPct !== null ? `${row.summary.finalPct}%` : '—'}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-block px-2.5 py-1 rounded-lg border ${scoreCellClasses(
                        row.summary.weightedTotalPct
                      )}`}
                    >
                      {row.summary.weightedTotalPct}%
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => openAddScoreModal(row.student.uid)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] hover:bg-[#FFF2EC] dark:hover:bg-white/10 font-bold"
                      >
                        + Mark
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          row.reportCard ? setViewingReport(row.reportCard) : openReportEditor(row)
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] hover:bg-[#FFF2EC] dark:hover:bg-white/10 font-bold inline-flex items-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#8A1F31]" />
                        {row.reportCard ? 'View Report' : 'Build Report'}
                      </button>
                      {row.reportCard && (
                        <button
                          type="button"
                          onClick={() => openReportEditor(row)}
                          className="px-2 py-1.5 rounded-lg text-[11px] font-bold text-[#6E6468] hover:text-[#1F1A1C] dark:text-neutral-300"
                        >
                          Edit
                        </button>
                      )}
                      {row.certificate ? (
                        <button
                          type="button"
                          onClick={() => setViewingCertificate(row.certificate!)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#2E8B57] text-white font-semibold inline-flex items-center gap-1"
                        >
                          <Award className="w-3.5 h-3.5" />
                          Certificate
                        </button>
                      ) : row.summary.certificateEligible ? (
                        <button
                          type="button"
                          onClick={() => handleIssueCert(row)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#8A1F31] text-white border border-[#EFE5E3] dark:border-[#2E272B] font-semibold inline-flex items-center gap-1"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Unlock Cert
                        </button>
                      ) : (
                        <span
                          className="px-2 py-1 rounded-lg bg-[#1B1B1F]/5 dark:bg-white/5 text-[10px] text-[#6E6468] dark:text-neutral-400"
                          title={`Requires ≥${rubricConfig.passMarkPct}% total, Final marked, and ≥${rubricConfig.minAttendancePct}% attendance`}
                        >
                          Cert Locked
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Gradebook Cards */}
      <div className="md:hidden space-y-3">
        {rows.map((row) => (
          <div key={row.student.uid} className="hq-card p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="font-bold text-base">{row.student.displayName}</h4>
                <p className="text-xs text-[#6E6468] dark:text-neutral-400">
                  Attendance {row.summary.attendancePct}% · {row.grades.length} marks
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-xl border text-sm ${scoreCellClasses(
                  row.summary.weightedTotalPct
                )}`}
              >
                {row.summary.weightedTotalPct}%
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
              <div className={`p-2 rounded-xl border ${scoreCellClasses(row.summary.continuousPct)}`}>
                <div className="text-[10px] opacity-75">Cont</div>
                <div>{row.summary.continuousPct !== null ? `${row.summary.continuousPct}%` : '—'}</div>
              </div>
              <div className={`p-2 rounded-xl border ${scoreCellClasses(row.summary.progressTestsPct)}`}>
                <div className="text-[10px] opacity-75">Prog</div>
                <div>
                  {row.summary.progressTestsPct !== null ? `${row.summary.progressTestsPct}%` : '—'}
                </div>
              </div>
              <div className={`p-2 rounded-xl border ${scoreCellClasses(row.summary.midtermPct)}`}>
                <div className="text-[10px] opacity-75">Mid</div>
                <div>{row.summary.midtermPct !== null ? `${row.summary.midtermPct}%` : '—'}</div>
              </div>
              <div className={`p-2 rounded-xl border ${scoreCellClasses(row.summary.finalPct)}`}>
                <div className="text-[10px] opacity-75">Final</div>
                <div>{row.summary.finalPct !== null ? `${row.summary.finalPct}%` : '—'}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => openAddScoreModal(row.student.uid)}
                className="hq-btn-secondary text-xs flex-1"
              >
                + Record Score
              </button>
              <button
                type="button"
                onClick={() =>
                  row.reportCard ? setViewingReport(row.reportCard) : openReportEditor(row)
                }
                className="hq-btn-secondary text-xs flex-1"
              >
                {row.reportCard ? 'A4 Report' : 'Build Report'}
              </button>
              {row.certificate ? (
                <button
                  type="button"
                  onClick={() => setViewingCertificate(row.certificate!)}
                  className="hq-btn-primary text-xs w-full"
                >
                  <Award className="w-4 h-4" />
                  View Official Certificate
                </button>
              ) : row.summary.certificateEligible ? (
                <button
                  type="button"
                  onClick={() => handleIssueCert(row)}
                  className="hq-btn-primary text-xs w-full"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Issue Unlocked Certificate
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>

      {/* Individual Recorded Scores Log (Audit-backed) */}
      {classGrades.length > 0 && (
        <div className="hq-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm">
              Recorded Assessments in {selectedClass.name} ({assessmentColumns.length} distinct items)
            </h4>
            <span className="text-[11px] text-[#6E6468] dark:text-neutral-400">
              Every grade edit is logged in Audit Log
            </span>
          </div>
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {classGrades.map((g) => (
              <div
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold">{g.studentName}</span>
                    <StatusChip label={g.assessmentType} tone="neutral" className="text-[10px] py-0 px-2" />
                    <span className="font-semibold text-[#6E6468] dark:text-neutral-300">
                      {g.title}
                    </span>
                  </div>
                  {g.skillBreakdown && (
                    <p className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">
                      5 Skills: L {g.skillBreakdown.listening}/20 · R {g.skillBreakdown.reading}/20 ·
                      G {g.skillBreakdown.grammar}/20 · V {g.skillBreakdown.vocabulary}/20 · S{' '}
                      {g.skillBreakdown.speaking}/20
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className={`px-2.5 py-1 rounded-lg border ${scoreCellClasses(g.scorePct)}`}>
                    {g.score}/{g.maxScore} ({g.scorePct}%)
                  </span>
                  <button
                    type="button"
                    onClick={() => openEditScoreModal(g)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] hover:border-[#8A1F31] text-[11px] font-medium cursor-pointer"
                    aria-label="Edit grade and feedback"
                  >
                    <Pencil className="w-3 h-3" />
                    Edit
                  </button>
                  {canDeleteGrades && onDeleteGrade && (
                    <button
                      type="button"
                      onClick={() => onDeleteGrade(g)}
                      className="w-8 h-8 rounded-lg text-[#C4342D] hover:bg-[#C4342D]/10 flex items-center justify-center"
                      aria-label="Delete grade"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Record Score / Exam Modal */}
      {showAddScore && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveScore}
            className="w-full max-w-lg bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] rounded-2xl shadow-[0_16px_44px_rgba(31,26,28,0.14)] p-5 sm:p-6 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-lg">
                {editingGradeId ? 'Edit Score & Feedback' : 'Record Score or Exam Mark'}
              </h4>
              <button
                type="button"
                onClick={() => {
                  setEditingGradeId(null);
                  setShowAddScore(false);
                }}
                className="w-9 h-9 rounded-full hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold mb-1">Student</label>
                <select
                  required
                  value={formStudentId}
                  onChange={(e) => setFormStudentId(e.target.value)}
                  className="hq-input text-xs"
                >
                  {classStudents.map((s) => (
                    <option key={s.uid} value={s.uid}>
                      {s.displayName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">Assessment Type</label>
                <select
                  value={formType}
                  onChange={(e) => handleTypeChange(e.target.value as GradeAssessmentType)}
                  className="hq-input text-xs"
                >
                  {ASSESSMENT_PRESETS.map((p) => (
                    <option key={p.type} value={p.type}>
                      {p.type} (/{p.defaultMax})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Assessment Title</label>
              <input
                type="text"
                required
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g. Progress Test 2 or B2 Final Exam"
                className="hq-input text-xs"
              />
            </div>

            {selectedPreset.has5Skills ? (
              <div className="rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-[#FFF2EC]/60 dark:bg-white/5 p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#8A1F31] dark:text-[#E0596F]">
                    5 Skills Breakdown (20 pts each = 100)
                  </span>
                  <span className="text-sm font-bold">
                    Total:{' '}
                    {Number(formSkills.listening) +
                      Number(formSkills.reading) +
                      Number(formSkills.grammar) +
                      Number(formSkills.vocabulary) +
                      Number(formSkills.speaking)}{' '}
                    / 100
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(['listening', 'reading', 'grammar', 'vocabulary', 'speaking'] as const).map(
                    (skill) => (
                      <div key={skill}>
                        <label className="block text-[10px] font-bold capitalize mb-1">
                          {skill} (/20)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={20}
                          value={formSkills[skill]}
                          onChange={(e) =>
                            setFormSkills((prev) => ({
                              ...prev,
                              [skill]: Math.max(0, Math.min(20, Number(e.target.value) || 0)),
                            }))
                          }
                          className="hq-input text-xs py-1.5"
                        />
                      </div>
                    )
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Score Earned</label>
                  <input
                    type="number"
                    min={0}
                    max={formMaxScore}
                    value={formScore}
                    onChange={(e) => setFormScore(Number(e.target.value) || 0)}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Max Score</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={formMaxScore}
                    onChange={(e) => setFormMaxScore(Number(e.target.value) || 10)}
                    className="hq-input text-xs"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-xs font-bold">Short Note / Feedback (Optional)</label>
              <AiFeedbackAssistant
                compact
                contextKey={`gb_${editingGradeId || 'new'}_${formStudentId}_${formType}`}
                studentName={
                  classStudents.find((s) => s.uid === formStudentId)?.displayName || 'Student'
                }
                levelId={selectedClass?.levelId}
                assignmentTitle={formTitle.trim() || formType}
                assessmentType={formType}
                scoreSummary={
                  selectedPreset.has5Skills
                    ? `Total ${
                        Number(formSkills.listening) +
                        Number(formSkills.reading) +
                        Number(formSkills.grammar) +
                        Number(formSkills.vocabulary) +
                        Number(formSkills.speaking)
                      }/100 (Listening ${formSkills.listening}/20, Reading ${formSkills.reading}/20, Grammar ${formSkills.grammar}/20, Vocabulary ${formSkills.vocabulary}/20, Speaking ${formSkills.speaking}/20)`
                    : `${formScore}/${formMaxScore}`
                }
                currentFeedback={formFeedback}
                onChangeFeedback={(next) => setFormFeedback(next)}
                disabled={savingScore}
              />
              <textarea
                rows={3}
                value={formFeedback}
                onChange={(e) => setFormFeedback(e.target.value)}
                placeholder="e.g. Strong reading comprehension; review verb tenses."
                className="hq-input text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddScore(false)}
                className="hq-btn-ghost text-xs"
              >
                Cancel
              </button>
              <button type="submit" disabled={savingScore} className="hq-btn-primary text-xs">
                {savingScore ? 'Saving...' : 'Save to Gradebook'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Card & CEFR Can-Do Builder Modal */}
      {editingReportStudent && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveReport}
            className="w-full max-w-xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] rounded-2xl shadow-[0_16px_44px_rgba(31,26,28,0.14)] p-5 sm:p-6 space-y-4 my-auto max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8A1F31]">
                  CEFR Can-Do &amp; Report Card Builder
                </p>
                <h4 className="font-bold text-lg">{editingReportStudent.displayName}</h4>
              </div>
              <button
                type="button"
                onClick={() => setEditingReportStudent(null)}
                className="w-9 h-9 rounded-full hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Term / Cohort Label</label>
              <input
                type="text"
                required
                value={rcTermLabel}
                onChange={(e) => setRcTermLabel(e.target.value)}
                className="hq-input text-xs"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold">
                CEFR {selectedClass.levelId} Can-Do Checklist (Tick Achieved Milestones)
              </label>
              <div className="space-y-1.5">
                {rubricConfig.canDoStatements.map((stmt, idx) => {
                  const checked = rcAchievedCanDos.includes(stmt);
                  return (
                    <label
                      key={idx}
                      className="flex items-start gap-2.5 p-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] cursor-pointer text-xs hover:bg-[#FFF2EC]/50 dark:hover:bg-white/5"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setRcAchievedCanDos((prev) => [...prev, stmt]);
                          } else {
                            setRcAchievedCanDos((prev) => prev.filter((s) => s !== stmt));
                          }
                        }}
                        className="mt-0.5 accent-[#8A1F31] w-4 h-4 shrink-0"
                      />
                      <span>{stmt}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold">Teacher Comment</label>
              {(() => {
                const activeRow = rows.find((r) => r.student.uid === editingReportStudent.uid);
                return (
                  <AiFeedbackAssistant
                    compact
                    contextKey={`rc_${selectedClass.id}_${editingReportStudent.uid}`}
                    studentName={editingReportStudent.displayName}
                    levelId={selectedClass.levelId}
                    assignmentTitle={`${rcTermLabel || 'Term'} Report Card`}
                    assessmentType="Report Card"
                    taskInstructions={
                      rcAchievedCanDos.length > 0
                        ? `Achieved CEFR Can-Do milestones: ${rcAchievedCanDos.join('; ')}`
                        : undefined
                    }
                    scoreSummary={
                      activeRow
                        ? `Attendance: ${activeRow.summary.attendancePct}%, Continuous: ${activeRow.summary.continuousPct ?? 0}%, Progress Tests: ${activeRow.summary.progressTestsPct ?? 0}%, Midterm: ${activeRow.summary.midtermPct ?? 0}%, Final: ${activeRow.summary.finalPct ?? 0}%, Overall Weighted: ${activeRow.summary.weightedTotalPct}% (${activeRow.summary.passed ? 'Passed' : 'Needs consolidation'})`
                        : undefined
                    }
                    currentFeedback={rcComment}
                    onChangeFeedback={(next) => setRcComment(next)}
                    disabled={savingReport}
                  />
                );
              })()}
              <textarea
                rows={3}
                value={rcComment}
                onChange={(e) => setRcComment(e.target.value)}
                className="hq-input text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Next Level Recommendation</label>
              <input
                type="text"
                value={rcNextLevel}
                onChange={(e) => setRcNextLevel(e.target.value)}
                className="hq-input text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingReportStudent(null)}
                className="hq-btn-ghost text-xs"
              >
                Cancel
              </button>
              <button type="submit" disabled={savingReport} className="hq-btn-primary text-xs">
                {savingReport ? 'Saving...' : 'Save & Open A4 Report Card'}
              </button>
            </div>
          </form>
        </div>
      )}

      {viewingReport && (
        <PrintableReportCard
          report={viewingReport}
          rubricConfig={rubricConfig}
          onClose={() => setViewingReport(null)}
        />
      )}

      {viewingCertificate && (
        <PrintableCertificate
          certificate={viewingCertificate}
          onClose={() => setViewingCertificate(null)}
        />
      )}
    </div>
  );
};
