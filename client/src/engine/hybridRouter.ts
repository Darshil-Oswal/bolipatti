import type { Addendum, AppLanguage, EngineMode, JobRecord } from '../types/job';
import { parseDealTranscript } from './localParser';

interface CloudRefinedPayload {
  job_type?: unknown;
  total_amount_inr?: unknown;
  advance_paid_inr?: unknown;
  material_payer?: unknown;
  deadline_date?: unknown;
  addendums?: unknown;
}

interface ParseApiResponse {
  ok?: boolean;
  fallback?: boolean;
  engine?: EngineMode;
  refined?: CloudRefinedPayload;
}

/**
 * Determines whether the transcript should be sent to `/api/parse` for optional cloud AI refinement.
 * Only triggers when `mode === 'hybrid_ai'` AND (`confidence_score < 0.75` or input is long/ambiguous).
 */
export function shouldUseCloudRefinement(
  localDraft: JobRecord,
  rawText: string,
  mode: EngineMode | null
): boolean {
  if (mode !== 'hybrid_ai') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const isLong = rawText.trim().length > 95;
  const isAmbiguous =
    localDraft.warnings.length > 0 || localDraft.job_type === 'General Work';

  return localDraft.confidence_score < 0.75 || isLong || isAmbiguous;
}

function mergeRefinedDraft(
  localDraft: JobRecord,
  refined: CloudRefinedPayload
): JobRecord {
  const nowIso = new Date().toISOString();

  const job_type =
    typeof refined.job_type === 'string' && refined.job_type.trim().length > 1
      ? refined.job_type.trim()
      : localDraft.job_type;

  const total_amount_inr =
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
    refined.material_payer === 'client' || refined.material_payer === 'worker'
      ? refined.material_payer
      : localDraft.material_payer;

  const deadline_date =
    typeof refined.deadline_date === 'string' && refined.deadline_date.trim()
      ? refined.deadline_date.trim()
      : localDraft.deadline_date;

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

  const missing_fields: string[] = [];
  if (!total_amount_inr || total_amount_inr <= 0) {
    missing_fields.push('total_amount_inr');
  }
  if (material_payer === null) {
    missing_fields.push('material_payer');
  }
  if (!deadline_date) {
    missing_fields.push('deadline_date');
  }

  const warnings: string[] = [];
  if (advance_paid_inr > total_amount_inr && total_amount_inr > 0) {
    warnings.push(
      `Advance (₹${advance_paid_inr.toLocaleString('en-IN')}) is higher than Total (₹${total_amount_inr.toLocaleString('en-IN')}). Tap Fix Number to correct.`
    );
  }

  const balance_due_inr = Math.max(0, total_amount_inr - advance_paid_inr);
  const penalty = missing_fields.length * 0.12 + warnings.length * 0.15;
  const confidence_score = Number(
    Math.max(0.45, Math.min(0.98, 0.96 - penalty)).toFixed(2)
  );

  return {
    ...localDraft,
    job_type,
    total_amount_inr,
    advance_paid_inr,
    balance_due_inr,
    addendums,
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
 * Runs localParser first, then optionally calls POST /api/parse ONLY when
 * mode === 'hybrid_ai' and localDraft has low confidence (< 0.75) or is long/ambiguous.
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
  const timer = globalThis.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        text,
        language: lang,
        localDraft: {
          job_type: localDraft.job_type,
          total_amount_inr: localDraft.total_amount_inr,
          advance_paid_inr: localDraft.advance_paid_inr,
          material_payer: localDraft.material_payer,
          deadline_date: localDraft.deadline_date,
        },
      }),
    });

    if (!res.ok) {
      return localDraft;
    }

    const data = (await res.json()) as ParseApiResponse;
    if (!data.ok || !data.refined) {
      return localDraft;
    }

    return mergeRefinedDraft(localDraft, data.refined);
  } catch {
    // Silent fallback to localParser on timeout, offline, rate-limit, or parse errors
    return localDraft;
  } finally {
    globalThis.clearTimeout(timer);
  }
}
