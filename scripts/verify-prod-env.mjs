#!/usr/bin/env node
/**
 * Fail-safe preflight check for MessFamily PRODUCTION builds.
 * Refuses to build if any required Firebase Web Config var is missing,
 * if VITE_APP_ENV is not "production", or if the project is not "messfamily".
 */
const REQUIRED_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
];

const EXPECTED_PROJECT_ID = 'messfamily';
const EXPECTED_AUTH_DOMAIN = 'messfamily.firebaseapp.com';

const appEnv = (process.env.VITE_APP_ENV || process.env.APP_ENV || '').trim();
if (appEnv !== 'production') {
  console.error('FAIL: Production build requires VITE_APP_ENV=production.');
  process.exit(1);
}

const missing = REQUIRED_VARS.filter((key) => !(process.env[key] || '').trim());
if (missing.length > 0) {
  console.error(
    `FAIL: Missing required production Firebase env vars: ${missing.join(', ')}. Set them in GitHub Settings → Secrets and variables → Actions → Variables.`
  );
  process.exit(1);
}

const formatErrors = [];

const checkCleanString = (key) => {
  const raw = process.env[key] || '';
  const trimmed = raw.trim();
  if (/[\r\n]/.test(raw)) {
    formatErrors.push(`${key} (contains newline)`);
  }
  if (/^["']|["']$/.test(trimmed) || /[,;]$/.test(trimmed)) {
    formatErrors.push(`${key} (contains surrounding quotes or trailing punctuation)`);
  }
  if (/\s/.test(trimmed)) {
    formatErrors.push(`${key} (contains internal whitespace)`);
  }
  if (trimmed.toLowerCase().includes('mess-manager-test')) {
    formatErrors.push(`${key} (contains TEST project value)`);
  }
  return trimmed;
};

for (const key of REQUIRED_VARS) {
  checkCleanString(key);
}

const apiKey = (process.env.VITE_FIREBASE_API_KEY || '').trim();
if (!apiKey.startsWith('AIza') || apiKey.length < 30) {
  formatErrors.push('VITE_FIREBASE_API_KEY (invalid format)');
}

const projectId = (process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
if (projectId !== EXPECTED_PROJECT_ID) {
  formatErrors.push(`VITE_FIREBASE_PROJECT_ID (must equal "${EXPECTED_PROJECT_ID}")`);
}

const authDomain = (process.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim().toLowerCase();
if (authDomain !== EXPECTED_AUTH_DOMAIN) {
  formatErrors.push(`VITE_FIREBASE_AUTH_DOMAIN (must equal "${EXPECTED_AUTH_DOMAIN}")`);
}

const storageBucket = (process.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim().toLowerCase();
if (!storageBucket.includes(EXPECTED_PROJECT_ID) || storageBucket.includes('mess-manager-test')) {
  formatErrors.push(`VITE_FIREBASE_STORAGE_BUCKET (must target "${EXPECTED_PROJECT_ID}")`);
}

const senderId = (process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim();
if (!/^\d{6,20}$/.test(senderId)) {
  formatErrors.push('VITE_FIREBASE_MESSAGING_SENDER_ID (must be digits only)');
}

const appId = (process.env.VITE_FIREBASE_APP_ID || '').trim();
if (!/^1:\d+:web:[a-f0-9]+$/i.test(appId)) {
  formatErrors.push('VITE_FIREBASE_APP_ID (invalid Firebase web app ID format)');
}

const rawMeasurementId = process.env.VITE_FIREBASE_MEASUREMENT_ID || '';
if (rawMeasurementId.trim()) {
  const mId = checkCleanString('VITE_FIREBASE_MEASUREMENT_ID');
  if (!/^G-[A-Z0-9]+$/i.test(mId)) {
    formatErrors.push('VITE_FIREBASE_MEASUREMENT_ID (must match G-XXXXXXXXXX)');
  }
}

const rawAllowlist = (process.env.VITE_SUPER_ADMIN_EMAILS ?? 'sadikrtx3060@gmail.com').trim();
const allowlist = rawAllowlist
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
if (allowlist.length === 0) {
  formatErrors.push('VITE_SUPER_ADMIN_EMAILS (must contain at least one valid email address)');
}

if (formatErrors.length > 0) {
  console.error(
    `FAIL: Invalid production Firebase configuration:\n - ${formatErrors.join('\n - ')}`
  );
  process.exit(1);
}

console.log(
  `OK: MessFamily production config verified (project=${EXPECTED_PROJECT_ID}, authDomain=${EXPECTED_AUTH_DOMAIN}, superAdmins=${allowlist.length}).`
);
