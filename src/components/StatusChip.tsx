import React from 'react';

type Tone = 'success' | 'danger' | 'warning' | 'crimson' | 'neutral' | 'gold';

const TONE_MAP: Record<Tone, { pill: string; dot: string }> = {
  success: {
    pill: 'bg-[#E8F5EE] text-[#1F6A41] dark:bg-[#2E8B57]/20 dark:text-[#7BE0A8]',
    dot: 'bg-[#2E8B57]',
  },
  danger: {
    pill: 'bg-[#FCEBEA] text-[#A42620] dark:bg-[#C4342D]/20 dark:text-[#FF948E]',
    dot: 'bg-[#C4342D]',
  },
  warning: {
    pill: 'bg-[#FFF6E0] text-[#8F5B14] dark:bg-[#B7791F]/25 dark:text-[#FFD23F]',
    dot: 'bg-[#B7791F]',
  },
  crimson: {
    pill: 'bg-[#F9ECEE] text-[#8A1F31] dark:bg-[#E0596F]/20 dark:text-[#FF9EB0]',
    dot: 'bg-[#8A1F31] dark:bg-[#E0596F]',
  },
  gold: {
    pill: 'bg-[#FFF6E0] text-[#8F5B14] dark:bg-[#FFD23F]/20 dark:text-[#FFD23F]',
    dot: 'bg-[#D69E2E]',
  },
  neutral: {
    pill: 'bg-[#F3EEEC] text-[#5C5256] dark:bg-white/10 dark:text-[#D5CBD0]',
    dot: 'bg-[#9A8F93]',
  },
};

export function inferStatusTone(status: string): Tone {
  const s = status.toLowerCase();
  if (
    [
      'active',
      'online',
      'present',
      'attended',
      'done',
      'completed',
      'paid',
      'accepted',
      'verified',
      'live',
      'live now',
      'valid',
      'confirmed',
      'enrolled',
      'approved',
      'available',
      'published',
    ].includes(s)
  )
    return 'success';
  if (
    [
      'absent',
      'missed',
      'dropped',
      'overdue',
      'expired',
      'at risk',
      'cancelled',
      'inactive',
      'rejected',
      'revoked',
      'lost',
      'declined',
      'suspended',
    ].includes(s)
  )
    return 'danger';
  if (
    [
      'late',
      'pending',
      'pending payment',
      'waitlisted',
      'waitlist',
      'waiting',
      'paused',
      'upcoming',
      'starting soon',
      'offered',
      'offer sent',
      'unpaid',
      'proof submitted',
      'partially paid',
      'trial booked',
      'booked',
      'draft',
    ].includes(s)
  )
    return 'warning';
  if (['owner', 'admin', 'today', 'refunded', 'new inquiry', 'placement test done'].includes(s))
    return 'crimson';
  if (['teacher', 'volunteer', 'trial attended'].includes(s)) return 'gold';
  return 'neutral';
}

export const StatusChip: React.FC<{
  label: string;
  tone?: Tone;
  showDot?: boolean;
  className?: string;
}> = ({ label, tone, showDot = true, className = '' }) => {
  const resolved = tone ?? inferStatusTone(label);
  const styles = TONE_MAP[resolved];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 ${styles.pill} ${className}`}
    >
      {showDot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${styles.dot}`} aria-hidden="true" />}
      {label}
    </span>
  );
};
