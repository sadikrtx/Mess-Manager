import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  buildYMD,
  getDaysInCalendarMonth,
  getMonthLabelShort,
  getWeekdayIndex,
  parseYMDParts,
} from '../lib/dateUtils';
import { usePreferences } from '../contexts/PreferencesContext';

interface MealDatePickerModalProps {
  open: boolean;
  selectedDate: string;
  todayYMD: string;
  onSelectDate: (ymd: string) => void;
  onClose: () => void;
}

const WEEKDAY_HEADERS_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র', 'শনি'] as const;
const WEEKDAY_HEADERS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const MealDatePickerModal: React.FC<MealDatePickerModalProps> = ({
  open,
  selectedDate,
  todayYMD,
  onSelectDate,
  onClose,
}) => {
  const { lang, t, bi } = usePreferences();
  const initialParts = parseYMDParts(selectedDate);
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);

  const cells = useMemo(() => {
    const firstYMD = buildYMD(viewYear, viewMonth, 1);
    const startOffset = getWeekdayIndex(firstYMD);
    const daysInMonth = getDaysInCalendarMonth(viewYear, viewMonth);

    const list: (string | null)[] = [];
    for (let i = 0; i < startOffset; i++) {
      list.push(null);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push(buildYMD(viewYear, viewMonth, d));
    }
    return list;
  }, [viewYear, viewMonth]);

  if (!open) return null;

  const weekdayHeaders = lang === 'en' ? WEEKDAY_HEADERS_EN : WEEKDAY_HEADERS_BN;

  const shiftMonth = (delta: number) => {
    const total = viewYear * 12 + (viewMonth - 1) + delta;
    const nextYear = Math.floor(total / 12);
    const nextMonth = ((total % 12) + 12) % 12 + 1;
    setViewYear(nextYear);
    setViewMonth(nextMonth);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bi('তারিখ বাছুন', 'Select date')}
      className="fixed inset-0 z-50 bg-black/45 px-4 flex items-center justify-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white border border-[#E3E9E4] shadow-soft p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E9E4]">
          <h2 className="text-base font-bold text-[#14201A]">
            {bi('তারিখ বাছুন', 'Select date')}
          </h2>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="w-9 h-9 rounded-xl text-[#5B6B62] hover:bg-[#F7F8F5] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Month Navigation */}
        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            aria-label={bi('আগের মাস', 'Previous month')}
            onClick={() => shiftMonth(-1)}
            className="w-10 h-10 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] flex items-center justify-center text-[#14201A] cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <span className="text-base font-bold text-[#14201A] tabular-nums">
            {getMonthLabelShort(viewYear, viewMonth)}
          </span>

          <button
            type="button"
            aria-label={bi('পরের মাস', 'Next month')}
            onClick={() => shiftMonth(1)}
            className="w-10 h-10 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] flex items-center justify-center text-[#14201A] cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* Weekday Headers */}
        <div className="mt-4 grid grid-cols-7 gap-1 text-center">
          {weekdayHeaders.map((wd) => (
            <div key={wd} className="text-[11px] font-semibold text-[#5B6B62] py-1">
              {wd}
            </div>
          ))}
        </div>

        {/* Days Grid */}
        <div className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((ymd, idx) => {
            if (!ymd) {
              return <div key={`empty-${idx}`} className="h-10" />;
            }
            const dayNum = parseYMDParts(ymd).day;
            const isSelected = ymd === selectedDate;
            const isToday = ymd === todayYMD;

            return (
              <button
                key={ymd}
                type="button"
                onClick={() => {
                  onSelectDate(ymd);
                  onClose();
                }}
                className={`h-10 rounded-xl text-sm font-semibold tabular-nums flex flex-col items-center justify-center transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#0B5D3B] text-white'
                    : isToday
                      ? 'bg-[#EAF4EE] text-[#0B5D3B] font-bold'
                      : 'text-[#14201A] hover:bg-[#F7F8F5]'
                }`}
              >
                <span>{dayNum}</span>
                {isToday && !isSelected && (
                  <span className="w-1 h-1 rounded-full bg-[#0B5D3B] mt-0.5" />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-4 pt-3 border-t border-[#E3E9E4] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onSelectDate(todayYMD);
              onClose();
            }}
            className="min-h-[42px] px-4 rounded-xl bg-[#EAF4EE] hover:bg-[#D9ECE1] text-[#0B5D3B] text-sm font-semibold cursor-pointer"
          >
            {bi('আজকের তারিখ', 'Today')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] text-sm font-semibold cursor-pointer"
          >
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
};
