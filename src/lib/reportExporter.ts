import { toCanvas } from 'html-to-image';
import { jsPDF } from 'jspdf';

/**
 * Waits for Hind Siliguri & Inter webfonts so Bangla conjuncts (যুক্তাক্ষর)
 * shape accurately inside SVG foreignObject captures before rendering PNG/PDF.
 */
export async function ensureReportFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;

  try {
    const loads = [
      document.fonts.load('400 16px "Hind Siliguri"'),
      document.fonts.load('600 16px "Hind Siliguri"'),
      document.fonts.load('700 16px "Hind Siliguri"'),
      document.fonts.load('400 16px "Inter"'),
      document.fonts.load('600 16px "Inter"'),
      document.fonts.load('700 16px "Inter"'),
    ];
    await Promise.race([
      Promise.allSettled([...loads, document.fonts.ready]),
      new Promise<void>((resolve) => setTimeout(resolve, 3500)),
    ]);
  } catch {
    // Proceed even if browser blocks font readiness query
  }

  // Allow one animation frame for layout/glyph shaping to settle
  await new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('PNG blob creation failed'));
        }
      },
      'image/png',
      1.0
    );
  });
}

/**
 * Renders a fixed-width DOM report element into a crisp 2x HTMLCanvasElement.
 * Automatically caps scale on extreme tall canvases to avoid Android GPU limits.
 */
export async function captureElementToCanvas(
  element: HTMLElement,
  desiredScale = 2
): Promise<HTMLCanvasElement> {
  await ensureReportFontsLoaded();

  const width = Math.max(1, Math.ceil(element.scrollWidth || element.offsetWidth || 794));
  const height = Math.max(1, Math.ceil(element.scrollHeight || element.offsetHeight || 600));

  // Protect mid-range Android devices from exceeding ~16,384px max canvas height
  const maxSafeHeight = 14000;
  const safeScale =
    height * desiredScale > maxSafeHeight
      ? Math.max(1, Math.floor((maxSafeHeight / height) * 10) / 10)
      : desiredScale;

  try {
    return await toCanvas(element, {
      width,
      height,
      pixelRatio: safeScale,
      backgroundColor: '#FFFFFF',
      cacheBust: true,
    });
  } catch (firstErr) {
    // Fallback without font embedding if a cross-origin stylesheet rule blocked CSS reading
    console.warn('Primary report capture failed, retrying with skipFonts:', firstErr);
    return await toCanvas(element, {
      width,
      height,
      pixelRatio: safeScale,
      backgroundColor: '#FFFFFF',
      skipFonts: true,
    });
  }
}

export async function captureElementToPngBlob(
  element: HTMLElement,
  scale = 2
): Promise<Blob> {
  const canvas = await captureElementToCanvas(element, scale);
  return canvasToPngBlob(canvas);
}

/**
 * Generates an A4 multi-page PDF Blob from pre-paginated report page DOM nodes.
 * Each page is rendered at 2x resolution for crisp Bangla conjuncts, fitted
 * cleanly within A4 margins without clipping or mid-row cuts.
 */
export async function exportPagesToPdfBlob(
  pageElements: HTMLElement[]
): Promise<Blob> {
  if (pageElements.length === 0) {
    throw new Error('কোনো রিপোর্ট পৃষ্ঠা পাওয়া যায়নি।');
  }

  await ensureReportFontsLoaded();

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = 210;
  const pageHeightMm = 297;
  const marginMm = 7;
  const maxW = pageWidthMm - marginMm * 2;
  const maxH = pageHeightMm - marginMm * 2;

  for (let i = 0; i < pageElements.length; i++) {
    const el = pageElements[i];
    const canvas = await captureElementToCanvas(el, 2);
    const imgData = canvas.toDataURL('image/png', 1.0);

    const aspect = canvas.width / Math.max(1, canvas.height);
    let drawW = maxW;
    let drawH = drawW / aspect;

    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH * aspect;
    }

    const offsetX = (pageWidthMm - drawW) / 2;
    const offsetY = marginMm;

    if (i > 0) {
      pdf.addPage('a4', 'portrait');
    }

    pdf.addImage(imgData, 'PNG', offsetX, offsetY, drawW, drawH, undefined, 'FAST');

    // Yield briefly between pages so mid-range mobile browsers stay responsive
    if (i < pageElements.length - 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    }
  }

  return pdf.output('blob');
}

/**
 * Triggers a clean browser file download using a temporary anchor element.
 * Never uses window.open.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 5000);
}

/**
 * Checks whether the current browser supports sharing image files via Web Share API.
 */
export function canWebSharePngFile(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const probe = new File([new Uint8Array([137, 80, 78, 71])], 'probe.png', {
      type: 'image/png',
    });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export function canWebShareText(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }

  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function buildWhatsAppUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
