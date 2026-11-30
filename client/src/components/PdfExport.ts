import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { getBaseTotalInr, sumMaterials, type JobRecord, type ProofPhoto } from '../types/job';
import { formatShortHash } from '../engine/crypto';
import { getWorkerProfile } from '../store/vaultDb';

export interface IncomePdfOptions {
  workerName?: string;
  upiId?: string;
  periodLabel?: string;
}

export interface JobPdfOptions {
  workerName?: string;
  upiId?: string;
  saveToDisk?: boolean;
}

export interface GeneratedPdfResult {
  fileName: string;
  blob: Blob;
}

const PAGE_MARGIN = 14;
const HEADER_HEIGHT = 29;
const STRIPE_HEIGHT = 2.2;
const SAFE_BOTTOM_Y = 266;

const DEVA_CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n',
  च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'ny',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm',
  य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', ळ: 'l', क्ष: 'ksh', ज्ञ: 'gya',
};

const DEVA_VOWELS: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo',
  ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऋ: 'ri', अं: 'am', अः: 'ah',
};

const DEVA_MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri',
  'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '', 'ॉ': 'o', 'ॅ': 'e',
};

const DEVA_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

function transliterateDevanagari(input: string): string {
  let out = '';
  const chars = Array.from(input);
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (DEVA_DIGITS[ch]) {
      out += DEVA_DIGITS[ch];
      continue;
    }
    if (DEVA_VOWELS[ch]) {
      out += DEVA_VOWELS[ch];
      continue;
    }
    if (DEVA_MATRAS[ch] !== undefined) {
      out += DEVA_MATRAS[ch];
      continue;
    }
    if (DEVA_CONSONANTS[ch]) {
      out += DEVA_CONSONANTS[ch];
      const hasMatra = next && DEVA_MATRAS[next] !== undefined;
      const isWordEnd = !next || /\s|[.,!?/-]/.test(next);
      if (!hasMatra && !isWordEnd) {
        out += 'a';
      }
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Normalizes text for standard PDF built-in Helvetica (WinAnsi) so Rs., emojis,
 * dashes, and optional Devanagari notes never turn into corrupted glyphs.
 */
function toPdfSafeText(input: string): string {
  if (!input) return '';
  let text = input
    .replace(/₹/g, 'Rs. ')
    .replace(/✓|✔/g, 'OK')
    .replace(/👍/g, '(Confirmed)')
    .replace(/[•·]/g, '-')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");

  if (/[\u0900-\u097F]/.test(text)) {
    text = transliterateDevanagari(text);
  }

  return text
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatInrPlain(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString('en-IN')}`;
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

function formatPdfDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16);
  }
}

function formatStatusLabel(job: JobRecord): string {
  if (job.status === 'settled' || job.balance_due_inr === 0) return 'Settled';
  if (job.status === 'client_confirmed') return 'Confirmed';
  if (job.status === 'sent') return 'Sent';
  return 'Draft';
}

function formatMaterialText(payer: JobRecord['material_payer']): string {
  if (payer === 'client') return 'Paid by Client';
  if (payer === 'worker_reimbursed') return 'Worker (Billed Extra)';
  if (payer === 'worker') return 'Included by Worker';
  return 'To be decided';
}

function buildSafeFileSlug(jobType: string): string {
  return (
    toPdfSafeText(jobType)
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 26) || 'Work'
  );
}

function getInitialAdvanceAmount(job: JobRecord): number {
  const log = job.advances_log ?? [];
  if (log.length > 0) {
    return /initial/i.test(log[0].note) ? Math.max(0, log[0].amount_inr) : 0;
  }
  return Math.max(0, job.advance_paid_inr);
}

function drawExecutiveHeader(
  doc: jsPDF,
  docTitle: string,
  docId: string,
  dateText: string,
  subtitle = 'Voice Micro-Contract & Verified Work Ledger'
): number {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Deep Navy banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, HEADER_HEIGHT, 'F');

  // Emerald accent stripe along bottom edge
  doc.setFillColor(16, 185, 129);
  doc.rect(0, HEADER_HEIGHT, pageWidth, STRIPE_HEIGHT, 'F');

  // Brand emblem pill [BP]
  doc.setFillColor(16, 185, 129);
  doc.roundedRect(PAGE_MARGIN, 7.5, 10, 10, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('BP', PAGE_MARGIN + 5, 14, { align: 'center' });

  // Brand name + subtitle
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17.5);
  doc.text('BoliPatti', PAGE_MARGIN + 13.5, 13.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(167, 243, 208);
  doc.text(toPdfSafeText(subtitle), PAGE_MARGIN + 13.5, 20.5);

  // Right document title & ID
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(255, 255, 255);
  doc.text(toPdfSafeText(docTitle), pageWidth - PAGE_MARGIN, 13, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Doc ID: ${docId}  |  ${toPdfSafeText(dateText)}`,
    pageWidth - PAGE_MARGIN,
    20.5,
    { align: 'right' }
  );

  return HEADER_HEIGHT + STRIPE_HEIGHT + 7;
}

function drawContinuationHeader(
  doc: jsPDF,
  docTitle: string,
  docId: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 15, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(0, 15, pageWidth, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`BoliPatti - ${toPdfSafeText(docTitle)}`, PAGE_MARGIN, 10);

  doc.setFont('courier', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(167, 243, 208);
  doc.text(`Doc ID: ${docId}`, pageWidth - PAGE_MARGIN, 10, { align: 'right' });

  return 23;
}

function applyExecutiveFooters(
  doc: jsPDF,
  hash: string | null,
  rightNote = 'Client replies OK / YES on WhatsApp to confirm'
): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;
  const lineY = 274;

  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(PAGE_MARGIN, lineY, PAGE_MARGIN + contentWidth, lineY);

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `SHA-256: ${hash ?? 'Pending cryptographic lock'}`,
      PAGE_MARGIN,
      lineY + 5
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      toPdfSafeText(`BoliPatti Verified Ledger  |  ${rightNote}`),
      PAGE_MARGIN,
      lineY + 10
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(`Page ${page} of ${totalPages}`, PAGE_MARGIN + contentWidth, lineY + 7, {
      align: 'right',
    });
  }
}

function drawMetadataCards(
  doc: jsPDF,
  startY: number,
  job: JobRecord,
  workerName: string,
  upiId: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;
  const gap = 5;
  const cardW = (contentWidth - gap) / 2;
  const rightX = PAGE_MARGIN + cardW + gap;

  const customerLabel = toPdfSafeText(job.customer_name || 'Customer (Direct Client)');
  const scopeWrapped = doc.splitTextToSize(
    `Work: ${toPdfSafeText(job.job_type)}`,
    cardW - 8
  ) as string[];
  const workerWrapped = doc.splitTextToSize(toPdfSafeText(workerName), cardW - 8) as string[];
  const materialText = toPdfSafeText(
    `Due: ${job.deadline_date ?? 'As agreed'}  |  Materials: ${formatMaterialText(job.material_payer)}`
  );
  const metaWrapped = doc.splitTextToSize(materialText, cardW - 8) as string[];

  const leftNeed = 19 + workerWrapped.length * 4.5 + 8;
  const rightNeed = 15 + scopeWrapped.length * 4.4 + metaWrapped.length * 4.2 + 5;
  const cardH = Math.max(33, leftNeed, rightNeed);

  // Left card: FROM (Worker + UPI + Status)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(PAGE_MARGIN, startY, cardW, cardH, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('FROM (SERVICE PROVIDER)', PAGE_MARGIN + 4, startY + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(workerWrapped, PAGE_MARGIN + 4, startY + 12);

  const upiY = startY + 12 + workerWrapped.length * 4.5 + 1;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(toPdfSafeText(`UPI ID: ${upiId}`), PAGE_MARGIN + 4, upiY);

  // Status badge inside left card
  const isPaid = job.status === 'settled' || job.balance_due_inr === 0;
  const isConfirmed = job.status === 'client_confirmed';
  const badgeLabel = isPaid
    ? 'SETTLED / PAID'
    : isConfirmed
      ? 'CLIENT CONFIRMED'
      : 'SENT FOR CONFIRMATION';
  const badgeW = Math.min(cardW - 8, 48);
  const badgeY = startY + cardH - 8.5;
  doc.setFillColor(isPaid || isConfirmed ? 227 : 254, isPaid || isConfirmed ? 245 : 243, isPaid || isConfirmed ? 236 : 199);
  doc.roundedRect(PAGE_MARGIN + 4, badgeY, badgeW, 5.5, 2.5, 2.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(isPaid || isConfirmed ? 6 : 146, isPaid || isConfirmed ? 95 : 64, isPaid || isConfirmed ? 70 : 14);
  doc.text(badgeLabel, PAGE_MARGIN + 6.5, badgeY + 3.9);

  // Right card: BILL TO (Customer + Scope + Due + Materials)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(rightX, startY, cardW, cardH, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('BILL TO / CLIENT SCOPE', rightX + 4, startY + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    customerLabel.length > 34 ? `${customerLabel.slice(0, 32)}..` : customerLabel,
    rightX + 4,
    startY + 12
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(scopeWrapped, rightX + 4, startY + 17.5);

  const metaY = startY + 17.5 + scopeWrapped.length * 4.4 + 0.5;
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(metaWrapped, rightX + 4, metaY);

  return startY + cardH + 7;
}

interface TableRowInput {
  description: string;
  subLabel?: string;
  amountText: string;
  amountTone?: 'dark' | 'emerald' | 'amber';
  highlight?: boolean;
}

function drawItemizedTable(
  doc: jsPDF,
  startY: number,
  sectionTitle: string,
  rows: TableRowInput[],
  docTitle: string,
  docId: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;
  let y = startY;

  const drawTableHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(PAGE_MARGIN, y, contentWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('ITEM / DESCRIPTION', PAGE_MARGIN + 4, y + 5.3);
    doc.text('CATEGORY', PAGE_MARGIN + 114, y + 5.3);
    doc.text('AMOUNT', PAGE_MARGIN + contentWidth - 4, y + 5.3, { align: 'right' });
    y += 8;
  };

  if (y + 22 > SAFE_BOTTOM_Y) {
    doc.addPage();
    y = drawContinuationHeader(doc, docTitle, docId);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(toPdfSafeText(sectionTitle), PAGE_MARGIN, y);
  y += 3.5;

  drawTableHeader();

  rows.forEach((row, idx) => {
    const wrappedDesc = doc.splitTextToSize(toPdfSafeText(row.description), 104) as string[];
    const rowH = Math.max(8.5, wrappedDesc.length * 4.2 + 4.2);

    if (y + rowH > SAFE_BOTTOM_Y) {
      doc.addPage();
      y = drawContinuationHeader(doc, docTitle, docId);
      drawTableHeader();
    }

    if (row.highlight) {
      doc.setFillColor(239, 246, 255);
    } else if (idx % 2 === 0) {
      doc.setFillColor(255, 255, 255);
    } else {
      doc.setFillColor(248, 250, 252);
    }
    doc.rect(PAGE_MARGIN, y, contentWidth, rowH, 'F');

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(PAGE_MARGIN, y + rowH, PAGE_MARGIN + contentWidth, y + rowH);

    doc.setFont('helvetica', row.highlight ? 'bold' : 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(wrappedDesc, PAGE_MARGIN + 4, y + 5.4);

    if (row.subLabel) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      doc.text(toPdfSafeText(row.subLabel), PAGE_MARGIN + 114, y + 5.4);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    if (row.amountTone === 'emerald') {
      doc.setTextColor(5, 150, 105);
    } else if (row.amountTone === 'amber') {
      doc.setTextColor(180, 83, 9);
    } else {
      doc.setTextColor(15, 23, 42);
    }
    doc.text(toPdfSafeText(row.amountText), PAGE_MARGIN + contentWidth - 4, y + 5.5, {
      align: 'right',
    });

    y += rowH;
  });

  return y + 6;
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
  const profile = getWorkerProfile();
  const workerName = options.workerName ?? profile.worker_name;
  const upiId = options.upiId ?? profile.worker_upi;
  const periodLabel = options.periodLabel ?? 'Nov 2026';

  const confirmedJobs = jobs.filter((j) => j.status !== 'draft');
  const list = confirmedJobs.length > 0 ? confirmedJobs : jobs;
  const totals = computeVaultTotals(list);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;

  let y = drawExecutiveHeader(
    doc,
    'PROOF-OF-INCOME',
    periodLabel,
    `Generated: ${formatPdfDate(new Date().toISOString())}`,
    'Tamper-Evident Micro-Contract Earnings Statement'
  );

  // Worker Meta Strip
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(PAGE_MARGIN, y, contentWidth, 17, 2.2, 2.2, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Worker: ${toPdfSafeText(workerName)}`, PAGE_MARGIN + 4, y + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`UPI Handle: ${toPdfSafeText(upiId)}`, PAGE_MARGIN + 4, y + 12.5);
  doc.text(
    `Verified Jobs: ${list.length} (${totals.settledCount} Settled, ${totals.pendingCount} Pending)`,
    pageWidth - PAGE_MARGIN - 4,
    y + 9.8,
    { align: 'right' }
  );

  // 3 KPI Summary Boxes
  y += 22;
  const boxGap = 4;
  const boxW = (contentWidth - boxGap * 2) / 3;

  doc.setFillColor(227, 245, 236);
  doc.roundedRect(PAGE_MARGIN, y, boxW, 19, 2.2, 2.2, 'F');
  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('VERIFIED EARNED', PAGE_MARGIN + 4, y + 6.5);
  doc.setFontSize(13.5);
  doc.text(formatInrPlain(totals.earned), PAGE_MARGIN + 4, y + 14.5);

  const x2 = PAGE_MARGIN + boxW + boxGap;
  doc.setFillColor(254, 243, 199);
  doc.roundedRect(x2, y, boxW, 19, 2.2, 2.2, 'F');
  doc.setTextColor(146, 64, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('PENDING DUES', x2 + 4, y + 6.5);
  doc.setFontSize(13.5);
  doc.text(formatInrPlain(totals.pending), x2 + 4, y + 14.5);

  const x3 = x2 + boxW + boxGap;
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(x3, y, boxW, 19, 2.2, 2.2, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('TOTAL CONTRACT VALUE', x3 + 4, y + 6.5);
  doc.setFontSize(13.5);
  doc.text(formatInrPlain(totals.totalContract), x3 + 4, y + 14.5);

  y += 27;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Verified Job & Receipt Ledger', PAGE_MARGIN, y);

  y += 3.5;
  doc.setFillColor(15, 23, 42);
  doc.rect(PAGE_MARGIN, y, contentWidth, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);

  const cols = {
    date: PAGE_MARGIN + 3,
    job: PAGE_MARGIN + 27,
    total: PAGE_MARGIN + 90,
    paid: PAGE_MARGIN + 114,
    due: PAGE_MARGIN + 136,
    status: PAGE_MARGIN + 154,
    hash: pageWidth - PAGE_MARGIN - 3,
  };

  doc.text('Date', cols.date, y + 5.3);
  doc.text('Job / Work', cols.job, y + 5.3);
  doc.text('Total', cols.total, y + 5.3, { align: 'right' });
  doc.text('Paid', cols.paid, y + 5.3, { align: 'right' });
  doc.text('Due', cols.due, y + 5.3, { align: 'right' });
  doc.text('Status', cols.status, y + 5.3);
  doc.text('SHA-256', cols.hash, y + 5.3, { align: 'right' });

  y += 8;
  const maxRows = 16;
  const displayRows = list.slice(0, maxRows);

  displayRows.forEach((job, idx) => {
    const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);
    const paid =
      job.status === 'settled'
        ? job.total_amount_inr
        : Math.max(0, job.total_amount_inr - due);

    doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
    doc.rect(PAGE_MARGIN, y, contentWidth, 8.8, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(PAGE_MARGIN, y + 8.8, pageWidth - PAGE_MARGIN, y + 8.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text(formatPdfDate(job.updated_at || job.created_at), cols.date, y + 5.6);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const safeTitle = toPdfSafeText(job.job_type);
    const title = safeTitle.length > 24 ? `${safeTitle.slice(0, 22)}..` : safeTitle;
    doc.text(title, cols.job, y + 5.6);

    doc.setFont('helvetica', 'normal');
    doc.text(formatInrPlain(job.total_amount_inr), cols.total, y + 5.6, { align: 'right' });

    doc.setTextColor(6, 95, 70);
    doc.text(formatInrPlain(paid), cols.paid, y + 5.6, { align: 'right' });

    doc.setTextColor(due > 0 ? 146 : 71, due > 0 ? 64 : 85, due > 0 ? 14 : 105);
    doc.text(formatInrPlain(due), cols.due, y + 5.6, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(due === 0 ? 5 : 146, due === 0 ? 150 : 64, due === 0 ? 105 : 14);
    doc.text(formatStatusLabel(job), cols.status, y + 5.6);

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text(formatShortHash(job.sha256_hash), cols.hash, y + 5.6, { align: 'right' });

    y += 8.8;
  });

  if (list.length > maxRows) {
    y += 5;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `+ ${list.length - maxRows} additional verified jobs included in totals above.`,
      PAGE_MARGIN,
      y
    );
  }

  applyExecutiveFooters(doc, null, 'Generated locally on-device by BoliPatti Income Vault');

  const fileName = 'BoliPatti_Proof_of_Income_Nov2026.pdf';
  doc.save(fileName);
  return fileName;
}

/**
 * 1) Generates an executive Work Agreement PDF covering core deal terms, optional materials,
 *    and 4 plain-language Terms & Conditions clauses.
 */
export function exportAgreementPdf(
  job: JobRecord,
  options: JobPdfOptions = {}
): GeneratedPdfResult {
  const profile = getWorkerProfile();
  const workerName = options.workerName ?? (job.worker_name || profile.worker_name);
  const upiId = options.upiId ?? (job.worker_upi || profile.worker_upi);
  const shortHash = formatShortHash(job.sha256_hash);
  const docId = `BP-${shortHash.slice(0, 6)}`;
  const baseAmount = getBaseTotalInr(job);
  const materials = job.materials_list ?? [];
  const materialsTotal = sumMaterials(materials);
  const initialAdvance = getInitialAdvanceAmount(job);
  const initialAgreementTotal =
    baseAmount + (job.material_payer === 'worker_reimbursed' ? materialsTotal : 0);
  const initialBalance = Math.max(0, initialAgreementTotal - initialAdvance);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;

  let y = drawExecutiveHeader(
    doc,
    'WORK AGREEMENT',
    docId,
    formatPdfDate(job.created_at),
    'Locked Initial Scope & Mutual Work Terms'
  );

  y = drawMetadataCards(doc, y, job, workerName, upiId);

  const agreementRows: TableRowInput[] = [
    {
      description: `${job.job_type} (Agreed Base Contract Scope)`,
      subLabel: 'Base Work',
      amountText: formatInrPlain(baseAmount),
    },
  ];

  materials.forEach((mat) => {
    const qtyText = mat.qty ? ` (${mat.qty})` : '';
    const subLabel =
      job.material_payer === 'worker_reimbursed'
        ? 'Material (Extra)'
        : job.material_payer === 'worker'
          ? 'Material (Incl.)'
          : 'Material (Client)';
    agreementRows.push({
      description: `${mat.name}${qtyText}`,
      subLabel,
      amountText:
        job.material_payer === 'worker_reimbursed'
          ? `+ ${formatInrPlain(mat.cost_inr)}`
          : formatInrPlain(mat.cost_inr),
      amountTone: job.material_payer === 'worker_reimbursed' ? 'dark' : 'amber',
    });
  });

  agreementRows.push(
    {
      description: 'Initial Agreed Deal Value',
      subLabel: 'Contract Total',
      amountText: formatInrPlain(initialAgreementTotal),
      highlight: true,
    },
    {
      description: 'Initial Advance Paid at Agreement',
      subLabel: 'Advance',
      amountText: initialAdvance > 0 ? `- ${formatInrPlain(initialAdvance)}` : formatInrPlain(0),
      amountTone: 'emerald',
    },
    {
      description: 'Estimated Balance Due on Completion',
      subLabel: 'Balance',
      amountText: formatInrPlain(initialBalance),
      amountTone: initialBalance === 0 ? 'emerald' : 'dark',
      highlight: true,
    }
  );

  y = drawItemizedTable(
    doc,
    y,
    'Agreed Scope & Initial Financial Terms',
    agreementRows,
    'WORK AGREEMENT',
    docId
  );

  // Standard Terms & Conditions Card
  const terms = [
    '1. Base Rate & Scope: The agreed base price covers only the primary work scope specified above.',
    '2. Extra Work / Addendums: Any extra repairs or addendums requested mid-job are billed separately with prior verbal or WhatsApp notice.',
    '3. Advances & Kharchi: All mid-job advances (kharchi) paid by the client deduct directly from the final payable balance.',
    `4. Completion Payment: Balance is payable promptly upon completion via Cash or UPI (${toPdfSafeText(upiId)}).`,
  ];

  const wrappedTerms = terms.map((line) => doc.splitTextToSize(line, contentWidth - 14) as string[]);
  const totalLines = wrappedTerms.reduce((acc, lines) => acc + lines.length, 0);
  const termsHeight = 14 + totalLines * 4.3 + terms.length * 1.5;

  if (y + termsHeight + 24 > SAFE_BOTTOM_Y) {
    doc.addPage();
    y = drawContinuationHeader(doc, 'WORK AGREEMENT', docId);
  }

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(PAGE_MARGIN, y, contentWidth, termsHeight, 2.2, 2.2, 'FD');

  // Emerald vertical accent bar on left
  doc.setFillColor(16, 185, 129);
  doc.rect(PAGE_MARGIN, y, 2, termsHeight, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('STANDARD TERMS & CONDITIONS', PAGE_MARGIN + 6, y + 7);

  let termY = y + 13;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(51, 65, 85);
  wrappedTerms.forEach((lines) => {
    doc.text(lines, PAGE_MARGIN + 6, termY);
    termY += lines.length * 4.3 + 1.5;
  });

  y += termsHeight + 6;

  // Mutual WhatsApp Sign-off Box
  doc.setFillColor(227, 245, 236);
  doc.setDrawColor(16, 185, 129);
  doc.roundedRect(PAGE_MARGIN, y, contentWidth, 16, 2.2, 2.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(6, 95, 70);
  doc.text(
    `Agreement Locked: ${formatPdfDateTime(job.created_at)}  |  Digital Sign-off via WhatsApp Reply`,
    PAGE_MARGIN + 5,
    y + 6.8
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    'Client confirms this scope simply by replying OK / YES on WhatsApp - no paper stamp needed.',
    PAGE_MARGIN + 5,
    y + 12.2
  );

  applyExecutiveFooters(
    doc,
    job.sha256_hash,
    'Client replies OK / YES on WhatsApp to confirm agreement'
  );

  const fileName = `BoliPatti_Agreement_${buildSafeFileSlug(job.job_type)}_${shortHash}.pdf`;
  const blob = doc.output('blob');
  if (options.saveToDisk !== false) {
    doc.save(fileName);
  }
  return { fileName, blob };
}

/**
 * 2) Generates an executive Final Bill / Service Invoice PDF with a real embedded scannable
 *    UPI QR code PNG (using `qrcode`), zebra-striped ledger, and crisp payment box.
 */
export async function exportFinalBillPdf(
  job: JobRecord,
  options: JobPdfOptions = {}
): Promise<GeneratedPdfResult> {
  const profile = getWorkerProfile();
  const workerName = options.workerName ?? (job.worker_name || profile.worker_name);
  const rawUpi = options.upiId ?? (job.worker_upi || profile.worker_upi);
  const effectiveUpi = rawUpi.trim() || 'bolipatti.demo@upi';
  const shortHash = formatShortHash(job.sha256_hash);
  const docId = `BP-${shortHash.slice(0, 6)}`;
  const baseAmount = getBaseTotalInr(job);
  const materials = job.materials_list ?? [];
  const materialsTotal = sumMaterials(materials);
  const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);

  const upiUri =
    due > 0
      ? `upi://pay?pa=${encodeURIComponent(effectiveUpi)}&pn=${encodeURIComponent(workerName)}&am=${due}&cu=INR`
      : `upi://pay?pa=${encodeURIComponent(effectiveUpi)}&pn=${encodeURIComponent(workerName)}&cu=INR`;

  let qrDataUrl: string | null = null;
  try {
    qrDataUrl = await QRCode.toDataURL(upiUri, {
      width: 260,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
  } catch {
    qrDataUrl = null;
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;

  let y = drawExecutiveHeader(
    doc,
    'FINAL BILL / INVOICE',
    docId,
    formatPdfDate(job.updated_at || job.created_at),
    'Tax-Free Informal Service Invoice & Verified UPI Bill'
  );

  y = drawMetadataCards(doc, y, job, workerName, effectiveUpi);

  const billRows: TableRowInput[] = [
    {
      description: `${job.job_type} (Agreed Base Contract Work)`,
      subLabel: 'Base Work',
      amountText: formatInrPlain(baseAmount),
    },
  ];

  materials.forEach((mat) => {
    const qtyText = mat.qty ? ` (${mat.qty})` : '';
    const isReimbursed = job.material_payer === 'worker_reimbursed';
    billRows.push({
      description: `${mat.name}${qtyText}`,
      subLabel: isReimbursed ? 'Material (Extra)' : 'Material (Incl./Est.)',
      amountText: isReimbursed ? `+ ${formatInrPlain(mat.cost_inr)}` : formatInrPlain(mat.cost_inr),
      amountTone: isReimbursed ? 'dark' : 'amber',
    });
  });

  if (job.material_payer === 'worker_reimbursed' && materialsTotal > 0 && materials.length === 0) {
    billRows.push({
      description: 'Reimbursable Materials',
      subLabel: 'Materials',
      amountText: `+ ${formatInrPlain(materialsTotal)}`,
    });
  }

  (job.addendums ?? []).forEach((add, idx) => {
    billRows.push({
      description: `Extra Work #${idx + 1}: ${add.description} (${formatPdfDateTime(add.timestamp)})`,
      subLabel: 'Addendum',
      amountText: `+ ${formatInrPlain(add.amount_inr)}`,
      amountTone: 'amber',
    });
  });

  billRows.push({
    description: 'Gross Contract Total',
    subLabel: 'Subtotal',
    amountText: formatInrPlain(job.total_amount_inr),
    highlight: true,
  });

  const advances = job.advances_log ?? [];
  if (advances.length > 0) {
    advances.forEach((adv) => {
      billRows.push({
        description: `${adv.note} (${formatPdfDateTime(adv.timestamp)})`,
        subLabel: 'Payment Received',
        amountText: `- ${formatInrPlain(adv.amount_inr)}`,
        amountTone: 'emerald',
      });
    });
  } else if (job.advance_paid_inr > 0) {
    billRows.push({
      description: 'Total Advances / Kharchi Received',
      subLabel: 'Payment Received',
      amountText: `- ${formatInrPlain(job.advance_paid_inr)}`,
      amountTone: 'emerald',
    });
  }

  y = drawItemizedTable(
    doc,
    y,
    'Itemized Bill Breakdown',
    billRows,
    'FINAL BILL / INVOICE',
    docId
  );

  // Lower Two-Column Block: Left (Net Balance Due Box + Payment Instructions) + Right (UPI QR Code)
  const blockH = 54;
  if (y + blockH > SAFE_BOTTOM_Y) {
    doc.addPage();
    y = drawContinuationHeader(doc, 'FINAL BILL / INVOICE', docId);
  }

  const qrBoxW = 55;
  const gap = 5;
  const leftBoxW = contentWidth - qrBoxW - gap;
  const qrBoxX = PAGE_MARGIN + leftBoxW + gap;

  // Left Upper: Net Balance Due Card
  if (due === 0) {
    doc.setFillColor(227, 245, 236);
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.5);
    doc.roundedRect(PAGE_MARGIN, y, leftBoxW, 21, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(6, 95, 70);
    doc.text('NET BALANCE DUE', PAGE_MARGIN + 5, y + 7.5);
    doc.setFontSize(8.5);
    doc.text('PAID IN FULL (SETTLED)', PAGE_MARGIN + 5, y + 14.5);

    doc.setFontSize(16);
    doc.text(formatInrPlain(0), PAGE_MARGIN + leftBoxW - 5, y + 13.5, { align: 'right' });
  } else {
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(PAGE_MARGIN, y, leftBoxW, 21, 2.5, 2.5, 'F');
    doc.setFillColor(16, 185, 129);
    doc.rect(PAGE_MARGIN, y, 2.5, 21, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(167, 243, 208);
    doc.text('NET BALANCE DUE', PAGE_MARGIN + 7, y + 7.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(203, 213, 225);
    doc.text('Pay via UPI QR or Cash', PAGE_MARGIN + 7, y + 14.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16.5);
    doc.setTextColor(255, 255, 255);
    doc.text(formatInrPlain(due), PAGE_MARGIN + leftBoxW - 5, y + 13.5, { align: 'right' });
  }

  // Left Lower: Payment & Verification Notes
  const noteY = y + 24;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(PAGE_MARGIN, noteY, leftBoxW, 30, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Payment & Confirmation Terms', PAGE_MARGIN + 4.5, noteY + 6.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    toPdfSafeText(`1. Payee: ${workerName}   |   UPI: ${effectiveUpi}`),
    PAGE_MARGIN + 4.5,
    noteY + 12.5
  );
  doc.text(
    '2. Please review extra work & advances above and reply OK / YES on WhatsApp.',
    PAGE_MARGIN + 4.5,
    noteY + 18.2
  );
  doc.setTextColor(6, 95, 70);
  doc.text(
    '3. Keep this signed PDF + SHA-256 hash as tamper-evident service proof.',
    PAGE_MARGIN + 4.5,
    noteY + 24
  );

  // Right Box: Scannable UPI QR Code PNG
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.roundedRect(qrBoxX, y, qrBoxW, blockH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(due > 0 ? 'SCAN TO PAY UPI' : 'VERIFIED UPI QR', qrBoxX + qrBoxW / 2, y + 6, {
    align: 'center',
  });

  if (qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', qrBoxX + (qrBoxW - 33) / 2, y + 8.5, 33, 33);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(6, 95, 70);
  doc.text('Scan with GPay / PhonePe / Paytm', qrBoxX + qrBoxW / 2, y + 46, {
    align: 'center',
  });

  doc.setFont('courier', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  const upiFoot = due > 0 ? formatInrPlain(due) : effectiveUpi;
  doc.text(
    toPdfSafeText(upiFoot.length > 26 ? `${upiFoot.slice(0, 24)}..` : upiFoot),
    qrBoxX + qrBoxW / 2,
    y + 50.8,
    { align: 'center' }
  );

  applyExecutiveFooters(doc, job.sha256_hash);

  const fileName = `BoliPatti_FinalBill_${buildSafeFileSlug(job.job_type)}_${shortHash}.pdf`;
  const blob = doc.output('blob');
  if (options.saveToDisk !== false) {
    doc.save(fileName);
  }
  return { fileName, blob };
}

export const exportJobReceiptPdf = exportFinalBillPdf;

function getPhotoBadgeStyle(tag: ProofPhoto['tag']): {
  label: string;
  bg: [number, number, number];
  fg: [number, number, number];
} {
  if (tag === 'before') {
    return { label: 'BEFORE', bg: [241, 245, 249], fg: [51, 65, 85] };
  }
  if (tag === 'during') {
    return { label: 'IN PROGRESS', bg: [254, 243, 199], fg: [146, 64, 14] };
  }
  return { label: 'COMPLETED', bg: [227, 245, 236], fg: [6, 95, 70] };
}

/**
 * 3) Generates an executive Proof of Work Report PDF embedding up to 4 site photos
 *    in a 2x2 rounded grid, itemized timeline audit log, customer sign-off note,
 *    and tamper-evident SHA-256 digest.
 */
export function exportProofOfWorkPdf(
  job: JobRecord,
  options: JobPdfOptions = {}
): GeneratedPdfResult {
  const profile = getWorkerProfile();
  const workerName = options.workerName ?? (job.worker_name || profile.worker_name);
  const upiId = options.upiId ?? (job.worker_upi || profile.worker_upi);
  const shortHash = formatShortHash(job.sha256_hash);
  const docId = `BP-${shortHash.slice(0, 6)}`;
  const photos = (job.proof_photos ?? []).slice(0, 4);
  const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PAGE_MARGIN * 2;

  let y = drawExecutiveHeader(
    doc,
    'PROOF OF WORK REPORT',
    docId,
    formatPdfDate(job.updated_at || job.created_at),
    'Visual Completion Evidence & Cryptographic Audit Log'
  );

  y = drawMetadataCards(doc, y, job, workerName, upiId);

  // 4-Stat Compact Summary Strip
  const pillGap = 3.5;
  const pillW = (contentWidth - pillGap * 3) / 4;
  const stats = [
    { label: 'TOTAL BILLED', val: formatInrPlain(job.total_amount_inr), emerald: false },
    { label: 'PAID SO FAR', val: formatInrPlain(job.advance_paid_inr), emerald: true },
    { label: 'BALANCE DUE', val: formatInrPlain(due), emerald: due === 0 },
    { label: 'SITE PHOTOS', val: `${photos.length} / 4 Attached`, emerald: photos.length > 0 },
  ];

  stats.forEach((stat, idx) => {
    const px = PAGE_MARGIN + idx * (pillW + pillGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(px, y, pillW, 14, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(stat.label, px + 3, y + 5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(stat.emerald ? 5 : 15, stat.emerald ? 150 : 23, stat.emerald ? 105 : 42);
    doc.text(stat.val, px + 3, y + 11.2);
  });

  y += 21;

  // Site Completion Photos Section (2x2 Grid)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Site Work Verification Photos', PAGE_MARGIN, y);
  y += 4;

  if (photos.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(PAGE_MARGIN, y, contentWidth, 20, 2.2, 2.2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'No site photos attached yet. Workers can capture or load site photos in the BoliPatti Proof tab.',
      PAGE_MARGIN + 5,
      y + 11.5
    );
    y += 26;
  } else {
    const gridGap = 5;
    const cardW = (contentWidth - gridGap) / 2;
    const cardH = 65;

    for (let i = 0; i < photos.length; i += 2) {
      if (y + cardH > SAFE_BOTTOM_Y) {
        doc.addPage();
        y = drawContinuationHeader(doc, 'PROOF OF WORK REPORT', docId);
      }

      const rowPhotos = photos.slice(i, i + 2);
      rowPhotos.forEach((photo, colIdx) => {
        const cx = PAGE_MARGIN + colIdx * (cardW + gridGap);

        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.35);
        doc.roundedRect(cx, y, cardW, cardH, 2.5, 2.5, 'FD');

        // Image area inside card
        const imgSlotX = cx + 3;
        const imgSlotY = y + 3;
        const imgSlotW = cardW - 6;
        const imgSlotH = 42;
        doc.setFillColor(241, 245, 249);
        doc.roundedRect(imgSlotX, imgSlotY, imgSlotW, imgSlotH, 1.5, 1.5, 'F');

        try {
          const props = doc.getImageProperties(photo.dataUrl);
          const scale = Math.min(imgSlotW / props.width, imgSlotH / props.height);
          const drawW = props.width * scale;
          const drawH = props.height * scale;
          const drawX = imgSlotX + (imgSlotW - drawW) / 2;
          const drawY = imgSlotY + (imgSlotH - drawH) / 2;
          const imgType = /png/i.test(photo.dataUrl) ? 'PNG' : 'JPEG';
          doc.addImage(photo.dataUrl, imgType, drawX, drawY, drawW, drawH);
        } catch {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text('Photo preview unavailable', cx + cardW / 2, imgSlotY + 22, { align: 'center' });
        }

        // Tag pill + timestamp
        const badge = getPhotoBadgeStyle(photo.tag);
        const metaY = y + 48.5;
        doc.setFillColor(...badge.bg);
        doc.roundedRect(cx + 3, metaY, 24, 5, 2, 2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(...badge.fg);
        doc.text(badge.label, cx + 15, metaY + 3.5, { align: 'center' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(100, 116, 139);
        doc.text(formatPdfDateTime(photo.timestamp), cx + cardW - 3, metaY + 3.5, {
          align: 'right',
        });

        // Caption (up to 2 crisp lines)
        const safeCap = toPdfSafeText(photo.caption || 'Work stage verified');
        const capLines = doc.splitTextToSize(safeCap, cardW - 6).slice(0, 2) as string[];
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        doc.text(capLines, cx + 3, y + 57.5);
      });

      y += cardH + 5;
    }
  }

  // Chronological Audit Trail Section
  const auditEvents: TableRowInput[] = [
    {
      description: `Agreement Locked for ${job.job_type}`,
      subLabel: formatPdfDateTime(job.created_at),
      amountText: formatInrPlain(getBaseTotalInr(job)),
    },
    ...(job.addendums ?? []).map((add, idx) => ({
      description: `Extra Work #${idx + 1}: ${add.description}`,
      subLabel: formatPdfDateTime(add.timestamp),
      amountText: `+ ${formatInrPlain(add.amount_inr)}`,
      amountTone: 'amber' as const,
    })),
    ...(job.advances_log ?? []).map((adv) => ({
      description: `${adv.note} Received`,
      subLabel: formatPdfDateTime(adv.timestamp),
      amountText: `- ${formatInrPlain(adv.amount_inr)}`,
      amountTone: 'emerald' as const,
    })),
  ];

  if (job.status === 'client_confirmed' || job.status === 'settled') {
    auditEvents.push({
      description:
        job.status === 'settled'
          ? 'Client Confirmed & Account Settled in Full'
          : 'Client Confirmed Terms & Bill via WhatsApp',
      subLabel: formatPdfDateTime(job.updated_at),
      amountText: job.status === 'settled' ? 'SETTLED' : 'CONFIRMED',
      amountTone: 'emerald',
      highlight: true,
    });
  }

  y = drawItemizedTable(
    doc,
    y,
    'Chronological Audit Timeline',
    auditEvents,
    'PROOF OF WORK REPORT',
    docId
  );

  // Customer Sign-Off Box
  if (y + 20 > SAFE_BOTTOM_Y) {
    doc.addPage();
    y = drawContinuationHeader(doc, 'PROOF OF WORK REPORT', docId);
  }

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(PAGE_MARGIN, y, contentWidth, 18, 2.2, 2.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('CUSTOMER COMPLETION ACKNOWLEDGEMENT', PAGE_MARGIN + 4.5, y + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    toPdfSafeText(
      `Client (${job.customer_name || 'Customer'}) inspects attached site photos above and replies OK / YES on WhatsApp to close.`
    ),
    PAGE_MARGIN + 4.5,
    y + 12.5
  );

  applyExecutiveFooters(
    doc,
    job.sha256_hash,
    'Visual Proof of Work & Cryptographic Audit Trail'
  );

  const fileName = `BoliPatti_ProofOfWork_${buildSafeFileSlug(job.job_type)}_${shortHash}.pdf`;
  const blob = doc.output('blob');
  if (options.saveToDisk !== false) {
    doc.save(fileName);
  }
  return { fileName, blob };
}
