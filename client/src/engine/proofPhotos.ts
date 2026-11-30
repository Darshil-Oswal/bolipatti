function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode image file'));
    };
    img.src = objectUrl;
  });
}

/**
 * Compresses any uploaded or camera-captured image on an offscreen HTML5 <canvas>
 * to at most `maxWidth` pixels wide (JPEG 0.72) so IndexedDB storage stays fast and offline-safe.
 */
export async function compressPhotoToDataUrl(
  file: File,
  maxWidth = 800,
  quality = 0.72
): Promise<string> {
  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width || maxWidth;
  const srcH = img.naturalHeight || img.height || Math.round(maxWidth * 0.75);

  const scale = srcW > maxWidth ? maxWidth / srcW : 1;
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Generates a lightweight 800x520 JPEG canvas completion snapshot for demo/testing
 * when evaluating Proof-of-Work PDFs from desktop without uploading a phone photo.
 */
export function generateSampleWorkPhotoDataUrl(
  jobType: string,
  stage: 'before' | 'during' | 'completed' = 'completed'
): string {
  const width = 800;
  const height = 520;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Clean architectural room wall/floor scene background
  const wallGrad = ctx.createLinearGradient(0, 0, 0, 390);
  if (stage === 'before') {
    wallGrad.addColorStop(0, '#E2E8F0');
    wallGrad.addColorStop(1, '#CBD5E1');
  } else if (stage === 'during') {
    wallGrad.addColorStop(0, '#FEF3C7');
    wallGrad.addColorStop(1, '#FDE68A');
  } else {
    wallGrad.addColorStop(0, '#ECFDF5');
    wallGrad.addColorStop(1, '#D1FAE5');
  }
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, width, 390);

  // Subtle wall finish / framing visual
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 390, width, 130);

  // Framed architectural wall panel
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(68, 56, 664, 290);
  ctx.strokeStyle = stage === 'completed' ? '#10B981' : '#94A3B8';
  ctx.lineWidth = 6;
  ctx.strokeRect(68, 56, 664, 290);

  // Accent texture bars inside frame (representing finished paint/wiring/tile panels)
  ctx.fillStyle = stage === 'completed' ? '#A7F3D0' : '#E2E8F0';
  ctx.fillRect(96, 86, 280, 230);
  ctx.fillStyle = stage === 'completed' ? '#10B981' : '#64748B';
  ctx.fillRect(402, 86, 302, 108);
  ctx.fillStyle = stage === 'completed' ? '#047857' : '#475569';
  ctx.fillRect(402, 208, 302, 108);

  // Clean crisp trade finish badge inside artwork
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fillRect(114, 152, 244, 96);
  ctx.fillStyle = '#10B981';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('BOLIPATTI SITE SNAPSHOT', 132, 186);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(jobType.slice(0, 24), 132, 222);

  // Bottom dark caption strip
  ctx.fillStyle = '#10B981';
  ctx.fillRect(44, 418, 12, 68);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 26px sans-serif';
  const stageText =
    stage === 'before'
      ? 'BEFORE WORK STARTED'
      : stage === 'during'
        ? 'WORK IN PROGRESS CHECKPOINT'
        : 'WORK COMPLETED & INSPECTED';
  ctx.fillText(stageText, 72, 448);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '18px monospace';
  const stamp = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  ctx.fillText(`Verified Client Site Proof  •  ${stamp}`, 72, 480);

  return canvas.toDataURL('image/jpeg', 0.72);
}
