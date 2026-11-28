import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Columns3,
  List,
  MessageCircle,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ClassCohort,
  Course,
  Enrollment,
  Invoice,
  Lead,
  LeadSource,
  LeadStage,
  UserProfile,
} from '../types/hq';
import {
  convertLeadToStudent,
  deleteLeadAdmin,
  saveLeadAdmin,
} from '../services/firestoreService';
import { formatMmk, getMyanmarTodayIso } from '../utils/myanmar';
import {
  countryCodeToFlag,
  DEFAULT_SCHOOL_TIMEZONE,
  findCountryByCode,
  getCityLabelForTimeZone,
} from '../utils/worldTime';
import { buildTelegramShareUrl } from '../data/placementBank';
import { StatusChip } from './StatusChip';
import { CountryTimeZoneSelector, CountryTimeZoneValue } from './WorldTimeComponents';

const LEAD_STAGES: LeadStage[] = [
  'New inquiry',
  'Placement test done',
  'Trial booked',
  'Trial attended',
  'Offer sent',
  'Enrolled',
  'Waitlist',
  'Lost',
];

const LEAD_SOURCES: LeadSource[] = [
  'Facebook',
  'TikTok',
  'YouTube',
  'Telegram',
  'Friend referral',
  'Website',
  'Other',
];

interface CrmWorkspaceProps {
  leads: Lead[];
  classes: ClassCohort[];
  courses: Course[];
  users: UserProfile[];
  invoices: Invoice[];
  invoicePrefix?: string;
  actor: { uid: string; email: string; role: string };
  isDemoSandbox: boolean;
  onDemoUpdateLead: (lead: Lead) => void;
  onDemoDeleteLead: (leadId: string) => void;
  onDemoConvertLead: (payload: {
    student: UserProfile;
    enrollment: Enrollment;
    invoice: Invoice;
    updatedLead: Lead;
  }) => void;
  onToast: (msg: string) => void;
}

export const CrmWorkspace: React.FC<CrmWorkspaceProps> = ({
  leads,
  classes,
  courses,
  users,
  invoices,
  invoicePrefix = 'HE',
  actor,
  isDemoSandbox,
  onDemoUpdateLead,
  onDemoDeleteLead,
  onDemoConvertLead,
  onToast,
}) => {
  const today = getMyanmarTodayIso();
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [onlyOverdue, setOnlyOverdue] = useState(false);

  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newCity, setNewCity] = useState('Yangon');
  const [newLocation, setNewLocation] = useState<CountryTimeZoneValue>({
    country: 'MM',
    countryName: 'Myanmar',
    timeZone: DEFAULT_SCHOOL_TIMEZONE,
  });
  const [newSource, setNewSource] = useState<LeadSource>('Facebook');
  const [newCourseId, setNewCourseId] = useState(courses[0]?.id || '');
  const [newFollowUp, setNewFollowUp] = useState(today);
  const [newRefCode, setNewRefCode] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Convert-to-Student modal state
  const [convertingLead, setConvertingLead] = useState<Lead | null>(null);
  const [convertClassId, setConvertClassId] = useState(classes[0]?.id || '');
  const [convertPriceMmk, setConvertPriceMmk] = useState(180000);
  const [convertDiscountMmk, setConvertDiscountMmk] = useState(0);
  const [convertPlan, setConvertPlan] = useState('Per Course (12 weeks)');
  const [convertDueDate, setConvertDueDate] = useState(today);
  const [busy, setBusy] = useState(false);

  const isOverdue = (lead: Lead) =>
    Boolean(
      lead.nextFollowUpDate &&
        lead.nextFollowUpDate < today &&
        lead.stage !== 'Enrolled' &&
        lead.stage !== 'Lost'
    );

  const isDueToday = (lead: Lead) =>
    Boolean(
      lead.nextFollowUpDate &&
        lead.nextFollowUpDate === today &&
        lead.stage !== 'Enrolled' &&
        lead.stage !== 'Lost'
    );

  const availableCountries = useMemo(() => {
    const map = new Map<string, { code: string; name: string; count: number }>();
    for (const l of leads) {
      const code = (l.country || 'MM').toUpperCase();
      const name = l.countryName || findCountryByCode(code)?.name || 'Myanmar';
      const cur = map.get(code) || { code, name, count: 0 };
      cur.count += 1;
      map.set(code, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (sourceFilter !== 'ALL' && l.source !== sourceFilter) return false;
      if (countryFilter !== 'ALL' && (l.country || 'MM').toUpperCase() !== countryFilter) return false;
      if (onlyOverdue && !isOverdue(l) && !isDueToday(l)) return false;
      if (q) {
        const hay = `${l.fullName} ${l.phoneTelegram} ${l.email} ${l.city || ''} ${l.countryName || ''} ${l.referredByCode || ''} ${l.chosenCourseTitle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, search, sourceFilter, countryFilter, onlyOverdue, today]);

  const overdueCount = leads.filter(isOverdue).length;
  const dueTodayCount = leads.filter(isDueToday).length;

  // Referral tracking summary
  const referralStats = useMemo(() => {
    const map = new Map<string, { code: string; referrerName: string; count: number; enrolled: number }>();
    for (const l of leads) {
      if (!l.referredByCode) continue;
      const code = l.referredByCode.toUpperCase();
      const student = users.find((u) => u.referralCode?.toUpperCase() === code || u.uid === l.referredByStudentId);
      const cur = map.get(code) || {
        code,
        referrerName: student?.displayName || 'External / Code',
        count: 0,
        enrolled: 0,
      };
      cur.count += 1;
      if (l.stage === 'Enrolled') cur.enrolled += 1;
      map.set(code, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [leads, users]);

  const handleStageChange = async (lead: Lead, nextStage: LeadStage) => {
    const updated: Lead = { ...lead, stage: nextStage, updatedAt: new Date().toISOString() };
    if (isDemoSandbox) {
      onDemoUpdateLead(updated);
      onToast(`Moved ${lead.fullName} to "${nextStage}".`);
      return;
    }
    await saveLeadAdmin(updated, actor);
    onToast(`Moved ${lead.fullName} to "${nextStage}".`);
  };

  const handleSaveEditedLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLead) return;
    setBusy(true);
    try {
      if (isDemoSandbox) {
        onDemoUpdateLead({ ...editingLead, updatedAt: new Date().toISOString() });
      } else {
        await saveLeadAdmin(editingLead, actor);
      }
      onToast(`Updated lead: ${editingLead.fullName}`);
      setEditingLead(null);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newPhone.trim()) return;
    setBusy(true);
    const chosenCourse = courses.find((c) => c.id === newCourseId);
    const now = new Date().toISOString();
    const lead: Lead = {
      id: `lead_${Date.now()}`,
      fullName: newName.trim(),
      email: newEmail.trim().toLowerCase(),
      phoneTelegram: newPhone.trim(),
      city: newCity.trim(),
      country: newLocation.country,
      countryName: newLocation.countryName,
      timeZone: newLocation.timeZone,
      source: newSource,
      referredByCode: newRefCode.trim().toUpperCase() || undefined,
      chosenCourseId: chosenCourse?.id,
      chosenCourseTitle: chosenCourse?.title,
      recommendedLevel: chosenCourse?.levelId,
      stage: 'New inquiry',
      nextFollowUpDate: newFollowUp || undefined,
      notes: newNotes.trim() || undefined,
      agreedToTerms: true,
      createdAt: now,
      updatedAt: now,
    };
    try {
      if (isDemoSandbox) {
        onDemoUpdateLead(lead);
      } else {
        await saveLeadAdmin(lead, actor);
      }
      onToast(`Added new lead: ${lead.fullName}`);
      setShowAddForm(false);
      setNewName('');
      setNewPhone('');
      setNewEmail('');
      setNewRefCode('');
      setNewNotes('');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLead = async (lead: Lead) => {
    if (isDemoSandbox) {
      onDemoDeleteLead(lead.id);
      onToast(`Deleted lead: ${lead.fullName}`);
      return;
    }
    await deleteLeadAdmin(lead, actor);
    onToast(`Deleted lead: ${lead.fullName}`);
  };

  const openConvertModal = (lead: Lead) => {
    setConvertingLead(lead);
    const matchedClass =
      classes.find((c) => c.courseId === lead.chosenCourseId) ||
      classes.find((c) => c.levelId === lead.recommendedLevel) ||
      classes[0];
    setConvertClassId(matchedClass?.id || '');
    const matchedCourse = courses.find((c) => c.id === (matchedClass?.courseId || lead.chosenCourseId));
    setConvertPriceMmk(matchedCourse?.priceMmk ?? 150000);
    setConvertDiscountMmk(lead.referredByCode ? 10000 : 0);
    setConvertPlan(matchedCourse?.pricePlanType || 'Per Course');
    const due = new Date();
    due.setDate(due.getDate() + 5);
    setConvertDueDate(due.toISOString().slice(0, 10));
  };

  const handleConfirmConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingLead) return;
    const cohort = classes.find((c) => c.id === convertClassId);
    if (!cohort) return;
    setBusy(true);
    try {
      if (isDemoSandbox) {
        const now = new Date().toISOString();
        const studentUid = `stu_${Date.now()}`;
        const student: UserProfile = {
          uid: studentUid,
          email: convertingLead.email || `${studentUid}@heinfinity.demo`,
          displayName: convertingLead.fullName,
          role: 'student',
          phoneTelegram: convertingLead.phoneTelegram,
          city: convertingLead.city || 'Yangon',
          country: convertingLead.country || 'MM',
          countryName: convertingLead.countryName || 'Myanmar',
          timeZone: convertingLead.timeZone || DEFAULT_SCHOOL_TIMEZONE,
          timeZoneConfirmed: Boolean(convertingLead.timeZone),
          ageGroup: convertingLead.ageGroup || 'Adult (18+)',
          levelHistory: [cohort.levelId],
          referralCode: `${convertingLead.fullName.replace(/[^a-zA-Z]/g, '').toUpperCase().slice(0, 4) || 'HEIN'}${Math.floor(1000 + Math.random() * 9000)}`,
          status: 'Active',
          createdAt: now,
          updatedAt: now,
        };
        const enrId = `enr_${Date.now()}`;
        const enrollment: Enrollment = {
          id: enrId,
          studentId: studentUid,
          studentName: student.displayName,
          studentEmail: student.email,
          classId: cohort.id,
          className: cohort.name,
          levelId: cohort.levelId,
          teacherIds: cohort.teacherIds,
          startDate: today,
          pricePlan: convertPlan,
          priceMmk: convertPriceMmk,
          discountMmk: convertDiscountMmk,
          status: 'Active',
          sourceLeadId: convertingLead.id,
          createdAt: now,
          updatedAt: now,
        };
        const net = Math.max(0, convertPriceMmk - convertDiscountMmk);
        const invNum = `${invoicePrefix}-2026-${String(invoices.length + 1).padStart(4, '0')}`;
        const invoice: Invoice = {
          id: `inv_${Date.now()}`,
          invoiceNumber: invNum,
          studentId: studentUid,
          studentName: student.displayName,
          studentEmail: student.email,
          studentPhoneTelegram: student.phoneTelegram,
          enrollmentId: enrId,
          classId: cohort.id,
          className: cohort.name,
          levelId: cohort.levelId,
          pricePlan: convertPlan,
          items: [{ description: `${cohort.name} — ${convertPlan}`, qty: 1, unitPriceMmk: convertPriceMmk, amountMmk: convertPriceMmk }],
          subtotalMmk: convertPriceMmk,
          discountMmk: convertDiscountMmk,
          discountLabel: convertDiscountMmk > 0 ? 'CRM Conversion Discount' : '',
          creditAppliedMmk: 0,
          totalMmk: net,
          paidAmountMmk: 0,
          dueDate: convertDueDate,
          status: net === 0 ? 'Paid' : 'Unpaid',
          createdBy: actor.uid,
          createdAt: now,
          updatedAt: now,
        };
        const updatedLead: Lead = {
          ...convertingLead,
          stage: 'Enrolled',
          convertedStudentId: studentUid,
          convertedEnrollmentId: enrId,
          updatedAt: now,
        };
        onDemoConvertLead({ student, enrollment, invoice, updatedLead });
        onToast(`Converted ${convertingLead.fullName} -> Student + Enrollment + Invoice ${invNum}!`);
      } else {
        const res = await convertLeadToStudent(
          convertingLead,
          cohort,
          {
            pricePlan: convertPlan,
            priceMmk: convertPriceMmk,
            discountMmk: convertDiscountMmk,
            dueDate: convertDueDate,
            existingInvoices: invoices,
            invoicePrefix,
          },
          actor
        );
        onToast(`Converted ${convertingLead.fullName} -> Student + Invoice ${res.invoice.invoiceNumber}!`);
      }
      setConvertingLead(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top CRM KPIs & Alert Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="hq-card p-4">
          <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">Total Pipeline Leads</div>
          <div className="text-2xl font-bold mt-1 tabular-nums">{leads.length}</div>
        </div>
        <div className={`hq-card p-4 ${overdueCount > 0 ? 'border-[#C4342D] bg-[#C4342D]/5' : ''}`}>
          <div className="text-xs font-bold text-[#C4342D] flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5" />
            Overdue Follow-ups
          </div>
          <div className="text-2xl font-bold mt-1 text-[#C4342D] tabular-nums">{overdueCount}</div>
          <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 mt-0.5">{dueTodayCount} due today</div>
        </div>
        <div className="hq-card p-4">
          <div className="text-xs font-bold text-[#6E6468] dark:text-neutral-400">Trials Booked / Attended</div>
          <div className="text-2xl font-bold mt-1 tabular-nums">
            {leads.filter((l) => l.stage === 'Trial booked' || l.stage === 'Trial attended').length}
          </div>
        </div>
        <div className="hq-card p-4">
          <div className="text-xs font-bold text-[#2E8B57]">Converted to Enrolled</div>
          <div className="text-2xl font-bold mt-1 text-[#2E8B57] tabular-nums">
            {leads.filter((l) => l.stage === 'Enrolled').length}
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="hq-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#6E6468] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, Telegram, city, referral code..."
              className="hq-input pl-9 text-xs"
            />
          </div>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="hq-input w-auto text-xs"
          >
            <option value="ALL">All Sources</option>
            {LEAD_SOURCES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="hq-input w-auto text-xs"
          >
            <option value="ALL">All Countries</option>
            {availableCountries.map((c) => (
              <option key={c.code} value={c.code}>
                {countryCodeToFlag(c.code)} {c.name} ({c.count})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setOnlyOverdue((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
              onlyOverdue
                ? 'bg-[#C4342D] text-white border-[#1B1B1F]'
                : 'bg-white dark:bg-[#1F1A1D] border-[#1B1B1F]/25'
            }`}
          >
            Due / Overdue Only ({overdueCount + dueTodayCount})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] overflow-hidden">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-2 text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'kanban' ? 'bg-[#8A1F31] text-white' : 'bg-white dark:bg-[#1F1A1D]'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-2 text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'list' ? 'bg-[#8A1F31] text-white' : 'bg-white dark:bg-[#1F1A1D]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              Table
            </button>
          </div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="hq-btn-primary text-xs"
          >
            <Plus className="w-4 h-4" />
            Add Lead
          </button>
        </div>
      </div>

      {/* Add Lead Quick Form */}
      {showAddForm && (
        <form onSubmit={handleCreateLead} className="hq-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-base">Add New Lead Manually</h3>
            <button type="button" onClick={() => setShowAddForm(false)} className="hq-btn-ghost p-1.5">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input type="text" required placeholder="Full Name *" value={newName} onChange={(e) => setNewName(e.target.value)} className="hq-input text-xs" />
            <input type="text" required placeholder="Phone / Telegram *" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} className="hq-input text-xs" />
            <input type="email" placeholder="Email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="hq-input text-xs" />
            <input type="text" placeholder="City" value={newCity} onChange={(e) => setNewCity(e.target.value)} className="hq-input text-xs" />
            <div className="sm:col-span-2">
              <CountryTimeZoneSelector
                value={newLocation}
                onChange={(next) => {
                  setNewLocation(next);
                  setNewCity(getCityLabelForTimeZone(next.timeZone));
                }}
                compact
                hideLabel
              />
            </div>
            <select value={newSource} onChange={(e) => setNewSource(e.target.value as LeadSource)} className="hq-input text-xs">
              {LEAD_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={newCourseId} onChange={(e) => setNewCourseId(e.target.value)} className="hq-input text-xs">
              {courses.map((c) => <option key={c.id} value={c.id}>[{c.levelId}] {c.title}</option>)}
            </select>
            <input type="date" value={newFollowUp} onChange={(e) => setNewFollowUp(e.target.value)} className="hq-input text-xs" title="Next Follow-Up Date" />
            <input type="text" placeholder="Referral Code (optional)" value={newRefCode} onChange={(e) => setNewRefCode(e.target.value.toUpperCase())} className="hq-input text-xs font-mono uppercase" />
            <input type="text" placeholder="Notes" value={newNotes} onChange={(e) => setNewNotes(e.target.value)} className="hq-input text-xs" />
          </div>
          <button type="submit" disabled={busy} className="hq-btn-primary text-xs">
            Save Lead to Pipeline
          </button>
        </form>
      )}

      {/* Kanban Board (8 Stages) */}
      {viewMode === 'kanban' ? (
        <div className="overflow-x-auto pb-3">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 min-w-[300px]">
            {LEAD_STAGES.map((stage) => {
              const stageLeads = filteredLeads.filter((l) => l.stage === stage);
              return (
                <div
                  key={stage}
                  className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white/80 dark:bg-[#1F1A1D] p-3.5 space-y-3 flex flex-col"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-t border-[#EFE5E3] dark:border-[#2E272B] dark:border-white/10">
                    <StatusChip label={stage} />
                    <span className="text-xs font-bold tabular-nums text-[#6E6468] dark:text-neutral-400">
                      {stageLeads.length}
                    </span>
                  </div>

                  <div className="space-y-2.5 flex-1">
                    {stageLeads.length === 0 ? (
                      <div className="text-[11px] text-[#6E6468] dark:text-neutral-500 text-center py-4">
                        No leads in {stage}
                      </div>
                    ) : (
                      stageLeads.map((lead) => {
                        const overdue = isOverdue(lead);
                        const dueToday = isDueToday(lead);
                        return (
                          <div
                            key={lead.id}
                            className={`p-3 rounded-2xl border space-y-2 transition-all ${
                              overdue
                                ? 'bg-[#C4342D]/10 border-[#C4342D]'
                                : dueToday
                                ? 'bg-[#FFF6E0] dark:bg-[#B7791F]/15 border-[#1B1B1F]'
                                : 'bg-[#FFF2EC]/60 dark:bg-[#1F1A1D] border-[#1B1B1F]/20 dark:border-white/15'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-sm truncate">{lead.fullName}</div>
                                <div className="text-[11px] text-[#6E6468] dark:text-neutral-400 truncate">
                                  {lead.phoneTelegram} · {countryCodeToFlag(lead.country || 'MM')}{' '}
                                  {lead.city || lead.countryName || 'Myanmar'}
                                  {lead.timeZone && lead.timeZone !== DEFAULT_SCHOOL_TIMEZONE
                                    ? ` (${getCityLabelForTimeZone(lead.timeZone)})`
                                    : ''}
                                </div>
                              </div>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] shrink-0">
                                {lead.source}
                              </span>
                            </div>

                            {lead.recommendedLevel && (
                              <div className="text-[11px] font-bold text-[#8A1F31] dark:text-[#E0596F]">
                                Level: {lead.recommendedLevel}
                                {typeof lead.placementPct === 'number' && ` (${lead.placementScore}/${lead.placementTotal} · ${lead.placementPct}%)`}
                              </div>
                            )}

                            {lead.trialDate && (
                              <div className="text-[11px] font-semibold flex items-center gap-1 text-[#2E8B57]">
                                <Calendar className="w-3 h-3" />
                                Trial: {lead.trialDate} · {lead.trialTimeMmt} MMT
                              </div>
                            )}

                            {lead.referredByCode && (
                              <div className="text-[11px] font-bold text-[#8A1F31] dark:text-[#E0596F] flex items-center gap-1">
                                <Award className="w-3 h-3" />
                                Ref: {lead.referredByCode}
                              </div>
                            )}

                            {lead.nextFollowUpDate && lead.stage !== 'Enrolled' && lead.stage !== 'Lost' && (
                              <div
                                className={`text-[11px] font-semibold ${
                                  overdue ? 'text-[#C4342D]' : dueToday ? 'text-[#8A1F31] dark:text-[#E0596F]' : 'text-[#6E6468]'
                                }`}
                              >
                                {overdue ? 'OVERDUE Follow-up: ' : dueToday ? 'Follow-up TODAY: ' : 'Follow-up: '}
                                {lead.nextFollowUpDate}
                              </div>
                            )}

                            {lead.notes && (
                              <p className="text-[11px] text-[#6E6468] dark:text-neutral-300 line-clamp-2">
                                {lead.notes}
                              </p>
                            )}

                            {/* Quick Stage Select + Actions */}
                            <div className="pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B] space-y-2">
                              <select
                                value={lead.stage}
                                onChange={(e) => handleStageChange(lead, e.target.value as LeadStage)}
                                className="w-full text-[11px] font-bold px-2 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D]"
                              >
                                {LEAD_STAGES.map((st) => (
                                  <option key={st} value={st}>
                                    Move → {st}
                                  </option>
                                ))}
                              </select>
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingLead(lead)}
                                  className="px-2 py-1 rounded-lg text-[11px] font-bold border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] hover:bg-[#FAF5F4] dark:hover:bg-white/5 cursor-pointer"
                                >
                                  Edit / Notes
                                </button>
                                <a
                                  href={buildTelegramShareUrl(
                                    `Hi ${lead.fullName}! This is Heinfinity English following up on your ${lead.recommendedLevel || 'English'} inquiry.`,
                                    lead.phoneTelegram
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2 py-1 rounded-lg text-[11px] font-bold border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] hover:bg-[#FAF5F4] dark:hover:bg-white/5 inline-flex items-center gap-1"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  Telegram
                                </a>
                                {lead.stage !== 'Enrolled' && (
                                  <button
                                    type="button"
                                    onClick={() => openConvertModal(lead)}
                                    className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-[#8A1F31] text-white inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <UserPlus className="w-3 h-3" />
                                    Convert
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Table View */
        <div className="hq-card overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-t border-[#EFE5E3] dark:border-[#2E272B] dark:border-[#2E272B] bg-[#FFF2EC] dark:bg-[#1F1A1D]">
              <tr>
                <th className="p-3 font-semibold">Lead</th>
                <th className="p-3 font-semibold">Stage</th>
                <th className="p-3 font-semibold">Source / Ref</th>
                <th className="p-3 font-semibold">Level / Score</th>
                <th className="p-3 font-semibold">Follow-up</th>
                <th className="p-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B1B1F]/10 dark:divide-white/10">
              {filteredLeads.map((lead) => (
                <tr key={lead.id} className={isOverdue(lead) ? 'bg-[#C4342D]/10' : ''}>
                  <td className="p-3">
                    <div className="font-semibold">{lead.fullName}</div>
                    <div className="text-[#6E6468] dark:text-neutral-400">
                      {lead.phoneTelegram} · {countryCodeToFlag(lead.country || 'MM')}{' '}
                      {lead.countryName || 'Myanmar'}
                      {lead.city ? ` (${lead.city})` : ''}
                    </div>
                  </td>
                  <td className="p-3"><StatusChip label={lead.stage} /></td>
                  <td className="p-3">
                    <div className="font-semibold">{lead.source}</div>
                    {lead.referredByCode && <div className="text-[#8A1F31] font-mono font-bold">{lead.referredByCode}</div>}
                  </td>
                  <td className="p-3">
                    {lead.recommendedLevel || '—'}
                    {typeof lead.placementPct === 'number' && ` (${lead.placementPct}%)`}
                  </td>
                  <td className="p-3 font-bold">
                    <span className={isOverdue(lead) ? 'text-[#C4342D]' : ''}>
                      {lead.nextFollowUpDate || '—'}
                    </span>
                  </td>
                  <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                    <button type="button" onClick={() => setEditingLead(lead)} className="hq-btn-ghost text-xs py-1 px-2">Edit</button>
                    {lead.stage !== 'Enrolled' && (
                      <button type="button" onClick={() => openConvertModal(lead)} className="hq-btn-primary text-xs py-1 px-2.5">
                        Convert
                      </button>
                    )}
                    <button type="button" onClick={() => handleDeleteLead(lead)} className="p-1.5 text-[#C4342D] cursor-pointer" title="Delete">
                      <Trash2 className="w-3.5 h-3.5 inline" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Referral Tracking Leaderboard */}
      {referralStats.length > 0 && (
        <div className="hq-card p-5 space-y-3">
          <h3 className="font-heading text-base flex items-center gap-2">
            <Award className="w-5 h-5 text-[#8A1F31] dark:text-[#E0596F]" />
            Student Referral Tracking
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {referralStats.map((r) => (
              <div key={r.code} className="p-3.5 rounded-2xl bg-[#FFF2EC] dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between">
                <div>
                  <div className="font-semibold text-sm">{r.referrerName}</div>
                  <div className="text-xs font-mono font-bold text-[#8A1F31] dark:text-[#E0596F]">{r.code}</div>
                </div>
                <div className="text-right text-xs">
                  <div className="font-bold text-base tabular-nums">{r.count} leads</div>
                  <div className="text-[#2E8B57] font-bold">{r.enrolled} enrolled</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Lead Modal */}
      {editingLead && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEditedLead} className="hq-card max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-lg">Edit Lead · {editingLead.fullName}</h3>
              <button type="button" onClick={() => setEditingLead(null)} className="hq-btn-ghost p-1.5">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold block mb-1">Stage</label>
                <select
                  value={editingLead.stage}
                  onChange={(e) => setEditingLead({ ...editingLead, stage: e.target.value as LeadStage })}
                  className="hq-input text-xs"
                >
                  {LEAD_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">Next Follow-Up Date</label>
                <input
                  type="date"
                  value={editingLead.nextFollowUpDate || ''}
                  onChange={(e) => setEditingLead({ ...editingLead, nextFollowUpDate: e.target.value })}
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Phone / Telegram</label>
                <input
                  type="text"
                  value={editingLead.phoneTelegram}
                  onChange={(e) => setEditingLead({ ...editingLead, phoneTelegram: e.target.value })}
                  className="hq-input text-xs"
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Recommended Level</label>
                <input
                  type="text"
                  value={editingLead.recommendedLevel || ''}
                  onChange={(e) => setEditingLead({ ...editingLead, recommendedLevel: e.target.value })}
                  className="hq-input text-xs"
                />
              </div>
            </div>
            <div>
              <label className="font-bold text-xs block mb-1">CRM Notes</label>
              <textarea
                rows={4}
                value={editingLead.notes || ''}
                onChange={(e) => setEditingLead({ ...editingLead, notes: e.target.value })}
                className="hq-input text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingLead(null)} className="hq-btn-ghost text-xs">Cancel</button>
              <button type="submit" disabled={busy} className="hq-btn-primary text-xs">Save Lead</button>
            </div>
          </form>
        </div>
      )}

      {/* One-Click Convert Lead to Student + Enrollment + MMK Invoice Modal */}
      {convertingLead && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form onSubmit={handleConfirmConvert} className="hq-card max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-lg flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-[#2E8B57]" />
                Convert to Student
              </h3>
              <button type="button" onClick={() => setConvertingLead(null)} className="hq-btn-ghost p-1.5">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6E6468] dark:text-neutral-300">
              One click creates <strong>{convertingLead.fullName}</strong>’s student profile, active class enrollment, and first MMK invoice automatically!
            </p>
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold block mb-1">Assign Class Cohort *</label>
                <select
                  required
                  value={convertClassId}
                  onChange={(e) => setConvertClassId(e.target.value)}
                  className="hq-input text-xs"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      [{c.levelId}] {c.name} ({c.enrolledCount}/{c.capacity} seats)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">Tuition Fee (MMK)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={convertPriceMmk}
                    onChange={(e) => setConvertPriceMmk(Number(e.target.value) || 0)}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">Discount (MMK)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={convertDiscountMmk}
                    onChange={(e) => setConvertDiscountMmk(Number(e.target.value) || 0)}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">Price Plan Label</label>
                  <input
                    type="text"
                    value={convertPlan}
                    onChange={(e) => setConvertPlan(e.target.value)}
                    className="hq-input text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">Invoice Due Date</label>
                  <input
                    type="date"
                    value={convertDueDate}
                    onChange={(e) => setConvertDueDate(e.target.value)}
                    className="hq-input text-xs"
                  />
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FFF6E0] dark:bg-[#B7791F]/15 border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-between font-semibold">
                <span>Net First Invoice Total:</span>
                <span className="text-base text-[#8A1F31] tabular-nums">
                  {formatMmk(Math.max(0, convertPriceMmk - convertDiscountMmk))}
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConvertingLead(null)} className="hq-btn-ghost text-xs">Cancel</button>
              <button type="submit" disabled={busy} className="hq-btn-primary text-xs">
                {busy ? 'Converting...' : 'Confirm & Create Student + Invoice'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
