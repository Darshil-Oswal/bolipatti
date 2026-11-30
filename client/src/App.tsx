import { Component, useEffect, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { TopBar } from './components/TopBar';
import { BottomNav, type TabId } from './components/BottomNav';
import { SpeakScreen } from './screens/SpeakScreen';
import { JobsScreen } from './screens/JobsScreen';
import { VaultScreen } from './screens/VaultScreen';
import type { ReceiptTab } from './components/ReceiptCard';
import { computeDealHash } from './engine/crypto';
import {
  parseDealTranscript,
  parseFollowUpAnswer,
  parseJobUpdateTranscript,
} from './engine/localParser';
import { playConfirmChime } from './engine/speech';
import {
  getWorkerProfile,
  initAndLoadJobs,
  normalizeJobRecord,
  saveJobToVault,
  saveWorkerProfile,
} from './store/vaultDb';
import {
  computeJobTotals,
  getBaseTotalInr,
  type ApiStatusResponse,
  type AppLanguage,
  type EngineMode,
  type JobRecord,
  type MaterialItem,
  type MaterialPayer,
  type ProofPhoto,
} from './types/job';

interface TabBoundaryState {
  hasError: boolean;
}

class TabErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  TabBoundaryState
> {
  state: TabBoundaryState = { hasError: false };

  static getDerivedStateFromError(): TabBoundaryState {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <p className="text-sm font-semibold text-bp-navy">
            Something went wrong loading this view.
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="mt-3 rounded-full bg-bp-emerald px-4 py-2 text-xs font-semibold text-white"
          >
            Reload View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('speak');
  const [language, setLanguage] = useState<AppLanguage>('hi-IN');
  const [engineMode, setEngineMode] = useState<EngineMode | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [receiptInitialTab, setReceiptInitialTab] =
    useState<ReceiptTab>('final_bill');
  const [vaultAutoQueryNonce, setVaultAutoQueryNonce] = useState(0);

  // Track online/offline status
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load persisted jobs from IndexedDB (seeding 2 realistic jobs on first boot)
  useEffect(() => {
    let cancelled = false;
    initAndLoadJobs()
      .then((loaded) => {
        if (!cancelled) {
          setJobs(loaded);
        }
      })
      .catch(() => {
        // IndexedDB blocked or unavailable in private mode
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Check backend mode (/api/status)
  useEffect(() => {
    let cancelled = false;

    fetch('/api/status')
      .then(async (res) => {
        const ct = res.headers?.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as ApiStatusResponse;
      })
      .then((data) => {
        if (!cancelled) {
          setEngineMode(data?.mode === 'hybrid_ai' ? 'hybrid_ai' : 'local');
          setStatusError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEngineMode('local');
          setStatusError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const buildLockedJob = async (
    draft: JobRecord,
    status: JobRecord['status'] = 'sent'
  ): Promise<JobRecord> => {
    const profile = getWorkerProfile();
    const normalized = normalizeJobRecord({
      ...draft,
      status,
      engine_used: engineMode ?? draft.engine_used,
      worker_name: draft.worker_name || profile.worker_name,
      worker_upi: draft.worker_upi || profile.worker_upi,
      updated_at: new Date().toISOString(),
    });
    const sha256_hash = await computeDealHash(normalized);
    return { ...normalized, sha256_hash };
  };

  const persistAndUpsertJob = async (job: JobRecord) => {
    const normalized = normalizeJobRecord(job);
    await saveJobToVault(normalized);
    setJobs((prev) => {
      const exists = prev.some((j) => j.id === normalized.id);
      if (exists) {
        return prev.map((j) => (j.id === normalized.id ? normalized : j));
      }
      return [normalized, ...prev];
    });
  };

  const handleLockDeal = async (finalDeal: JobRecord) => {
    const locked = await buildLockedJob(finalDeal, 'sent');
    await persistAndUpsertJob(locked);
    playConfirmChime();
    setSelectedJobId(locked.id);
    setReceiptInitialTab('final_bill');
    setActiveTab('jobs');
  };

  const mutateAndPersistJob = async (
    jobId: string,
    mutator: (target: JobRecord, nowIso: string) => JobRecord,
    playChime = true
  ) => {
    const target = jobs.find((j) => j.id === jobId);
    if (!target) return;

    const nowIso = new Date().toISOString();
    const mutated = normalizeJobRecord({
      ...mutator(target, nowIso),
      updated_at: nowIso,
    });
    const sha256_hash = await computeDealHash(mutated);
    const finalized = { ...mutated, sha256_hash };

    if (playChime) {
      playConfirmChime();
    }
    await persistAndUpsertJob(finalized);
  };

  const handleToggleConfirm = async (jobId: string) => {
    const target = jobs.find((j) => j.id === jobId);
    if (!target) return;
    const nextStatus: JobRecord['status'] =
      target.status === 'client_confirmed' ? 'sent' : 'client_confirmed';

    await mutateAndPersistJob(
      jobId,
      (curr) => ({ ...curr, status: nextStatus }),
      nextStatus === 'client_confirmed'
    );
  };

  const handleMarkSettled = async (jobId: string) => {
    await mutateAndPersistJob(jobId, (target, nowIso) => {
      const settlementDue = Math.max(0, target.balance_due_inr);
      const nextAdvancesLog =
        settlementDue > 0
          ? [
              ...(target.advances_log ?? []),
              {
                amount_inr: settlementDue,
                note: 'Final Settlement',
                timestamp: nowIso,
              },
            ]
          : target.advances_log ?? [];

      return {
        ...target,
        advance_paid_inr: target.total_amount_inr,
        advances_log: nextAdvancesLog,
        balance_due_inr: 0,
        status: 'settled',
        warnings: [],
      };
    });
  };

  const handleMarkSent = async (jobId: string) => {
    const target = jobs.find((j) => j.id === jobId);
    if (!target || target.status !== 'draft') return;
    const updated = { ...target, status: 'sent' as const };
    await persistAndUpsertJob(updated);
  };

  const handleMidJobUpdate = async (
    jobId: string,
    updateText: string,
    intentHint: 'auto' | 'extra' | 'kharchi' = 'auto'
  ) => {
    await mutateAndPersistJob(jobId, (target) =>
      parseJobUpdateTranscript(updateText, target, intentHint)
    );
    setSelectedJobId(jobId);
    setReceiptInitialTab('final_bill');
  };

  const handleUpdateCustomer = async (jobId: string, customerName: string) => {
    await mutateAndPersistJob(jobId, (target) => ({
      ...target,
      customer_name: customerName,
    }));
  };

  const handleUpdateWorker = async (
    jobId: string,
    workerName: string,
    workerUpi: string
  ) => {
    const saved = saveWorkerProfile({
      worker_name: workerName,
      worker_upi: workerUpi,
    });
    await mutateAndPersistJob(jobId, (target) => ({
      ...target,
      worker_name: saved.worker_name,
      worker_upi: saved.worker_upi,
    }));
  };

  const applyMaterialsChange = (
    target: JobRecord,
    nextMaterials: MaterialItem[],
    nextPayer: MaterialPayer
  ): JobRecord => {
    const financials = computeJobTotals({
      baseTotal: getBaseTotalInr(target),
      addendums: target.addendums ?? [],
      materialsList: nextMaterials,
      materialPayer: nextPayer,
      advancePaid: target.advance_paid_inr,
    });
    return {
      ...target,
      materials_list: nextMaterials,
      material_payer: nextPayer,
      base_total_inr: financials.base_total_inr,
      total_amount_inr: financials.total_amount_inr,
      balance_due_inr: financials.balance_due_inr,
      status:
        target.status === 'settled' && financials.balance_due_inr > 0
          ? 'client_confirmed'
          : target.status,
    };
  };

  const handleAddMaterial = async (
    jobId: string,
    item: MaterialItem,
    payerOverride?: MaterialPayer
  ) => {
    await mutateAndPersistJob(jobId, (target) => {
      const nextMaterials = [...(target.materials_list ?? []), item];
      const nextPayer = payerOverride !== undefined ? payerOverride : target.material_payer;
      return applyMaterialsChange(target, nextMaterials, nextPayer);
    });
  };

  const handleRemoveMaterial = async (jobId: string, index: number) => {
    await mutateAndPersistJob(jobId, (target) => {
      const nextMaterials = (target.materials_list ?? []).filter((_, idx) => idx !== index);
      return applyMaterialsChange(target, nextMaterials, target.material_payer);
    }, false);
  };

  const handleChangeMaterialPayer = async (jobId: string, payer: MaterialPayer) => {
    await mutateAndPersistJob(jobId, (target) =>
      applyMaterialsChange(target, target.materials_list ?? [], payer)
    );
  };

  const handleAddProofPhoto = async (jobId: string, photo: ProofPhoto) => {
    await mutateAndPersistJob(jobId, (target) => {
      const existing = target.proof_photos ?? [];
      if (existing.length >= 4) return target;
      return {
        ...target,
        proof_photos: [...existing, photo],
      };
    });
  };

  const handleUpdateProofPhoto = async (
    jobId: string,
    photoId: string,
    updates: Partial<Pick<ProofPhoto, 'caption' | 'tag'>>
  ) => {
    await mutateAndPersistJob(
      jobId,
      (target) => ({
        ...target,
        proof_photos: (target.proof_photos ?? []).map((p) =>
          p.id === photoId ? { ...p, ...updates } : p
        ),
      }),
      false
    );
  };

  const handleRemoveProofPhoto = async (jobId: string, photoId: string) => {
    await mutateAndPersistJob(
      jobId,
      (target) => ({
        ...target,
        proof_photos: (target.proof_photos ?? []).filter((p) => p.id !== photoId),
      }),
      false
    );
  };

  const createBaseDemoDeal = (): JobRecord => {
    const draft = parseDealTranscript(
      'Teen din ka hall painting, total 4500 rupaye, 1000 advance aaj mila, Sunday tak khatam',
      language
    );
    return parseFollowUpAnswer('Client pays', 'material_payer', draft);
  };

  const handleApplyAdvanceFromSpeak = async (updateText: string) => {
    const target =
      (selectedJobId ? jobs.find((j) => j.id === selectedJobId) : undefined) ??
      jobs.find((j) => j.status !== 'settled' && j.balance_due_inr > 0) ??
      jobs[0];

    if (target) {
      await handleMidJobUpdate(target.id, updateText);
      setActiveTab('jobs');
      return;
    }

    const baseLocked = await buildLockedJob(createBaseDemoDeal(), 'sent');
    const modified = parseJobUpdateTranscript(updateText, baseLocked);
    const sha256_hash = await computeDealHash(modified);
    const finalized = { ...modified, sha256_hash };

    playConfirmChime();
    await persistAndUpsertJob(finalized);
    setSelectedJobId(finalized.id);
    setReceiptInitialTab('final_bill');
    setActiveTab('jobs');
  };

  const handleSeedDemoJob = async () => {
    const locked = await buildLockedJob(
      createBaseDemoDeal(),
      'client_confirmed'
    );
    playConfirmChime();
    await persistAndUpsertJob(locked);
    setSelectedJobId(locked.id);
    setReceiptInitialTab('final_bill');
  };

  const handleAskEarnings = () => {
    setActiveTab('vault');
    setVaultAutoQueryNonce((n) => n + 1);
  };

  return (
    <div className="flex min-h-dvh w-full justify-center bg-[#ECEBE6]">
      <div className="relative flex min-h-dvh w-full max-w-[430px] flex-col bg-bp-cream shadow-phone sm:my-0">
        <TopBar
          language={language}
          onLanguageChange={setLanguage}
          engineMode={engineMode}
          statusError={statusError}
          isOffline={isOffline}
        />

        <main className="flex flex-1 flex-col overflow-y-auto">
          <TabErrorBoundary resetKey={`${activeTab}-${selectedJobId ?? 'list'}`}>
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
              className="flex flex-1 flex-col"
            >
              {activeTab === 'speak' && (
                <SpeakScreen
                  language={language}
                  engineMode={engineMode}
                  isOffline={isOffline}
                  onLockDeal={handleLockDeal}
                  onApplyAdvanceUpdate={handleApplyAdvanceFromSpeak}
                  onAskEarnings={handleAskEarnings}
                />
              )}
              {activeTab === 'jobs' && (
                <JobsScreen
                  jobs={jobs}
                  selectedJobId={selectedJobId}
                  receiptInitialTab={receiptInitialTab}
                  language={language}
                  engineMode={engineMode}
                  isOffline={isOffline}
                  onSelectJob={(id) => {
                    setReceiptInitialTab('final_bill');
                    setSelectedJobId(id);
                  }}
                  onToggleConfirm={handleToggleConfirm}
                  onMarkSettled={handleMarkSettled}
                  onMidJobUpdate={handleMidJobUpdate}
                  onUpdateCustomer={handleUpdateCustomer}
                  onUpdateWorker={handleUpdateWorker}
                  onAddMaterial={handleAddMaterial}
                  onRemoveMaterial={handleRemoveMaterial}
                  onChangeMaterialPayer={handleChangeMaterialPayer}
                  onAddProofPhoto={handleAddProofPhoto}
                  onUpdateProofPhoto={handleUpdateProofPhoto}
                  onRemoveProofPhoto={handleRemoveProofPhoto}
                  onMarkSent={handleMarkSent}
                  onGoToSpeak={() => setActiveTab('speak')}
                  onSeedDemoJob={handleSeedDemoJob}
                />
              )}
              {activeTab === 'vault' && (
                <VaultScreen
                  jobs={jobs}
                  language={language}
                  engineMode={engineMode}
                  autoQueryNonce={vaultAutoQueryNonce}
                  onOpenJob={(jobId) => {
                    setReceiptInitialTab('final_bill');
                    setSelectedJobId(jobId);
                    setActiveTab('jobs');
                  }}
                />
              )}
            </motion.div>
          </TabErrorBoundary>
        </main>

        <BottomNav activeTab={activeTab} onTabChange={setActiveTab} />
      </div>
    </div>
  );
}

export default App;
