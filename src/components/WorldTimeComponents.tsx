import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarPlus,
  Check,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  Globe,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import { UserProfile } from '../types/hq';
import {
  buildGoogleCalendarUrl,
  computeSessionReminders,
  countryCodeToFlag,
  DEFAULT_SCHOOL_TIMEZONE,
  detectBrowserTimeZone,
  downloadSessionIcs,
  findCountryByCode,
  formatSessionLocalTime,
  getCityLabelForTimeZone,
  getSchoolTimeZoneLabel,
  getTimeZoneOffsetSummary,
  normalizeTimeZone,
  suggestCountryFromTimeZone,
  WORLD_COUNTRIES,
  WorldCountry,
} from '../utils/worldTime';

// ==========================================
// 1. Searchable All-Countries + Multi-Zone City Selector
// ==========================================

export interface CountryTimeZoneValue {
  country: string; // ISO-2
  countryName: string;
  timeZone: string; // IANA
}

interface CountryTimeZoneSelectorProps {
  value: CountryTimeZoneValue;
  onChange: (next: CountryTimeZoneValue) => void;
  label?: string;
  compact?: boolean;
  hideLabel?: boolean;
  className?: string;
}

export const CountryTimeZoneSelector: React.FC<CountryTimeZoneSelectorProps> = ({
  value,
  onChange,
  label = 'Country & time zone',
  compact = false,
  hideLabel = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selectedCountry: WorldCountry = useMemo(() => {
    return (
      findCountryByCode(value.country) ||
      suggestCountryFromTimeZone(value.timeZone).country ||
      WORLD_COUNTRIES[0]
    );
  }, [value.country, value.timeZone]);

  const filteredCountries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return WORLD_COUNTRIES;
    return WORLD_COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.timeZones.some(
          (tz) => tz.city.toLowerCase().includes(q) || tz.tz.toLowerCase().includes(q)
        )
    );
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  const handleSelectCountry = (c: WorldCountry) => {
    const matchingTz = c.timeZones.find((t) => t.tz === value.timeZone)?.tz || c.defaultTimeZone;
    onChange({
      country: c.code,
      countryName: c.name,
      timeZone: matchingTz,
    });
    setOpen(false);
    setQuery('');
  };

  const hasMultipleZones = selectedCountry.timeZones.length > 1;
  const activeCity = getCityLabelForTimeZone(value.timeZone);
  const offsetSummary = getTimeZoneOffsetSummary(value.timeZone);

  return (
    <div ref={containerRef} className={`space-y-2 ${className}`}>
      {!hideLabel && (
        <label className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
          {label}
        </label>
      )}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`w-full rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-left flex items-center justify-between gap-2 transition-colors hover:border-[#8A1F31]/50 cursor-pointer ${
            compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-sm'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="text-base leading-none shrink-0" aria-hidden="true">
              {selectedCountry.flag}
            </span>
            <span className="font-medium text-[#1F1A1C] dark:text-[#F4EDEF] truncate">
              {selectedCountry.name}
            </span>
            <span className="text-xs text-[#6E6468] dark:text-[#A99EA2] truncate">
              · {activeCity} ({offsetSummary})
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[#9A8F93] shrink-0 transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        </button>

        {open && (
          <div className="absolute left-0 right-0 mt-1.5 z-50 rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] shadow-[0_14px_36px_rgba(31,26,28,0.16)] overflow-hidden">
            <div className="p-2 border-b border-[#EFE5E3] dark:border-[#2E272B] bg-[#FCF8F7] dark:bg-[#181417]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#9A8F93] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search any country or city (e.g. Japan, Bangkok, USA)..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs focus:outline-none focus:border-[#8A1F31]"
                />
              </div>
            </div>
            <div className="max-h-60 overflow-y-auto divide-y divide-[#F6EFED] dark:divide-[#262023]">
              {filteredCountries.length === 0 ? (
                <div className="p-4 text-center text-xs text-[#6E6468]">
                  No countries match “{query}”.
                </div>
              ) : (
                filteredCountries.map((c) => {
                  const isSelected = c.code === selectedCountry.code;
                  return (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => handleSelectCountry(c)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#F9ECEE] dark:bg-[#E0596F]/15 text-[#8A1F31] dark:text-[#FF9EB0] font-semibold'
                          : 'hover:bg-[#FAF5F4] dark:hover:bg-white/5 text-[#1F1A1C] dark:text-[#F4EDEF]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="text-base leading-none shrink-0">{c.flag}</span>
                        <span className="truncate">{c.name}</span>
                        {c.timeZones.length > 1 && (
                          <span className="text-[10px] text-[#9A8F93] shrink-0">
                            ({c.timeZones.length} zones)
                          </span>
                        )}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Automatic second dropdown for multi-timezone countries */}
      {hasMultipleZones && (
        <div>
          <label className="block text-[11px] font-medium text-[#6E6468] dark:text-[#A99EA2] mb-1">
            City / time zone in {selectedCountry.name}
          </label>
          <select
            value={
              selectedCountry.timeZones.some((t) => t.tz === value.timeZone)
                ? value.timeZone
                : selectedCountry.defaultTimeZone
            }
            onChange={(e) =>
              onChange({
                country: selectedCountry.code,
                countryName: selectedCountry.name,
                timeZone: e.target.value,
              })
            }
            className={`hq-input w-full ${compact ? 'text-xs py-1.5' : 'text-xs py-2'}`}
          >
            {selectedCountry.timeZones.map((tzOpt) => (
              <option key={tzOpt.tz} value={tzOpt.tz}>
                {tzOpt.label} ({getTimeZoneOffsetSummary(tzOpt.tz)})
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
};

// ==========================================
// 2. First Sign-In Auto-Detect Confirmation Banner
// ==========================================

interface FirstSignInTimeZoneBannerProps {
  profile: UserProfile;
  onConfirm: (next: CountryTimeZoneValue) => Promise<void> | void;
}

export const FirstSignInTimeZoneBanner: React.FC<FirstSignInTimeZoneBannerProps> = ({
  profile,
  onConfirm,
}) => {
  const detectedTz = useMemo(
    () => normalizeTimeZone(profile.timeZone || detectBrowserTimeZone()),
    [profile.timeZone]
  );
  const suggested = useMemo(() => suggestCountryFromTimeZone(detectedTz), [detectedTz]);

  const initialCountry = findCountryByCode(profile.country) || suggested.country;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<CountryTimeZoneValue>({
    country: initialCountry.code,
    countryName: initialCountry.name,
    timeZone: detectedTz,
  });

  if (profile.timeZoneConfirmed) return null;

  const displayCity = getCityLabelForTimeZone(draft.timeZone);
  const displayFlag = countryCodeToFlag(draft.country);

  const handleSave = async (val: CountryTimeZoneValue) => {
    setSaving(true);
    try {
      await onConfirm(val);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#342A2E] bg-[#FFF2EC] dark:bg-[#231B1E] px-4 py-3.5 shadow-[0_4px_16px_rgba(138,31,49,0.06)]">
      {!editing ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#1F1A1D] border border-[#EFE5E3] dark:border-[#2E272B] flex items-center justify-center shrink-0 text-lg">
              {displayFlag}
            </div>
            <div className="text-xs sm:text-sm text-[#1F1A1C] dark:text-[#F4EDEF]">
              <span className="font-semibold">
                We think you are in {draft.countryName} ({displayCity} time).
              </span>{' '}
              <span className="text-[#6E6468] dark:text-[#B4A9AD]">
                Correct? All class times and reminders will show in your local time.
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(draft)}
              className="hq-btn-primary text-xs py-2 px-3.5"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Saving…' : 'Yes'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="hq-btn-secondary text-xs py-2 px-3.5"
            >
              Change
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[#8A1F31]" />
              Choose your country & time zone
            </div>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-xs text-[#6E6468] hover:text-[#1F1A1C] cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-9">
              <CountryTimeZoneSelector value={draft} onChange={setDraft} compact hideLabel />
            </div>
            <div className="sm:col-span-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(draft)}
                className="hq-btn-primary w-full text-xs py-2.5"
              >
                {saving ? 'Saving…' : 'Save local time'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// 3. Profile Country & Time Zone Modal (Anytime Change)
// ==========================================

interface ProfileTimeZoneModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  onSave: (next: CountryTimeZoneValue & { city?: string }) => Promise<void> | void;
}

export const ProfileTimeZoneModal: React.FC<ProfileTimeZoneModalProps> = ({
  open,
  onClose,
  profile,
  onSave,
}) => {
  const defaultTz = normalizeTimeZone(profile.timeZone || detectBrowserTimeZone());
  const defaultCountry =
    findCountryByCode(profile.country) || suggestCountryFromTimeZone(defaultTz).country;

  const [value, setValue] = useState<CountryTimeZoneValue>({
    country: defaultCountry.code,
    countryName: defaultCountry.name,
    timeZone: defaultTz,
  });
  const [city, setCity] = useState(profile.city || getCityLabelForTimeZone(defaultTz));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const tz = normalizeTimeZone(profile.timeZone || detectBrowserTimeZone());
    const c = findCountryByCode(profile.country) || suggestCountryFromTimeZone(tz).country;
    setValue({ country: c.code, countryName: c.name, timeZone: tz });
    setCity(profile.city || getCityLabelForTimeZone(tz));
  }, [open, profile.country, profile.timeZone, profile.city]);

  if (!open) return null;

  const handleUseDetected = () => {
    const detected = detectBrowserTimeZone();
    const { country, tzOption } = suggestCountryFromTimeZone(detected);
    setValue({ country: country.code, countryName: country.name, timeZone: tzOption.tz });
    setCity(tzOption.city);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ ...value, city: city.trim() || getCityLabelForTimeZone(value.timeZone) });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] shadow-[0_20px_50px_rgba(31,26,28,0.18)] p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-heading text-lg font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex items-center gap-2">
              <Globe className="w-5 h-5 text-[#8A1F31]" />
              Your country & time zone
            </h3>
            <p className="text-xs text-[#6E6468] dark:text-[#A99EA2] mt-0.5">
              Every class time, deadline, quiz window, and reminder updates automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#6E6468] hover:bg-[#FAF5F4] dark:hover:bg-white/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <CountryTimeZoneSelector
          value={value}
          onChange={(next) => {
            setValue(next);
            setCity(getCityLabelForTimeZone(next.timeZone));
          }}
        />

        <div>
          <label className="block text-xs font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] mb-1">
            City (optional)
          </label>
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Yangon, Bangkok, Tokyo, New York"
            className="hq-input text-xs"
          />
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[#EFE5E3] dark:border-[#2E272B]">
          <button
            type="button"
            onClick={handleUseDetected}
            className="text-xs font-medium text-[#8A1F31] dark:text-[#E0596F] hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5" />
            Auto-detect my time zone
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="hq-btn-ghost text-xs py-2 px-3">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="hq-btn-primary text-xs py-2 px-4">
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

// ==========================================
// 4. Add-to-Calendar Buttons (Google Calendar + .ics)
// ==========================================

interface AddToCalendarButtonsProps {
  uid?: string;
  title: string;
  description?: string;
  location?: string;
  startAtUtc: string;
  endAtUtc: string;
  timeZone: string;
  compact?: boolean;
}

export const AddToCalendarButtons: React.FC<AddToCalendarButtonsProps> = ({
  uid,
  title,
  description,
  location,
  startAtUtc,
  endAtUtc,
  timeZone,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const gcalUrl = useMemo(
    () =>
      buildGoogleCalendarUrl({
        uid,
        title,
        description,
        location,
        startAtUtc,
        endAtUtc,
        timeZone,
      }),
    [uid, title, description, location, startAtUtc, endAtUtc, timeZone]
  );

  const handleDownloadIcs = () => {
    downloadSessionIcs({
      uid,
      title,
      description,
      location,
      startAtUtc,
      endAtUtc,
      timeZone,
    });
    setOpen(false);
  };

  if (compact) {
    return (
      <div className="relative inline-block">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="px-2.5 py-1.5 rounded-lg border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[11px] font-medium text-[#4E464A] dark:text-[#D5CBD0] hover:border-[#8A1F31] hover:text-[#8A1F31] inline-flex items-center gap-1 cursor-pointer"
        >
          <CalendarPlus className="w-3.5 h-3.5" />
          Add to calendar
        </button>
        {open && (
          <div className="absolute right-0 mt-1.5 w-48 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] shadow-[0_12px_28px_rgba(31,26,28,0.14)] p-1.5 z-40 space-y-1">
            <a
              href={gcalUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className="w-full px-2.5 py-2 rounded-lg text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center justify-between gap-2"
            >
              <span>Google Calendar</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#8A1F31]" />
            </a>
            <button
              type="button"
              onClick={handleDownloadIcs}
              className="w-full px-2.5 py-2 rounded-lg text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] hover:bg-[#FAF5F4] dark:hover:bg-white/5 flex items-center justify-between gap-2 cursor-pointer"
            >
              <span>Apple / Outlook (.ics)</span>
              <Download className="w-3.5 h-3.5 text-[#8A1F31]" />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={gcalUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="px-3 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31] hover:text-[#8A1F31] inline-flex items-center gap-1.5 transition-colors"
      >
        <CalendarPlus className="w-3.5 h-3.5 text-[#8A1F31]" />
        Google Calendar
      </a>
      <button
        type="button"
        onClick={handleDownloadIcs}
        className="px-3 py-1.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-xs font-medium text-[#1F1A1C] dark:text-[#F4EDEF] hover:border-[#8A1F31] hover:text-[#8A1F31] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 text-[#8A1F31]" />
        Download .ics
      </button>
    </div>
  );
};

// ==========================================
// 5. Session Local Time Display Block
// ==========================================

interface SessionLocalTimeDisplayProps {
  startAtUtc?: string | unknown;
  endAtUtc?: string | unknown;
  date?: string;
  startTimeMmt?: string;
  endTimeMmt?: string;
  durationMinutes?: number;
  sourceTimeZone?: string;
  targetTimeZone: string;
  schoolTimeZone?: string;
  contextLabel?: string; // e.g. "your time", "student's time", "Myanmar time"
  showReminders?: boolean;
  showCalendarButtons?: boolean;
  eventTitle?: string;
  eventDescription?: string;
  eventLocation?: string;
  eventUid?: string;
  compactCalendar?: boolean;
}

export const SessionLocalTimeDisplay: React.FC<SessionLocalTimeDisplayProps> = ({
  startAtUtc,
  endAtUtc,
  date,
  startTimeMmt,
  endTimeMmt,
  durationMinutes,
  sourceTimeZone,
  targetTimeZone,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  contextLabel = 'your time',
  showReminders = false,
  showCalendarButtons = false,
  eventTitle,
  eventDescription,
  eventLocation,
  eventUid,
  compactCalendar = true,
}) => {
  const formatted = useMemo(
    () =>
      formatSessionLocalTime({
        startAtUtc,
        endAtUtc,
        date,
        startTimeMmt,
        endTimeMmt,
        durationMinutes,
        sourceTimeZone,
        targetTimeZone,
        schoolTimeZone,
        contextLabel,
      }),
    [
      startAtUtc,
      endAtUtc,
      date,
      startTimeMmt,
      endTimeMmt,
      durationMinutes,
      sourceTimeZone,
      targetTimeZone,
      schoolTimeZone,
      contextLabel,
    ]
  );

  const reminders = useMemo(
    () => (showReminders ? computeSessionReminders(formatted.startAtUtc, targetTimeZone) : null),
    [showReminders, formatted.startAtUtc, targetTimeZone]
  );

  const sameAsSchool = normalizeTimeZone(targetTimeZone) === normalizeTimeZone(schoolTimeZone);

  return (
    <div className="space-y-1">
      <div className="text-sm font-semibold text-[#1F1A1C] dark:text-[#F4EDEF] flex flex-wrap items-center gap-1.5">
        <Clock className="w-3.5 h-3.5 text-[#8A1F31] dark:text-[#E0596F] shrink-0" />
        <span>{formatted.primary}</span>
      </div>
      {!sameAsSchool && (
        <div className="text-[11px] text-[#6E6468] dark:text-[#A99EA2] pl-5">
          {formatted.schoolSecondary}
          {formatted.dateShifted && (
            <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-[#FFF6E0] dark:bg-[#B7791F]/20 text-[#8F5B14] dark:text-[#FFD23F] font-medium">
              Date differs ({formatted.localDateShort} in {formatted.cityLabel})
            </span>
          )}
        </div>
      )}
      {reminders && (
        <div className="text-[11px] text-[#6E6468] dark:text-[#A99EA2] pl-5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="inline-flex items-center gap-1">
            <Bell className="w-3 h-3 text-[#8A1F31]" />
            24h reminder: {reminders.reminder24hLocal}
          </span>
          <span>1h reminder: {reminders.reminder1hLocal}</span>
        </div>
      )}
      {showCalendarButtons && eventTitle && (
        <div className="pt-1 pl-5">
          <AddToCalendarButtons
            uid={eventUid}
            title={eventTitle}
            description={eventDescription}
            location={eventLocation}
            startAtUtc={formatted.startAtUtc}
            endAtUtc={formatted.endAtUtc}
            timeZone={targetTimeZone}
            compact={compactCalendar}
          />
        </div>
      )}
    </div>
  );
};

// ==========================================
// 6. Owner / Admin Top-Bar Time Zone Display Switcher
// ==========================================

export type AdminTimeDisplayMode = 'school' | 'mine' | 'student';

interface AdminTimeZoneSwitcherProps {
  mode: AdminTimeDisplayMode;
  onModeChange: (mode: AdminTimeDisplayMode) => void;
  selectedStudentId: string;
  onStudentIdChange: (studentId: string) => void;
  students: UserProfile[];
  schoolTimeZone?: string;
  myTimeZone: string;
}

export const AdminTimeZoneSwitcher: React.FC<AdminTimeZoneSwitcherProps> = ({
  mode,
  onModeChange,
  selectedStudentId,
  onStudentIdChange,
  students,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
  myTimeZone,
}) => {
  const schoolLabel = getSchoolTimeZoneLabel(schoolTimeZone);
  const myCity = getCityLabelForTimeZone(myTimeZone);

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-[#6E6468] dark:text-[#A99EA2] font-medium inline-flex items-center gap-1">
        <Globe className="w-3.5 h-3.5 text-[#8A1F31]" />
        Show times in:
      </span>
      <div className="inline-flex rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] p-0.5">
        {(
          [
            { id: 'school', label: schoolLabel === 'Myanmar time' ? 'Myanmar time' : schoolLabel },
            { id: 'mine', label: `My time (${myCity})` },
            { id: 'student', label: "Student's time" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onModeChange(opt.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              mode === opt.id
                ? 'bg-[#8A1F31] text-white'
                : 'text-[#5C5256] dark:text-[#C4B9BD] hover:bg-[#FAF5F4] dark:hover:bg-white/5'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {mode === 'student' && (
        <select
          value={selectedStudentId}
          onChange={(e) => onStudentIdChange(e.target.value)}
          className="h-8 px-2.5 rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] text-[11px] font-medium text-[#1F1A1C] dark:text-[#F4EDEF]"
          aria-label="Select student for local time preview"
        >
          {students.map((s) => {
            const tz = normalizeTimeZone(s.timeZone || DEFAULT_SCHOOL_TIMEZONE);
            const flag = countryCodeToFlag(s.country || 'MM');
            const city = getCityLabelForTimeZone(tz);
            return (
              <option key={s.uid} value={s.uid}>
                {flag} {s.displayName} ({city})
              </option>
            );
          })}
        </select>
      )}
    </div>
  );
};

// ==========================================
// 7. Public Visitor "Show times for: [country/city]" Bar
// ==========================================

interface PublicVisitorTimeZoneBarProps {
  value: CountryTimeZoneValue;
  onChange: (next: CountryTimeZoneValue) => void;
  schoolTimeZone?: string;
}

export const PublicVisitorTimeZoneBar: React.FC<PublicVisitorTimeZoneBarProps> = ({
  value,
  onChange,
  schoolTimeZone = DEFAULT_SCHOOL_TIMEZONE,
}) => {
  const city = getCityLabelForTimeZone(value.timeZone);
  const offset = getTimeZoneOffsetSummary(value.timeZone);
  const sameAsSchool = normalizeTimeZone(value.timeZone) === normalizeTimeZone(schoolTimeZone);

  return (
    <div className="rounded-2xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white dark:bg-[#1F1A1D] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 text-xs">
        <div className="w-8 h-8 rounded-xl bg-[#FFF2EC] dark:bg-[#2A2024] flex items-center justify-center shrink-0">
          <Globe className="w-4 h-4 text-[#8A1F31] dark:text-[#E0596F]" />
        </div>
        <div>
          <div className="font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
            Show times for {countryCodeToFlag(value.country)} {value.countryName} ({city} · {offset})
          </div>
          <div className="text-[11px] text-[#6E6468] dark:text-[#A99EA2]">
            {sameAsSchool
              ? 'All live classes are scheduled in Myanmar time (Asia/Yangon).'
              : `Auto-converted from ${getSchoolTimeZoneLabel(schoolTimeZone)} to your local time.`}
          </div>
        </div>
      </div>
      <div className="w-full sm:w-72">
        <CountryTimeZoneSelector value={value} onChange={onChange} compact hideLabel />
      </div>
    </div>
  );
};

// ==========================================
// 8. Owner Dashboard "Students by Country" Chart Card
// ==========================================

interface StudentsByCountryChartProps {
  students: UserProfile[];
  activeCountryCode?: string;
  onSelectCountry?: (countryCode: string) => void;
}

export const StudentsByCountryChart: React.FC<StudentsByCountryChartProps> = ({
  students,
  activeCountryCode = 'ALL',
  onSelectCountry,
}) => {
  const breakdown = useMemo(() => {
    const counts = new Map<string, { code: string; name: string; flag: string; count: number }>();
    for (const stu of students) {
      const code = (stu.country || 'MM').toUpperCase();
      const countryObj = findCountryByCode(code);
      const name = stu.countryName || countryObj?.name || 'Myanmar';
      const flag = countryCodeToFlag(code);
      const prev = counts.get(code) || { code, name, flag, count: 0 };
      prev.count += 1;
      counts.set(code, prev);
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count);
  }, [students]);

  const total = Math.max(1, students.length);

  return (
    <div className="hq-card p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="font-heading text-sm font-semibold flex items-center gap-2 text-[#1F1A1C] dark:text-[#F4EDEF]">
          <Globe className="w-4 h-4 text-[#8A1F31]" />
          Students by Country ({breakdown.length})
        </div>
        {activeCountryCode !== 'ALL' && onSelectCountry && (
          <button
            type="button"
            onClick={() => onSelectCountry('ALL')}
            className="text-[11px] font-medium text-[#8A1F31] hover:underline cursor-pointer"
          >
            Clear filter
          </button>
        )}
      </div>

      {breakdown.length === 0 ? (
        <div className="text-xs text-[#6E6468] py-4">No students recorded yet.</div>
      ) : (
        <div className="space-y-2.5 pt-1">
          {breakdown.map((row) => {
            const pct = Math.round((row.count / total) * 100);
            const selected = activeCountryCode === row.code;
            return (
              <button
                key={row.code}
                type="button"
                onClick={() => onSelectCountry?.(selected ? 'ALL' : row.code)}
                className={`w-full text-left space-y-1 text-xs p-2 rounded-xl transition-colors ${
                  onSelectCountry ? 'cursor-pointer hover:bg-[#FAF5F4] dark:hover:bg-white/5' : 'cursor-default'
                } ${selected ? 'bg-[#F9ECEE] dark:bg-[#E0596F]/15' : ''}`}
              >
                <div className="flex items-center justify-between font-medium">
                  <span className="flex items-center gap-2">
                    <span className="text-base leading-none">{row.flag}</span>
                    <span className="text-[#1F1A1C] dark:text-[#F4EDEF]">{row.name}</span>
                  </span>
                  <span className="tabular-nums font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
                    {row.count} ({pct}%)
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-[#EFE5E3] dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#8A1F31] dark:bg-[#E0596F] transition-all"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
