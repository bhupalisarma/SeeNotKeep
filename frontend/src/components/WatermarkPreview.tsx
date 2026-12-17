import { useEffect, useRef, useState } from 'react';
import { renderWatermarked } from '../lib/image';
import type { LoadedImage } from '../lib/image';

const REFLOW_DEBOUNCE_MS = 120;

/**
 * Live Watermark Reflow. Two stacked canvases share one grid cell (no layout shift). A text
 * change is drawn, debounced, into the hidden canvas, which then becomes the front one and fades
 * in over the old frame. Drawing uses the same renderWatermarked() as the export, so the preview
 * is exactly what the recipient will see.
 */
export function WatermarkPreview({ image, text }: { image: LoadedImage; text: string }) {
  const a = useRef<HTMLCanvasElement>(null);
  const b = useRef<HTMLCanvasElement>(null);
  const [front, setFront] = useState(0);
  const frontRef = useRef(0);
  const drawnImage = useRef<LoadedImage | null>(null);

  useEffect(() => {
    const canvases = [a.current!, b.current!];
    if (drawnImage.current !== image) {
      // New image: draw both immediately, no fade.
      drawnImage.current = image;
      canvases.forEach((c) => renderWatermarked(c, image, text));
      return;
    }
    const timer = setTimeout(() => {
      const back = 1 - frontRef.current;
      renderWatermarked(canvases[back], image, text);
      frontRef.current = back;
      setFront(back);
    }, REFLOW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [image, text]);

  return (
    <div className="wm-stack" data-testid="watermark-preview">
      <canvas ref={a} className={front === 0 ? 'is-front' : undefined} aria-hidden="true" />
      <canvas ref={b} className={front === 1 ? 'is-front' : undefined} aria-hidden="true" />
    </div>
  );
}
