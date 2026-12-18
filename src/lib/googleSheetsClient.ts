import {
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
} from 'firebase/auth';
import { auth } from './firebase';
import type { SpreadsheetWorkbookData } from './spreadsheetExportEngine';

/** Minimal least-privilege Workspace scope: app can only access spreadsheets it creates. */
export const GOOGLE_SHEETS_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

// Access token kept strictly in JS memory — never persisted in localStorage/sessionStorage.
let cachedSheetsAccessToken: string | null = null;
let authListenerInitialized = false;

function ensureAuthClearListener(): void {
  if (authListenerInitialized || !auth) return;
  authListenerInitialized = true;
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedSheetsAccessToken = null;
    }
  });
}

export interface SheetsExportResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
}

export class SheetsNotConnectedError extends Error {
  code: 'no_user' | 'email_only' | 'cancelled' | 'no_token' | 'unauthorized';
  constructor(
    code: SheetsNotConnectedError['code'],
    message: string
  ) {
    super(message);
    this.name = 'SheetsNotConnectedError';
    this.code = code;
  }
}

async function requestSheetsAccessToken(): Promise<string> {
  ensureAuthClearListener();

  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new SheetsNotConnectedError(
      'no_user',
      'Google Sheets এ এক্সপোর্ট করতে আগে সাইন ইন করুন।'
    );
  }

  const hasGoogle = currentUser.providerData.some((p) => p.providerId === 'google.com');
  if (!hasGoogle) {
    throw new SheetsNotConnectedError(
      'email_only',
      'Google Sheets এক্সপোর্টের জন্য Google অ্যাকাউন্ট দিয়ে সাইন ইন করা থাকতে হবে। আপনি এখনই CSV বা Excel (.xlsx) ডাউনলোড করতে পারেন।'
    );
  }

  if (cachedSheetsAccessToken) {
    return cachedSheetsAccessToken;
  }

  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_SHEETS_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = { prompt: 'consent' };
  if (currentUser.email) {
    params.login_hint = currentUser.email;
  }
  provider.setCustomParameters(params);

  try {
    const result = await reauthenticateWithPopup(currentUser, provider);
    const cred = GoogleAuthProvider.credentialFromResult(result);
    if (!cred?.accessToken) {
      throw new SheetsNotConnectedError(
        'no_token',
        'Google Sheets এর অনুমতি টোকেন পাওয়া যায়নি। আবার চেষ্টা করুন অথবা CSV/Excel ডাউনলোড করুন।'
      );
    }
    cachedSheetsAccessToken = cred.accessToken;
    return cachedSheetsAccessToken;
  } catch (err) {
    if (err instanceof SheetsNotConnectedError) throw err;
    const code = (err as { code?: string })?.code ?? '';
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/popup-blocked'
    ) {
      throw new SheetsNotConnectedError(
        'cancelled',
        'Google অনুমতি পপ-আপ বন্ধ বা ব্লক হয়েছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।'
      );
    }
    throw new SheetsNotConnectedError(
      'no_token',
      'Google অ্যাকাউন্ট সংযোগ করা যায়নি। CSV বা Excel (.xlsx) ডাউনলোড চালু আছে।'
    );
  }
}

export function clearSheetsAccessToken(): void {
  cachedSheetsAccessToken = null;
}

/**
 * One-way export: creates a brand-new Google Sheet in the signed-in owner's Google Drive
 * and writes every tab from `workbook`. Never reads from Sheets or overwrites app হিসাব.
 */
export async function exportWorkbookToNewGoogleSheet(
  workbook: SpreadsheetWorkbookData
): Promise<SheetsExportResult> {
  const token = await requestSheetsAccessToken();

  const createResp = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: workbook.title.slice(0, 120),
      },
      sheets: workbook.sheets.map((s) => ({
        properties: {
          title: s.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 80) || 'Sheet',
        },
      })),
    }),
  });

  if (createResp.status === 401 || createResp.status === 403) {
    cachedSheetsAccessToken = null;
    throw new SheetsNotConnectedError(
      'unauthorized',
      'Google Sheets এর অনুমতি বাতিল হয়েছে বা সক্রিয় নয়। আবার চেষ্টা করুন।'
    );
  }

  if (!createResp.ok) {
    throw new Error(
      `Google Sheets তৈরি করা যায়নি (HTTP ${createResp.status})।`
    );
  }

  const created = (await createResp.json()) as {
    spreadsheetId?: string;
    spreadsheetUrl?: string;
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetUrl =
    created.spreadsheetUrl ||
    (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}` : '');

  if (!spreadsheetId) {
    throw new Error('Google Sheets আইডি পাওয়া যায়নি।');
  }

  // Use actual sheet titles returned by the API (never hardcode "Sheet1").
  const valueData = workbook.sheets.map((s, idx) => {
    const actualTitle =
      created.sheets?.[idx]?.properties?.title ??
      (s.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 80) || `Sheet${idx + 1}`);
    const escapedTitle = `'${actualTitle.replace(/'/g, "''")}'`;
    return {
      range: `${escapedTitle}!A1`,
      values: s.rows,
    };
  });

  const writeResp = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueData,
      }),
    }
  );

  if (writeResp.status === 401 || writeResp.status === 403) {
    cachedSheetsAccessToken = null;
    throw new SheetsNotConnectedError(
      'unauthorized',
      'Sheet-এ তথ্য লেখার অনুমতি পাওয়া যায়নি। আবার চেষ্টা করুন।'
    );
  }

  if (!writeResp.ok) {
    throw new Error(
      `Sheet তৈরি হয়েছে কিন্তু তথ্য লেখা যায়নি (HTTP ${writeResp.status})।`
    );
  }

  return { spreadsheetId, spreadsheetUrl };
}
