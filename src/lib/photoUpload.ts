import { APP_ENV } from './env';
import { app } from './firebase';
import { getFirebaseConfig, IS_FIREBASE_CONFIGURED } from '../config/firebase';

export interface CompressedPhotoResult {
  blob: Blob;
  width: number;
  height: number;
}

export interface PhotoUploadOutcome {
  url: string | null;
  error: string | null;
  compressedBytes: number;
}

const MAX_EDGE_PX = 960;
const JPEG_QUALITY = 0.72;
const UPLOAD_TIMEOUT_MS = 10_000;

export async function compressImageFile(file: File): Promise<CompressedPhotoResult> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Image compression requires a browser environment');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width || 1;
    const srcH = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, MAX_EDGE_PX / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('Image compression produced empty blob'));
        },
        'image/jpeg',
        JPEG_QUALITY
      );
    });

    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadComplaintPhoto(params: {
  messId: string;
  complaintId: string;
  file: File;
  lang?: 'bn' | 'en';
}): Promise<PhotoUploadOutcome> {
  const { messId, complaintId, file, lang = 'bn' } = params;

  if (!IS_FIREBASE_CONFIGURED || !app) {
    return {
      url: null,
      error:
        lang === 'en'
          ? 'Storage not configured — saved without photo.'
          : 'ছবি সংরক্ষণের স্টোরেজ চালু নেই — ছবি ছাড়াই জমা হয়েছে।',
      compressedBytes: 0,
    };
  }

  let compressed: CompressedPhotoResult;
  try {
    compressed = await compressImageFile(file);
  } catch {
    return {
      url: null,
      error:
        lang === 'en'
          ? 'Could not process selected photo — saved without photo.'
          : 'ছবিটি প্রসেস করা যায়নি — ছবি ছাড়াই অভিযোগ জমা হয়েছে।',
      compressedBytes: 0,
    };
  }

  const config = getFirebaseConfig();
  if (!config.storageBucket?.trim()) {
    return {
      url: null,
      error:
        lang === 'en'
          ? 'Photo storage unavailable right now — saved without photo.'
          : 'ছবি আপলোডের স্টোরেজ এখন অনুপলব্ধ — ছবি ছাড়াই অভিযোগ জমা হয়েছে।',
      compressedBytes: compressed.blob.size,
    };
  }

  try {
    const storageMod = await import('firebase/storage');
    const storage = storageMod.getStorage(app);
    const safeEnv = APP_ENV === 'production' ? 'prod' : 'test';
    const path = `messes/${messId}/complaints/${complaintId}/${safeEnv}_${Date.now()}.jpg`;
    const fileRef = storageMod.ref(storage, path);

    const uploadWork = async (): Promise<string> => {
      await storageMod.uploadBytes(fileRef, compressed.blob, {
        contentType: 'image/jpeg',
      });
      return storageMod.getDownloadURL(fileRef);
    };

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('upload-timeout')), UPLOAD_TIMEOUT_MS);
    });

    const url = await Promise.race([uploadWork(), timeoutPromise]);
    return { url, error: null, compressedBytes: compressed.blob.size };
  } catch (err) {
    console.warn('Complaint photo upload failed gracefully:', err);
    return {
      url: null,
      error:
        lang === 'en'
          ? 'Photo upload failed — complaint saved without photo.'
          : 'ছবি আপলোড হয়নি — তবে আপনার অভিযোগটি ছবি ছাড়াই জমা হয়েছে।',
      compressedBytes: compressed.blob.size,
    };
  }
}

export async function uploadUtilityMeterPhoto(params: {
  messId: string;
  meterId: string;
  file: File;
  lang?: 'bn' | 'en';
}): Promise<PhotoUploadOutcome> {
  const { messId, meterId, file, lang = 'bn' } = params;

  if (!IS_FIREBASE_CONFIGURED || !app) {
    return {
      url: null,
      error:
        lang === 'en'
          ? 'Storage not configured — photo not uploaded.'
          : 'ছবি সংরক্ষণের স্টোরেজ চালু নেই — ছবি আপলোড হয়নি।',
      compressedBytes: 0,
    };
  }

  let compressed: CompressedPhotoResult;
  try {
    compressed = await compressImageFile(file);
  } catch {
    return {
      url: null,
      error:
        lang === 'en'
          ? 'Could not process the selected photo.'
          : 'নির্বাচিত ছবিটি প্রসেস করা যায়নি।',
      compressedBytes: 0,
    };
  }

  const config = getFirebaseConfig();
  if (!config.storageBucket?.trim()) {
    return {
      url: null,
      error:
        lang === 'en'
          ? 'Photo storage unavailable right now.'
          : 'ছবি আপলোডের স্টোরেজ এখন অনুপলব্ধ।',
      compressedBytes: compressed.blob.size,
    };
  }

  try {
    const storageMod = await import('firebase/storage');
    const storage = storageMod.getStorage(app);
    const safeEnv = APP_ENV === 'production' ? 'prod' : 'test';
    const path = `messes/${messId}/utilityMeters/${meterId}/${safeEnv}_${Date.now()}.jpg`;
    const fileRef = storageMod.ref(storage, path);

    const uploadWork = async (): Promise<string> => {
      await storageMod.uploadBytes(fileRef, compressed.blob, {
        contentType: 'image/jpeg',
      });
      return storageMod.getDownloadURL(fileRef);
    };

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('upload-timeout')), UPLOAD_TIMEOUT_MS);
    });

    const url = await Promise.race([uploadWork(), timeoutPromise]);
    return { url, error: null, compressedBytes: compressed.blob.size };
  } catch (err) {
    console.warn('Utility meter photo upload failed:', err);
    return {
      url: null,
      error:
        lang === 'en'
          ? 'Photo upload failed — try again or save without photo.'
          : 'ছবি আপলোড হয়নি — আবার চেষ্টা করুন অথবা ছবি ছাড়া সংরক্ষণ করুন।',
      compressedBytes: compressed.blob.size,
    };
  }
}

