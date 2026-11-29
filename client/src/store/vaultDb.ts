import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { JobRecord } from '../types/job';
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

let dbPromise: Promise<IDBPDatabase<BoliPattiDB>> | null = null;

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
  const shopDraft: JobRecord = {
    id: 'seed-shop-wiring-2026',
    job_type: 'Shop Wiring',
    total_amount_inr: 6200,
    advance_paid_inr: 6200,
    balance_due_inr: 0,
    addendums: [],
    material_payer: 'worker',
    deadline_date: '18 Nov 2026',
    language: 'hi-IN',
    confidence_score: 0.96,
    missing_fields: [],
    warnings: [],
    status: 'settled',
    sha256_hash: null,
    engine_used: 'local',
    created_at: '2026-11-16T10:15:00.000Z',
    updated_at: '2026-11-18T18:30:00.000Z',
  };

  const kitchenDraft: JobRecord = {
    id: 'seed-kitchen-plumbing-2026',
    job_type: 'Kitchen Plumbing',
    total_amount_inr: 3800,
    advance_paid_inr: 3800,
    balance_due_inr: 0,
    addendums: [],
    material_payer: 'client',
    deadline_date: '12 Nov 2026',
    language: 'hi-IN',
    confidence_score: 0.95,
    missing_fields: [],
    warnings: [],
    status: 'settled',
    sha256_hash: null,
    engine_used: 'local',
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
  const existing = await db.getAll('jobs');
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
  await db.put('jobs', job);
}

export async function getAllVaultJobs(): Promise<JobRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await getDb();
  const rows = await db.getAll('jobs');
  return sortNewestFirst(rows);
}
