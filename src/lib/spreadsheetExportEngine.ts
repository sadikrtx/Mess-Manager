import * as XLSX from 'xlsx';
import type { MessMonthRange } from './dateUtils';
import type { BazarEntry } from './bazarEngine';
import {
  getDepositMethodLabel,
  getFixedCostTitle,
  getPaidFromLabel,
  getSplitRuleLabel,
  type DepositEntry,
  type FixedCostEntry,
} from './financeEngine';
import type { HisabComputationResult, MemberHisabRow } from './hisabEngine';
import { roundHalfUpTaka } from './hisabEngine';
import {
  computeEntryTotalWeight,
  type MealEntry,
  type MealSettings,
} from './mealEngine';
import type { MessMember } from './messService';

export type ExportLanguage = 'bn' | 'en';
export type ExportScope = 'full' | 'own';

export interface SpreadsheetExportInput {
  messName: string;
  monthRange: MessMonthRange;
  isClosedMonth: boolean;
  hisab: HisabComputationResult;
  mealSettings: MealSettings;
  members: ReadonlyArray<MessMember>;
  mealEntriesByKey: ReadonlyMap<string, MealEntry>;
  bazarUpToMonth: ReadonlyArray<BazarEntry>;
  depositsUpToMonth: ReadonlyArray<DepositEntry>;
  fixedCostsUpToMonth: ReadonlyArray<FixedCostEntry>;
  lang: ExportLanguage;
  scope: ExportScope;
  /** Required when scope === 'own' so only the current member's rows are exported. */
  ownMemberId?: string | null;
}

export type SpreadsheetCell = string | number;

export interface ExportSheetTab {
  title: string;
  rows: SpreadsheetCell[][];
}

export interface SpreadsheetWorkbookData {
  filenameBase: string;
  title: string;
  sheets: ExportSheetTab[];
}

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

/** Prevents spreadsheet apps from evaluating untrusted user text as formulas. */
export function escapeCsvCell(value: SpreadsheetCell): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  const raw = String(value ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

function memberIdMatches(
  candidateId: string,
  targetId: string,
  aliasByMemberId: ReadonlyMap<string, string>
): boolean {
  if (!candidateId || !targetId) return false;
  if (candidateId === targetId) return true;
  const resolved = aliasByMemberId.get(candidateId);
  return resolved === targetId;
}

function balanceStatusText(row: MemberHisabRow, lang: ExportLanguage): string {
  if (row.balance > 0) return lang === 'bn' ? 'পাবে' : 'Will get';
  if (row.balance < 0) return lang === 'bn' ? 'দিবে' : 'Will pay';
  return lang === 'bn' ? 'হিসাব মিলেছে' : 'Settled';
}

function bazarStatusText(status: BazarEntry['status'], lang: ExportLanguage): string {
  if (lang === 'bn') {
    if (status === 'approved') return 'অনুমোদিত';
    if (status === 'pending') return 'অপেক্ষমাণ';
    if (status === 'rejected') return 'প্রত্যাখ্যাত';
    return 'বাতিল';
  }
  if (status === 'approved') return 'Approved';
  if (status === 'pending') return 'Pending';
  if (status === 'rejected') return 'Rejected';
  return 'Void';
}

function bazarSourceText(source: BazarEntry['source'], lang: ExportLanguage): string {
  if (lang === 'bn') return source === 'fund' ? 'মেস ফান্ড' : 'নিজের পকেট';
  return source === 'fund' ? 'Mess Fund' : 'Own Pocket';
}

function depositStatusText(status: DepositEntry['status'], lang: ExportLanguage): string {
  if (lang === 'bn') return status === 'confirmed' ? 'নিশ্চিত' : 'বাতিল';
  return status === 'confirmed' ? 'Confirmed' : 'Void';
}

function fixedStatusText(status: FixedCostEntry['status'], lang: ExportLanguage): string {
  if (lang === 'bn') {
    if (status === 'confirmed') return 'নিশ্চিত';
    if (status === 'draft') return 'খসড়া';
    return 'বাতিল';
  }
  if (status === 'confirmed') return 'Confirmed';
  if (status === 'draft') return 'Draft';
  return 'Void';
}

/**
 * Pure builder producing multi-sheet tabular data matching on-screen হিসাব values exactly.
 * Strictly scopes rows to `ownMemberId` when `scope === 'own'`.
 */
export function buildSpreadsheetWorkbookData(
  input: SpreadsheetExportInput
): SpreadsheetWorkbookData {
  const {
    messName,
    monthRange,
    isClosedMonth,
    hisab,
    mealSettings,
    members,
    mealEntriesByKey,
    bazarUpToMonth,
    depositsUpToMonth,
    fixedCostsUpToMonth,
    lang,
    scope,
    ownMemberId,
  } = input;

  const isBn = lang === 'bn';
  const isOwnOnly = scope === 'own';

  const memberNameById = new Map<string, string>();
  const aliasToCanonical = new Map<string, string>();
  for (const m of members) {
    memberNameById.set(m.id, m.name);
    aliasToCanonical.set(m.id, m.id);
    if (m.previousMemberId) {
      memberNameById.set(m.previousMemberId, m.name);
      aliasToCanonical.set(m.previousMemberId, m.id);
    }
  }
  for (const r of hisab.members) {
    if (!memberNameById.has(r.memberId)) {
      memberNameById.set(r.memberId, r.member.name);
    }
  }

  const scopedRows = isOwnOnly
    ? hisab.members.filter(
        (r) =>
          ownMemberId &&
          memberIdMatches(r.memberId, ownMemberId, aliasToCanonical)
      )
    : hisab.members;

  const statusLabel = isClosedMonth
    ? isBn
      ? 'বন্ধ (লক করা)'
      : 'Closed (Locked)'
    : isBn
      ? 'চলমান'
      : 'Open';

  const mealRateValue: SpreadsheetCell =
    hisab.mealRate !== null && Number.isFinite(hisab.mealRate)
      ? round2(hisab.mealRate)
      : '';

  // Sheet 1: Summary
  const summaryRows: SpreadsheetCell[][] = [
    [isBn ? 'বিবরণ' : 'Metric', isBn ? 'মান' : 'Value'],
    [isBn ? 'মেসের নাম' : 'Mess Name', messName],
    [isBn ? 'মাস' : 'Month', monthRange.label],
    [isBn ? 'তারিখ সীমা' : 'Date Range', `${monthRange.startDate} - ${monthRange.endDate}`],
    [isBn ? 'ধরন' : 'Scope', isOwnOnly ? (isBn ? 'ব্যক্তিগত সারাংশ' : 'Personal Summary') : (isBn ? 'পুরো মেস' : 'Full Mess')],
    [isBn ? 'অবস্থা' : 'Month Status', statusLabel],
    [isBn ? 'মোট বাজার (৳)' : 'Total Bazar (BDT)', roundHalfUpTaka(hisab.totalBazar)],
    [isBn ? 'ফান্ড থেকে বাজার (৳)' : 'Fund Bazar (BDT)', roundHalfUpTaka(hisab.fundBazar)],
    [isBn ? 'নিজের পকেটে বাজার (৳)' : 'Own-Pocket Bazar (BDT)', roundHalfUpTaka(hisab.ownBazar)],
    [isBn ? 'মোট মিল' : 'Total Meals', round2(hisab.totalMeals)],
    [isBn ? 'মিল রেট (৳)' : 'Meal Rate (BDT)', mealRateValue],
    [isBn ? 'মোট জমা (৳)' : 'Total Deposits (BDT)', roundHalfUpTaka(hisab.monthDeposits)],
    [isBn ? 'মোট ফিক্সড খরচ (৳)' : 'Total Fixed Costs (BDT)', roundHalfUpTaka(hisab.monthFixedCostsTotal)],
    [isBn ? 'মোট জরিমানা (৳)' : 'Total Fines (BDT)', roundHalfUpTaka(hisab.monthFinesTotal)],
    [isBn ? 'মোট পাবে (৳)' : 'Total Will Get (BDT)', isOwnOnly ? roundHalfUpTaka(Math.max(0, scopedRows[0]?.balance ?? 0)) : roundHalfUpTaka(hisab.totalPabe)],
    [isBn ? 'মোট দিবে (৳)' : 'Total Will Pay (BDT)', isOwnOnly ? roundHalfUpTaka(Math.max(0, -(scopedRows[0]?.balance ?? 0))) : roundHalfUpTaka(hisab.totalDibe)],
    [isBn ? 'ফান্ড ব্যালেন্স (৳)' : 'Fund Balance (BDT)', roundHalfUpTaka(hisab.fundBalance)],
  ];

  // Sheet 2: Members Hisab
  const memberHeader: SpreadsheetCell[] = isBn
    ? [
        'সদস্য',
        'নিজের মিল',
        'গেস্ট মিল',
        'মোট মিল',
        'মিল খরচ (৳)',
        'ফিক্সড ভাগ (৳)',
        'জরিমানা (৳)',
        'আগের জের (৳)',
        'জমা (৳)',
        'নিজের পকেটে বাজার (৳)',
        'নিজের পকেটে ফিক্সড (৳)',
        'মোট ক্রেডিট (৳)',
        'মোট খরচ (৳)',
        'ব্যালেন্স (৳)',
        'অবস্থা',
      ]
    : [
        'Member',
        'Own Meals',
        'Guest Meals',
        'Total Meals',
        'Meal Cost (BDT)',
        'Fixed Share (BDT)',
        'Fine (BDT)',
        'Carry Forward (BDT)',
        'Deposits (BDT)',
        'Own-Pocket Bazar (BDT)',
        'Own-Pocket Fixed (BDT)',
        'Total Credit (BDT)',
        'Total Cost (BDT)',
        'Balance (BDT)',
        'Status',
      ];

  const memberRows: SpreadsheetCell[][] = [
    memberHeader,
    ...scopedRows.map((row) => [
      row.member.name,
      round2(row.ownMeals),
      round2(row.guestMeals),
      round2(row.totalMeals),
      roundHalfUpTaka(row.mealCost),
      roundHalfUpTaka(row.fixedShare),
      roundHalfUpTaka(row.fineTotal),
      roundHalfUpTaka(row.carry),
      roundHalfUpTaka(row.deposits),
      roundHalfUpTaka(row.ownBazarPaid),
      roundHalfUpTaka(row.ownFixedPaid),
      roundHalfUpTaka(row.totalCredit),
      roundHalfUpTaka(row.totalCost),
      roundHalfUpTaka(row.balance),
      balanceStatusText(row, lang),
    ]),
  ];

  // Sheet 3: Meals
  const mealHeader: SpreadsheetCell[] = isBn
    ? ['তারিখ', 'সদস্য', 'সকাল', 'দুপুর', 'রাত', 'গেস্ট (স/দু/রা)', 'নিজের মিল', 'গেস্ট মিল', 'মোট মিল']
    : ['Date', 'Member', 'Breakfast', 'Lunch', 'Dinner', 'Guests (B/L/D)', 'Own Weight', 'Guest Weight', 'Total Weight'];

  const yesText = isBn ? 'হ্যাঁ' : 'Yes';
  const noText = isBn ? 'না' : 'No';

  const mealDataRows: SpreadsheetCell[][] = Array.from(mealEntriesByKey.values())
    .filter((entry) => {
      if (entry.date < monthRange.startDate || entry.date > monthRange.endDate) return false;
      if (isOwnOnly) {
        return Boolean(ownMemberId && memberIdMatches(entry.memberId, ownMemberId, aliasToCanonical));
      }
      return true;
    })
    .sort((a, b) =>
      a.date !== b.date
        ? a.date.localeCompare(b.date)
        : (memberNameById.get(a.memberId) ?? a.memberId).localeCompare(
            memberNameById.get(b.memberId) ?? b.memberId
          )
    )
    .map((entry) => {
      const weights = entry.weightsUsed ?? mealSettings.weights;
      const bEnabled = mealSettings.breakfastEnabled;
      const bWeight = bEnabled ? weights.breakfast : 0;
      const ownWeight =
        (bEnabled && entry.breakfast ? bWeight : 0) +
        (entry.lunch ? weights.lunch : 0) +
        (entry.dinner ? weights.dinner : 0);
      const guestB = bEnabled ? entry.guests.breakfast : 0;
      const guestL = entry.guests.lunch;
      const guestD = entry.guests.dinner;
      const guestWeight =
        guestB * bWeight + guestL * weights.lunch + guestD * weights.dinner;
      const total = computeEntryTotalWeight({
        breakfast: bEnabled && entry.breakfast,
        lunch: entry.lunch,
        dinner: entry.dinner,
        guests: { breakfast: guestB, lunch: guestL, dinner: guestD },
        weightsUsed: { breakfast: bWeight, lunch: weights.lunch, dinner: weights.dinner },
      });
      return [
        entry.date,
        memberNameById.get(entry.memberId) ?? entry.memberId,
        bEnabled ? (entry.breakfast ? yesText : noText) : '-',
        entry.lunch ? yesText : noText,
        entry.dinner ? yesText : noText,
        `${guestB}/${guestL}/${guestD}`,
        round2(ownWeight),
        round2(guestWeight),
        round2(total),
      ];
    });

  // Sheet 4: Bazar
  const bazarHeader: SpreadsheetCell[] = isBn
    ? ['তারিখ', 'ক্রেতা', 'বিবরণ', 'উৎস', 'টাকা (৳)', 'অবস্থা', 'নোট']
    : ['Date', 'Shopper', 'Items', 'Source', 'Amount (BDT)', 'Status', 'Note'];

  const bazarDataRows: SpreadsheetCell[][] = bazarUpToMonth
    .filter((b) => {
      if (b.date < monthRange.startDate || b.date > monthRange.endDate) return false;
      if (isOwnOnly) {
        return Boolean(ownMemberId && memberIdMatches(b.memberId, ownMemberId, aliasToCanonical));
      }
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => [
      b.date,
      memberNameById.get(b.memberId) ?? b.memberId,
      b.items,
      bazarSourceText(b.source, lang),
      roundHalfUpTaka(b.amount),
      bazarStatusText(b.status, lang),
      b.note ?? '',
    ]);

  // Sheet 5: Deposits (TrxID omitted from bulk spreadsheet exports for privacy)
  const depositHeader: SpreadsheetCell[] = isBn
    ? ['তারিখ', 'সদস্য', 'মাধ্যম', 'টাকা (৳)', 'অবস্থা', 'নোট']
    : ['Date', 'Member', 'Method', 'Amount (BDT)', 'Status', 'Note'];

  const depositDataRows: SpreadsheetCell[][] = depositsUpToMonth
    .filter((d) => {
      if (d.date < monthRange.startDate || d.date > monthRange.endDate) return false;
      if (isOwnOnly) {
        return Boolean(ownMemberId && memberIdMatches(d.memberId, ownMemberId, aliasToCanonical));
      }
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => [
      d.date,
      memberNameById.get(d.memberId) ?? d.memberId,
      getDepositMethodLabel(d.method, lang),
      roundHalfUpTaka(d.amount),
      depositStatusText(d.status, lang),
      d.note ?? '',
    ]);

  // Sheet 6: Fixed Costs
  const fixedHeader: SpreadsheetCell[] = isOwnOnly
    ? isBn
      ? ['মাস', 'খরচের নাম', 'আপনার ভাগ (৳)', 'অবস্থা']
      : ['Month', 'Expense Title', 'Your Share (BDT)', 'Status']
    : isBn
      ? ['মাস', 'খরচের নাম', 'মোট টাকা (৳)', 'পরিশোধ উৎস', 'ভাগ নিয়ম', 'অবস্থা', 'নোট']
      : ['Month', 'Expense Title', 'Amount (BDT)', 'Paid From', 'Split Rule', 'Status', 'Note'];

  const fixedDataRows: SpreadsheetCell[][] = fixedCostsUpToMonth
    .filter((fc) => fc.monthKey === monthRange.monthKey)
    .flatMap<SpreadsheetCell[]>((fc) => {
      if (isOwnOnly) {
        const ownShare = ownMemberId
          ? fc.shares.find((s) => memberIdMatches(s.memberId, ownMemberId, aliasToCanonical))
          : undefined;
        if (!ownShare) return [];
        return [[
          fc.monthKey,
          getFixedCostTitle(fc, lang),
          roundHalfUpTaka(ownShare.share),
          fixedStatusText(fc.status, lang),
        ]];
      }
      return [[
        fc.monthKey,
        getFixedCostTitle(fc, lang),
        roundHalfUpTaka(fc.amount),
        getPaidFromLabel(fc.paidFrom, 'short', lang),
        getSplitRuleLabel(fc.splitRule, 'short', lang),
        fixedStatusText(fc.status, lang),
        fc.note ?? '',
      ]];
    });

  const scopeSuffix = isOwnOnly ? 'personal' : 'full';
  const asciiSlug = messName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const nameParts = ['mess-manager'];
  if (asciiSlug) nameParts.push(asciiSlug);
  nameParts.push(monthRange.monthKey, scopeSuffix, lang);
  const filenameBase = nameParts.join('-');
  const title = `${messName} - ${monthRange.label} (${isOwnOnly ? (isBn ? 'ব্যক্তিগত' : 'Personal') : (isBn ? 'সম্পূর্ণ হিসাব' : 'Full Hisab')})`;

  return {
    filenameBase,
    title,
    sheets: [
      { title: isBn ? 'সারাংশ' : 'Summary', rows: summaryRows },
      { title: isBn ? 'সদস্য হিসাব' : 'Members', rows: memberRows },
      { title: isBn ? 'মিল' : 'Meals', rows: [mealHeader, ...mealDataRows] },
      { title: isBn ? 'বাজার' : 'Bazar', rows: [bazarHeader, ...bazarDataRows] },
      { title: isBn ? 'জমা' : 'Deposits', rows: [depositHeader, ...depositDataRows] },
      { title: isBn ? 'ফিক্সড খরচ' : 'Fixed Costs', rows: [fixedHeader, ...fixedDataRows] },
    ],
  };
}

/**
 * Serializes all sheets into a single UTF-8 BOM CSV file (so Excel renders Bangla cleanly).
 */
export function buildCsvBlob(data: SpreadsheetWorkbookData): Blob {
  const sections: string[] = [];
  for (const sheet of data.sheets) {
    sections.push(`=== ${sheet.title} ===`);
    for (const row of sheet.rows) {
      sections.push(row.map(escapeCsvCell).join(','));
    }
    sections.push('');
  }
  const csvWithBom = `\uFEFF${sections.join('\r\n')}`;
  return new Blob([csvWithBom], { type: 'text/csv;charset=utf-8;' });
}

/**
 * Builds a real multi-tab `.xlsx` Excel workbook using SheetJS.
 */
export function buildXlsxBlob(data: SpreadsheetWorkbookData): Blob {
  const wb = XLSX.utils.book_new();
  for (const sheet of data.sheets) {
    const safeName = sheet.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet';
    const ws = XLSX.utils.aoa_to_sheet(sheet.rows);
    // Reasonable auto column widths for readability
    const colCount = Math.max(0, ...sheet.rows.map((r) => r.length));
    ws['!cols'] = Array.from({ length: colCount }, (_, colIdx) => {
      const maxLen = sheet.rows.reduce((acc, row) => {
        const cell = row[colIdx];
        const len = cell !== undefined && cell !== null ? String(cell).length : 0;
        return Math.max(acc, len);
      }, 10);
      return { wch: Math.min(40, maxLen + 3) };
    });
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
