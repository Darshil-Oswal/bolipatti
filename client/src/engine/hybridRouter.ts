import {
  computeJobTotals,
  type Addendum,
  type AdvanceLogEntry,
  type AppLanguage,
  type EngineMode,
  type JobRecord,
  type MaterialItem,
} from '../types/job';
import { parseDealTranscript } from './localParser';

interface CloudRefinedPayload {
  customer_name?: unknown;
  job_type?: unknown;
  total_amount_inr?: unknown;
  advance_paid_inr?: unknown;
  material_payer?: unknown;
  deadline_date?: unknown;
  addendums?: unknown;
  materials_list?: unknown;
}

interface ParseApiResponse {
  ok?: boolean;
  fallback?: boolean;
  engine?: EngineMode;
  refined?: CloudRefinedPayload;
}

const INVALID_MONTH_LIMITS: Record<string, number> = {
  jan: 31, january: 31,
  feb: 29, february: 29,
  mar: 31, march: 31,
  apr: 30, april: 30,
  may: 31,
  jun: 30, june: 30,
  jul: 31, july: 31,
  aug: 31, august: 31,
  sep: 30, sept: 30, september: 30,
  oct: 31, october: 31,
  nov: 30, november: 30,
  dec: 31, december: 31,
};

function sanitizeCloudDate(raw: unknown): { date: string | null; warning: string | null } {
  if (typeof raw !== 'string' || !raw.trim()) return { date: null, warning: null };
  const s = raw.trim();
  const m =
    s.match(/^(\d{1,2})\s+([A-Za-z]+)$/i) ??
    s.match(/^([A-Za-z]+)\s+(\d{1,2})$/i);
  if (m) {
    const isNumFirst = /^\d/.test(m[1]);
    const day = Number(isNumFirst ? m[1] : m[2]);
    const mon = (isNumFirst ? m[2] : m[1]).toLowerCase();
    const limit = INVALID_MONTH_LIMITS[mon];
    if (limit && (day < 1 || day > limit)) {
      return {
        date: null,
        warning: `Invalid date "${s}" (${mon.toUpperCase()} has at most ${limit} days). Please enter a valid due date.`,
      };
    }
  }
  return { date: s, warning: null };
}

/**
 * Determines whether the transcript should be sent to `/api/parse` for cloud AI refinement.
 * In `hybrid_ai` mode, routes all non-trivial transcripts (Devanagari, multi-item deals with
 * customer names or materials, long sentences, or low-confidence/warning drafts) to Gemini/Sarvam.
 */
export function shouldUseCloudRefinement(
  localDraft: JobRecord,
  rawText: string,
  mode: EngineMode | null
): boolean {
  if (mode !== 'hybrid_ai') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const trimmed = rawText.trim();
  const hasDevanagari = /[\u0900-\u097F]/.test(trimmed);
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  const isNonTrivial = trimmed.length > 60 || wordCount >= 6 || hasDevanagari;
  const hasRichEntities =
    Boolean(localDraft.customer_name) ||
    (localDraft.materials_list?.length ?? 0) > 0 ||
    (localDraft.addendums?.length ?? 0) > 0;
  const isAmbiguous =
    localDraft.warnings.length > 0 || localDraft.job_type === 'General Work';

  return localDraft.confidence_score < 0.75 || isNonTrivial || hasRichEntities || isAmbiguous;
}

function mergeRefinedDraft(
  localDraft: JobRecord,
  refined: CloudRefinedPayload
): JobRecord {
  const nowIso = new Date().toISOString();

  const customer_name =
    typeof refined.customer_name === 'string' && refined.customer_name.trim().length > 1
      ? refined.customer_name.trim()
      : localDraft.customer_name;

  const job_type =
    typeof refined.job_type === 'string' && refined.job_type.trim().length > 1
      ? refined.job_type.trim()
      : localDraft.job_type;

  const total_amount_inr_raw =
    typeof refined.total_amount_inr === 'number' &&
    Number.isFinite(refined.total_amount_inr) &&
    refined.total_amount_inr >= 0
      ? Math.round(refined.total_amount_inr)
      : localDraft.total_amount_inr;

  const advance_paid_inr =
    typeof refined.advance_paid_inr === 'number' &&
    Number.isFinite(refined.advance_paid_inr) &&
    refined.advance_paid_inr >= 0
      ? Math.round(refined.advance_paid_inr)
      : localDraft.advance_paid_inr;

  const material_payer =
    refined.material_payer === 'client' ||
    refined.material_payer === 'worker' ||
    refined.material_payer === 'worker_reimbursed'
      ? refined.material_payer
      : localDraft.material_payer;

  const cloudDateCheck = sanitizeCloudDate(refined.deadline_date);
  const deadline_date = cloudDateCheck.warning
    ? null
    : cloudDateCheck.date ?? localDraft.deadline_date;

  let addendums: Addendum[] = localDraft.addendums;
  if (Array.isArray(refined.addendums) && refined.addendums.length > 0) {
    const valid = refined.addendums
      .filter(
        (item): item is { description: string; amount_inr: number } =>
          Boolean(item) &&
          typeof (item as { description?: unknown }).description === 'string' &&
          typeof (item as { amount_inr?: unknown }).amount_inr === 'number' &&
          Number.isFinite((item as { amount_inr: number }).amount_inr) &&
          (item as { amount_inr: number }).amount_inr > 0
      )
      .map((item) => ({
        description: item.description.trim(),
        amount_inr: Math.round(item.amount_inr),
        timestamp: nowIso,
      }));
    if (valid.length > 0) {
      addendums = valid;
    }
  }

  let materials_list: MaterialItem[] = localDraft.materials_list ?? [];
  if (Array.isArray(refined.materials_list) && refined.materials_list.length > 0) {
    const validMats = refined.materials_list
      .filter(
        (item): item is { name: string; cost_inr: number; qty?: string } =>
          Boolean(item) &&
          typeof (item as { name?: unknown }).name === 'string' &&
          typeof (item as { cost_inr?: unknown }).cost_inr === 'number' &&
          Number.isFinite((item as { cost_inr: number }).cost_inr) &&
          (item as { cost_inr: number }).cost_inr >= 0
      )
      .map((item) => ({
        name: item.name.trim(),
        cost_inr: Math.round(item.cost_inr),
        ...(typeof item.qty === 'string' && item.qty.trim() ? { qty: item.qty.trim() } : {}),
      }));
    if (validMats.length > 0) {
      materials_list = validMats;
    }
  }

  const addSum = addendums.reduce((s, a) => s + a.amount_inr, 0);
  const reimbursedMatSum =
    material_payer === 'worker_reimbursed'
      ? materials_list.reduce((s, m) => s + m.cost_inr, 0)
      : 0;
  const inferredBase = Math.max(0, total_amount_inr_raw - addSum - reimbursedMatSum);

  const financials = computeJobTotals({
    baseTotal: inferredBase,
    addendums,
    materialsList: materials_list,
    materialPayer: material_payer,
    advancePaid: advance_paid_inr,
  });

  const advances_log: AdvanceLogEntry[] =
    advance_paid_inr > 0
      ? localDraft.advances_log.length > 0 &&
        localDraft.advance_paid_inr === advance_paid_inr
        ? localDraft.advances_log
        : [
            {
              amount_inr: advance_paid_inr,
              note: 'Initial Advance',
              timestamp: nowIso,
            },
          ]
      : [];

  const missing_fields: string[] = [];
  if (!financials.total_amount_inr || financials.total_amount_inr <= 0) {
    missing_fields.push('total_amount_inr');
  }
  if (material_payer === null) {
    missing_fields.push('material_payer');
  }
  if (!deadline_date) {
    missing_fields.push('deadline_date');
  }

  const warnings: string[] = [];
  if (cloudDateCheck.warning) {
    warnings.push(cloudDateCheck.warning);
  }
  if (advance_paid_inr > financials.total_amount_inr && financials.total_amount_inr > 0) {
    warnings.push(
      `Advance (₹${advance_paid_inr.toLocaleString('en-IN')}) exceeds Total (₹${financials.total_amount_inr.toLocaleString('en-IN')}). Please confirm or tap Fix Number to update Total.`
    );
  }

  const penalty = missing_fields.length * 0.12 + warnings.length * 0.15;
  const confidence_score = Number(
    Math.max(0.45, Math.min(0.98, 0.96 - penalty)).toFixed(2)
  );

  return {
    ...localDraft,
    customer_name,
    job_type,
    base_total_inr: financials.base_total_inr,
    total_amount_inr: financials.total_amount_inr,
    advance_paid_inr,
    advances_log,
    balance_due_inr: financials.balance_due_inr,
    addendums,
    materials_list,
    material_payer,
    deadline_date,
    missing_fields,
    warnings,
    confidence_score,
    engine_used: 'hybrid_ai',
    updated_at: nowIso,
  };
}

/**
 * Runs localParser first, then calls POST /api/parse when `mode === 'hybrid_ai'`
 * and the transcript is non-trivial, contains Devanagari/customer/materials, or is low-confidence.
 * Silently falls back to localDraft on any missing key, rate limit, or network error.
 */
export async function parseDealHybrid(
  text: string,
  lang: AppLanguage,
  mode: EngineMode | null
): Promise<JobRecord> {
  const localDraft = parseDealTranscript(text, lang);

  if (!shouldUseCloudRefinement(localDraft, text, mode)) {
    return localDraft;
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 5500);

  try {
    const res = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        text,
        language: lang,
        localDraft: {
          customer_name: localDraft.customer_name,
          job_type: localDraft.job_type,
          total_amount_inr: localDraft.total_amount_inr,
          advance_paid_inr: localDraft.advance_paid_inr,
          material_payer: localDraft.material_payer,
          deadline_date: localDraft.deadline_date,
          materials_list: localDraft.materials_list,
        },
      }),
    });

    if (!res.ok) {
      return localDraft;
    }

    const contentType = res.headers?.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return localDraft;
    }

    const data = (await res.json()) as ParseApiResponse;
    if (!data || typeof data !== 'object' || !data.ok || !data.refined || typeof data.refined !== 'object') {
      return localDraft;
    }

    return mergeRefinedDraft(localDraft, data.refined);
  } catch {
    return localDraft;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
