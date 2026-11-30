export type AppLanguage = 'hi-IN' | 'mr-IN' | 'en-IN';

export type EngineMode = 'local' | 'hybrid_ai';

export type MaterialPayer = 'client' | 'worker' | 'worker_reimbursed' | null;

export interface ApiStatusResponse {
  mode: EngineMode;
  hasCloudKey: boolean;
}

export interface Addendum {
  description: string;
  amount_inr: number;
  timestamp: string;
}

export interface MaterialItem {
  name: string;
  cost_inr: number;
  qty?: string;
}

export interface AdvanceLogEntry {
  amount_inr: number;
  note: string;
  timestamp: string;
}

export interface ProofPhoto {
  id: string;
  dataUrl: string;
  caption: string;
  tag: 'before' | 'during' | 'completed';
  timestamp: string;
}

export interface WorkerProfile {
  worker_name: string;
  worker_upi: string;
}

export const DEFAULT_WORKER_PROFILE: WorkerProfile = {
  worker_name: 'Ramesh Painter',
  worker_upi: 'ramesh.work@upi',
};

export interface JobRecord {
  id: string;
  customer_name: string;
  job_type: string;
  base_total_inr?: number;
  total_amount_inr: number;
  advance_paid_inr: number;
  balance_due_inr: number;
  addendums: Addendum[];
  materials_list: MaterialItem[];
  advances_log: AdvanceLogEntry[];
  proof_photos: ProofPhoto[];
  material_payer: MaterialPayer;
  deadline_date: string | null;
  language: AppLanguage;
  confidence_score: number;
  missing_fields: string[];
  warnings: string[];
  status: 'draft' | 'sent' | 'client_confirmed' | 'settled';
  sha256_hash: string | null;
  engine_used: EngineMode;
  worker_name: string;
  worker_upi: string;
  created_at: string;
  updated_at: string;
}

export function sumAddendums(addendums: Addendum[] | undefined): number {
  return (addendums ?? []).reduce((sum, a) => sum + (Number(a.amount_inr) || 0), 0);
}

export function sumMaterials(materials: MaterialItem[] | undefined): number {
  return (materials ?? []).reduce((sum, m) => sum + (Number(m.cost_inr) || 0), 0);
}

export function getBaseTotalInr(job: Pick<
  JobRecord,
  'base_total_inr' | 'total_amount_inr' | 'addendums' | 'materials_list' | 'material_payer'
>): number {
  if (typeof job.base_total_inr === 'number' && Number.isFinite(job.base_total_inr)) {
    return Math.max(0, job.base_total_inr);
  }
  const addSum = sumAddendums(job.addendums);
  const matSum =
    job.material_payer === 'worker_reimbursed' ? sumMaterials(job.materials_list) : 0;
  return Math.max(0, job.total_amount_inr - addSum - matSum);
}

export function computeJobTotals(params: {
  baseTotal: number;
  addendums: Addendum[];
  materialsList: MaterialItem[];
  materialPayer: MaterialPayer;
  advancePaid: number;
}): {
  base_total_inr: number;
  total_amount_inr: number;
  reimbursed_materials_inr: number;
  balance_due_inr: number;
} {
  const base_total_inr = Math.max(0, Math.round(params.baseTotal));
  const addSum = sumAddendums(params.addendums);
  const reimbursed_materials_inr =
    params.materialPayer === 'worker_reimbursed'
      ? Math.round(sumMaterials(params.materialsList))
      : 0;
  const total_amount_inr = Math.max(
    0,
    base_total_inr + addSum + reimbursed_materials_inr
  );
  const balance_due_inr = Math.max(
    0,
    base_total_inr + addSum + reimbursed_materials_inr - Math.max(0, Math.round(params.advancePaid))
  );

  return {
    base_total_inr,
    total_amount_inr,
    reimbursed_materials_inr,
    balance_due_inr,
  };
}
