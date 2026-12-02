import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";

import { avatarSize, clampAvatarFraming, drawAvatar } from "@/lib/avatars";
import { zoomRange, type Framing } from "@/lib/thumbnails";

// Frames a picked picture in the square profile pictures are saved in: drag to
// move it, zoom with the slider. Like the thumbnail cropper, the preview and the
// saved file are drawn by the same code, so what you see is what you get.
const nudge = 0.02;

export function AvatarCropper({ bitmap, framing, onChange }: { bitmap: ImageBitmap; framing: Framing; onChange: (framing: Framing) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    if (canvas.current) drawAvatar(canvas.current, bitmap, framing);
  }, [bitmap, framing]);

  const move = (ox: number, oy: number) => onChange(clampAvatarFraming(bitmap, { ...framing, ox, oy }));

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, ox: framing.ox, oy: framing.oy };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    move(drag.current.ox + (event.clientX - drag.current.x) / rect.width, drag.current.oy + (event.clientY - drag.current.y) / rect.height);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, [number, number]> = { ArrowLeft: [-nudge, 0], ArrowRight: [nudge, 0], ArrowUp: [0, -nudge], ArrowDown: [0, nudge] };
    const step = steps[event.key];
    if (step) { event.preventDefault(); move(framing.ox + step[0], framing.oy + step[1]); }
    else if (event.key === "+" || event.key === "=") { event.preventDefault(); onChange(clampAvatarFraming(bitmap, { ...framing, zoom: framing.zoom + 0.1 })); }
    else if (event.key === "-") { event.preventDefault(); onChange(clampAvatarFraming(bitmap, { ...framing, zoom: framing.zoom - 0.1 })); }
  }

  return (
    <div className="space-y-3">
      <div
        role="application"
        tabIndex={0}
        aria-label="Profile picture framing. Drag, or use the arrow keys to move the picture, and plus and minus to zoom."
        className="relative mx-auto aspect-square w-48 touch-none cursor-grab overflow-hidden rounded border-2 border-carbon-3 bg-carbon-1 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-marine-2 active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={onKeyDown}
      >
        <canvas ref={canvas} width={avatarSize} height={avatarSize} className="block h-full w-full" />
      </div>
      <label className="flex items-center gap-2 text-xs text-abyss-5">
        Zoom
        <input type="range" min={zoomRange.min} max={zoomRange.max} step={0.01} value={framing.zoom} onChange={(event) => onChange(clampAvatarFraming(bitmap, { ...framing, zoom: Number(event.target.value) }))} className="h-1 flex-1 accent-abyss-7" aria-label="Zoom" />
      </label>
      <p className="text-center text-xs text-abyss-5">Drag to reposition.</p>
    </div>
  );
}
