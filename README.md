# BoliPatti — Voice Micro-Contracts, Bills & Offline Income Vault

**Live App:** https://bolipatti.vercel.app/

BoliPatti is a mobile-first, offline-capable web app built for India's informal workforce (painters, electricians, plumbers, carpenters, contractors). Speak a job deal in Hindi (`hi-IN`), Marathi (`mr-IN`), or Indian English / Hinglish (`en-IN`), review structured terms with one spoken follow-up, lock a tamper-evident SHA-256 receipt, share via WhatsApp with scannable UPI QR and PDFs, and track verified earnings in a voice-queryable Vault.

---

## Fresh-Clone Quick Start (Docker — Zero API Keys Required)

BoliPatti runs completely offline-first out of the box in **Local Mode** with no `.env` file or paid API keys required:

```bash
git clone https://github.com/Darshil-Oswal/bolipatti.git
cd bolipatti
docker compose up --build
```

Then open **http://localhost:3000** in your browser.

- `/api/status` returns `{"mode":"local","hasCloudKey":false}` when no cloud keys are set.
- `docker-compose.yml` includes a container `healthcheck` on `/api/status`, so `docker compose up --build -d --wait` waits cleanly until port `3000` is ready (stop with `docker compose down`).

### Local Client Development (Optional)

```bash
cd client
npm install
npm test        # Runs parser, voice runtime, PDF/QR, crypto, and Vault tests via esbuild
npm run build   # TypeScript check (tsc -b) + Vite production build -> client/dist
```

---

## Environment Variables & API Keys

All variables are **optional**. Copy `.env.example` to `.env` only if you want to enable optional Cloud Hybrid AI refinement or server port customization:

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `3000` | Port exposed by the Express server (`server/index.js`). |
| `NODE_ENV` | No | `production` | Node runtime environment mode. |
| `GEMINI_API_KEY` | No | *(empty — Local Mode)* | Enables Hybrid AI transcript refinement (`/api/parse`) and MediaRecorder audio transcription fallback (`/api/transcribe`) using Gemini. |
| `GEMINI_MODEL` | No | `gemini-2.5-flash` | Gemini model ID used when `GEMINI_API_KEY` is configured. |
| `SARVAM_API_KEY` | No | *(empty — Local Mode)* | Alternative optional Cloud AI provider (`sarvam-m` for `/api/parse` and `saarika:v2` STT for `/api/transcribe`) used if `GEMINI_API_KEY` is unset. |

> **Zero-Key Local Mode:** When neither `GEMINI_API_KEY` nor `SARVAM_API_KEY` is set, BoliPatti automatically runs 100% locally using the deterministic browser parser (`client/src/engine/localParser.ts`), Web Crypto SHA-256 (`client/src/engine/crypto.ts`), IndexedDB (`client/src/store/vaultDb.ts`), and client-side `jsPDF` generation (`client/src/components/PdfExport.ts`).

---

## What Is Implemented in This Repository

### 1. Voice Capture & Multi-Layer Speech Handling
- **Continuous Voice Input (`client/src/engine/speech.ts`):** Uses browser `SpeechRecognition` / `webkitSpeechRecognition` with `continuous = true`, `interimResults = true`, `2.5s` silence auto-stop debounce, Android cumulative segment deduplication (`mergeSpeechSegments`), `mr-IN -> hi-IN -> en-IN -> en-US` locale fallback, and premature-pause auto-restart without concurrent `getUserMedia` mic-locking during Web Speech.
- **Explicit Diagnostics & Cloud Fallback (`SpeakScreen.tsx`):** Surfaces browser/mic errors (`not-allowed`, `audio-capture`, `network`, `insecure-context`), includes 1-tap `Type or edit` input + 1-tap demo chips (`New Deal`, `Add Advance`, `Ask Earnings`), and automatically falls back to `MediaRecorder` + `POST /api/transcribe` in Hybrid AI mode.

### 2. Zero-Key Hinglish, Marathlish & Devanagari Parser
- **`client/src/engine/localParser.ts`:** Normalizes Devanagari numerals (`०–९`), spoken Hindi/Marathi fraction/number words (`sawa`, `saade`, `dedh`, `पच्चीस हजार`, `4.5k`, `₹25,000`), customer names (`Sharma ji`, `Mrs. Deshmukh`, `शर्मा जी`), materials lists, material payer (`client`, `worker`, `worker_reimbursed`), target dates (rejecting invalid calendar dates like `30 Feb` and `31 Apr`), and mid-job updates separating **Extra Work Addendums** from **Advances / Kharchi**.
- **Hybrid AI Router (`client/src/engine/hybridRouter.ts`):** Routes non-trivial / low-confidence transcripts to `/api/parse` only when `mode === 'hybrid_ai'`, silently falling back to the local draft on offline/404/non-JSON responses.

### 3. Spoken Quick Check Follow-Up (`QuickCheckSheet.tsx`)
- Speaks 1 concise missing-field follow-up question via Web Speech Synthesis (`hi-IN` / `mr-IN` / `en-IN` voice selection), listens via mini-mic or quick tap chips (`Client Pays`, `Worker Pays`, `Worker buys materials & bills Client extra`, due dates), supports inline editing for Customer Name, Material Items, and `Fix Number`, and locks the deal with a `SHA-256` hash (`client/src/engine/crypto.ts`).

### 4. Three-Tab Job Workspace (`JobsScreen.tsx` & `ReceiptCard.tsx`)
- **`Agreement` Tab:** Shows `Agreement Locked` timestamp badge, inline-editable Customer Name and Worker Name / UPI pill, core terms, optional itemized materials (`+ Add Material` via voice or manual input), 4-clause Standard Terms & Conditions, and **`Download Agreement PDF`**.
- **`Final Bill` Tab:** Separates Base Contract Work, optional Materials Breakdown, Extra Work & Addendums, and Payments Received (`advances_log`), with distinct **`Add Extra Work (Voice/Type)`** and **`Log Kharchi / Advance`** composers, tabular Net Balance Due (`Paid in Full ✓` + merchant QR toggle when settled), `10s Audio Summary`, scannable `QRCodeSVG` UPI QR, **`Download Final Bill PDF`**, and **`Send PDF & Message on WhatsApp`**.
- **`Proof` Tab:** Supports up to 4 site completion photos compressed client-side on `<canvas>` (max `800px` wide, JPEG `0.72`) plus a 1-click **`Load Sample Photo`** canvas generator, stage tags (`Before`, `In Progress`, `Completed`), editable captions with voice mic, SHA-256 digest copy, Full Itemized Timeline Log, and **`Download Proof of Work PDF`**.

### 5. Vault & Executive A4 PDFs
- **Offline Earnings Vault (`VaultScreen.tsx` & `vaultDb.ts`):** Persists jobs in IndexedDB (`idb`) and worker name/UPI defaults in `localStorage` (`Ramesh Painter` / `ramesh.work@upi`), supports voice earnings queries (`"Kitna baaki hai?"`), WhatsApp payment reminders, and Proof-of-Income PDF export.
- **Redesigned Executive PDFs (`PdfExport.ts`):** Generates 4 A4 PDF types client-side via `jsPDF` + `qrcode`: Work Agreement PDF, Final Bill PDF (embedding a PNG UPI QR code via `QRCode.toDataURL`), Proof of Work Report PDF (2x2 proportional photo grid + audit trail), and Proof-of-Income Statement PDF.

---

## Tech Stack (Verified from `package.json`)

- **Frontend (`client/`):** React `^18.3.1`, TypeScript `^5.7.2`, Vite `^6.0.5`, Tailwind CSS `^3.4.17`, Framer Motion `^11.15.0`, Lucide React `^0.468.0`, `qrcode.react` `^4.2.0`, `qrcode` `^1.5.4`, `jspdf` `^2.5.2`, `idb` `^8.0.0`.
- **Server (`server/` & `api/`):** Node.js (`22-alpine` in Docker), Express `^4.21.2` (`server/index.js`), Vercel Serverless functions (`api/status.js`, `api/parse.js`, `api/transcribe.js`).
