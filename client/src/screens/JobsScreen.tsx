import { ChevronRight, HardDrive, Mic, ReceiptText, ShieldCheck } from 'lucide-react';
import type {
  AppLanguage,
  EngineMode,
  JobRecord,
  MaterialItem,
  MaterialPayer,
  ProofPhoto,
} from '../types/job';
import { formatShortHash } from '../engine/crypto';
import { ReceiptCard, type ReceiptTab } from '../components/ReceiptCard';

interface JobsScreenProps {
  jobs: JobRecord[];
  selectedJobId: string | null;
  receiptInitialTab: ReceiptTab;
  language: AppLanguage;
  engineMode?: EngineMode | null;
  isOffline?: boolean;
  onSelectJob: (jobId: string | null) => void;
  onToggleConfirm: (jobId: string) => void;
  onMarkSettled: (jobId: string) => void;
  onMidJobUpdate: (
    jobId: string,
    updateText: string,
    intentHint?: 'auto' | 'extra' | 'kharchi'
  ) => void;
  onUpdateCustomer: (jobId: string, customerName: string) => void;
  onUpdateWorker: (jobId: string, workerName: string, workerUpi: string) => void;
  onAddMaterial: (jobId: string, item: MaterialItem, payerOverride?: MaterialPayer) => void;
  onRemoveMaterial: (jobId: string, index: number) => void;
  onChangeMaterialPayer: (jobId: string, payer: MaterialPayer) => void;
  onAddProofPhoto: (jobId: string, photo: ProofPhoto) => void;
  onUpdateProofPhoto: (
    jobId: string,
    photoId: string,
    updates: Partial<Pick<ProofPhoto, 'caption' | 'tag'>>
  ) => void;
  onRemoveProofPhoto: (jobId: string, photoId: string) => void;
  onMarkSent: (jobId: string) => void;
  onGoToSpeak: () => void;
  onSeedDemoJob: () => void;
}

export function JobsScreen({
  jobs,
  selectedJobId,
  receiptInitialTab,
  language,
  engineMode = null,
  isOffline = false,
  onSelectJob,
  onToggleConfirm,
  onMarkSettled,
  onMidJobUpdate,
  onUpdateCustomer,
  onUpdateWorker,
  onAddMaterial,
  onRemoveMaterial,
  onChangeMaterialPayer,
  onAddProofPhoto,
  onUpdateProofPhoto,
  onRemoveProofPhoto,
  onMarkSent,
  onGoToSpeak,
  onSeedDemoJob,
}: JobsScreenProps) {
  const selectedJob = jobs.find((j) => j.id === selectedJobId) ?? null;

  if (selectedJob) {
    return (
      <ReceiptCard
        job={selectedJob}
        language={language}
        engineMode={engineMode}
        initialTab={receiptInitialTab}
        onBack={() => onSelectJob(null)}
        onToggleConfirm={onToggleConfirm}
        onMarkSettled={onMarkSettled}
        onMidJobUpdate={onMidJobUpdate}
        onUpdateCustomer={onUpdateCustomer}
        onUpdateWorker={onUpdateWorker}
        onAddMaterial={onAddMaterial}
        onRemoveMaterial={onRemoveMaterial}
        onChangeMaterialPayer={onChangeMaterialPayer}
        onAddProofPhoto={onAddProofPhoto}
        onUpdateProofPhoto={onUpdateProofPhoto}
        onRemoveProofPhoto={onRemoveProofPhoto}
        onMarkSent={onMarkSent}
      />
    );
  }

  if (jobs.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 pb-8 pt-4 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-bp-mint text-bp-emerald">
          <ReceiptText className="h-8 w-8" />
        </div>
        <h1 className="mt-4 text-xl font-bold tracking-tight text-bp-navy">
          No Locked Receipts Yet
        </h1>
        <p className="mt-1.5 max-w-[270px] text-sm text-bp-slate">
          Speak a deal on the Speak tab to lock a tamper-evident SHA-256 receipt with UPI QR.
        </p>
        <div className="mt-5 flex flex-col gap-2.5 w-full max-w-[240px]">
          <button
            type="button"
            onClick={onGoToSpeak}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-bp-emerald px-5 py-3 text-sm font-semibold text-white shadow-card"
          >
            <Mic className="h-4 w-4" />
            <span>Speak New Deal</span>
          </button>
          <button
            type="button"
            onClick={onSeedDemoJob}
            className="inline-flex items-center justify-center rounded-full border border-bp-border bg-white px-5 py-2.5 text-xs font-semibold text-bp-navy shadow-sm hover:bg-bp-cream"
          >
            Open Sample Hall Painting Receipt
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col px-4 pb-6 pt-2">
      <div className="flex items-center justify-between px-1">
        <h1 className="text-xl font-bold tracking-tight text-bp-navy">
          Saved Job Receipts
        </h1>
        <div className="flex items-center gap-1.5">
          {isOffline && (
            <span className="inline-flex items-center gap-1 rounded-full bg-bp-amberBg px-2 py-0.5 text-[10px] font-bold text-bp-amberText">
              <HardDrive className="h-3 w-3" />
              <span>Saved Offline</span>
            </span>
          )}
          <span className="rounded-full bg-bp-mint px-2.5 py-0.5 text-xs font-semibold text-bp-mintText">
            {jobs.length} {jobs.length === 1 ? 'Job' : 'Jobs'}
          </span>
        </div>
      </div>

      <div className="mt-3 space-y-2.5">
        {jobs.map((job) => {
          const isConfirmed =
            job.status === 'client_confirmed' || job.status === 'settled';
          return (
            <button
              key={job.id}
              type="button"
              onClick={() => onSelectJob(job.id)}
              className="flex w-full items-center justify-between rounded-2xl border border-bp-border bg-white p-4 text-left shadow-card transition-transform active:scale-[0.99]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      isConfirmed
                        ? 'bg-bp-mint text-bp-mintText'
                        : 'bg-bp-amberBg text-bp-amberText'
                    }`}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    {isConfirmed ? 'Client 👍 Confirmed' : 'Sent on WhatsApp'}
                  </span>
                  <span className="font-mono text-[10px] text-bp-slate">
                    {formatShortHash(job.sha256_hash)}
                  </span>
                </div>

                <p className="mt-1.5 truncate text-base font-bold text-bp-navy">
                  {job.job_type}
                  {job.customer_name && (
                    <span className="ml-1.5 text-xs font-medium text-bp-slate">
                      • {job.customer_name}
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-xs font-medium text-bp-slate">
                  Total ₹{job.total_amount_inr.toLocaleString('en-IN')} • Balance{' '}
                  <strong className="text-bp-emerald">
                    ₹{job.balance_due_inr.toLocaleString('en-IN')}
                  </strong>
                </p>
              </div>

              <ChevronRight className="h-5 w-5 shrink-0 text-bp-slate" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
