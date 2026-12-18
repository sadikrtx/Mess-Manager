export interface CompressedReceiptPhoto {
  /** Data URI safe for storing inside bazar.receiptUrl (<= 125_000 chars). */
  dataUrl: string;
  /** Raw base64 payload (no data: prefix) for sending to /api/receipt-ocr. */
  ocrBase64: string;
  ocrMimeType: 'image/jpeg';
}

export interface ReceiptOcrDraftResult {
  ok: boolean;
  items: string;
  total: number | null;
  confidence: 'high' | 'medium' | 'low';
  note: string;
  errorBn: string | null;
}

const MAX_INPUT_BYTES = 12 * 1024 * 1024;
const MAX_STORED_DATA_URL_CHARS = 125_000; // Fits safely under firestore.rules 140_000 limit
const OCR_MAX_DIMENSION = 1400;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('ছবিটি সঠিক ফরম্যাটে নেই।'));
    img.src = src;
  });
}

function renderJpeg(img: HTMLImageElement, maxDim: number, quality: number): string {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(w, h, 1));
  const targetW = Math.max(1, Math.round(w * scale));
  const targetH = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ছবি প্রসেস করা যায়নি।');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Produces both a crisp OCR payload and a compact JPEG data URL guaranteed
 * to fit within Firestore's bazar.receiptUrl cap (since Firebase Storage is unavailable).
 */
export async function compressReceiptPhoto(file: File): Promise<CompressedReceiptPhoto> {
  if (!file.type.startsWith('image/')) {
    throw new Error('শুধু ছবির ফাইল (JPG, PNG, WebP) নির্বাচন করুন।');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('ছবিটি ১২MB এর চেয়ে ছোট হতে হবে।');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  if (!rawDataUrl) {
    throw new Error('ছবিটি পড়া যায়নি।');
  }

  const img = await loadImage(rawDataUrl);

  // Higher resolution copy for OCR legibility
  const ocrDataUrl = renderJpeg(img, OCR_MAX_DIMENSION, 0.8);
  const ocrBase64 = ocrDataUrl.replace(/^data:image\/jpeg;base64,/, '');

  // Compact copy for attaching to bazar entry in Firestore
  const attempts: Array<{ maxDim: number; quality: number }> = [
    { maxDim: 900, quality: 0.72 },
    { maxDim: 780, quality: 0.62 },
    { maxDim: 680, quality: 0.54 },
    { maxDim: 580, quality: 0.46 },
    { maxDim: 480, quality: 0.4 },
    { maxDim: 400, quality: 0.34 },
  ];

  let storedDataUrl = '';
  for (const a of attempts) {
    const candidate = renderJpeg(img, a.maxDim, a.quality);
    if (candidate.length <= MAX_STORED_DATA_URL_CHARS) {
      storedDataUrl = candidate;
      break;
    }
    storedDataUrl = candidate;
  }

  if (!storedDataUrl || storedDataUrl.length > MAX_STORED_DATA_URL_CHARS) {
    throw new Error('ছবিটি সংযুক্ত করার জন্য বেশি বড়। কম রেজোলিউশনে আবার ছবি তুলুন।');
  }

  return {
    dataUrl: storedDataUrl,
    ocrBase64,
    ocrMimeType: 'image/jpeg',
  };
}

/**
 * Sends a compressed receipt image to `/api/receipt-ocr`.
 * Always fails gracefully with an honest Bangla message; never invents a total.
 */
export async function extractReceiptDraft(
  base64Data: string,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
): Promise<ReceiptOcrDraftResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      items: '',
      total: null,
      confidence: 'low',
      note: '',
      errorBn: 'অফলাইনে রসিদ পড়া যাবে না। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
    };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 25_000);

  try {
    const resp = await fetch('/api/receipt-ocr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base64Data, mimeType }),
      signal: controller.signal,
    });

    const contentType = resp.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        items: '',
        total: null,
        confidence: 'low',
        note: '',
        errorBn: 'এই সার্ভারে স্বয়ংক্রিয় রসিদ পড়া (OCR) চালু নেই। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
      };
    }

    const data = (await resp.json()) as {
      ok?: boolean;
      items?: unknown;
      total?: unknown;
      confidence?: unknown;
      note?: unknown;
      errorBn?: unknown;
    };

    if (!data.ok) {
      return {
        ok: false,
        items: '',
        total: null,
        confidence: 'low',
        note: '',
        errorBn:
          typeof data.errorBn === 'string' && data.errorBn.trim()
            ? data.errorBn
            : 'রসিদ পড়া যায়নি। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
      };
    }

    const items = typeof data.items === 'string' ? data.items.trim() : '';
    const confidence: 'high' | 'medium' | 'low' =
      data.confidence === 'high' || data.confidence === 'medium' ? data.confidence : 'low';
    const rawTotal = data.total;
    const total =
      confidence !== 'low' &&
      typeof rawTotal === 'number' &&
      Number.isFinite(rawTotal) &&
      rawTotal > 0 &&
      rawTotal <= 10_000_000
        ? Math.round(rawTotal * 100) / 100
        : null;
    const note = typeof data.note === 'string' ? data.note.trim() : '';

    return {
      ok: true,
      items,
      total,
      confidence,
      note,
      errorBn:
        confidence === 'low' || total === null
          ? 'রসিদের মোট টাকা নিশ্চিতভাবে পড়া যায়নি। ছবি সংযুক্ত থাকবে — দয়া করে পরিমাণ যাচাই করে লিখুন।'
          : null,
    };
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      items: '',
      total: null,
      confidence: 'low',
      note: '',
      errorBn: aborted
        ? 'রসিদ পড়তে বেশি সময় লাগছে। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।'
        : 'রসিদ পড়া যায়নি। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}
