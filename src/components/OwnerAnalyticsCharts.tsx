import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  ClipboardList,
  Filter,
  TrendingUp,
} from 'lucide-react';
import {
  AttendanceRecord,
  ClassCohort,
  Enrollment,
  ExpenseRecord,
  Grade,
  Invoice,
  Lead,
  PaymentProof,
  QuizAttempt,
  Submission,
  UserProfile,
} from '../types/hq';
import { buildUnifiedMarkingItems, MarkingDraftRecord } from '../utils/markingQueue';
import { formatMmk, getMyanmarTodayIso } from '../utils/myanmar';
import { countryCodeToFlag, findCountryByCode } from '../utils/worldTime';
import { StatusChip } from './StatusChip';
import { StudentsByCountryChart } from './WorldTimeComponents';

interface OwnerAnalyticsChartsProps {
  users: UserProfile[];
  classes: ClassCohort[];
  enrollments: Enrollment[];
  attendance: AttendanceRecord[];
  grades: Grade[];
  submissions: Submission[];
  quizAttempts?: QuizAttempt[];
  markingDrafts?: Record<string, MarkingDraftRecord>;
  pendingMarkingCount?: number;
  invoices: Invoice[];
  payments: PaymentProof[];
  expenses: ExpenseRecord[];
  leads: Lead[];
}

export const OwnerAnalyticsCharts: React.FC<OwnerAnalyticsChartsProps> = ({
  users,
  classes,
  enrollments,
  attendance,
  grades,
  submissions,
  quizAttempts = [],
  markingDrafts = {},
  pendingMarkingCount,
  invoices,
  payments,
  expenses,
  leads,
}) => {
  const today = getMyanmarTodayIso();
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [classFilter, setClassFilter] = useState('ALL');
  const [teacherFilter, setTeacherFilter] = useState('ALL');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [rangeMonths, setRangeMonths] = useState<number>(6);

  const teachers = useMemo(
    () => users.filter((u) => u.role === 'teacher' || u.role === 'owner'),
    [users]
  );

  const studentsAll = useMemo(
    () => users.filter((u) => u.role === 'student'),
    [users]
  );

  const availableCountries = useMemo(() => {
    const map = new Map<string, { code: string; name: string; count: number }>();
    for (const s of studentsAll) {
      const code = (s.country || 'MM').toUpperCase();
      const name = s.countryName || findCountryByCode(code)?.name || 'Myanmar';
      const cur = map.get(code) || { code, name, count: 0 };
      cur.count += 1;
      map.set(code, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [studentsAll]);

  const allowedStudentIdsByCountry = useMemo(() => {
    if (countryFilter === 'ALL') return null;
    return new Set(
      studentsAll
        .filter((s) => (s.country || 'MM').toUpperCase() === countryFilter)
        .map((s) => s.uid)
    );
  }, [studentsAll, countryFilter]);

  // Filter classes, enrollments, attendance, grades, invoices
  const filteredClasses = useMemo(
    () =>
      classes.filter((c) => {
        if (levelFilter !== 'ALL' && c.levelId !== levelFilter) return false;
        if (classFilter !== 'ALL' && c.id !== classFilter) return false;
        if (teacherFilter !== 'ALL' && !c.teacherIds.includes(teacherFilter)) return false;
        return true;
      }),
    [classes, levelFilter, classFilter, teacherFilter]
  );

  const allowedClassIds = useMemo(() => new Set(filteredClasses.map((c) => c.id)), [filteredClasses]);

  const filteredEnrollments = useMemo(
    () =>
      enrollments.filter((e) => {
        if (levelFilter !== 'ALL' && e.levelId !== levelFilter) return false;
        if (classFilter !== 'ALL' && e.classId !== classFilter) return false;
        if (teacherFilter !== 'ALL' && !e.teacherIds.includes(teacherFilter)) return false;
        if (allowedStudentIdsByCountry && !allowedStudentIdsByCountry.has(e.studentId)) return false;
        return true;
      }),
    [enrollments, levelFilter, classFilter, teacherFilter, allowedStudentIdsByCountry]
  );

  const filteredAttendance = useMemo(
    () =>
      attendance.filter(
        (a) =>
          allowedClassIds.has(a.classId) &&
          (!allowedStudentIdsByCountry || allowedStudentIdsByCountry.has(a.studentId))
      ),
    [attendance, allowedClassIds, allowedStudentIdsByCountry]
  );

  const filteredGrades = useMemo(
    () =>
      grades.filter(
        (g) =>
          allowedClassIds.has(g.classId) &&
          (!allowedStudentIdsByCountry || allowedStudentIdsByCountry.has(g.studentId))
      ),
    [grades, allowedClassIds, allowedStudentIdsByCountry]
  );

  const filteredInvoices = useMemo(
    () =>
      invoices.filter((inv) => {
        if (levelFilter !== 'ALL' && inv.levelId && inv.levelId !== levelFilter) return false;
        if (classFilter !== 'ALL' && inv.classId && inv.classId !== classFilter) return false;
        if (allowedStudentIdsByCountry && !allowedStudentIdsByCountry.has(inv.studentId)) return false;
        return true;
      }),
    [invoices, levelFilter, classFilter, allowedStudentIdsByCountry]
  );

  // 10 Section L KPIs
  const activeStudentsCount = new Set(
    filteredEnrollments.filter((e) => e.status === 'Active').map((e) => e.studentId)
  ).size;
  const activeClassesCount = filteredClasses.filter((c) => c.status === 'Active').length;
  const currentMonth = today.slice(0, 7);
  const newSignUpsThisMonth = leads.filter((l) => l.createdAt.startsWith(currentMonth)).length;
  const completedCount = filteredEnrollments.filter((e) => e.status === 'Completed').length;
  const totalEnrForRetention = Math.max(1, filteredEnrollments.length);
  const retentionPct = Math.round(
    ((filteredEnrollments.filter((e) => e.status === 'Active' || e.status === 'Completed').length) /
      totalEnrForRetention) *
      100
  );
  const revenueCollectedMmk = filteredInvoices.reduce((sum, i) => sum + (i.paidAmountMmk || 0), 0);
  const unpaidMmk = filteredInvoices
    .filter((i) => i.status !== 'Paid' && i.status !== 'Cancelled' && i.status !== 'Refunded')
    .reduce((sum, i) => sum + Math.max(0, i.totalMmk - (i.paidAmountMmk || 0)), 0);
  const totalExpensesMmk = expenses.reduce((sum, e) => sum + e.amountMmk, 0);
  const netProfitMmk = revenueCollectedMmk - totalExpensesMmk;
  const presentOrLate = filteredAttendance.filter((a) => a.status === 'Present' || a.status === 'Late').length;
  const avgAttendancePct = filteredAttendance.length
    ? Math.round((presentOrLate / filteredAttendance.length) * 100)
    : 0;
  const avgScorePct = filteredGrades.length
    ? Math.round(filteredGrades.reduce((s, g) => s + g.scorePct, 0) / filteredGrades.length)
    : 0;
  const pendingProofsCount = payments.filter((p) => p.status === 'Pending').length;
  const enrolledLeads = leads.filter((l) => l.stage === 'Enrolled').length;
  const trialConversionPct = leads.length ? Math.round((enrolledLeads / leads.length) * 100) : 0;

  // Build Month buckets for last N months
  const monthBuckets = useMemo(() => {
    const out: string[] = [];
    const [yr, mo] = currentMonth.split('-').map(Number);
    for (let i = rangeMonths - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(yr, (mo || 1) - 1 - i, 1));
      out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    }
    return out;
  }, [currentMonth, rangeMonths]);

  // Chart 1: Enrollments / month
  const enrollmentsPerMonth = monthBuckets.map((m) => ({
    label: m.slice(5),
    value: filteredEnrollments.filter((e) => (e.startDate || e.createdAt).startsWith(m)).length,
  }));

  // Chart 2: Revenue / month (MMK)
  const revenuePerMonth = monthBuckets.map((m) => ({
    label: m.slice(5),
    value: filteredInvoices
      .filter((i) => (i.paidAt || i.createdAt).startsWith(m))
      .reduce((sum, i) => sum + (i.paidAmountMmk || 0), 0),
  }));

  // Chart 3: Students / level
  const levelCodes = ['A1', 'A2', 'B1', 'B1P', 'B2', 'C1'];
  const studentsPerLevel = levelCodes.map((lvl) => ({
    label: lvl === 'B1P' ? 'B1+' : lvl,
    value: filteredEnrollments.filter((e) => e.levelId === lvl && e.status === 'Active').length,
  }));

  // Chart 4: Attendance trend (recent dates)
  const attendanceTrend = useMemo(() => {
    const dates = Array.from(new Set(filteredAttendance.map((a) => a.sessionDate))).sort().slice(-6);
    return dates.map((dt) => {
      const recs = filteredAttendance.filter((a) => a.sessionDate === dt);
      const ok = recs.filter((a) => a.status === 'Present' || a.status === 'Late').length;
      return { label: dt.slice(5), value: recs.length ? Math.round((ok / recs.length) * 100) : 0 };
    });
  }, [filteredAttendance]);

  // Chart 5: Avg score / level
  const avgScorePerLevel = levelCodes.map((lvl) => {
    const list = filteredGrades.filter((g) => g.levelId === lvl);
    const avg = list.length ? Math.round(list.reduce((s, g) => s + g.scorePct, 0) / list.length) : 0;
    return { label: lvl === 'B1P' ? 'B1+' : lvl, value: avg };
  });

  // Chart 6: Lead sources
  const leadSources = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of leads) {
      counts.set(l.source, (counts.get(l.source) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
  }, [leads]);

  // Follow-ups due today or overdue (highlighted red)
  const followUpsDue = useMemo(
    () =>
      leads
        .filter(
          (l) =>
            l.nextFollowUpDate &&
            l.nextFollowUpDate <= today &&
            l.stage !== 'Enrolled' &&
            l.stage !== 'Lost'
        )
        .sort((a, b) => (a.nextFollowUpDate || '').localeCompare(b.nextFollowUpDate || '')),
    [leads, today]
  );

  // Unified To mark items (excludes drafts and Owner/Admin/Teacher test work)
  const toMarkItems = useMemo(
    () =>
      buildUnifiedMarkingItems({
        submissions,
        quizAttempts,
        classes,
        users,
        drafts: markingDrafts,
        includeTestWork: false,
      }).filter((item) => item.displayStatus === 'to_mark'),
    [submissions, quizAttempts, classes, users, markingDrafts]
  );

  const effectiveToMarkCount =
    typeof pendingMarkingCount === 'number' ? pendingMarkingCount : toMarkItems.length;

  // Marking queue per teacher
  const markingQueuePerTeacher = useMemo(() => {
    return teachers.map((t) => ({
      teacher: t,
      count: toMarkItems.filter((item) => {
        const tIds =
          item.submission?.teacherIds ||
          item.attempt?.teacherIds ||
          classes.find((c) => c.id === item.classId)?.teacherIds ||
          [];
        return tIds.includes(t.uid);
      }).length,
    }));
  }, [toMarkItems, teachers, classes]);

  const maxOf = (arr: { value: number }[]) => Math.max(1, ...arr.map((a) => a.value));

  return (
    <div className="space-y-6">
      {/* Analytics Filter Bar */}
      <div className="hq-card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="font-heading text-sm flex items-center gap-2">
          <Filter className="w-4 h-4 text-[#8A1F31]" />
          Owner Analytics & School Intelligence
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} className="hq-input w-auto text-xs">
            <option value="ALL">All Levels</option>
            {levelCodes.map((l) => <option key={l} value={l}>{l === 'B1P' ? 'B1+' : l}</option>)}
          </select>
          <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="hq-input w-auto text-xs">
            <option value="ALL">All Classes</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={teacherFilter} onChange={(e) => setTeacherFilter(e.target.value)} className="hq-input w-auto text-xs">
            <option value="ALL">All Teachers</option>
            {teachers.map((t) => <option key={t.uid} value={t.uid}>{t.displayName}</option>)}
          </select>
          <select value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)} className="hq-input w-auto text-xs">
            <option value="ALL">All Countries</option>
            {availableCountries.map((c) => (
              <option key={c.code} value={c.code}>
                {countryCodeToFlag(c.code)} {c.name} ({c.count})
              </option>
            ))}
          </select>
          <select
            value={rangeMonths}
            onChange={(e) => setRangeMonths(Number(e.target.value))}
            className="hq-input w-auto text-xs"
          >
            <option value={3}>Last 3 Months</option>
            <option value={6}>Last 6 Months</option>
            <option value={12}>Last 12 Months</option>
          </select>
        </div>
      </div>

      {/* All 10 Section L KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {[
          { label: 'Active Students', val: String(activeStudentsCount), sub: `${activeClassesCount} active classes` },
          { label: 'New Leads (Month)', val: String(newSignUpsThisMonth), sub: `${trialConversionPct}% lead→enrolled` },
          { label: 'Retention & Completed', val: `${retentionPct}%`, sub: `${completedCount} graduated` },
          { label: 'Revenue Collected', val: formatMmk(revenueCollectedMmk), sub: `Net ${formatMmk(netProfitMmk)}`, highlight: 'success' },
          { label: 'Unpaid / Overdue', val: formatMmk(unpaidMmk), sub: `${pendingProofsCount} proofs pending`, highlight: unpaidMmk > 0 ? 'danger' : undefined },
          { label: 'Avg Attendance', val: `${avgAttendancePct}%`, sub: `${filteredAttendance.length} logs` },
          { label: 'Avg Grade Score', val: `${avgScorePct}%`, sub: `${filteredGrades.length} grades` },
          { label: 'Expenses Logged', val: formatMmk(totalExpensesMmk), sub: `${expenses.length} entries` },
          { label: 'Follow-ups Due', val: String(followUpsDue.length), sub: 'Today & overdue', highlight: followUpsDue.length > 0 ? 'danger' : undefined },
          { label: 'Marking Queue', val: String(effectiveToMarkCount), sub: 'To mark' },
        ].map((kpi) => (
          <div key={kpi.label} className="hq-card p-4">
            <div className="text-[11px] font-bold text-[#6E6468] dark:text-neutral-400">{kpi.label}</div>
            <div
              className={`text-xl font-bold mt-1 tabular-nums ${
                kpi.highlight === 'success'
                  ? 'text-[#2E8B57]'
                  : kpi.highlight === 'danger'
                  ? 'text-[#C4342D]'
                  : ''
              }`}
            >
              {kpi.val}
            </div>
            <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Follow-ups Due Today (Red Alert) + Marking Queue Per Teacher */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className={`hq-card p-5 space-y-3 ${followUpsDue.length > 0 ? 'border-[#C4342D]' : ''}`}>
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-base flex items-center gap-2 text-[#C4342D]">
              <AlertTriangle className="w-5 h-5" />
              Follow-Ups Due Today / Overdue ({followUpsDue.length})
            </h3>
            <StatusChip label={followUpsDue.length > 0 ? 'Action Needed' : 'All Clear'} tone={followUpsDue.length > 0 ? 'danger' : 'success'} />
          </div>
          {followUpsDue.length === 0 ? (
            <p className="text-xs text-[#6E6468]">Zero overdue CRM follow-ups! Great job staying on top of inquiries.</p>
          ) : (
            <div className="space-y-2">
              {followUpsDue.slice(0, 6).map((lead) => (
                <div key={lead.id} className="p-3 rounded-xl bg-[#C4342D]/10 border border-[#C4342D] flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold">{lead.fullName} · {lead.phoneTelegram}</div>
                    <div className="text-[11px] text-[#9E1F19] dark:text-[#FF948E]">
                      Due: {lead.nextFollowUpDate} {lead.nextFollowUpDate && lead.nextFollowUpDate < today ? '(OVERDUE)' : '(TODAY)'}
                    </div>
                  </div>
                  <StatusChip label={lead.stage} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="hq-card p-5 space-y-3">
          <h3 className="font-heading text-base flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-[#8A1F31]" />
            Marking Queue Per Teacher
          </h3>
          <div className="space-y-2">
            {markingQueuePerTeacher.map(({ teacher, count }) => (
              <div key={teacher.uid} className="p-3 rounded-xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">{teacher.displayName}</div>
                  <div className="text-[11px] text-[#6E6468] dark:text-neutral-400">
                    {teacher.isVolunteer ? 'Volunteer Teacher (0 Ks/hr)' : 'Lead Instructor'}
                  </div>
                </div>
                <StatusChip label={`${count} to mark`} tone={count > 0 ? 'warning' : 'success'} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 6 Brand-Styled Analytics Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {/* Chart 1: Enrollments / Month */}
        <div className="hq-card p-5 space-y-3">
          <div className="font-heading text-sm flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#8A1F31]" />
            Enrollments / Month
          </div>
          <div className="h-36 flex items-end gap-2 pt-4">
            {enrollmentsPerMonth.map((b) => {
              const h = Math.max(8, Math.round((b.value / maxOf(enrollmentsPerMonth)) * 100));
              return (
                <div key={b.label} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-[10px] font-bold tabular-nums">{b.value}</span>
                  <div className="w-full bg-[#8A1F31] rounded-t-lg border border-[#EFE5E3] dark:border-[#2E272B]" style={{ height: `${h}%` }} />
                  <span className="text-[10px] font-bold text-[#6E6468]">M{b.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Chart 2: Revenue / Month (MMK) */}
        <div className="hq-card p-5 space-y-3">
          <div className="font-heading text-sm flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#2E8B57]" />
            Revenue / Month (MMK)
          </div>
          <div className="h-36 flex items-end gap-2 pt-4">
            {revenuePerMonth.map((b) => {
              const h = Math.max(8, Math.round((b.value / maxOf(revenuePerMonth)) * 100));
              return (
                <div key={b.label} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-[9px] font-bold tabular-nums">{b.value > 0 ? `${Math.round(b.value / 1000)}k` : '0'}</span>
                  <div className="w-full bg-[#2E8B57] rounded-t-lg border border-[#EFE5E3] dark:border-[#2E272B]" style={{ height: `${h}%` }} />
                  <span className="text-[10px] font-bold text-[#6E6468]">M{b.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Chart 3: Students / Level */}
        <div className="hq-card p-5 space-y-3">
          <div className="font-heading text-sm">Active Students by CEFR Level</div>
          <div className="h-36 flex items-end gap-2 pt-4">
            {studentsPerLevel.map((b) => {
              const h = Math.max(8, Math.round((b.value / maxOf(studentsPerLevel)) * 100));
              return (
                <div key={b.label} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-[10px] font-bold tabular-nums">{b.value}</span>
                  <div className="w-full bg-[#FFD23F] rounded-t-lg border border-[#EFE5E3] dark:border-[#2E272B]" style={{ height: `${h}%` }} />
                  <span className="text-[10px] font-bold text-[#6E6468]">{b.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Chart 4: Attendance Trend (%) */}
        <div className="hq-card p-5 space-y-3">
          <div className="font-heading text-sm">Attendance Trend (%)</div>
          {attendanceTrend.length === 0 ? (
            <div className="h-36 flex items-center justify-center text-xs text-[#6E6468]">No attendance data yet</div>
          ) : (
            <div className="h-36 flex items-end gap-2 pt-4">
              {attendanceTrend.map((b) => (
                <div key={b.label} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-[10px] font-bold tabular-nums">{b.value}%</span>
                  <div className="w-full bg-[#8A1F31]/80 rounded-t-lg border border-[#EFE5E3] dark:border-[#2E272B]" style={{ height: `${Math.max(10, b.value)}%` }} />
                  <span className="text-[10px] font-bold text-[#6E6468]">{b.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Chart 5: Avg Score / Level */}
        <div className="hq-card p-5 space-y-3">
          <div className="font-heading text-sm">Average Grade Score by Level (%)</div>
          <div className="h-36 flex items-end gap-2 pt-4">
            {avgScorePerLevel.map((b) => (
              <div key={b.label} className="flex-1 flex flex-col items-center gap-1">
                <span className="text-[10px] font-bold tabular-nums">{b.value}%</span>
                <div className="w-full bg-[#1B1B1F] dark:bg-[#FFD23F] rounded-t-lg border border-[#EFE5E3] dark:border-[#2E272B]" style={{ height: `${Math.max(8, b.value)}%` }} />
                <span className="text-[10px] font-bold text-[#6E6468]">{b.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Chart 6: Lead Sources */}
        <div className="hq-card p-5 space-y-3">
          <div className="font-heading text-sm">Lead Sources Breakdown</div>
          <div className="space-y-2 pt-1">
            {leadSources.length === 0 ? (
              <div className="text-xs text-[#6E6468]">No leads yet</div>
            ) : (
              leadSources.map((src) => {
                const pct = Math.round((src.value / Math.max(1, leads.length)) * 100);
                return (
                  <div key={src.label} className="space-y-1 text-xs">
                    <div className="flex justify-between font-bold">
                      <span>{src.label}</span>
                      <span className="tabular-nums">{src.value} ({pct}%)</span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-[#1B1B1F]/10 dark:bg-white/10 overflow-hidden">
                      <div className="h-full bg-[#8A1F31] dark:bg-[#FFD23F]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
        {/* Chart 7: Students by Country (Click to Filter) */}
        <StudentsByCountryChart
          students={studentsAll}
          activeCountryCode={countryFilter}
          onSelectCountry={setCountryFilter}
        />
      </div>
    </div>
  );
};
