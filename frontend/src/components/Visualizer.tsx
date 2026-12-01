import { useEffect, useRef, useState } from 'react';

type Props = {
  getAnalyser: () => AnalyserNode | null;
  playing: boolean;
  reducedMotion: boolean;
};

const BARS = 48;

/**
 * Frequency bars plus a waveform line, tinted with the live mood accent. The
 * draw loop runs only while audio plays, the tab is visible and reduced motion
 * is off; buffers are allocated once per analyser, never per frame.
 */
export default function Visualizer({ getAnalyser, playing, reducedMotion }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(() => typeof document === 'undefined' || document.visibilityState !== 'hidden');

  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Keep the backing store matched to the element size and DPR.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(entry.contentRect.width * dpr));
      canvas.height = Math.max(1, Math.round(entry.contentRect.height * dpr));
      drawIdle(canvas);
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  const animate = playing && visible && !reducedMotion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!animate) {
      drawIdle(canvas);
      return;
    }
    const analyser = getAnalyser();
    const ctx = canvas.getContext('2d');
    if (!analyser || !ctx) return;

    const freq = new Uint8Array(analyser.frequencyBinCount);
    const wave = new Uint8Array(analyser.fftSize);
    // Log-spaced bin edges for the bars (computed once).
    const edges = new Uint16Array(BARS + 1);
    const maxBin = Math.floor(analyser.frequencyBinCount * 0.7);
    for (let i = 0; i <= BARS; i++) edges[i] = Math.max(1, Math.round(maxBin ** (i / BARS)));
    let accent = readAccent();
    let frame = 0;
    let raf = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (++frame % 20 === 0) accent = readAccent(); // follows the 700 ms mood cross-fade
      analyser.getByteFrequencyData(freq);
      analyser.getByteTimeDomainData(wave);
      const { width: w, height: h } = canvas;
      ctx.clearRect(0, 0, w, h);

      const gap = Math.max(1, Math.round(w / BARS / 5));
      const bw = w / BARS - gap;
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.85;
      for (let i = 0; i < BARS; i++) {
        let peak = 0;
        for (let b = edges[i]; b < Math.max(edges[i] + 1, edges[i + 1]); b++) if (freq[b] > peak) peak = freq[b];
        const bh = Math.max(2, (peak / 255) ** 1.4 * h * 0.92);
        ctx.fillRect(i * (bw + gap) + gap / 2, h - bh, bw, bh);
      }

      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#F3F4F6';
      ctx.lineWidth = Math.max(1, w / 600);
      ctx.beginPath();
      const step = Math.max(1, Math.floor(wave.length / w));
      for (let x = 0, i = 0; i < wave.length; i += step, x += (w * step) / wave.length) {
        const y = (wave[i] / 255) * h * 0.6 + h * 0.2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [animate, getAnalyser]);

  let caption = '';
  if (!playing) caption = 'Press Play to hear the mix';
  else if (reducedMotion) caption = 'Visualizer paused (reduced motion)';

  return (
    <div className="viz relative">
      <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />
      {caption && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-3 text-center text-sm text-muted" aria-hidden="true">
          {caption}
        </p>
      )}
    </div>
  );
}

function readAccent(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  return v || '#E879F9';
}

/** Static flat line in the border colour (idle / paused). */
function drawIdle(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#2C3240';
  ctx.lineWidth = Math.max(1, w / 600);
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();
}
