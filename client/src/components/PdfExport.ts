import { jsPDF } from 'jspdf';
import type { JobRecord } from '../types/job';
import { formatShortHash } from '../engine/crypto';

export interface IncomePdfOptions {
  workerName?: string;
  upiId?: string;
  periodLabel?: string;
}

function formatInrPlain(amount: number): string {
  return `Rs. ${amount.toLocaleString('en-IN')}`;
}

function formatPdfDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function formatStatusLabel(job: JobRecord): string {
  if (job.status === 'settled' || job.balance_due_inr === 0) return 'Settled';
  if (job.status === 'client_confirmed') return 'Confirmed';
  if (job.status === 'sent') return 'Sent';
  return 'Draft';
}

export function computeVaultTotals(jobs: JobRecord[]): {
  earned: number;
  pending: number;
  totalContract: number;
  settledCount: number;
  pendingCount: number;
} {
  let earned = 0;
  let pending = 0;
  let totalContract = 0;
  let settledCount = 0;
  let pendingCount = 0;

  for (const job of jobs) {
    const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);
    const collected =
      job.status === 'settled'
        ? job.total_amount_inr
        : Math.max(0, job.total_amount_inr - due);

    totalContract += job.total_amount_inr;
    earned += collected;
    pending += due;

    if (due === 0 || job.status === 'settled') {
      settledCount += 1;
    } else {
      pendingCount += 1;
    }
  }

  return { earned, pending, totalContract, settledCount, pendingCount };
}

/**
 * Generates and downloads a single-page Proof-of-Income PDF using jsPDF.
 */
export function exportIncomeProofPdf(
  jobs: JobRecord[],
  options: IncomePdfOptions = {}
): string {
  const workerName = options.workerName ?? 'BoliPatti Verified Worker';
  const upiId = options.upiId ?? 'worker@upi';
  const periodLabel = options.periodLabel ?? 'Nov 2026';

  const confirmedJobs = jobs.filter((j) => j.status !== 'draft');
  const list = confirmedJobs.length > 0 ? confirmedJobs : jobs;
  const totals = computeVaultTotals(list);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

  // Deep Navy Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 38, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('BoliPatti', margin, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(167, 243, 208);
  doc.text('Proof-of-Income Statement (Tamper-Evident Micro-Contracts)', margin, 24);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text(`Period: ${periodLabel}`, pageWidth - margin, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Generated: ${formatPdfDate(new Date().toISOString())}`,
    pageWidth - margin,
    24,
    { align: 'right' }
  );

  // Worker Meta Strip
  let y = 48;
  doc.setFillColor(247, 246, 242);
  doc.roundedRect(margin, y, contentWidth, 18, 2.5, 2.5, 'F');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Worker: ${workerName}`, margin + 4, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`UPI Handle: ${upiId}`, margin + 4, y + 13.5);
  doc.text(
    `Verified Jobs: ${list.length} (${totals.settledCount} Settled, ${totals.pendingCount} Pending)`,
    pageWidth - margin - 4,
    y + 10.5,
    { align: 'right' }
  );

  // 3 KPI Summary Boxes
  y += 24;
  const boxGap = 4;
  const boxW = (contentWidth - boxGap * 2) / 3;

  // Box 1: Earned / Collected
  doc.setFillColor(227, 245, 236);
  doc.roundedRect(margin, y, boxW, 20, 2.5, 2.5, 'F');
  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('VERIFIED EARNED', margin + 4, y + 7);
  doc.setFontSize(14);
  doc.text(formatInrPlain(totals.earned), margin + 4, y + 15);

  // Box 2: Pending Dues
  const x2 = margin + boxW + boxGap;
  doc.setFillColor(254, 243, 199);
  doc.roundedRect(x2, y, boxW, 20, 2.5, 2.5, 'F');
  doc.setTextColor(146, 64, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('PENDING DUES', x2 + 4, y + 7);
  doc.setFontSize(14);
  doc.text(formatInrPlain(totals.pending), x2 + 4, y + 15);

  // Box 3: Total Contract Volume
  const x3 = x2 + boxW + boxGap;
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(x3, y, boxW, 20, 2.5, 2.5, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('TOTAL CONTRACT VALUE', x3 + 4, y + 7);
  doc.setFontSize(14);
  doc.text(formatInrPlain(totals.totalContract), x3 + 4, y + 15);

  // Table Section Title
  y += 30;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('Verified Job & Receipt Ledger', margin, y);

  // Table Header
  y += 4;
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 8.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);

  const cols = {
    date: margin + 3,
    job: margin + 27,
    total: margin + 88,
    paid: margin + 112,
    due: margin + 134,
    status: margin + 153,
    hash: pageWidth - margin - 3,
  };

  doc.text('Date', cols.date, y + 5.8);
  doc.text('Job / Work', cols.job, y + 5.8);
  doc.text('Total', cols.total, y + 5.8, { align: 'right' });
  doc.text('Paid', cols.paid, y + 5.8, { align: 'right' });
  doc.text('Due', cols.due, y + 5.8, { align: 'right' });
  doc.text('Status', cols.status, y + 5.8);
  doc.text('SHA-256', cols.hash, y + 5.8, { align: 'right' });

  y += 8.5;

  const maxRows = 16;
  const displayRows = list.slice(0, maxRows);

  displayRows.forEach((job, idx) => {
    const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);
    const paid =
      job.status === 'settled'
        ? job.total_amount_inr
        : Math.max(0, job.total_amount_inr - due);

    if (idx % 2 === 0) {
      doc.setFillColor(255, 255, 255);
    } else {
      doc.setFillColor(248, 250, 252);
    }
    doc.rect(margin, y, contentWidth, 9, 'F');

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 9, pageWidth - margin, y + 9);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(formatPdfDate(job.updated_at || job.created_at), cols.date, y + 5.8);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const title =
      job.job_type.length > 24 ? `${job.job_type.slice(0, 22)}..` : job.job_type;
    doc.text(title, cols.job, y + 5.8);

    doc.setFont('helvetica', 'normal');
    doc.text(formatInrPlain(job.total_amount_inr), cols.total, y + 5.8, {
      align: 'right',
    });

    doc.setTextColor(6, 95, 70);
    doc.text(formatInrPlain(paid), cols.paid, y + 5.8, { align: 'right' });

    doc.setTextColor(due > 0 ? 146 : 71, due > 0 ? 64 : 85, due > 0 ? 14 : 105);
    doc.text(formatInrPlain(due), cols.due, y + 5.8, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(due === 0 ? 5 : 146, due === 0 ? 150 : 64, due === 0 ? 105 : 14);
    doc.text(formatStatusLabel(job), cols.status, y + 5.8);

    doc.setFont('courier', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(formatShortHash(job.sha256_hash), cols.hash, y + 5.8, {
      align: 'right',
    });

    y += 9;
  });

  if (list.length > maxRows) {
    y += 6;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `+ ${list.length - maxRows} additional verified jobs included in totals above.`,
      margin,
      y
    );
  }

  // Cryptographic Integrity Footer
  const footerY = 276;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, footerY - 5, pageWidth - margin, footerY - 5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Each job row above is hashed client-side using Web Crypto SHA-256 over canonical deal terms, addendums, and timestamp.',
    margin,
    footerY
  );
  doc.text(
    'Generated locally on-device by BoliPatti — Offline-First Income Vault.',
    margin,
    footerY + 4.5
  );

  const fileName = 'BoliPatti_Proof_of_Income_Nov2026.pdf';
  doc.save(fileName);
  return fileName;
}

function formatMaterialText(payer: JobRecord['material_payer']): string {
  if (payer === 'client') return 'Paid by Client';
  if (payer === 'worker') return 'Included by Worker';
  return 'To be decided';
}

/**
 * Generates a single-job Client Work Receipt & Final Bill PDF ready to attach in WhatsApp.
 */
export function exportJobReceiptPdf(
  job: JobRecord,
  options: { workerName?: string; upiId?: string; saveToDisk?: boolean } = {}
): { fileName: string; blob: Blob } {
  const workerName = options.workerName ?? 'BoliPatti Verified Worker';
  const upiId = options.upiId ?? 'worker@upi';
  const shortHash = formatShortHash(job.sha256_hash);
  const addendumsTotal = job.addendums.reduce((sum, a) => sum + a.amount_inr, 0);
  const baseAmount = Math.max(0, job.total_amount_inr - addendumsTotal);
  const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Deep Navy Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 40, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('BoliPatti', margin, 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(167, 243, 208);
  doc.text('Verified Work Agreement & Final Bill', margin, 25.5);

  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text(`SHA-256: ${shortHash}`, pageWidth - margin, 17, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Date: ${formatPdfDate(job.updated_at || job.created_at)}`,
    pageWidth - margin,
    25.5,
    { align: 'right' }
  );

  // Status Pill Badge
  let y = 49;
  const isConfirmed = job.status === 'client_confirmed' || job.status === 'settled';
  doc.setFillColor(isConfirmed ? 227 : 254, isConfirmed ? 245 : 243, isConfirmed ? 236 : 199);
  doc.roundedRect(margin, y, 64, 8.5, 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(isConfirmed ? 6 : 146, isConfirmed ? 95 : 64, isConfirmed ? 70 : 14);
  const statusBadge =
    job.status === 'settled'
      ? 'STATUS: SETTLED (PAID)'
      : job.status === 'client_confirmed'
        ? 'STATUS: CLIENT CONFIRMED'
        : 'STATUS: SENT FOR CONFIRMATION';
  doc.text(statusBadge, margin + 4, y + 5.7);

  // Deal Summary Box
  y += 14;
  doc.setFillColor(247, 246, 242);
  doc.roundedRect(margin, y, contentWidth, 34, 3, 3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(job.job_type, margin + 5, y + 9.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Prepared by: ${workerName} (${upiId})`, margin + 5, y + 16.5);
  doc.text(`Materials: ${formatMaterialText(job.material_payer)}`, margin + 5, y + 23);
  doc.text(
    `Due Date: ${job.deadline_date ?? 'As agreed'}`,
    margin + 5,
    y + 29.5
  );

  // Itemized Bill Ledger
  y += 43;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Bill Breakdown', margin, y);

  y += 4;
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, contentWidth, 8.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.text('Item Description', margin + 4, y + 5.7);
  doc.text('Amount', pageWidth - margin - 4, y + 5.7, { align: 'right' });
  y += 8.5;

  const drawRow = (label: string, amount: string, highlight = false) => {
    doc.setFillColor(highlight ? 248 : 255, highlight ? 250 : 255, highlight ? 252 : 255);
    doc.rect(margin, y, contentWidth, 9.5, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 9.5, pageWidth - margin, y + 9.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(label, margin + 4, y + 6.2);
    doc.setFont('helvetica', 'bold');
    doc.text(amount, pageWidth - margin - 4, y + 6.2, { align: 'right' });
    y += 9.5;
  };

  drawRow(`${job.job_type} (Agreed Base Deal)`, formatInrPlain(baseAmount));

  job.addendums.forEach((add, idx) => {
    drawRow(
      `Extra Work #${idx + 1}: ${add.description}`,
      `+ ${formatInrPlain(add.amount_inr)}`,
      idx % 2 === 0
    );
  });

  drawRow('Total Contract Value', formatInrPlain(job.total_amount_inr), true);
  drawRow('Advance / Kharchi Paid', `- ${formatInrPlain(job.advance_paid_inr)}`);

  // Balance Due Highlight Box
  y += 5;
  doc.setFillColor(due === 0 ? 227 : 15, due === 0 ? 245 : 23, due === 0 ? 236 : 42);
  doc.roundedRect(margin, y, contentWidth, 16, 3, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(due === 0 ? 6 : 255, due === 0 ? 95 : 255, due === 0 ? 70 : 255);
  doc.text(due === 0 ? 'STATUS: PAID IN FULL' : 'BALANCE DUE', margin + 5, y + 10);
  doc.setFontSize(14);
  doc.text(formatInrPlain(due), pageWidth - margin - 5, y + 10.3, {
    align: 'right',
  });

  // UPI & Cryptographic Proof Block
  y += 25;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentWidth, 34, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`UPI Payment Handle: ${upiId}`, margin + 4, y + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Tamper-Evident SHA-256 Verification Hash (over deal terms & timestamp):',
    margin + 4,
    y + 15.5
  );

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(job.sha256_hash ?? 'Pending Lock', margin + 4, y + 22);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(6, 95, 70);
  doc.text(
    'To confirm this agreement/bill, simply reply OK or YES on WhatsApp.',
    margin + 4,
    y + 29.5
  );

  // Footer
  const footerY = 276;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, footerY - 5, pageWidth - margin, footerY - 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Generated by BoliPatti — Voice Micro-Contracts & Offline Income Vault',
    margin,
    footerY
  );

  const safeSlug =
    job.job_type
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28) || 'Work';
  const fileName = `BoliPatti_Receipt_${safeSlug}_${shortHash}.pdf`;

  const blob = doc.output('blob');
  if (options.saveToDisk !== false) {
    doc.save(fileName);
  }

  return { fileName, blob };
}
