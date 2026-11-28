import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  CheckCircle2,
  Clock,
  Flag,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  ClassCohort,
  ClassSession,
  MyanmarHoliday,
  RescheduleRequest,
  TrialSlot,
  UserProfile,
} from '../types/hq';
import {
  createRescheduleRequest,
  deleteTrialSlot,
  generateRecurringSessionsSkippingHolidays,
  reviewRescheduleRequest,
  saveTrialSlot,
} from '../services/firestoreService';
import { getMyanmarTodayIso } from '../utils/myanmar';
import {
  computeSessionUtcRange,
  DEFAULT_SCHOOL_TIMEZONE,
  formatSessionLocalTime,
  getCityLabelForTimeZone,
  getSchoolTimeZoneLabel,
  getTimeZoneOffsetSummary,
  normalizeTimeZone,
} from '../utils/worldTime';
import { StatusChip } from './StatusChip';
import { AddToCalendarButtons, SessionLocalTimeDisplay } from './WorldTimeComponents';

interface CalendarWorkspaceProps {
  mode: 'owner' | 'teacher' | 'student' | 'guardian';
  currentUser: UserProfile;
  classes: ClassCohort[];
  sessions: ClassSession[];
  trialSlots: TrialSlot[];
  rescheduleRequests: RescheduleRequest[];
  holidays: MyanmarHoliday[];
  teachers?: UserProfile[];
  students?: UserProfile[];
  schoolTimeZone?: string;
  displayTimeZone?: string;
  displayContextLabel?: string; // e.g. "your time", "Myanmar time", "May Thu Zar's time"
  isDemoSandbox: boolean;
  onDemoAddSessions?: (created: ClassSession[]) => void;
  onDemoSaveTrialSlot?: (slot: TrialSlot) => void;
  onDemoDeleteTrialSlot?: (slotId: string) => void;
  onDemoAddReschedule?: (req: RescheduleRequest) => void;
  onDemoUpdateReschedule?: (req: RescheduleRequest) => void;
  onToast: (msg: string) => void;
}

export const CalendarWorkspace: React.FC<CalendarWorkspaceProps> = ({
  mode,
  currentUser,
  classes,
  sessions,
  trialSlots,
  rescheduleRequests,
  holidays,
  teachers = [],
  students = [],
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  displayTimeZone,
  displayContextLabel,
  isDemoSandbox,
  onDemoAddSessions,
  onDemoSaveTrialSlot,
  onDemoDeleteTrialSlot,
  onDemoAddReschedule,
  onDemoUpdateReschedule,
  onToast,
}) => {
  const schoolTz = normalizeTimeZone(schoolTimeZone);
  const activeTz = normalizeTimeZone(
    displayTimeZone || currentUser.timeZone || schoolTz
  );
  const activeContextLabel =
    displayContextLabel ||
    (activeTz === schoolTz && mode === 'owner' ? getSchoolTimeZoneLabel(schoolTz) : 'your time');
  const activeCity = getCityLabelForTimeZone(activeTz);

  const today = getMyanmarTodayIso();
  const [viewMode, setViewMode] = useState<'agenda' | 'week' | 'month'>('agenda');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [classFilter, setClassFilter] = useState('ALL');
  const [monthCursor, setMonthCursor] = useState(today.slice(0, 7)); // YYYY-MM

  // Recurring session generator (Owner / Admin)
  const [genClassId, setGenClassId] = useState(classes[0]?.id || '');
  const [genStartDate, setGenStartDate] = useState(today);
  const [genWeeks, setGenWeeks] = useState(4);
  const [genResult, setGenResult] = useState('');

  // Teacher trial availability slot creator (Owner / Teacher)
  const [slotTeacherId, setSlotTeacherId] = useState(
    mode === 'teacher' ? currentUser.uid : teachers[0]?.uid || currentUser.uid
  );
  const [slotDate, setSlotDate] = useState(today);
  const [slotStart, setSlotStart] = useState('18:00');
  const [slotEnd, setSlotEnd] = useState('18:25');
  const [slotUrl, setSlotUrl] = useState('https://zoom.us/j/98826507899');

  // Student reschedule request form
  const [reqSessionId, setReqSessionId] = useState(sessions[0]?.id || '');
  const [reqPropDate, setReqPropDate] = useState(today);
  const [reqPropTime, setReqPropTime] = useState('19:30');
  const [reqReason, setReqReason] = useState('');

  const [busy, setBusy] = useState(false);

  const actor = { uid: currentUser.uid, email: currentUser.email, role: currentUser.role };

  const filteredSessions = useMemo(() => {
    return sessions
      .filter((s) => {
        if (levelFilter !== 'ALL' && s.levelId !== levelFilter) return false;
        if (classFilter !== 'ALL' && s.classId !== classFilter) return false;
        return true;
      })
      .sort((a, b) => `${a.date}_${a.startTimeMmt}`.localeCompare(`${b.date}_${b.startTimeMmt}`));
  }, [sessions, levelFilter, classFilter]);

  const monthHolidays = useMemo(
    () => holidays.filter((h) => h.date.startsWith(monthCursor)),
    [holidays, monthCursor]
  );

  // Build month grid cells
  const monthGridDays = useMemo(() => {
    const [yr, mo] = monthCursor.split('-').map(Number);
    const first = new Date(Date.UTC(yr, (mo || 1) - 1, 1));
    const daysInMonth = new Date(Date.UTC(yr, mo || 1, 0)).getUTCDate();
    const startPad = first.getUTCDay();
    const cells: Array<{ dateIso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startPad; i++) cells.push({ dateIso: null, dayNum: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateIso: `${monthCursor}-${String(d).padStart(2, '0')}`,
        dayNum: d,
      });
    }
    return cells;
  }, [monthCursor]);

  // Next 7 days for Week view
  const weekDays = useMemo(() => {
    const base = new Date(`${today}T00:00:00Z`);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base.getTime());
      d.setUTCDate(base.getUTCDate() + i);
      return {
        iso: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }),
      };
    });
  }, [today]);

  const handleGenerateSessions = async (e: React.FormEvent) => {
    e.preventDefault();
    const cohort = classes.find((c) => c.id === genClassId);
    if (!cohort) return;
    setBusy(true);
    try {
      if (isDemoSandbox) {
        // Compute locally using the same holiday-skipping logic
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const holidayMap = new Map(holidays.map((h) => [h.date, h.name]));
        const existingKeys = new Set(sessions.map((s) => `${s.classId}_${s.date}_${s.startTimeMmt}`));
        const start = new Date(`${genStartDate}T00:00:00Z`);
        const created: ClassSession[] = [];
        const skipped: string[] = [];
        const [sh, sm] = (cohort.scheduleTimeMmt || '19:00').split(':').map(Number);
        const endMins = ((sh || 19) * 60 + (sm || 0) + (cohort.durationMinutes || 90)) % (24 * 60);
        const endTimeMmt = `${String(Math.floor(endMins / 60)).padStart(2, '0')}:${String(endMins % 60).padStart(2, '0')}`;
        let idx = sessions.filter((s) => s.classId === cohort.id).length;

        for (let i = 0; i < genWeeks * 7; i++) {
          const cur = new Date(start.getTime());
          cur.setUTCDate(start.getUTCDate() + i);
          const iso = cur.toISOString().slice(0, 10);
          if (!cohort.scheduleDays.includes(dayNames[cur.getUTCDay()])) continue;
          const hol = holidayMap.get(iso);
          if (hol) {
            skipped.push(`${iso} (${hol})`);
            continue;
          }
          if (existingKeys.has(`${cohort.id}_${iso}_${cohort.scheduleTimeMmt}`)) continue;
          idx += 1;
          const utcRange = computeSessionUtcRange(
            iso,
            cohort.scheduleTimeMmt,
            endTimeMmt,
            cohort.durationMinutes || 90,
            cohort.createdInTimeZone || schoolTz
          );
          created.push({
            id: `sess_${cohort.id}_${iso.replace(/-/g, '')}`,
            classId: cohort.id,
            className: cohort.name,
            levelId: cohort.levelId,
            teacherIds: cohort.teacherIds,
            studentIds: cohort.studentIds,
            guardianIds: cohort.guardianIds || [],
            date: iso,
            startTimeMmt: cohort.scheduleTimeMmt,
            endTimeMmt,
            startAtUtc: utcRange.startAtUtc,
            endAtUtc: utcRange.endAtUtc,
            createdInTimeZone: utcRange.createdInTimeZone,
            durationHours: Number(((cohort.durationMinutes || 90) / 60).toFixed(2)),
            topic: `${cohort.levelId} Live Session #${idx}`,
            meetingUrl: cohort.meetingUrl || '',
            attendanceConfirmed: false,
            status: 'Scheduled',
          });
        }
        onDemoAddSessions?.(created);
        setGenResult(`Generated ${created.length} sessions · Skipped ${skipped.length} Myanmar holidays${skipped.length ? `: ${skipped.join(', ')}` : ''}.`);
        onToast(`Generated ${created.length} recurring sessions for ${cohort.name}!`);
      } else {
        const res = await generateRecurringSessionsSkippingHolidays(
          cohort,
          genStartDate,
          genWeeks,
          holidays,
          sessions,
          actor,
          schoolTz
        );
        setGenResult(`Generated ${res.created.length} sessions · Skipped ${res.skippedHolidays.length} Myanmar holidays.`);
        onToast(`Generated ${res.created.length} recurring sessions!`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAddTrialSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    // Prevent double-booking exact teacher + date + startTime
    const clash = trialSlots.find(
      (s) => s.teacherId === slotTeacherId && s.date === slotDate && s.startTimeMmt === slotStart && s.status !== 'Cancelled'
    );
    if (clash) {
      onToast('Double-booking prevented: that teacher already has a trial slot at this exact time.');
      return;
    }
    const teacherObj = teachers.find((t) => t.uid === slotTeacherId) || currentUser;
    const now = new Date().toISOString();
    const utcRange = computeSessionUtcRange(slotDate, slotStart, slotEnd, 25, schoolTz);
    const slotInput = {
      teacherId: teacherObj.uid,
      teacherName: teacherObj.displayName,
      date: slotDate,
      startTimeMmt: slotStart,
      endTimeMmt: slotEnd,
      startAtUtc: utcRange.startAtUtc,
      endAtUtc: utcRange.endAtUtc,
      createdInTimeZone: utcRange.createdInTimeZone,
      meetingUrl: slotUrl.trim(),
      status: 'Available' as const,
    };
    setBusy(true);
    try {
      if (isDemoSandbox) {
        onDemoSaveTrialSlot?.({ ...slotInput, id: `tslot_${Date.now()}`, updatedAt: now });
      } else {
        await saveTrialSlot(slotInput, actor, schoolTz);
      }
      onToast(`Published free trial slot on ${slotDate} at ${slotStart} (${getCityLabelForTimeZone(schoolTz)}).`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSlot = async (slot: TrialSlot) => {
    if (isDemoSandbox) {
      onDemoDeleteTrialSlot?.(slot.id);
      onToast('Removed trial slot.');
      return;
    }
    await deleteTrialSlot(slot.id, actor);
    onToast('Removed trial slot.');
  };

  const handleSubmitReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const sess = sessions.find((s) => s.id === reqSessionId);
    if (!sess || !reqReason.trim()) return;
    setBusy(true);
    const now = new Date().toISOString();
    try {
      if (isDemoSandbox) {
        const created: RescheduleRequest = {
          id: `resch_${Date.now()}`,
          sessionId: sess.id,
          classId: sess.classId,
          className: sess.className,
          studentId: currentUser.uid,
          studentName: currentUser.displayName,
          guardianUid: currentUser.guardianUid,
          teacherIds: sess.teacherIds,
          originalDate: sess.date,
          originalTimeMmt: sess.startTimeMmt,
          proposedDate: reqPropDate,
          proposedTimeMmt: reqPropTime,
          reason: reqReason.trim(),
          status: 'Pending',
          createdAt: now,
          updatedAt: now,
        };
        onDemoAddReschedule?.(created);
      } else {
        await createRescheduleRequest({
          sessionId: sess.id,
          classId: sess.classId,
          className: sess.className,
          studentId: currentUser.uid,
          studentName: currentUser.displayName,
          guardianUid: currentUser.guardianUid,
          teacherIds: sess.teacherIds,
          originalDate: sess.date,
          originalTimeMmt: sess.startTimeMmt,
          proposedDate: reqPropDate,
          proposedTimeMmt: reqPropTime,
          reason: reqReason.trim(),
        });
      }
      setReqReason('');
      onToast('Reschedule / make-up request sent to your teacher!');
    } finally {
      setBusy(false);
    }
  };

  const handleReviewReschedule = async (req: RescheduleRequest, decision: 'Approved' | 'Declined') => {
    setBusy(true);
    const note = decision === 'Approved' ? 'Approved in Heinfinity English.' : 'Unable to accommodate this time—please suggest another slot.';
    try {
      if (isDemoSandbox) {
        onDemoUpdateReschedule?.({
          ...req,
          status: decision,
          reviewedBy: currentUser.uid,
          reviewNote: note,
          updatedAt: new Date().toISOString(),
        });
      } else {
        await reviewRescheduleRequest(req, decision, note, actor);
      }
      onToast(`${decision} reschedule request for ${req.studentName}.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Calendar Header & View Controls */}
      <div className="hq-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-heading text-sm flex items-center gap-1.5 mr-2">
            <Calendar className="w-4 h-4 text-[#8A1F31]" />
            Showing: {activeCity} ({getTimeZoneOffsetSummary(activeTz)})
          </span>
          <select value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)} className="hq-input w-auto text-xs">
            <option value="ALL">All Levels</option>
            {['A1', 'A2', 'B1', 'B1P', 'B2', 'C1'].map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} className="hq-input w-auto text-xs">
            <option value="ALL">All Classes</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {viewMode === 'month' && (
            <input
              type="month"
              value={monthCursor}
              onChange={(e) => setMonthCursor(e.target.value)}
              className="hq-input w-auto text-xs"
            />
          )}
          <div className="flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] overflow-hidden">
            {(['agenda', 'week', 'month'] as const).map((vm) => (
              <button
                key={vm}
                type="button"
                onClick={() => setViewMode(vm)}
                className={`px-3 py-1.5 text-xs font-bold capitalize cursor-pointer ${
                  viewMode === vm ? 'bg-[#8A1F31] text-white' : 'bg-white dark:bg-[#1F1A1D]'
                }`}
              >
                {vm}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Calendar Views */}
      {viewMode === 'agenda' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 hq-card p-5 space-y-3">
            <h3 className="font-heading text-base flex items-center gap-2">
              <CalendarDays className="w-5 h-5 text-[#8A1F31]" />
              Scheduled Classes & Sessions ({filteredSessions.length})
            </h3>
            {filteredSessions.length === 0 ? (
              <p className="text-xs text-[#6E6468]">No sessions match your filters.</p>
            ) : (
              <div className="space-y-2.5">
                {filteredSessions.slice(0, 15).map((s) => {
                  const fmt = formatSessionLocalTime({
                    startAtUtc: s.startAtUtc,
                    endAtUtc: s.endAtUtc,
                    date: s.date,
                    startTimeMmt: s.startTimeMmt,
                    endTimeMmt: s.endTimeMmt,
                    durationMinutes: Math.round((s.durationHours || 1.5) * 60),
                    sourceTimeZone: s.createdInTimeZone || schoolTz,
                    targetTimeZone: activeTz,
                    schoolTimeZone: schoolTz,
                    contextLabel: activeContextLabel,
                  });

                  // For teachers, collect distinct student local times in this session
                  const studentTimeLabels: string[] = [];
                  if (mode === 'teacher' && students.length > 0) {
                    const seenTz = new Set<string>();
                    for (const sid of s.studentIds || []) {
                      const stu = students.find((u) => u.uid === sid);
                      if (!stu?.timeZone) continue;
                      const stz = normalizeTimeZone(stu.timeZone);
                      if (seenTz.has(stz)) continue;
                      seenTz.add(stz);
                      const sf = formatSessionLocalTime({
                        startAtUtc: fmt.startAtUtc,
                        endAtUtc: fmt.endAtUtc,
                        targetTimeZone: stz,
                        schoolTimeZone: schoolTz,
                      });
                      studentTimeLabels.push(`${sf.localTimeShort} ${sf.cityLabel}`);
                    }
                  }

                  return (
                    <div
                      key={s.id}
                      className="p-3.5 rounded-2xl bg-[#FFF2EC]/70 dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <StatusChip label={s.levelId} tone="crimson" />
                          <span className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                            {s.className} — {s.topic}
                          </span>
                        </div>
                        <SessionLocalTimeDisplay
                          startAtUtc={s.startAtUtc}
                          endAtUtc={s.endAtUtc}
                          date={s.date}
                          startTimeMmt={s.startTimeMmt}
                          endTimeMmt={s.endTimeMmt}
                          durationMinutes={Math.round((s.durationHours || 1.5) * 60)}
                          sourceTimeZone={s.createdInTimeZone || schoolTz}
                          targetTimeZone={activeTz}
                          schoolTimeZone={schoolTz}
                          contextLabel={activeContextLabel}
                          showReminders={mode === 'student' || mode === 'guardian'}
                        />
                        {studentTimeLabels.length > 0 && (
                          <div className="text-[11px] text-[#6E6468] dark:text-[#B4A9AD] pl-5">
                            <span className="font-semibold text-[#8A1F31] dark:text-[#FF9EB0]">
                              Student’s time:
                            </span>{' '}
                            {studentTimeLabels.slice(0, 4).join(' · ')}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <AddToCalendarButtons
                          uid={s.id}
                          title={`${s.className}: ${s.topic}`}
                          description={`Heinfinity English live session (${s.levelId}).`}
                          location={s.meetingUrl || 'Online live class'}
                          startAtUtc={fmt.startAtUtc}
                          endAtUtc={fmt.endAtUtc}
                          timeZone={activeTz}
                          compact
                        />
                        <StatusChip label={s.status} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 hq-card p-5 space-y-3">
            <h3 className="font-heading text-base flex items-center gap-2">
              <Flag className="w-5 h-5 text-[#8A1F31]" />
              Myanmar Public Holidays
            </h3>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {holidays.map((h) => (
                <div key={h.id} className="p-2.5 rounded-xl bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between text-xs">
                  <span className="font-bold">{h.name}</span>
                  <span className="font-mono text-[11px] text-[#8A1F31] dark:text-[#E0596F]">{h.date}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {viewMode === 'week' && (
        <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
          {weekDays.map((wd) => {
            const daySess = filteredSessions
              .map((s) => ({
                session: s,
                fmt: formatSessionLocalTime({
                  startAtUtc: s.startAtUtc,
                  endAtUtc: s.endAtUtc,
                  date: s.date,
                  startTimeMmt: s.startTimeMmt,
                  endTimeMmt: s.endTimeMmt,
                  durationMinutes: Math.round((s.durationHours || 1.5) * 60),
                  sourceTimeZone: s.createdInTimeZone || schoolTz,
                  targetTimeZone: activeTz,
                  schoolTimeZone: schoolTz,
                }),
              }))
              .filter(({ fmt }) => fmt.localDateYmd === wd.iso);
            const dayTrials = (mode === 'owner' || mode === 'teacher')
              ? trialSlots
                  .map((t) => ({
                    slot: t,
                    fmt: formatSessionLocalTime({
                      startAtUtc: t.startAtUtc,
                      endAtUtc: t.endAtUtc,
                      date: t.date,
                      startTimeMmt: t.startTimeMmt,
                      endTimeMmt: t.endTimeMmt,
                      durationMinutes: 25,
                      sourceTimeZone: t.createdInTimeZone || schoolTz,
                      targetTimeZone: activeTz,
                      schoolTimeZone: schoolTz,
                    }),
                  }))
                  .filter(({ fmt }) => fmt.localDateYmd === wd.iso)
              : [];
            const hol = holidays.find((h) => h.date === wd.iso);
            return (
              <div key={wd.iso} className={`hq-card p-3 space-y-2 ${wd.iso === today ? 'ring-2 ring-[#8A1F31]' : ''}`}>
                <div className="text-xs font-bold border-b border-[#1B1B1F]/15 pb-1.5">{wd.label}</div>
                {hol && (
                  <div className="p-1.5 rounded-lg bg-[#8A1F31] text-white text-[10px] font-bold">
                    Holiday: {hol.name}
                  </div>
                )}
                {daySess.map(({ session: s, fmt }) => (
                  <div key={s.id} className="p-2 rounded-xl bg-[#8A1F31] text-white text-[11px] space-y-0.5">
                    <div className="font-bold">{fmt.localTimeShort} ({fmt.cityLabel})</div>
                    <div className="truncate font-semibold">{s.className}</div>
                  </div>
                ))}
                {dayTrials.map(({ slot: t, fmt }) => (
                  <div key={t.id} className="p-2 rounded-xl bg-[#2E8B57]/15 border border-[#2E8B57] text-[10px] font-bold">
                    Trial {fmt.localTimeShort} ({t.status})
                  </div>
                ))}
                {daySess.length === 0 && dayTrials.length === 0 && !hol && (
                  <div className="text-[10px] text-[#6E6468] py-2">No classes</div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'month' && (
        <div className="hq-card p-4 space-y-3">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-[#6E6468]">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthGridDays.map((cell, i) => {
              if (!cell.dateIso) return <div key={i} className="min-h-[72px] rounded-xl bg-[#1B1B1F]/5" />;
              const daySess = filteredSessions
                .map((s) => ({
                  session: s,
                  fmt: formatSessionLocalTime({
                    startAtUtc: s.startAtUtc,
                    endAtUtc: s.endAtUtc,
                    date: s.date,
                    startTimeMmt: s.startTimeMmt,
                    endTimeMmt: s.endTimeMmt,
                    durationMinutes: Math.round((s.durationHours || 1.5) * 60),
                    sourceTimeZone: s.createdInTimeZone || schoolTz,
                    targetTimeZone: activeTz,
                    schoolTimeZone: schoolTz,
                  }),
                }))
                .filter(({ fmt }) => fmt.localDateYmd === cell.dateIso);
              const hol = monthHolidays.find((h) => h.date === cell.dateIso);
              return (
                <div
                  key={cell.dateIso}
                  className={`min-h-[76px] p-1.5 rounded-xl border text-[10px] space-y-1 ${
                    cell.dateIso === today
                      ? 'border-[#8A1F31] border bg-[#FFF6E0] dark:bg-[#B7791F]/15'
                      : 'border-[#1B1B1F]/15 bg-white dark:bg-[#1F1A1D]'
                  }`}
                >
                  <div className="font-bold">{cell.dayNum}</div>
                  {hol && <div className="px-1 py-0.5 rounded bg-[#8A1F31] text-white font-bold truncate">{hol.name}</div>}
                  {daySess.slice(0, 2).map(({ session: s, fmt }) => (
                    <div key={s.id} className="px-1 py-0.5 rounded bg-[#8A1F31] text-white font-bold truncate">
                      {fmt.localTimeShort} {s.levelId}
                    </div>
                  ))}
                  {daySess.length > 2 && <div className="text-[9px] font-bold text-[#8A1F31]">+{daySess.length - 2} more</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Owner Recurring Session Generator (Skipping Myanmar Public Holidays) */}
      {mode === 'owner' && (
        <form onSubmit={handleGenerateSessions} className="hq-card p-5 space-y-4">
          <div>
            <h3 className="font-heading text-base flex items-center gap-2">
              <RefreshCw className="w-5 h-5 text-[#8A1F31]" />
              Recurring Session Generator (Auto-Skips Myanmar Public Holidays)
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-neutral-400 mt-0.5">
              Automatically creates sessions using a cohort’s schedule days & Myanmar Time while skipping any Myanmar Public Holiday.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <select value={genClassId} onChange={(e) => setGenClassId(e.target.value)} className="hq-input text-xs sm:col-span-2">
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.scheduleDays.join('/')} · {c.scheduleTimeMmt} MMT)
                </option>
              ))}
            </select>
            <input type="date" value={genStartDate} onChange={(e) => setGenStartDate(e.target.value)} className="hq-input text-xs" />
            <input type="number" min={1} max={12} value={genWeeks} onChange={(e) => setGenWeeks(Number(e.target.value) || 4)} className="hq-input text-xs" placeholder="Weeks" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className="hq-btn-primary text-xs">
              Generate Recurring Sessions
            </button>
            {genResult && <span className="text-xs font-bold text-[#2E8B57]">{genResult}</span>}
          </div>
        </form>
      )}

      {/* Teacher / Owner Trial Availability Slots Manager */}
      {(mode === 'owner' || mode === 'teacher') && (
        <div className="hq-card p-5 space-y-4">
          <h3 className="font-heading text-base flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#8A1F31]" />
            Free Trial Availability Slots (Double-Booking Protected)
          </h3>
          <form onSubmit={handleAddTrialSlot} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
            {mode === 'owner' ? (
              <select value={slotTeacherId} onChange={(e) => setSlotTeacherId(e.target.value)} className="hq-input text-xs">
                {teachers.map((t) => (
                  <option key={t.uid} value={t.uid}>
                    {t.role === 'owner'
                      ? `${t.displayName.replace(/\s*\(Owner\)\s*$/i, '')} (Owner)`
                      : t.displayName}
                  </option>
                ))}
              </select>
            ) : (
              <input type="text" disabled value={currentUser.displayName} className="hq-input text-xs opacity-70" />
            )}
            <input type="date" required value={slotDate} onChange={(e) => setSlotDate(e.target.value)} className="hq-input text-xs" />
            <input type="time" required value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="hq-input text-xs" />
            <input type="time" required value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} className="hq-input text-xs" />
            <button type="submit" disabled={busy} className="hq-btn-primary text-xs">
              <Plus className="w-4 h-4" />
              Publish Slot
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {trialSlots.map((slot) => (
              <div key={slot.id} className="p-3.5 rounded-2xl bg-[#FFF2EC]/70 dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{slot.date} · {slot.startTimeMmt}–{slot.endTimeMmt}</span>
                  <StatusChip label={slot.status} />
                </div>
                <div className="text-[#6E6468] dark:text-neutral-300">{slot.teacherName}</div>
                {slot.bookedStudentName && (
                  <div className="font-bold text-[#8A1F31] dark:text-[#E0596F]">Booked by: {slot.bookedStudentName}</div>
                )}
                <div className="pt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleDeleteSlot(slot)}
                    className="text-[11px] font-bold text-[#C4342D] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reschedule / Make-Up Requests Section */}
      <div className="hq-card p-5 space-y-4">
        <h3 className="font-heading text-base">Reschedule & Make-Up Requests</h3>

        {mode === 'student' && (
          <form onSubmit={handleSubmitReschedule} className="p-4 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] space-y-3 text-xs">
            <div className="font-semibold">Request a Reschedule or Make-Up Slot</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select value={reqSessionId} onChange={(e) => setReqSessionId(e.target.value)} className="hq-input text-xs">
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.date} {s.startTimeMmt} · {s.className}
                  </option>
                ))}
              </select>
              <input type="date" required value={reqPropDate} onChange={(e) => setReqPropDate(e.target.value)} className="hq-input text-xs" />
              <input type="time" required value={reqPropTime} onChange={(e) => setReqPropTime(e.target.value)} className="hq-input text-xs" />
            </div>
            <textarea
              rows={2}
              required
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Explain why you need to reschedule or request a make-up check-in..."
              className="hq-input text-xs"
            />
            <button type="submit" disabled={busy || sessions.length === 0} className="hq-btn-primary text-xs">
              Submit Request to Teacher
            </button>
          </form>
        )}

        <div className="space-y-2.5">
          {rescheduleRequests.length === 0 ? (
            <p className="text-xs text-[#6E6468]">No reschedule requests yet.</p>
          ) : (
            rescheduleRequests.map((req) => (
              <div key={req.id} className="p-4 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm">{req.studentName}</span>
                    <span className="text-[#6E6468]">· {req.className}</span>
                    <StatusChip label={req.status} />
                  </div>
                  <div>
                    Original: <strong>{req.originalDate} {req.originalTimeMmt}</strong> → Proposed:{' '}
                    <strong className="text-[#8A1F31] dark:text-[#E0596F]">{req.proposedDate} {req.proposedTimeMmt} MMT</strong>
                  </div>
                  <p className="text-[#6E6468] dark:text-neutral-300">“{req.reason}”</p>
                  {req.reviewNote && <div className="text-[#2E8B57] font-bold">Teacher note: {req.reviewNote}</div>}
                </div>

                {(mode === 'owner' || mode === 'teacher') && req.status === 'Pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReviewReschedule(req, 'Approved')}
                      className="px-3 py-2 rounded-xl bg-[#2E8B57] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReviewReschedule(req, 'Declined')}
                      className="px-3 py-2 rounded-xl bg-[#C4342D] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Decline
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
