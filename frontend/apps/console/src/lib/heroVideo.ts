/** Browser-side checks and frame grab for the hero video (DOM only; used by the hero editor, not unit-tested). */

export interface VideoInfo { width: number; height: number; duration: number }

const TIMEOUT_MS = 10_000;

function loadVideo(file: File): Promise<{ video: HTMLVideoElement; url: string; info: VideoInfo }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const timer = window.setTimeout(() => { URL.revokeObjectURL(url); reject(new Error('timeout')); }, TIMEOUT_MS);
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      if (!video.videoWidth || !video.videoHeight) { URL.revokeObjectURL(url); reject(new Error('no picture')); return; }
      resolve({ video, url, info: { width: video.videoWidth, height: video.videoHeight, duration: video.duration } });
    };
    video.onerror = () => { window.clearTimeout(timer); URL.revokeObjectURL(url); reject(new Error('cannot decode')); };
    // Only ever a local blob: URL of the file the admin picked; anything else is refused rather than loaded.
    if (!url.startsWith('blob:')) { window.clearTimeout(timer); reject(new Error('not a local file')); return; }
    video.src = url;
  });
}

/** Resolves with the size and length when this browser can decode the file, rejects when it cannot (or after 10 s). */
export async function probeVideo(file: File): Promise<VideoInfo> {
  const { url, info } = await loadVideo(file);
  URL.revokeObjectURL(url);
  return info;
}

/** A JPEG of the video at about 1 s (or the middle of a shorter clip), at most 1920 px wide. */
export async function grabVideoFrame(file: File): Promise<File> {
  const { video, url, info } = await loadVideo(file);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
      video.onseeked = () => { window.clearTimeout(timer); resolve(); };
      video.onerror = () => { window.clearTimeout(timer); reject(new Error('seek failed')); };
      video.currentTime = Math.min(1, Math.max(0, info.duration / 2));
    });
    const scale = Math.min(1, 1920 / info.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(info.width * scale);
    canvas.height = Math.round(info.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('no picture');
    return new File([blob], 'hero-frame.jpg', { type: 'image/jpeg' });
  } finally { URL.revokeObjectURL(url); }
}

export const formatDuration = (seconds: number) => {
  if (!Number.isFinite(seconds)) return 'unknown length';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
