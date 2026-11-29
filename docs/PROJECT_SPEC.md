# BoliPatti — Lean Round 2 Specification

## Core Concept
BoliPatti is a voice-first micro-contract, bill maker, and automatic income vault for India's informal workers (painters, electricians, plumbers, contractors, tailors, tempo drivers).
- Worker speaks a job deal in 15 seconds in Hinglish/Marathlish -> BoliPatti extracts structured fields, asks 1 quick spoken follow-up if a key field (like material payer) is missing -> locks a tamper-evident SHA-256 receipt -> worker sends it on WhatsApp where the client simply replies with a 👍 (no awkward phone passing).
- Mid-job advances ("kharchi") and extra work update the same job into a Final Bill with an auto-filled UPI QR code.
- Confirmed jobs automatically build a voice-queryable Earnings Vault with 1-click Proof-of-Income PDF export.

## Stack
- `client/`: React 18 + TypeScript + Vite + Tailwind CSS + Framer Motion + Lucide React + `qrcode.react` + `jspdf` + `idb`
- `server/`: Express static server (`server/index.js`) serving built `client/dist` on port `3000`, plus `/api/status` (and optional `/api/parse` in Bonus Step 4).
- Root `Dockerfile` (multi-stage) + `docker-compose.yml` exposing `3000:3000`.

## Data Schema (JobRecord)
```ts
export interface Addendum {
  description: string;
  amount_inr: number;
  timestamp: string;
}

export interface JobRecord {
  id: string;
  job_type: string;
  total_amount_inr: number;
  advance_paid_inr: number;
  balance_due_inr: number;
  addendums: Addendum[];
  material_payer: 'client' | 'worker' | null;
  deadline_date: string | null;
  language: 'hi-IN' | 'mr-IN' | 'en-IN';
  confidence_score: number;
  missing_fields: string[];
  warnings: string[];
  status: 'draft' | 'sent' | 'client_confirmed' | 'settled';
  sha256_hash: string | null;
  engine_used: 'local' | 'hybrid_ai';
  created_at: string;
  updated_at: string;
}

Parser Rules (client/src/engine/localParser.ts)
Must handle Hinglish, Marathlish, English, and Devanagari digits/words.

Number normalization: ek hazar=1000, dedh hazar=1500, do hazar=2000, sawa do hazar=2250, dhai hazar=2500, teen hazar=3000, sawa chaar hazar=4250, saade chaar hazar=4500, paanch hazar=5000, paanch sau=500, chhe sau=600, aath sau=800, 4.5k=4500.

Keywords:

Advance: advance, kharchi, token, peshgi, bayana, mila

Extra work / addendum: extra, aur kaam, alag se, balcony, switch, add

Material payer: client, madam, sir, malik, customer, gharwale, unka -> 'client'; worker, mera, humara, included, with material -> 'worker'

Safety checks:

If advance_paid_inr > total_amount_inr, add warning and prompt voice fix without restarting.

If material_payer, total_amount_inr, or deadline_date is missing, flag in missing_fields and trigger the Quick Check sheet.
