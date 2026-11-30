import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  computeJobTotals,
  DEFAULT_WORKER_PROFILE,
  getBaseTotalInr,
  type JobRecord,
  type WorkerProfile,
} from '../types/job';
import { computeDealHash } from '../engine/crypto';

interface BoliPattiDB extends DBSchema {
  jobs: {
    key: string;
    value: JobRecord;
    indexes: { 'by-updated': string };
  };
  meta: {
    key: string;
    value: { key: string; value: string };
  };
}

const DB_NAME = 'bolipatti-vault';
const DB_VERSION = 1;
const SEED_FLAG_KEY = 'seeded_v1';
const WORKER_PROFILE_STORAGE_KEY = 'bolipatti_worker_profile_v1';

let dbPromise: Promise<IDBPDatabase<BoliPattiDB>> | null = null;

export function getWorkerProfile(): WorkerProfile {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_WORKER_PROFILE };
  }
  try {
    const raw = localStorage.getItem(WORKER_PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKER_PROFILE };
    const parsed = JSON.parse(raw) as Partial<WorkerProfile>;
    return {
      worker_name:
        typeof parsed.worker_name === 'string' && parsed.worker_name.trim()
          ? parsed.worker_name.trim()
          : DEFAULT_WORKER_PROFILE.worker_name,
      worker_upi:
        typeof parsed.worker_upi === 'string' && parsed.worker_upi.trim()
          ? parsed.worker_upi.trim()
          : DEFAULT_WORKER_PROFILE.worker_upi,
    };
  } catch {
    return { ...DEFAULT_WORKER_PROFILE };
  }
}

export function saveWorkerProfile(profile: Partial<WorkerProfile>): WorkerProfile {
  const current = getWorkerProfile();
  const next: WorkerProfile = {
    worker_name:
      typeof profile.worker_name === 'string' && profile.worker_name.trim()
        ? profile.worker_name.trim()
        : current.worker_name,
    worker_upi:
      typeof profile.worker_upi === 'string' && profile.worker_upi.trim()
        ? profile.worker_upi.trim()
        : current.worker_upi,
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(WORKER_PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }
  return next;
}

/**
 * Ensures older IndexedDB JobRecords deserialize safely with Pass A fields populated.
 */
export function normalizeJobRecord(raw: JobRecord): JobRecord {
  const profile = getWorkerProfile();
  const addendums = Array.isArray(raw.addendums) ? raw.addendums : [];
  const materials_list = Array.isArray(raw.materials_list) ? raw.materials_list : [];
  const advances_log =
    Array.isArray(raw.advances_log) && raw.advances_log.length > 0
      ? raw.advances_log
      : raw.advance_paid_inr > 0
        ? [
            {
              amount_inr: raw.advance_paid_inr,
              note: 'Initial Advance',
              timestamp: raw.created_at || new Date().toISOString(),
            },
          ]
        : [];
  const proof_photos = Array.isArray(raw.proof_photos) ? raw.proof_photos : [];

  const baseTotal = getBaseTotalInr({
    base_total_inr: raw.base_total_inr,
    total_amount_inr: raw.total_amount_inr,
    addendums,
    materials_list,
    material_payer: raw.material_payer,
  });

  const financials = computeJobTotals({
    baseTotal,
    addendums,
    materialsList: materials_list,
    materialPayer: raw.material_payer,
    advancePaid: raw.advance_paid_inr,
  });

  return {
    ...raw,
    customer_name: typeof raw.customer_name === 'string' ? raw.customer_name : '',
    base_total_inr: financials.base_total_inr,
    total_amount_inr: financials.total_amount_inr,
    balance_due_inr:
      raw.status === 'settled' ? 0 : financials.balance_due_inr,
    addendums,
    materials_list,
    advances_log,
    proof_photos,
    worker_name:
      typeof raw.worker_name === 'string' && raw.worker_name.trim()
        ? raw.worker_name
        : profile.worker_name,
    worker_upi:
      typeof raw.worker_upi === 'string' && raw.worker_upi.trim()
        ? raw.worker_upi
        : profile.worker_upi,
  };
}

function getDb(): Promise<IDBPDatabase<BoliPattiDB>> {
  if (!dbPromise) {
    dbPromise = openDB<BoliPattiDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('jobs')) {
          const store = db.createObjectStore('jobs', { keyPath: 'id' });
          store.createIndex('by-updated', 'updated_at');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

async function buildSeedJobs(): Promise<JobRecord[]> {
  const profile = getWorkerProfile();

  const shopDraft: JobRecord = {
    id: 'seed-shop-wiring-2026',
    customer_name: 'Patel Medical Store',
    job_type: 'Shop Wiring',
    base_total_inr: 6200,
    total_amount_inr: 6200,
    advance_paid_inr: 6200,
    balance_due_inr: 0,
    addendums: [],
    materials_list: [],
    advances_log: [
      {
        amount_inr: 2000,
        note: 'Initial Advance',
        timestamp: '2026-11-16T10:15:00.000Z',
      },
      {
        amount_inr: 4200,
        note: 'Final Settlement',
        timestamp: '2026-11-18T18:30:00.000Z',
      },
    ],
    proof_photos: [],
    material_payer: 'worker',
    deadline_date: '18 Nov 2026',
    language: 'hi-IN',
    confidence_score: 0.96,
    missing_fields: [],
    warnings: [],
    status: 'settled',
    sha256_hash: null,
    engine_used: 'local',
    worker_name: profile.worker_name,
    worker_upi: profile.worker_upi,
    created_at: '2026-11-16T10:15:00.000Z',
    updated_at: '2026-11-18T18:30:00.000Z',
  };

  const kitchenDraft: JobRecord = {
    id: 'seed-kitchen-plumbing-2026',
    customer_name: 'Mrs. Deshmukh',
    job_type: 'Kitchen Plumbing',
    base_total_inr: 3800,
    total_amount_inr: 3800,
    advance_paid_inr: 3800,
    balance_due_inr: 0,
    addendums: [],
    materials_list: [],
    advances_log: [
      {
        amount_inr: 3800,
        note: 'Settled on completion',
        timestamp: '2026-11-12T17:45:00.000Z',
      },
    ],
    proof_photos: [],
    material_payer: 'client',
    deadline_date: '12 Nov 2026',
    language: 'hi-IN',
    confidence_score: 0.95,
    missing_fields: [],
    warnings: [],
    status: 'settled',
    sha256_hash: null,
    engine_used: 'local',
    worker_name: profile.worker_name,
    worker_upi: profile.worker_upi,
    created_at: '2026-11-10T09:00:00.000Z',
    updated_at: '2026-11-12T17:45:00.000Z',
  };

  const [shopHash, kitchenHash] = await Promise.all([
    computeDealHash(shopDraft),
    computeDealHash(kitchenDraft),
  ]);

  return [
    { ...shopDraft, sha256_hash: shopHash },
    { ...kitchenDraft, sha256_hash: kitchenHash },
  ];
}

function sortNewestFirst(records: JobRecord[]): JobRecord[] {
  return [...records].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

/**
 * Initializes IndexedDB, seeds 2 realistic settled jobs on first boot,
 * and returns all persisted JobRecord entries sorted newest-first.
 */
export async function initAndLoadJobs(): Promise<JobRecord[]> {
  if (typeof indexedDB === 'undefined') {
    return await buildSeedJobs();
  }

  const db = await getDb();
  const existing = (await db.getAll('jobs')).map(normalizeJobRecord);
  const seedFlag = await db.get('meta', SEED_FLAG_KEY);

  if (existing.length === 0 && !seedFlag) {
    const seeds = await buildSeedJobs();
    const tx = db.transaction(['jobs', 'meta'], 'readwrite');
    for (const job of seeds) {
      await tx.objectStore('jobs').put(job);
    }
    await tx.objectStore('meta').put({ key: SEED_FLAG_KEY, value: 'true' });
    await tx.done;
    return sortNewestFirst(seeds);
  }

  return sortNewestFirst(existing);
}

export async function saveJobToVault(job: JobRecord): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await getDb();
  await db.put('jobs', normalizeJobRecord(job));
}

export async function getAllVaultJobs(): Promise<JobRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  const rows = (await db.getAll('jobs')).map(normalizeJobRecord);
  return sortNewestFirst(rows);
}
