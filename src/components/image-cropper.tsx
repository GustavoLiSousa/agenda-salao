"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Tela cheia para enquadrar uma foto: arrastar para mover, pinça / barra para
 * zoom. Devolve um JPEG já recortado no formato pedido (aspect = largura/altura).
 * Diminuindo o zoom a foto pode caber inteira; as sobras ganham a cor da foto.
 */
export function ImageCropper({
  src,
  aspect,
  outWidth = 1200,
  onCancel,
  onDone,
}: {
  src: string;
  aspect: number;
  outWidth?: number;
  onCancel: () => void;
  onDone: (file: File, previewUrl: string) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [fill, setFill] = useState("#e7e5e4");
  const [W, setW] = useState(0);
  // zoom: 1 = foto cobre todo o quadro. pos: centro da foto, em frações do quadro (0.5 = meio).
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0.5, y: 0.5 });
  const [saving, setSaving] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  const H = W / aspect;

  useEffect(() => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => {
      setImg(el);
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 1;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(el, 0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        setFill(`rgb(${r},${g},${b})`);
      } catch {}
    };
    el.onerror = () => setFailed(true);
    el.src = src;
  }, [src]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Trava a rolagem da página enquanto a tela está aberta.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const iw = img?.naturalWidth ?? 1;
  const ih = img?.naturalHeight ?? 1;
  const cover = W ? Math.max(W / iw, H / ih) : 1;
  const contain = W ? Math.min(W / iw, H / ih) : 1;
  const minZoom = Math.min(1, contain / cover);
  const maxZoom = 5;

  /** Mantém a foto dentro do quadro (sem buracos quando ela é maior que o quadro). */
  const clamp = useCallback(
    (p: { x: number; y: number }, z: number) => {
      if (!W) return p;
      const s = cover * z;
      const dw = (iw * s) / W; // largura da foto em frações do quadro
      const dh = (ih * s) / H;
      const lim = (v: number, d: number) => {
        const half = d / 2;
        const lo = d >= 1 ? 1 - half : half;
        const hi = d >= 1 ? half : 1 - half;
        return Math.min(Math.max(v, lo), hi);
      };
      return { x: lim(p.x, dw), y: lim(p.y, dh) };
    },
    [W, H, cover, iw, ih],
  );

  const setZoomKeep = (z: number) => {
    const nz = Math.min(Math.max(z, minZoom), maxZoom);
    setZoom(nz);
    setPos((p) => clamp(p, nz));
  };

  // Ao carregar (ou mudar o tamanho do quadro) recentra respeitando os limites.
  useEffect(() => {
    setPos((p) => clamp(p, zoom));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, img]);

  const s = cover * zoom;
  const dw = iw * s;
  const dh = ih * s;
  const left = pos.x * W - dw / 2;
  const top = pos.y * H - dh / 2;

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev || !W) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current.dist > 0) setZoomKeep((pinch.current.zoom * d) / pinch.current.dist);
      return;
    }
    const dx = (e.clientX - prev.x) / W;
    const dy = (e.clientY - prev.y) / H;
    setPos((p) => clamp({ x: p.x + dx, y: p.y + dy }, zoom));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const save = async () => {
    if (!img || !W) return;
    setSaving(true);
    try {
      const outW = outWidth;
      const outH = Math.round(outW / aspect);
      const k = outW / W;
      const c = document.createElement("canvas");
      c.width = outW;
      c.height = outH;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, outW, outH);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, left * k, top * k, dw * k, dh * k);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.88));
      if (!blob) throw new Error();
      const file = new File([blob], `foto-${Date.now()}.jpg`, { type: "image/jpeg" });
      onDone(file, URL.createObjectURL(blob));
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  const pct = maxZoom > minZoom ? (zoom - minZoom) / (maxZoom - minZoom) : 0;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-black/90 p-4 text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Enquadrar foto"
    >
      <div className="w-full max-w-sm text-center">
        <p className="font-semibold">Enquadrar a foto</p>
        <p className="text-sm text-white/70">Arraste para mover. Use a barra ou dois dedos para o zoom.</p>
      </div>

      <div
        ref={frame}
        className="relative w-full max-w-sm touch-none select-none overflow-hidden rounded-2xl ring-2 ring-white/80"
        style={{ aspectRatio: String(aspect), background: fill, cursor: "grab" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(e) => setZoomKeep(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
      >
        {img && W > 0 && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt=""
            draggable={false}
            className="pointer-events-none absolute max-w-none"
            style={{ left, top, width: dw, height: dh }}
          />
        )}
        {/* linhas de apoio (regra dos terços) */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
          {Array.from({ length: 9 }).map((_, i) => (
            <span key={i} className="border border-white/20" />
          ))}
        </div>
        {!img && !failed && (
          <span className="absolute inset-0 flex items-center justify-center text-sm text-stone-600">Carregando...</span>
        )}
        {failed && (
          <span className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-stone-700">
            Não foi possível abrir esta foto para ajustar. Escolha a foto de novo.
          </span>
        )}
      </div>

      <div className="flex w-full max-w-sm items-center gap-3">
        <button
          type="button"
          aria-label="Diminuir zoom"
          onClick={() => setZoomKeep(zoom / 1.15)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-xl"
        >
          −
        </button>
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(pct * 1000)}
          onChange={(e) => setZoomKeep(minZoom + (Number(e.target.value) / 1000) * (maxZoom - minZoom))}
          aria-label="Zoom"
          className="h-2 flex-1 accent-white"
        />
        <button
          type="button"
          aria-label="Aumentar zoom"
          onClick={() => setZoomKeep(zoom * 1.15)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-xl"
        >
          +
        </button>
      </div>

      <div className="flex w-full max-w-sm flex-wrap justify-center gap-2 text-sm">
        <button type="button" onClick={() => { setZoom(1); setPos(clamp({ x: 0.5, y: 0.5 }, 1)); }} className="rounded-full bg-white/15 px-3 py-1.5">
          Preencher
        </button>
        {minZoom < 1 && (
          <button type="button" onClick={() => { setZoom(minZoom); setPos({ x: 0.5, y: 0.5 }); }} className="rounded-full bg-white/15 px-3 py-1.5">
            Foto inteira
          </button>
        )}
      </div>

      <div className="flex w-full max-w-sm gap-3">
        <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-white/40 py-3 font-medium">
          Cancelar
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!img || saving || failed}
          className="flex-1 rounded-xl bg-white py-3 font-semibold text-stone-900 disabled:opacity-50"
        >
          {saving ? "Preparando..." : "Usar foto"}
        </button>
      </div>
    </div>
  );
}
