import React from 'react';
import { CheckCircle2, Circle, ChevronRight, Sparkles, EyeOff, Eye } from 'lucide-react';
import {
  ClassCohort,
  FinanceSettings,
  GeneralSettings,
  Level,
  PricePlan,
  Quiz,
  RoleInvite,
  UserProfile,
} from '../types/hq';

export interface SetupChecklistProps {
  generalSettings: GeneralSettings;
  levels: Level[];
  pricePlans: PricePlan[];
  financeSettings: FinanceSettings;
  classes: ClassCohort[];
  quizzes: Quiz[];
  users: UserProfile[];
  roles: RoleInvite[];
  dismissed: boolean;
  onToggleDismiss: (next: boolean) => void;
  onJump: (stepKey: string) => void;
}

export function OwnerSetupChecklist({
  generalSettings,
  levels,
  pricePlans,
  financeSettings,
  classes,
  quizzes,
  users,
  roles,
  dismissed,
  onToggleDismiss,
  onJump,
}: SetupChecklistProps) {
  const hasTeacher =
    users.some((u) => u.role === 'teacher') || roles.some((r) => r.role === 'teacher');

  const steps = [
    {
      key: 'profile',
      label: 'School profile',
      detail: 'Confirm school name, tagline, and Yangon timezone',
      done: Boolean(generalSettings.schoolName?.trim() && generalSettings.timezone),
    },
    {
      key: 'levels',
      label: 'Levels',
      detail: `${levels.length} CEFR level(s) ready (A1–C1)`,
      done: levels.length > 0,
    },
    {
      key: 'plans',
      label: 'Price plans',
      detail: `${pricePlans.length} tuition plan(s) set in MMK`,
      done: pricePlans.length > 0,
    },
    {
      key: 'payments',
      label: 'Payment methods',
      detail: `${financeSettings.paymentMethods.length} Myanmar method(s) (KBZPay, WavePay, Bank)`,
      done: financeSettings.paymentMethods.length > 0,
    },
    {
      key: 'class',
      label: 'First class',
      detail: `${classes.length} class cohort(s) created`,
      done: classes.length > 0,
    },
    {
      key: 'quiz',
      label: 'First quiz',
      detail: `${quizzes.length} quiz(zes) published`,
      done: quizzes.length > 0,
    },
    {
      key: 'teachers',
      label: 'Invite teachers',
      detail: hasTeacher ? 'Teacher team invited' : 'Add a paid or volunteer co-teacher',
      done: hasTeacher,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const pct = Math.round((completedCount / steps.length) * 100);

  if (dismissed) {
    return (
      <div className="flex items-center justify-between rounded-2xl border border-black/10 bg-white px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-bold text-[#1F1A1C]/75">
          <Sparkles className="h-4 w-4 text-[#8A1F31]" />
          <span>
            School setup checklist: {completedCount} of {steps.length} complete ({pct}%)
          </span>
        </div>
        <button
          type="button"
          onClick={() => onToggleDismiss(false)}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-[#8A1F31] hover:bg-[#FFF2EC] cursor-pointer"
        >
          <Eye className="h-3.5 w-3.5" />
          Show checklist
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[#8A1F31]/15 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#8A1F31] text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            <h3 className="font-display text-base font-semibold text-[#1F1A1C]">
              School Setup Checklist
            </h3>
            <span className="rounded-md bg-[#FFF2EC] px-2 py-0.5 text-xs font-bold text-[#8A1F31]">
              {completedCount}/{steps.length} done
            </span>
          </div>
          <p className="mt-1 text-xs text-[#1F1A1C]/65">
            Follow these 7 quick steps to launch Heinfinity English. Click any step to open or update it.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onToggleDismiss(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 px-3 py-2 text-xs font-bold text-[#1F1A1C]/70 hover:bg-black/5 cursor-pointer"
        >
          <EyeOff className="h-3.5 w-3.5" />
          Hide
        </button>
      </div>

      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#FFF2EC]">
        <div
          className="h-full rounded-full bg-[#8A1F31] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {steps.map((step, idx) => (
          <button
            key={step.key}
            type="button"
            onClick={() => onJump(step.key)}
            className={`group flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition cursor-pointer ${
              step.done
                ? 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50'
                : 'border-black/10 bg-[#FFF2EC]/40 hover:border-[#8A1F31]/40 hover:bg-[#FFF2EC]'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              {step.done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-[#8A1F31]/50 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#1F1A1C]">
                  {idx + 1}. {step.label}
                </p>
                <p className="mt-0.5 text-[11px] text-[#1F1A1C]/65 line-clamp-2">{step.detail}</p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-[#1F1A1C]/35 group-hover:text-[#8A1F31] mt-0.5" />
          </button>
        ))}
      </div>
    </div>
  );
}
