import { ImageInput } from "@/components/image-input";
import { Button, Card, Field, GhostButton, inputClass, Notice, PageHeader } from "@/components/ui";
import { formatDuration, formatPrice } from "@/lib/format";
import { centsToInput } from "@/lib/parse";
import { requirePermission } from "@/lib/session";
import type { Service } from "@/lib/types";
import { deleteService, moveCategory, moveService, saveService, toggleService } from "./actions";

export const metadata = { title: "Serviços | Agenda Inteligente" };

function ServiceForm({ service }: { service?: Service }) {
  return (
    <form action={saveService} className="grid grid-cols-1 gap-4 sm:grid-cols-[220px_minmax(0,1fr)]">
      {service && <input type="hidden" name="id" value={service.id} />}
      <div className="mx-auto w-full max-w-[220px]">
        <ImageInput
          name="image"
          label="Foto"
          current={service?.image_url}
          aspect="aspect-square"
          crop={1}
          removeName={service ? "remove_image" : undefined}
        />
      </div>
      <div className="grid content-start gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Nome" name="name" defaultValue={service?.name} placeholder="Escova + hidratação" required />
        </div>
        <Field
          label="Preço (R$)"
          name="price"
          inputMode="decimal"
          defaultValue={service ? centsToInput(service.price_cents) : ""}
          placeholder="45,00"
          required
        />
        <Field label="Duração (min)" name="duration" type="number" min={5} max={600} step={5} defaultValue={service?.duration_min ?? 30} required />
        <Field
          label="Grupo / categoria"
          name="category"
          defaultValue={service?.category ?? ""}
          placeholder="Cabelo, Unhas, Sobrancelha..."
          list="categorias"
          hint="Serviços do mesmo grupo aparecem juntos para o cliente."
        />
        <Field
          label="Cliente volta a cada (dias)"
          name="return_every_days"
          type="number"
          min={1}
          defaultValue={service?.return_every_days ?? ""}
          placeholder="Ex.: 15"
        />
        <div className="sm:col-span-2">
          <Field label="Descrição (aparece para o cliente)" name="description" defaultValue={service?.description ?? ""} />
        </div>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
            Preparo e cuidados (o cliente vê ao agendar)
          </span>
          <textarea
            name="prep_notes"
            rows={3}
            maxLength={600}
            defaultValue={service?.prep_notes ?? ""}
            placeholder={"Uma orientação por linha. Ex.:\nVenha sem maquiagem nos olhos\nNão lave o cabelo 24h antes\nNecessário teste de mecha antes"}
            className={inputClass}
          />
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="prep_confirm" defaultChecked={!!service?.prep_confirm} className="h-4 w-4 accent-stone-900" />
          O cliente precisa marcar que leu antes de confirmar
        </label>
        <div className="sm:col-span-2">
          <Button className="w-full sm:w-auto">{service ? "Salvar alterações" : "Adicionar serviço"}</Button>
        </div>
      </div>
    </form>
  );
}

function Arrow({
  action,
  field,
  value,
  dir,
  disabled,
  label,
}: {
  action: (f: FormData) => Promise<void>;
  field: string;
  value: string;
  dir: "up" | "down";
  disabled: boolean;
  label: string;
}) {
  return (
    <form action={action}>
      <input type="hidden" name={field} value={value} />
      <input type="hidden" name="dir" value={dir} />
      <button
        disabled={disabled}
        aria-label={label}
        title={label}
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 text-xs text-stone-500 hover:border-stone-400 disabled:opacity-30 dark:border-stone-700"
      >
        {dir === "up" ? "▲" : "▼"}
      </button>
    </form>
  );
}

export default async function ServicosPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; ok?: string }>;
}) {
  const { erro, ok } = await searchParams;
  const { supabase, membership } = await requirePermission("precos");
  const { data: services } = await supabase
    .from("services")
    .select("*")
    .eq("salon_id", membership.salon.id)
    .is("archived_at", null)
    .order("sort_order")
    .order("name")
    .returns<Service[]>();
  const list = services ?? [];
  // grupos na ordem em que o cliente vê (ordem do primeiro serviço de cada grupo)
  const groupMap = new Map<string, Service[]>();
  for (const sv of list) {
    const k = sv.category?.trim() || "";
    groupMap.set(k, [...(groupMap.get(k) ?? []), sv]);
  }
  const groups = [...groupMap.entries()];

  return (
    <main className="flex min-w-0 flex-col gap-5 overflow-x-hidden">
      <PageHeader title="Serviços" subtitle="O que aparece para o cliente escolher no link do salão." />
      {erro && <Notice kind="error">{erro}</Notice>}
      {ok && <Notice kind="success">{ok === "excluido" ? "Serviço excluído." : "Serviço salvo."}</Notice>}

      <details open={list.length === 0} className="group rounded-2xl border border-stone-200/80 bg-white dark:border-stone-800 dark:bg-stone-900">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-medium sm:px-5">
          + Novo serviço
          <span className="text-stone-400 transition group-open:rotate-45">+</span>
        </summary>
        <div className="border-t border-stone-100 p-4 sm:p-5 dark:border-stone-800">
          <ServiceForm />
        </div>
      </details>

      <datalist id="categorias">
        {groups.map(([k]) => k && <option key={k} value={k} />)}
      </datalist>

      {groups.length > 0 && (
        <p className="-mb-2 text-xs text-stone-500">
          Use as setas para escolher a ordem dos grupos e dos serviços: é assim que o cliente vê no link do salão.
        </p>
      )}

      {groups.map(([cat, items], gi) => (
        <section key={cat || "_"} className="flex min-w-0 flex-col gap-3">
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-[0.2em] text-brand-700 dark:text-brand-300">
              {cat || "Sem grupo"} <span className="text-stone-400">· {items.length}</span>
            </h2>
            {groups.length > 1 && (
              <span className="flex shrink-0 gap-1">
                <Arrow action={moveCategory} field="category" value={cat} dir="up" disabled={gi === 0} label="Subir grupo" />
                <Arrow
                  action={moveCategory}
                  field="category"
                  value={cat}
                  dir="down"
                  disabled={gi === groups.length - 1}
                  label="Descer grupo"
                />
              </span>
            )}
          </div>
          <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
            {items.map((s, si) => (
              <li key={s.id} className="flex min-w-0 items-start gap-1.5">
                {items.length > 1 && (
                  <span className="flex shrink-0 flex-col gap-1 pt-3">
                    <Arrow action={moveService} field="id" value={s.id} dir="up" disabled={si === 0} label="Subir serviço" />
                    <Arrow
                      action={moveService}
                      field="id"
                      value={s.id}
                      dir="down"
                      disabled={si === items.length - 1}
                      label="Descer serviço"
                    />
                  </span>
                )}
                <div className="min-w-0 flex-1">
            <Card className={`overflow-hidden p-0 ${s.active ? "" : "opacity-60"}`}>
                  <details className="group">
                    <summary className="flex cursor-pointer list-none gap-3 p-3">
                      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-stone-100 dark:bg-stone-800">
                        {s.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={s.image_url} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center font-display text-2xl text-stone-300">
                            {s.name[0]}
                          </span>
                        )}
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col justify-center">
                        <p className="truncate font-semibold">
                          {s.name} {!s.active && <span className="text-xs font-normal text-stone-500">(pausado)</span>}
                        </p>
                        <p className="text-sm text-stone-500">
                          {formatDuration(s.duration_min)}
                          {s.category ? ` · ${s.category}` : ""}
                        </p>
                        {s.return_every_days && <p className="text-xs text-stone-400">volta a cada {s.return_every_days} dias</p>}
                        {s.prep_notes && <p className="text-xs text-amber-700 dark:text-amber-400">⚠️ com orientações de preparo</p>}
                      </div>
                      <div className="flex shrink-0 flex-col items-end justify-between">
                        <span className="whitespace-nowrap font-display text-lg font-semibold">{formatPrice(s.price_cents)}</span>
                        <span className="text-xs text-brand-700 group-open:hidden dark:text-brand-300">Editar</span>
                      </div>
                    </summary>
                    <div className="flex flex-col gap-4 border-t border-stone-100 p-4 dark:border-stone-800">
                      <ServiceForm service={s} />
                      <div className="flex flex-wrap gap-2 border-t border-stone-100 pt-4 dark:border-stone-800">
                        <form action={toggleService}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="active" value={String(s.active)} />
                          <GhostButton>{s.active ? "Pausar (some do link)" : "Reativar"}</GhostButton>
                        </form>
                        <form action={deleteService}>
                          <input type="hidden" name="id" value={s.id} />
                          <GhostButton className="border-red-200 text-red-600 dark:border-red-900">Excluir</GhostButton>
                        </form>
                      </div>
                    </div>
                  </details>
                </Card>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
