import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const rootDir = process.cwd();

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 4 * 1024 * 1024; // ~3MB binary max

const RECEIPT_OCR_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'string',
      description:
        'Comma-separated list of purchased items copied faithfully in the original language/script from the receipt. Empty string if unreadable.',
    },
    total: {
      type: ['number', 'null'],
      description:
        'Grand total amount printed on the receipt as a plain positive number. MUST be null if missing, blurry, cut off, or uncertain. Never guess or invent a total.',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description:
        'Overall OCR confidence for reading items and grand total from this receipt image.',
    },
    note: {
      type: 'string',
      description: 'Short Bangla note explaining any uncertainty or blank if clear.',
    },
  },
  required: ['items', 'total', 'confidence', 'note'],
};

const RECEIPT_SYSTEM_INSTRUCTION = [
  'You are an accurate receipt/memo OCR extractor for a Bangladeshi mess/hostel expense app.',
  'Extract purchased items and the printed grand total from the attached photo (Bangla or English, printed or handwritten).',
  'CRITICAL RULES:',
  '- NEVER guess, estimate, or invent a total amount. If the total is missing, blurry, cropped, or unclear, return total: null and confidence: "low".',
  '- Keep item names faithful to the receipt text; do not translate user item names unnecessarily.',
  '- Return plain JSON matching the provided schema only.',
].join('\n');

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function handleReceiptOcr(req: Request, res: Response): Promise<void> {
  const body = req.body as { base64Data?: unknown; mimeType?: unknown } | undefined;
  const rawBase64 = typeof body?.base64Data === 'string' ? body.base64Data.trim() : '';
  const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    res.status(400).json({
      ok: false,
      errorCode: 'invalid_mime',
      errorBn: 'শুধু JPG, PNG বা WebP ছবি সমর্থিত। ম্যানুয়ালি পরিমাণ লিখুন।',
    });
    return;
  }

  // Strip optional data URL prefix if caller included it.
  const base64Data = rawBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').replace(/\s+/g, '');

  if (!base64Data || base64Data.length < 32 || base64Data.length > MAX_BASE64_LENGTH) {
    res.status(400).json({
      ok: false,
      errorCode: 'invalid_image',
      errorBn: 'ছবিটি পড়া যায়নি বা সাইজ বেশি বড়। ছবি সংযুক্ত রেখে ম্যানুয়ালি পরিমাণ লিখুন।',
    });
    return;
  }

  const ai = getGenAIClient();
  if (!ai) {
    res.status(503).json({
      ok: false,
      errorCode: 'missing_key',
      errorBn: 'এই মুহূর্তে স্বয়ংক্রিয় রসিদ পড়া (OCR) চালু নেই। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
    });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction: RECEIPT_SYSTEM_INSTRUCTION,
      input: [
        {
          type: 'text',
          text: 'Read this market receipt/bazar memo photo and extract items and the grand total.',
        },
        {
          type: 'image',
          data: base64Data,
          mime_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RECEIPT_OCR_SCHEMA,
      },
    });

    const rawText = typeof interaction.output_text === 'string' ? interaction.output_text.trim() : '';
    if (!rawText) {
      res.json({
        ok: false,
        errorCode: 'empty_output',
        errorBn: 'রসিদ থেকে লেখা পড়া যায়নি। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
      });
      return;
    }

    let parsed: {
      items?: unknown;
      total?: unknown;
      confidence?: unknown;
      note?: unknown;
    };
    try {
      parsed = JSON.parse(rawText) as typeof parsed;
    } catch {
      res.json({
        ok: false,
        errorCode: 'parse_error',
        errorBn: 'রসিদের তথ্য স্পষ্ট বোঝা যায়নি। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
      });
      return;
    }

    const items =
      typeof parsed.items === 'string' ? parsed.items.trim().slice(0, 500) : '';
    const confidenceRaw = parsed.confidence;
    const confidence: 'high' | 'medium' | 'low' =
      confidenceRaw === 'high' || confidenceRaw === 'medium' ? confidenceRaw : 'low';
    const rawTotal = parsed.total;
    const validTotal =
      typeof rawTotal === 'number' &&
      Number.isFinite(rawTotal) &&
      rawTotal > 0 &&
      rawTotal <= 10_000_000
        ? Math.round(rawTotal * 100) / 100
        : null;
    const note = typeof parsed.note === 'string' ? parsed.note.trim().slice(0, 200) : '';

    // Never return a guessed total on low confidence
    const safeTotal = confidence === 'low' ? null : validTotal;

    res.json({
      ok: true,
      items,
      total: safeTotal,
      confidence,
      note,
    });
  } catch (err) {
    console.error('[receipt-ocr] error:', err instanceof Error ? err.message : String(err));
    res.status(502).json({
      ok: false,
      errorCode: 'ocr_failed',
      errorBn: 'রসিদ পড়া যায়নি (সার্ভার সমস্যা)। ছবি সংযুক্ত থাকবে — ম্যানুয়ালি পরিমাণ লিখুন।',
    });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  app.post('/api/receipt-ocr', (req, res) => {
    void handleReceiptOcr(req, res);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/manifest.webmanifest', (req, res) => {
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const hostOnly = rawHost.split(':')[0] || '';
    const testMarkers = [
      'test',
      'gen-lang',
      'localhost',
      '127.0.0.1',
      '0.0.0.0',
      'ais-dev',
      'ais-pre',
      '.run.app',
      'preview',
      'staging',
      'webcontainer',
      'aistudio',
      'ngrok',
      'vercel.app',
      'netlify.app',
      'pages.dev',
    ];
    const isTestHost =
      !hostOnly ||
      !hostOnly.includes('.') ||
      /^[0-9.:[\]]+$/.test(hostOnly) ||
      hostOnly.startsWith('dev.') ||
      hostOnly.startsWith('beta.') ||
      testMarkers.some((m) => hostOnly.includes(m));

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      id: '/app',
      name: isTestHost ? '[TEST] Mess Manager' : 'Mess Manager',
      short_name: isTestHost ? '[TEST] Mess' : 'Mess Manager',
      description: 'মেসের হিসাব, ঝামেলা শেষ।',
      theme_color: '#0B5D3B',
      background_color: '#F7F8F5',
      display: 'standalone',
      start_url: '/app',
      scope: '/',
      lang: 'bn',
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-maskable-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(rootDir, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req, res, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

void startServer();
