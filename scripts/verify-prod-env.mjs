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

const appEnv = (process.env.VITE_APP_ENV || process.env.APP_ENV || '').trim();
if (appEnv !== 'production') {
  console.error(
    `FAIL: Production build requires VITE_APP_ENV=production (got "${appEnv || 'empty'}").`
  );
  process.exit(1);
}

const missing = REQUIRED_VARS.filter((key) => !(process.env[key] || '').trim());
if (missing.length > 0) {
  console.error(
    `FAIL: Missing required production Firebase env vars: ${missing.join(', ')}. Set them in GitHub Settings → Secrets and variables → Actions → Variables.`
  );
  process.exit(1);
}

const projectId = (process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
if (projectId !== EXPECTED_PROJECT_ID) {
  console.error(
    `FAIL: Production build MUST target "${EXPECTED_PROJECT_ID}", got "${projectId}". Refusing to mix environments.`
  );
  process.exit(1);
}

const authDomain = (process.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim().toLowerCase();
if (!authDomain.includes('messfamily') || authDomain.includes('mess-manager-test')) {
  console.error(
    `FAIL: VITE_FIREBASE_AUTH_DOMAIN ("${authDomain}") does not match production project "${EXPECTED_PROJECT_ID}".`
  );
  process.exit(1);
}

const storageBucket = (process.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim().toLowerCase();
if (!storageBucket.includes('messfamily') || storageBucket.includes('mess-manager-test')) {
  console.error(
    `FAIL: VITE_FIREBASE_STORAGE_BUCKET ("${storageBucket}") does not match production project "${EXPECTED_PROJECT_ID}".`
  );
  process.exit(1);
}

const rawAllowlist = (process.env.VITE_SUPER_ADMIN_EMAILS ?? 'sadikrtx3060@gmail.com').trim();
const allowlist = rawAllowlist
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
if (allowlist.length === 0) {
  console.error(
    'FAIL: Production build requires a non-empty VITE_SUPER_ADMIN_EMAILS allowlist (valid email address).'
  );
  process.exit(1);
}

console.log(
  `OK: MessFamily production config verified (project=${projectId}, authDomain=${authDomain}, superAdmins=${allowlist.length}).`
);
