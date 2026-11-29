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
  applyMidJobUpdate,
  parseDealTranscript,
  parseFollowUpAnswer,
} from './engine/localParser';
import { playConfirmChime } from './engine/speech';
import { initAndLoadJobs, saveJobToVault } from './store/vaultDb';
import type {
  ApiStatusResponse,
  AppLanguage,
  EngineMode,
  JobRecord,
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
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as ApiStatusResponse;
      })
      .then((data) => {
        if (!cancelled) {
          setEngineMode(data.mode);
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
    const stamped: JobRecord = {
      ...draft,
      status,
      engine_used: engineMode ?? draft.engine_used,
      updated_at: new Date().toISOString(),
    };
    const sha256_hash = await computeDealHash(stamped);
    return { ...stamped, sha256_hash };
  };

  const persistAndUpsertJob = async (job: JobRecord) => {
    await saveJobToVault(job);
    setJobs((prev) => {
      const exists = prev.some((j) => j.id === job.id);
      if (exists) {
        return prev.map((j) => (j.id === job.id ? job : j));
      }
      return [job, ...prev];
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

  const handleToggleConfirm = async (jobId: string) => {
    const target = jobs.find((j) => j.id === jobId);
    if (!target) return;

    const nextStatus: JobRecord['status'] =
      target.status === 'client_confirmed' ? 'sent' : 'client_confirmed';
    const nextRecord: JobRecord = {
      ...target,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };
    const sha256_hash = await computeDealHash(nextRecord);
    const updated = { ...nextRecord, sha256_hash };

    if (nextStatus === 'client_confirmed') {
      playConfirmChime();
    }

    await persistAndUpsertJob(updated);
  };

  const handleMarkSettled = async (jobId: string) => {
    const target = jobs.find((j) => j.id === jobId);
    if (!target) return;

    const settledDraft: JobRecord = {
      ...target,
      advance_paid_inr: target.total_amount_inr,
      balance_due_inr: 0,
      status: 'settled',
      warnings: [],
      updated_at: new Date().toISOString(),
    };
    const sha256_hash = await computeDealHash(settledDraft);
    const updated = { ...settledDraft, sha256_hash };

    playConfirmChime();
    await persistAndUpsertJob(updated);
  };

  const handleMarkSent = async (jobId: string) => {
    const target = jobs.find((j) => j.id === jobId);
    if (!target || target.status !== 'draft') return;
    const updated = { ...target, status: 'sent' as const };
    await persistAndUpsertJob(updated);
  };

  const handleMidJobUpdate = async (jobId: string, updateText: string) => {
    const target = jobs.find((j) => j.id === jobId);
    if (!target) return;

    const modified = applyMidJobUpdate(updateText, target);
    const sha256_hash = await computeDealHash(modified);
    const updated = { ...modified, sha256_hash };

    playConfirmChime();
    await persistAndUpsertJob(updated);
    setSelectedJobId(jobId);
    setReceiptInitialTab('final_bill');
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
    const modified = applyMidJobUpdate(updateText, baseLocked);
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
                  isOffline={isOffline}
                  onSelectJob={(id) => {
                    setReceiptInitialTab('final_bill');
                    setSelectedJobId(id);
                  }}
                  onToggleConfirm={handleToggleConfirm}
                  onMarkSettled={handleMarkSettled}
                  onMidJobUpdate={handleMidJobUpdate}
                  onMarkSent={handleMarkSent}
                  onGoToSpeak={() => setActiveTab('speak')}
                  onSeedDemoJob={handleSeedDemoJob}
                />
              )}
              {activeTab === 'vault' && (
                <VaultScreen
                  jobs={jobs}
                  language={language}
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
