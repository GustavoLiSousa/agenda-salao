"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ART_COLORS, ART_MODELS } from "@/lib/art-options";
import { deleteArtBackground, uploadArtBackground } from "./actions";

type Choice = { modelo: string; cor: string; fundo: string; formato: "feed" | "story" };
const STORE = "agenda-salao:arte-livres";

/** Reduz a foto no próprio celular (máx. 1920px, JPEG) antes de enviar. */
async function shrink(file: File, max = 1920): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  if (!blob) throw new Error("Não foi possível ler a foto.");
  return new File([blob], "fundo.jpg", { type: "image/jpeg" });
}

/** Escolha do modelo, cores e foto de fundo da arte, com prévia e botões de baixar/compartilhar. */
export function ArtStudio({
  query,
  fileName,
  caption,
  backgrounds,
  coverUrl,
  canUpload,
  brandColors,
  multiDay = false,
}: {
  query: Record<string, string>;
  /** arte com vários dias: o desenho é um bloco por dia, então o "Modelo" não aparece */
  multiDay?: boolean;
  fileName: string;
  caption: string;
  backgrounds: { name: string; url: string }[];
  coverUrl: string | null;
  canUpload: boolean;
  /** cores da marca própria do salão (vira a opção "Cores do salão") */
  brandColors: [string, string] | null;
}) {
  const router = useRouter();
  const [choice, setChoice] = useState<Choice>({
    modelo: "etiquetas",
    cor: "rosa",
    fundo: coverUrl ? "capa" : "nenhum",
    formato: "feed",
  });
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, startUpload] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  // Lembra a última escolha neste aparelho
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null");
      if (saved) setChoice((c) => ({ ...c, ...saved }));
    } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) localStorage.setItem(STORE, JSON.stringify(choice));
  }, [choice, ready]);

  // Se a foto escolhida foi apagada, volta para a capa / sem foto
  const fundo =
    choice.fundo === "nenhum" ||
    (choice.fundo === "capa" && coverUrl) ||
    backgrounds.some((b) => b.name === choice.fundo)
      ? choice.fundo
      : coverUrl
        ? "capa"
        : "nenhum";
  const cor = choice.cor === "salao" && !brandColors ? "rosa" : choice.cor;

  const src = useMemo(
    () =>
      `/painel/agenda/livres/arte?${new URLSearchParams({ ...query, modelo: choice.modelo, cor, fundo, formato: choice.formato })}`,
    [query, choice.modelo, cor, fundo, choice.formato],
  );
  useEffect(() => setLoaded(false), [src]);

  const pick = (p: Partial<Choice>) => setChoice((c) => ({ ...c, ...p }));
  const name = choice.formato === "story" ? fileName.replace(/\.png$/, "-story.png") : fileName;

  async function share() {
    setBusy(true);
    try {
      const blob = await (await fetch(src)).blob();
      const file = new File([blob], name, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: caption });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
      }
    } catch {
      // compartilhamento cancelado
    } finally {
      setBusy(false);
    }
  }

  function onFile(f: File | undefined) {
    if (!f) return;
    setError(null);
    startUpload(async () => {
      try {
        const fd = new FormData();
        fd.set("foto", await shrink(f));
        const r = await uploadArtBackground(fd);
        if (!r.ok) return setError(r.error);
        pick({ fundo: r.name });
        router.refresh();
      } catch (e) {
        setError((e as Error).message || "Não foi possível enviar a foto.");
      }
    });
  }

  function remove(n: string) {
    if (!confirm("Apagar esta foto de fundo?")) return;
    startUpload(async () => {
      const r = await deleteArtBackground(n);
      if (!r.ok) return setError(r.error);
      if (choice.fundo === n) pick({ fundo: coverUrl ? "capa" : "nenhum" });
      router.refresh();
    });
  }

  const chip = (active: boolean) =>
    `rounded-xl border px-3 py-2 text-left text-sm transition ${
      active
        ? "border-fuchsia-500 bg-white ring-2 ring-fuchsia-400 dark:bg-stone-900"
        : "border-stone-300 bg-white/70 dark:border-stone-700 dark:bg-stone-900/60"
    }`;
  const thumb = (active: boolean) =>
    `relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border text-[11px] font-medium ${
      active ? "border-fuchsia-500 ring-2 ring-fuchsia-400" : "border-stone-300 dark:border-stone-700"
    }`;

  const colors = [
    ...(brandColors
      ? [{ id: "salao", label: "Cores do salão", stops: [brandColors[0], brandColors[0], brandColors[1], brandColors[1]] }]
      : []),
    ...ART_COLORS,
  ];

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-fuchsia-200 bg-gradient-to-br from-fuchsia-50 to-orange-50 p-4 dark:border-fuchsia-900/60 dark:from-fuchsia-950/30 dark:to-orange-950/20">
      <div>
        <p className="font-semibold">Arte para as redes</p>
        <p className="text-xs text-stone-500">
          Escolha o modelo, as cores e a foto de fundo. Depois poste no status ou no Instagram.
        </p>
      </div>

      <div
        className={`relative mx-auto w-full overflow-hidden rounded-xl bg-stone-200 shadow-lg dark:bg-stone-800 ${
          choice.formato === "story" ? "aspect-[9/16] max-w-[15rem]" : "aspect-[4/5] max-w-xs"
        }`}
      >
        {!loaded && (
          <span className="absolute inset-0 flex items-center justify-center text-sm text-stone-500">Gerando arte...</span>
        )}
        {ready && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={src}
            src={src}
            alt="Arte com os horários livres"
            className="relative h-full w-full"
            onLoad={() => setLoaded(true)}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <a
          href={src}
          download={name}
          className="rounded-xl border border-stone-300 bg-white py-2.5 text-center text-sm font-semibold dark:border-stone-700 dark:bg-stone-900"
        >
          Baixar arte
        </a>
        <button
          type="button"
          onClick={share}
          disabled={busy}
          className="rounded-xl bg-[linear-gradient(110deg,#c026d3,#f43f5e_60%,#fb923c)] py-2.5 text-sm font-semibold text-white disabled:opacity-60"
        >
          {busy ? "Abrindo..." : "Compartilhar"}
        </button>
      </div>

      {!multiDay && (
      <section className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Modelo</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {ART_MODELS.map((m) => (
            <button key={m.id} type="button" onClick={() => pick({ modelo: m.id })} className={chip(choice.modelo === m.id)}>
              <span className="block font-semibold">{m.label}</span>
              <span className="block text-xs text-stone-500">{m.hint}</span>
            </button>
          ))}
        </div>
      </section>
      )}

      <section className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Tamanho</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => pick({ formato: "feed" })} className={chip(choice.formato === "feed")}>
            <span className="block font-semibold">Feed</span>
            <span className="block text-xs text-stone-500">Post do Instagram (4:5)</span>
          </button>
          <button type="button" onClick={() => pick({ formato: "story" })} className={chip(choice.formato === "story")}>
            <span className="block font-semibold">Story / Status</span>
            <span className="block text-xs text-stone-500">Tela cheia (9:16)</span>
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Cores do degradê</p>
        <div className="flex flex-wrap gap-2">
          {colors.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.label}
              aria-label={c.label}
              onClick={() => pick({ cor: c.id })}
              className={`h-10 w-10 rounded-full border-2 ${
                cor === c.id ? "border-fuchsia-500 ring-2 ring-fuchsia-400" : "border-white dark:border-stone-700"
              }`}
              style={{ background: `linear-gradient(160deg, ${c.stops.join(", ")})` }}
            />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Foto de fundo</p>
        <p className="-mt-1 text-xs text-stone-500">A foto fica por baixo do degradê. Fotos do salão, de cortes ou unhas ficam ótimas.</p>
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" onClick={() => pick({ fundo: "nenhum" })} className={thumb(fundo === "nenhum")}>
            <span className="flex h-full w-full items-center justify-center bg-stone-100 text-stone-500 dark:bg-stone-800">
              Sem foto
            </span>
          </button>
          {coverUrl && (
            <button type="button" onClick={() => pick({ fundo: "capa" })} className={thumb(fundo === "capa")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={coverUrl} alt="" className="h-full w-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 bg-black/50 text-center text-white">Capa</span>
            </button>
          )}
          {backgrounds.map((b) => (
            <div key={b.name} className="relative shrink-0">
              <button type="button" onClick={() => pick({ fundo: b.name })} className={thumb(fundo === b.name)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={b.url} alt="" className="h-full w-full object-cover" />
              </button>
              {canUpload && (
                <button
                  type="button"
                  onClick={() => remove(b.name)}
                  aria-label="Apagar foto"
                  className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-stone-900 text-xs text-white"
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {canUpload && (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              className={`${thumb(false)} border-dashed bg-white/70 text-stone-600 dark:bg-stone-900/60 dark:text-stone-300`}
            >
              <span className="flex h-full w-full flex-col items-center justify-center">
                {uploading ? "Enviando..." : <><span className="text-xl leading-none">+</span>Enviar foto</>}
              </span>
            </button>
          )}
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {!canUpload && <p className="text-xs text-stone-500">Só o dono do salão pode enviar novas fotos de fundo.</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </section>
    </div>
  );
}
