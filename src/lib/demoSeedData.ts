import { Timestamp } from 'firebase/firestore';
import {
  addDaysYMD,
  getMessMonthKey,
  getMessMonthRange,
  getTodayDhakaYMD,
  listDatesInRange,
} from './dateUtils';
import { DEMO_MANAGER_UID, DEMO_MEMBER_UID, DEMO_MESS_ID } from './demoState';

export interface DemoMemberSeed {
  id: string;
  uid: string;
  name: string;
  email: string;
  role: 'manager' | 'member';
  roomId: string;
  bed: string;
  targetMeals: number;
  depositAmount: number;
}

export const DEMO_MEMBERS: readonly DemoMemberSeed[] = [
  {
    id: DEMO_MANAGER_UID,
    uid: DEMO_MANAGER_UID,
    name: 'রহিম উদ্দিন',
    email: 'rahim@demo.messfamily.local',
    role: 'manager',
    roomId: 'demo-room-101',
    bed: 'বেড A',
    targetMeals: 54,
    depositAmount: 7500,
  },
  {
    id: DEMO_MEMBER_UID,
    uid: DEMO_MEMBER_UID,
    name: 'করিম',
    email: 'karim@demo.messfamily.local',
    role: 'member',
    roomId: 'demo-room-101',
    bed: 'বেড B',
    targetMeals: 48,
    depositAmount: 5000,
  },
  {
    id: 'demo-mem-sakib',
    uid: 'demo-mem-sakib',
    name: 'সাকিব',
    email: 'sakib@demo.messfamily.local',
    role: 'member',
    roomId: 'demo-room-102',
    bed: 'বেড A',
    targetMeals: 52,
    depositAmount: 6500,
  },
  {
    id: 'demo-mem-tanvir',
    uid: 'demo-mem-tanvir',
    name: 'তানভীর',
    email: 'tanvir@demo.messfamily.local',
    role: 'member',
    roomId: 'demo-room-102',
    bed: 'বেড B',
    targetMeals: 50,
    depositAmount: 5800,
  },
  {
    id: 'demo-mem-arif',
    uid: 'demo-mem-arif',
    name: 'আরিফ',
    email: 'arif@demo.messfamily.local',
    role: 'member',
    roomId: 'demo-room-103',
    bed: 'বেড A',
    targetMeals: 46,
    depositAmount: 7200,
  },
  {
    id: 'demo-mem-naim',
    uid: 'demo-mem-naim',
    name: 'নাঈম',
    email: 'naim@demo.messfamily.local',
    role: 'member',
    roomId: 'demo-room-103',
    bed: 'বেড B',
    targetMeals: 50,
    depositAmount: 6200,
  },
];

function tsDaysAgo(daysAgo: number, hourOffset = 10): Timestamp {
  const ms = Date.now() - daysAgo * 86_400_000 + hourOffset * 60_000;
  return Timestamp.fromMillis(ms);
}

function pickDateInMonth(startYmd: string, endYmd: string, fraction: number): string {
  const dates = listDatesInRange(startYmd, endYmd);
  if (dates.length === 0) return startYmd;
  const idx = Math.min(dates.length - 1, Math.max(0, Math.floor(dates.length * fraction)));
  return dates[idx];
}

/**
 * Generates an exact in-memory Firestore snapshot for the Demo Mess.
 *
 * Math summary (current Asia/Dhaka month):
 * - Approved Bazar: ৳12,600 (fund) + ৳5,400 (own) = ৳18,000
 * - Total Meals: exactly 300.0 (breakfast 0.5 / lunch 1 / dinner 1)
 * - Meal Rate: ৳18,000 ÷ 300 = ৳60.00
 * - Fixed Costs (fund, equal split): ৳24,600 (৳4,100/member)
 * - Deposits: ৳38,200 | Own-pocket bazar credits: ৳5,400
 * - Fund Balance: ৳38,200 − ৳12,600 − ৳24,600 = ৳1,000
 * - Sum of member balances (পাবে − দিবে) = +৳1,000 (exact, zero rounding drift)
 */
export function buildDemoSeedDocuments(): Map<string, Record<string, unknown>> {
  const docs = new Map<string, Record<string, unknown>>();
  const put = (path: string, data: Record<string, unknown>) => {
    docs.set(path, data);
  };

  const today = getTodayDhakaYMD();
  const monthKey = getMessMonthKey(today, 1);
  const monthRange = getMessMonthRange(today, 1);
  const elapsedDates = listDatesInRange(monthRange.startDate, today);
  const activeDates = elapsedDates.length > 0 ? elapsedDates : [today];
  const monthStart = monthRange.startDate;
  const nowTs = Timestamp.fromMillis(Date.now());

  const mealWeights = { breakfast: 0.5, lunch: 1, dinner: 1 };
  const participantIds = DEMO_MEMBERS.map((m) => m.id);

  // 1. User profiles & memberships (demo-only, zero real UIDs)
  for (const m of DEMO_MEMBERS) {
    put(`users/${m.uid}`, {
      name: m.name,
      email: m.email,
      language: 'bn',
      activeMessId: DEMO_MESS_ID,
      lastMessId: DEMO_MESS_ID,
      createdAt: tsDaysAgo(45),
      lastActiveAt: nowTs,
      settings: {
        language: 'bn',
        theme: 'light',
        notifications: {
          notice: true,
          bazar: true,
          deposit: true,
          duty: true,
          month: true,
        },
      },
    });
    put(`users/${m.uid}/memberships/${DEMO_MESS_ID}`, {
      messId: DEMO_MESS_ID,
      messName: 'ডেমো মেস — গাজিপুর চৌরাস্তা',
      role: m.role,
      status: 'active',
      joinDate: monthStart,
      leaveDate: null,
      joinedAt: tsDaysAgo(40),
    });
  }

  // 2. Demo Mess Document
  put(`messes/${DEMO_MESS_ID}`, {
    name: 'ডেমো মেস — গাজিপুর চৌরাস্তা',
    area: 'গাজিপুর চৌরাস্তা',
    monthStartDay: 1,
    createdBy: DEMO_MANAGER_UID,
    createdAt: tsDaysAgo(45),
    inviteCode: 'DEMO26',
    inviteEnabled: false,
    joinApprovalRequired: true,
    memberCount: DEMO_MEMBERS.length,
    verified: true,
    chatEnabled: true,
    chatManagerOnly: false,
    pollMemberCreate: true,
    lastActivityAt: nowTs,
    managerLastActiveAt: nowTs,
    mealSettings: {
      breakfastEnabled: true,
      weights: mealWeights,
      cutoffs: { breakfast: '22:00', lunch: '09:00', dinner: '16:00' },
      requireApprovalForRequests: true,
      autoApproveGuestMax: 0,
      allowPastDateRequests: false,
      autoExpireRequests: true,
      surveyAutoEnabled: false,
      surveyAutoTimeHHMM: '21:00',
      planSelfEdit: true,
      leaveFixedCost: 'count',
      mealMode: 'auto',
      allowMemberMealComment: true,
    },
    bazarSettings: {
      approvalRequired: true,
      bookingMultiPerDay: false,
      reminderEnabled: false,
      reminderTimes: [],
    },
    dutySettings: {
      bazar: {
        enabled: true,
        participantIds,
        startDate: monthStart,
        startIndex: 0,
      },
      cleaning: {
        enabled: true,
        participantIds: [...participantIds].reverse(),
        startDate: monthStart,
        startIndex: 1,
      },
    },
  });

  // 3. Rooms (3 rooms, 2 seats each sensibly filled)
  const rooms = [
    { id: 'demo-room-101', name: 'রুম ১০১ (দক্ষিণ)', capacity: 2, floor: '২য় তলা', rent: 5000 },
    { id: 'demo-room-102', name: 'রুম ১০২ (পূর্ব)', capacity: 2, floor: '২য় তলা', rent: 5000 },
    { id: 'demo-room-103', name: 'রুম ১০৩ (উত্তর)', capacity: 2, floor: '২য় তলা', rent: 5000 },
  ];
  rooms.forEach((r, idx) => {
    put(`messes/${DEMO_MESS_ID}/rooms/${r.id}`, {
      name: r.name,
      capacity: r.capacity,
      totalSeats: r.capacity,
      rent: r.rent,
      floor: r.floor,
      note: idx === 0 ? 'বারান্দা সংযুক্ত' : idx === 1 ? 'পড়ানোর টেবিলসহ' : 'নিরিবিলি রুম',
      createdBy: DEMO_MANAGER_UID,
      createdAt: tsDaysAgo(45),
    });
  });

  // 4. Members (no real phone numbers or external photos)
  DEMO_MEMBERS.forEach((m, idx) => {
    put(`messes/${DEMO_MESS_ID}/members/${m.id}`, {
      uid: m.uid,
      name: m.name,
      mobile: '',
      role: m.role,
      status: 'active',
      isOffline: false,
      roomId: m.roomId,
      bed: m.bed,
      joinDate: monthStart,
      leaveDate: null,
      activeClaimCode: null,
      joinedAt: tsDaysAgo(45 - idx),
      createdAt: tsDaysAgo(45 - idx),
      updatedAt: nowTs,
    });
  });

  // 5. Open Month record
  put(`messes/${DEMO_MESS_ID}/months/${monthKey}`, {
    monthKey,
    start: monthRange.startDate,
    end: monthRange.endDate,
    status: 'open',
    label: monthRange.label,
    openingBalances: [],
    createdAt: tsDaysAgo(activeDates.length),
  });

  // 6. Meals — default-ON pattern with realistic OFF days totalling exactly 300.0 meals
  //    (so ৳18,000 bazar ÷ 300 meals = ৳60.00 meal rate exactly!)
  for (let mIdx = 0; mIdx < DEMO_MEMBERS.length; mIdx++) {
    const member = DEMO_MEMBERS[mIdx];
    let remaining = member.targetMeals;
    const daySlots: Array<{ breakfast: boolean; lunch: boolean; dinner: boolean; guests: { breakfast: number; lunch: number; dinner: number } }> = [];

    for (let dIdx = 0; dIdx < activeDates.length; dIdx++) {
      // Natural default-ON starting from the most recent days backwards so today looks full & alive
      daySlots.push({
        breakfast: false,
        lunch: false,
        dinner: false,
        guests: { breakfast: 0, lunch: 0, dinner: 0 },
      });
    }

    // First pass: assign regular meals across the month (skipping a couple of days per member)
    for (let dIdx = 0; dIdx < activeDates.length && remaining > 0; dIdx++) {
      const isOffDay = (dIdx + mIdx * 3) % 7 === 4;
      if (isOffDay && dIdx < activeDates.length - 1) continue;

      if (remaining >= 1) {
        daySlots[dIdx].lunch = true;
        remaining -= 1;
      }
      if (remaining >= 1 && (dIdx + mIdx) % 5 !== 2) {
        daySlots[dIdx].dinner = true;
        remaining -= 1;
      }
      if (remaining >= 0.5 && (dIdx + mIdx) % 3 !== 1) {
        daySlots[dIdx].breakfast = true;
        remaining -= 0.5;
      }
    }

    // Second pass: ensure today & remaining fractional meals match exact targetMeals
    for (let dIdx = activeDates.length - 1; dIdx >= 0 && remaining > 0; dIdx--) {
      if (!daySlots[dIdx].dinner && remaining >= 1) {
        daySlots[dIdx].dinner = true;
        remaining -= 1;
      }
      if (!daySlots[dIdx].lunch && remaining >= 1) {
        daySlots[dIdx].lunch = true;
        remaining -= 1;
      }
      if (!daySlots[dIdx].breakfast && remaining >= 0.5) {
        daySlots[dIdx].breakfast = true;
        remaining -= 0.5;
      }
    }

    // If visiting very early in a month (fewer than 20 elapsed days), add realistic guest lunches so total stays 300
    if (remaining > 0) {
      let idx = 0;
      while (remaining >= 1) {
        daySlots[idx % daySlots.length].guests.lunch += 1;
        remaining -= 1;
        idx++;
      }
      if (remaining >= 0.5) {
        daySlots[0].guests.breakfast += 1;
      }
    }

    for (let dIdx = 0; dIdx < activeDates.length; dIdx++) {
      const date = activeDates[dIdx];
      const s = daySlots[dIdx];
      const totalWeight =
        (s.breakfast ? mealWeights.breakfast : 0) +
        (s.lunch ? mealWeights.lunch : 0) +
        (s.dinner ? mealWeights.dinner : 0) +
        s.guests.breakfast * mealWeights.breakfast +
        s.guests.lunch * mealWeights.lunch +
        s.guests.dinner * mealWeights.dinner;

      put(`messes/${DEMO_MESS_ID}/meals/${date}_${member.id}`, {
        date,
        memberId: member.id,
        breakfast: s.breakfast,
        lunch: s.lunch,
        dinner: s.dinner,
        guests: s.guests,
        weightsUsed: mealWeights,
        totalWeight: Math.round(totalWeight * 10) / 10,
        updatedBy: DEMO_MANAGER_UID,
        updatedAt: nowTs,
      });
    }
  }

  // Sample meal comment on today for member/manager interaction preview
  put(`messes/${DEMO_MESS_ID}/mealComments/${today}_${DEMO_MEMBER_UID}`, {
    date: today,
    memberId: DEMO_MEMBER_UID,
    authorUid: DEMO_MEMBER_UID,
    authorName: 'করিম',
    text: 'আজ রাতে একটু কম ভাত রাখবেন ভাই।',
    replyText: 'ঠিক আছে করিম, বুয়াকে বলে দিচ্ছি।',
    repliedByName: 'রহিম উদ্দিন',
    createdAt: tsDaysAgo(0, -120),
    updatedAt: tsDaysAgo(0, -60),
  });

  // 7. Bazar Entries — ৳12,600 fund + ৳5,400 own = ৳18,000 approved + 1 pending (৳850)
  const bazarSeeds: Array<{
    id: string;
    frac: number;
    memberId: string;
    amount: number;
    source: 'fund' | 'own';
    items: string;
    note: string;
    status: 'approved' | 'pending';
  }> = [
    {
      id: 'demo-bazar-1',
      frac: 0.08,
      memberId: DEMO_MANAGER_UID,
      amount: 2800,
      source: 'fund',
      items: 'চাল (20 কেজি), ডাল (3 কেজি), সয়াবিন তেল (3 লিটার), পেঁয়াজ (3 কেজি)',
      note: 'মাসের শুরুর বড় বাজার',
      status: 'approved',
    },
    {
      id: 'demo-bazar-2',
      frac: 0.2,
      memberId: 'demo-mem-sakib',
      amount: 2450,
      source: 'fund',
      items: 'মুরগি (4 কেজি), ডিম (2 হালি), আলু (4 কেজি), শাকসবজি',
      note: 'চৌরাস্তা কাঁচাবাজার',
      status: 'approved',
    },
    {
      id: 'demo-bazar-3',
      frac: 0.34,
      memberId: DEMO_MEMBER_UID,
      amount: 1800,
      source: 'own',
      items: 'সবজি, ডিম (2 হালি), দুধ, পাউরুটি, কলা',
      note: 'নিজের পকেট থেকে সকালের ও দুপুরের বাজার',
      status: 'approved',
    },
    {
      id: 'demo-bazar-4',
      frac: 0.45,
      memberId: 'demo-mem-tanvir',
      amount: 2100,
      source: 'fund',
      items: 'রুই মাছ (2.5 কেজি), আলু, কাঁচামরিচ, রসুন, আদা',
      note: 'সকালের মাছ বাজার',
      status: 'approved',
    },
    {
      id: 'demo-bazar-5',
      frac: 0.56,
      memberId: 'demo-mem-naim',
      amount: 1600,
      source: 'own',
      items: 'ব্রয়লার মুরগি (3 কেজি), আলু (2 কেজি), পেঁয়াজ, লবণ',
      note: 'নিজের টাকা থেকে কেনা',
      status: 'approved',
    },
    {
      id: 'demo-bazar-6',
      frac: 0.68,
      memberId: 'demo-mem-arif',
      amount: 2650,
      source: 'fund',
      items: 'গরুর মাংস (2 কেজি), পোলাও চাল (2 কেজি), গরম মসলা, দই',
      note: 'শুক্রবারের স্পেশাল ভোজ',
      status: 'approved',
    },
    {
      id: 'demo-bazar-7',
      frac: 0.78,
      memberId: 'demo-mem-sakib',
      amount: 1200,
      source: 'own',
      items: 'তেলাপিয়া মাছ, পুঁইশাক, টমেটো, ধনেপাতা',
      note: 'নিজের পকেট থেকে বাজার',
      status: 'approved',
    },
    {
      id: 'demo-bazar-8',
      frac: 0.87,
      memberId: 'demo-mem-tanvir',
      amount: 800,
      source: 'own',
      items: 'চিনি, চা পাতা, তেল (1 লিটার), শুকনো মরিচ',
      note: 'সন্ধ্যার ছোট বাজার',
      status: 'approved',
    },
    {
      id: 'demo-bazar-9',
      frac: 0.94,
      memberId: DEMO_MANAGER_UID,
      amount: 2600,
      source: 'fund',
      items: 'চাল (10 কেজি), ডিম (3 হালি), মাছ, আলু, সবজি',
      note: 'সপ্তাহের নিয়মিত বাজার',
      status: 'approved',
    },
    {
      id: 'demo-bazar-pending-1',
      frac: 1,
      memberId: 'demo-mem-arif',
      amount: 850,
      source: 'own',
      items: 'ডিম (2 হালি), সবজি, টমেটো, কাঁচামরিচ',
      note: 'ম্যানেজার অনুমোদনের অপেক্ষায়',
      status: 'pending',
    },
  ];

  bazarSeeds.forEach((b, idx) => {
    const date = b.status === 'pending' ? today : pickDateInMonth(monthStart, today, b.frac);
    put(`messes/${DEMO_MESS_ID}/bazar/${b.id}`, {
      date,
      memberId: b.memberId,
      amount: b.amount,
      items: b.items,
      source: b.source,
      note: b.note,
      receiptUrl: null,
      status: b.status,
      createdBy: b.memberId,
      createdAt: tsDaysAgo(Math.max(0, bazarSeeds.length - idx)),
      updatedBy: b.status === 'approved' ? DEMO_MANAGER_UID : null,
      updatedAt: b.status === 'approved' ? tsDaysAgo(Math.max(0, bazarSeeds.length - idx)) : null,
      approvedBy: b.status === 'approved' ? DEMO_MANAGER_UID : null,
      voidReason: null,
      stockApplied: false,
    });
  });

  // 8. Deposits (total = ৳38,200)
  const methods = ['নগদ', 'বিকাশ', 'নগদ', 'রকেট', 'বিকাশ', 'নগদ'];
  DEMO_MEMBERS.forEach((m, idx) => {
    put(`messes/${DEMO_MESS_ID}/deposits/demo-dep-${idx + 1}`, {
      memberId: m.id,
      amount: m.depositAmount,
      date: pickDateInMonth(monthStart, today, 0.05 + idx * 0.06),
      method: methods[idx],
      trxId: null,
      duplicateTrxReason: null,
      note: `${monthRange.label} মাসের জমা`,
      status: 'confirmed',
      createdBy: DEMO_MANAGER_UID,
      createdAt: tsDaysAgo(18 - idx),
      updatedBy: null,
      updatedAt: null,
      voidReason: null,
    });
  });

  // 9. Fixed Costs (total = ৳24,600, equal split = ৳4,100 per member, paid from fund)
  const fixedSeeds = [
    { id: 'demo-fc-rent', category: 'rent', title: 'বাসা ভাড়া', amount: 15000, perHead: 2500 },
    { id: 'demo-fc-bua', category: 'bua', title: 'বুয়ার বেতন', amount: 4200, perHead: 700 },
    { id: 'demo-fc-elec', category: 'electricity', title: 'বিদ্যুৎ বিল', amount: 2400, perHead: 400 },
    { id: 'demo-fc-wifi', category: 'wifi', title: 'WiFi বিল', amount: 1800, perHead: 300 },
    { id: 'demo-fc-water', category: 'water', title: 'পানি বিল', amount: 1200, perHead: 200 },
  ];
  fixedSeeds.forEach((fc, idx) => {
    put(`messes/${DEMO_MESS_ID}/fixedCosts/${fc.id}`, {
      category: fc.category,
      title: fc.title,
      monthKey,
      date: pickDateInMonth(monthStart, today, 0.05 + idx * 0.03),
      amount: fc.amount,
      paidFrom: 'fund',
      paidByMemberId: null,
      splitRule: 'equal',
      status: 'confirmed',
      shares: DEMO_MEMBERS.map((m) => ({
        memberId: m.id,
        daysPresent: activeDates.length,
        share: fc.perHead,
      })),
      roomAmounts: null,
      note: `${monthRange.label} মাসের নির্ধারিত খরচ`,
      createdBy: DEMO_MANAGER_UID,
      createdAt: tsDaysAgo(20 - idx),
      updatedBy: null,
      updatedAt: null,
      voidReason: null,
    });
  });

  // 10. Notices (3 notices, 1 pinned)
  put(`messes/${DEMO_MESS_ID}/notices/demo-notice-1`, {
    title: 'মাসিক হিসাবের তারিখ',
    body: 'সবাইকে অনুরোধ করা হচ্ছে এই মাসের বাকি জমা আগামী 2 তারিখের মধ্যে ক্লিয়ার করে দিন। কোনো হিসাব বুঝতে সমস্যা হলে জানাবেন।',
    pinned: true,
    expiresAt: null,
    createdBy: DEMO_MANAGER_UID,
    createdByName: 'রহিম উদ্দিন',
    createdAt: tsDaysAgo(3),
    updatedAt: null,
    deleted: false,
    seenBy: [DEMO_MANAGER_UID, 'demo-mem-sakib'],
  });
  put(`messes/${DEMO_MESS_ID}/notices/demo-notice-2`, {
    title: 'শুক্রবারে স্পেশাল লাঞ্চ',
    body: 'আগামী শুক্রবার দুপুরে পোল অনুযায়ী স্পেশাল খাবার হবে। গেস্ট থাকলে বৃহস্পতিবার রাত 10টার আগে জানিয়ে দিন।',
    pinned: false,
    expiresAt: null,
    createdBy: DEMO_MANAGER_UID,
    createdByName: 'রহিম উদ্দিন',
    createdAt: tsDaysAgo(2),
    updatedAt: null,
    deleted: false,
    seenBy: [DEMO_MANAGER_UID],
  });
  put(`messes/${DEMO_MESS_ID}/notices/demo-notice-3`, {
    title: 'পানি ও গ্যাস সাশ্রয়',
    body: 'কিচেন ব্যবহারের পর চুলা ও পানির কল ভালোভাবে বন্ধ রাখুন। রাত 11টার পর গেট লক করা থাকবে।',
    pinned: false,
    expiresAt: null,
    createdBy: DEMO_MANAGER_UID,
    createdByName: 'রহিম উদ্দিন',
    createdAt: tsDaysAgo(1),
    updatedAt: null,
    deleted: false,
    seenBy: [DEMO_MANAGER_UID, DEMO_MEMBER_UID],
  });

  // 11. Poll (1 active poll)
  const pollId = 'demo-poll-1';
  put(`messes/${DEMO_MESS_ID}/polls/${pollId}`, {
    messId: DEMO_MESS_ID,
    type: 'general',
    templateKey: 'special_meal',
    question: 'এই শুক্রবারের স্পেশাল লাঞ্চে কী থাকবে?',
    options: [
      { id: 'opt_0', label: 'চিকেন বিরিয়ানি', memberId: null },
      { id: 'opt_1', label: 'গরুর মাংস ও পোলাও', memberId: null },
      { id: 'opt_2', label: 'খিচুড়ি ও ভুনা মাংস', memberId: null },
    ],
    optionCounts: { opt_0: 3, opt_1: 1, opt_2: 0 },
    totalVotes: 4,
    multi: false,
    secret: false,
    resultVisibility: 'live',
    allowVoteChange: true,
    status: 'open',
    deadlineAt: Timestamp.fromMillis(Date.now() + 2 * 86_400_000),
    quorum: 4,
    effectiveFrom: null,
    quorumMet: null,
    winnerOptionId: null,
    winnerUid: null,
    runnerUpUid: null,
    isTie: null,
    createdBy: DEMO_MANAGER_UID,
    createdByName: 'রহিম উদ্দিন',
    createdAt: tsDaysAgo(1),
    closedAt: null,
    closedBy: null,
    updatedAt: tsDaysAgo(1),
    lastReminderAt: null,
  });
  put(`messes/${DEMO_MESS_ID}/polls/${pollId}/openVotes/demo-mem-sakib`, {
    optionIds: ['opt_0'],
    voterName: 'সাকিব',
    updatedAt: tsDaysAgo(1),
  });
  put(`messes/${DEMO_MESS_ID}/polls/${pollId}/openVotes/demo-mem-tanvir`, {
    optionIds: ['opt_0'],
    voterName: 'তানভীর',
    updatedAt: tsDaysAgo(1),
  });
  put(`messes/${DEMO_MESS_ID}/polls/${pollId}/openVotes/demo-mem-arif`, {
    optionIds: ['opt_0'],
    voterName: 'আরিফ',
    updatedAt: tsDaysAgo(0, -180),
  });
  put(`messes/${DEMO_MESS_ID}/polls/${pollId}/openVotes/${DEMO_MANAGER_UID}`, {
    optionIds: ['opt_1'],
    voterName: 'রহিম উদ্দিন',
    updatedAt: tsDaysAgo(0, -240),
  });
  ['demo-mem-sakib', 'demo-mem-tanvir', 'demo-mem-arif', DEMO_MANAGER_UID].forEach((uid) => {
    put(`messes/${DEMO_MESS_ID}/polls/${pollId}/voteReceipts/${uid}`, {
      uid,
      votedAt: tsDaysAgo(1),
    });
  });

  // 12. Weekly Menu
  put(`messes/${DEMO_MESS_ID}/menu/weekly`, {
    messId: DEMO_MESS_ID,
    days: {
      saturday: { breakfast: 'রুটি ও ডিম ভাজি', lunch: 'ভাত, ডাল ও মাছের ঝোল', dinner: 'ভাত ও আলু-মুরগি' },
      sunday: { breakfast: 'খিচুড়ি ও ডিম', lunch: 'ভাত, সবজি ও ডাল', dinner: 'ভাত, মাছ ভুনা ও ভর্তা' },
      monday: { breakfast: 'পরোটা ও সবজি', lunch: 'ভাত, মুরগি ও ডাল', dinner: 'ভাত, ডিম কারি ও শাক' },
      tuesday: { breakfast: 'রুটি ও হালুয়া', lunch: 'ভাত, তেলাপিয়া মাছ ও ডাল', dinner: 'ভাত, সবজি ও আলু ভর্তা' },
      wednesday: { breakfast: 'ভাত ভাজি ও ডিম', lunch: 'ভাত, ডাল ও চিকেন কারি', dinner: 'ভাত, মাছ ও পুঁইশাক' },
      thursday: { breakfast: 'পরোটা ও ডিম', lunch: 'ভাত, ডিম ভুনা ও ডাল', dinner: 'ভাত, গরুর তেহারি/ভর্তা' },
      friday: { breakfast: 'খিচুড়ি ও আচার', lunch: 'চিকেন বিরিয়ানি ও সালাদ', dinner: 'ভাত, ডাল ও সবজি' },
    },
    updatedBy: DEMO_MANAGER_UID,
    updatedByName: 'রহিম উদ্দিন',
    updatedAt: tsDaysAgo(4),
  });

  // 13. Duty Overrides (recent completion)
  const yesterday = addDaysYMD(today, -1);
  put(`messes/${DEMO_MESS_ID}/dutyOverrides/${yesterday}_bazar`, {
    date: yesterday,
    type: 'bazar',
    memberId: 'demo-mem-sakib',
    skippedMemberIds: [],
    done: true,
    doneBy: 'demo-mem-sakib',
    note: 'বাজার সম্পন্ন',
    updatedBy: 'demo-mem-sakib',
    updatedAt: tsDaysAgo(1),
  });

  // 14. Chat Messages (3 realistic messages)
  put(`messes/${DEMO_MESS_ID}/chatMessages/demo-chat-1`, {
    messId: DEMO_MESS_ID,
    senderId: DEMO_MANAGER_UID,
    senderName: 'রহিম উদ্দিন',
    text: 'সবাই এই মাসের বাজারের রসিদগুলো অ্যাপে তুলে রেখো, হিসাবটা একদম ক্লিয়ার থাকবে।',
    imageUrl: null,
    replyToId: null,
    replyPreview: null,
    mentions: [],
    pinned: true,
    pinnedBy: DEMO_MANAGER_UID,
    pinnedAt: tsDaysAgo(2),
    editedAt: null,
    deleted: false,
    deletedBy: null,
    deletedAt: null,
    createdAt: tsDaysAgo(2),
  });
  put(`messes/${DEMO_MESS_ID}/chatMessages/demo-chat-2`, {
    messId: DEMO_MESS_ID,
    senderId: 'demo-mem-sakib',
    senderName: 'সাকিব',
    text: 'আজকে দুপুরের মুরগিটা দারুণ রান্না হয়েছে! শুক্রবার বিরিয়ানি হলে ভালো হয়।',
    imageUrl: null,
    replyToId: null,
    replyPreview: null,
    mentions: [],
    pinned: false,
    pinnedBy: null,
    pinnedAt: null,
    editedAt: null,
    deleted: false,
    deletedBy: null,
    deletedAt: null,
    createdAt: tsDaysAgo(1, -60),
  });
  put(`messes/${DEMO_MESS_ID}/chatMessages/demo-chat-3`, {
    messId: DEMO_MESS_ID,
    senderId: DEMO_MEMBER_UID,
    senderName: 'করিম',
    text: 'আমি পোলে ভোট দিয়ে দিয়েছি। আরিফ, সন্ধ্যায় ডিম আর সবজি আনলে জানিও।',
    imageUrl: null,
    replyToId: 'demo-chat-2',
    replyPreview: {
      senderName: 'সাকিব',
      textSnippet: 'আজকে দুপুরের মুরগিটা দারুণ রান্না হয়েছে...',
    },
    mentions: ['demo-mem-arif'],
    pinned: false,
    pinnedBy: null,
    pinnedAt: null,
    editedAt: null,
    deleted: false,
    deletedBy: null,
    deletedAt: null,
    createdAt: tsDaysAgo(0, -180),
  });

  // 15. Shopping List
  const shopItems = [
    { id: 'demo-shop-1', text: 'চাল (মিনিকেট)', qty: '10 কেজি', done: false, by: DEMO_MANAGER_UID, byName: 'রহিম উদ্দিন' },
    { id: 'demo-shop-2', text: 'মসুর ডাল', qty: '2 কেজি', done: false, by: 'demo-mem-sakib', byName: 'সাকিব' },
    { id: 'demo-shop-3', text: 'সয়াবিন তেল', qty: '2 লিটার', done: false, by: 'demo-mem-tanvir', byName: 'তানভীর' },
    { id: 'demo-shop-4', text: 'ডিম', qty: '2 হালি', done: true, by: DEMO_MEMBER_UID, byName: 'করিম' },
  ];
  shopItems.forEach((s, idx) => {
    put(`messes/${DEMO_MESS_ID}/shoppingList/${s.id}`, {
      text: s.text,
      quantityNote: s.qty,
      sourceItemId: null,
      suggestedQty: null,
      done: s.done,
      addedBy: s.by,
      addedByName: s.byName,
      createdAt: tsDaysAgo(2 - idx * 0.3),
      doneBy: s.done ? s.by : null,
      doneByName: s.done ? s.byName : null,
      doneAt: s.done ? tsDaysAgo(0, -90) : null,
    });
  });

  // 16. Inventory Items (1 low stock item)
  const invItems = [
    { id: 'demo-inv-1', name: 'চাল', category: 'grain', unit: 'kg', qty: 8, threshold: 5, price: 72 },
    { id: 'demo-inv-2', name: 'মসুর ডাল', category: 'grain', unit: 'kg', qty: 0.5, threshold: 1.5, price: 140 },
    { id: 'demo-inv-3', name: 'সয়াবিন তেল', category: 'oil', unit: 'liter', qty: 2.5, threshold: 1, price: 185 },
    { id: 'demo-inv-4', name: 'পেঁয়াজ', category: 'vegetable', unit: 'kg', qty: 2, threshold: 1, price: 85 },
  ];
  invItems.forEach((it) => {
    put(`messes/${DEMO_MESS_ID}/inventory/${it.id}`, {
      messId: DEMO_MESS_ID,
      name: it.name,
      category: it.category,
      unit: it.unit,
      quantity: it.qty,
      threshold: it.threshold,
      approxUnitPrice: it.price,
      lowAlertSent: it.qty <= it.threshold,
      createdBy: DEMO_MANAGER_UID,
      createdAt: tsDaysAgo(20),
      updatedBy: DEMO_MANAGER_UID,
      updatedByName: 'রহিম উদ্দিন',
      updatedAt: tsDaysAgo(1),
    });
  });

  // 17. Complaint (1 sample ticket)
  put(`messes/${DEMO_MESS_ID}/complaints/demo-comp-1`, {
    messId: DEMO_MESS_ID,
    title: 'রুম ১০২-এর ফ্যানের রেগুলেটর সমস্যা',
    description: 'রেগুলেটর 2 নম্বরে রাখলে ফ্যান অনেক জোরে শব্দ করছে। ইলেকট্রিশিয়ান ডাকা দরকার।',
    category: 'electricity',
    urgency: 'normal',
    status: 'open',
    photoUrl: null,
    createdBy: 'demo-mem-tanvir',
    createdByName: 'তানভীর',
    anonymous: false,
    assignedToType: null,
    assignedToId: null,
    assignedToName: null,
    createdAt: tsDaysAgo(2),
    updatedAt: tsDaysAgo(2),
  });

  // 18. Meeting (1 upcoming meeting)
  put(`messes/${DEMO_MESS_ID}/meetings/demo-meet-1`, {
    messId: DEMO_MESS_ID,
    title: 'মাসিক হিসাব ও আগামী মাসের পরিকল্পনা',
    agenda: 'মাসের চূড়ান্ত হিসাব পর্যালোচনা, বুয়ার বেতন ও শুক্রবারের স্পেশাল মেনু নিয়ে আলোচনা।',
    date: addDaysYMD(today, 2),
    timeHHMM: '21:00',
    location: 'ডাইনিং রুম',
    status: 'scheduled',
    attendance: {},
    decisions: [],
    createdBy: DEMO_MANAGER_UID,
    createdByName: 'রহিম উদ্দিন',
    createdAt: tsDaysAgo(1),
    updatedAt: tsDaysAgo(1),
  });

  return docs;
}
