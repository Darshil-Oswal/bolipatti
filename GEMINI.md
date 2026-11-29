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