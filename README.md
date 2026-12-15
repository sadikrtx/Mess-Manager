# Mess Manager

মেসের হিসাব, ঝামেলা শেষ — shared hostel/mess meal, bazar, deposit, fixed cost, monthly closing, report export, and notice/duty tracker.

## Firebase Environment Configuration

All Firebase Web SDK configuration lives in **`src/config/firebase.ts`**:

- **TEST environment** (`test`, `gen-lang`, `localhost`, preview domains, `mess-manager-test.web.app`, `mess-manager-test.firebaseapp.com`, or uncertain hostnames): uses the `mess-manager-test` web config and renders the amber `[TEST]` banner + `[TEST]` document title. Google Analytics stays **OFF** on test builds so test traffic never pollutes metrics.
- **PRODUCTION environment**: uses the empty placeholder config (`TODO owner: production Firebase config ekhane bosbe`) until production credentials are added. If deployed to a production domain before configuring production credentials, the app renders the Bangla maintenance screen (`"সাইট এখনো চালু হয়নি।"`).
- **Firestore Database ID**: Targets `(default)` on `mess-manager-test` (matching the existing Firestore database on that project). Override with `VITE_FIREBASE_DATABASE_ID` and update `firebase.json` if a named database is used later.

### Optional Build-Time Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env*` files with secrets). In test builds, omitting these falls back to `TEST_FIREBASE_CONFIG_BASE` in `src/config/firebase.ts`:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_MEASUREMENT_ID`
- `VITE_FIREBASE_DATABASE_ID`
- `VITE_FIREBASE_VAPID_KEY` (optional Web Push public VAPID key)

## Commands

```bash
npm install
npm run lint          # TypeScript check (tsc --noEmit)
npx eslint firestore.rules
npm run build         # Production Vite build -> dist/
```

## Test Deployment (GitHub Actions)

- Workflow: `.github/workflows/deploy-test.yml` (runs on push to `main` or manual `workflow_dispatch`)
- Target Firebase project: `mess-manager-test` (`.firebaserc` default)
- Deploys **Hosting (`dist/`) + `firestore.rules`** together in one command
- Required GitHub Repository Secret: `FIREBASE_SERVICE_ACCOUNT_MESS_MANAGER_TEST` (Firebase service account JSON)
