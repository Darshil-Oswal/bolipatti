export type AppLanguage = 'hi-IN' | 'mr-IN' | 'en-IN';

export type EngineMode = 'local' | 'hybrid_ai';

export interface ApiStatusResponse {
  mode: EngineMode;
  hasCloudKey: boolean;
}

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
  language: AppLanguage;
  confidence_score: number;
  missing_fields: string[];
  warnings: string[];
  status: 'draft' | 'sent' | 'client_confirmed' | 'settled';
  sha256_hash: string | null;
  engine_used: EngineMode;
  created_at: string;
  updated_at: string;
}
