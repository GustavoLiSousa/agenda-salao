import { ImageInput } from "@/components/image-input";
import Link from "next/link";
import { Button, Card, Field, GhostButton, inputClass, Notice, PageHeader } from "@/components/ui";
import { formatDuration, formatPrice } from "@/lib/format";
import { centsToInput } from "@/lib/parse";
import { can } from "@/lib/permissions";
import { planDurationChange, type DurationChange } from "@/lib/service-duration";
import { hasFeature } from "@/lib/plans";
import { getSalonPlan, requirePermission } from "@/lib/session";
import { formatDateTime, formatTime } from "@/lib/time";
import type { Service } from "@/lib/types";
import {
  applyDurationToFuture,
  deleteService,
  moveCategory,
  moveService,
  saveService,
  toggleService,
} from "./actions";

export const metadata = { title: "Serviços | Agenda Inteligente" };

function ServiceForm({ service, prep = true, owner = true }: { service?: Service; prep?: boolean; owner?: boolean }) {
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
        {prep ? (
        <>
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
        </>
        ) : (
          <p className="text-xs text-stone-500 sm:col-span-2">
            <input type="hidden" name="prep_notes" value={service?.prep_notes ?? ""} />
            <input type="hidden" name="prep_confirm" value={service?.prep_confirm ? "on" : ""} />
            {owner && "🔒 Avisos de preparo para o cliente não estão no seu plano."}
          </p>
        )}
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

/** Revisão antes de levar o tempo novo do serviço para os horários já marcados. */
function DurationReview({
  service,
  changes,
  timeZone,
  canApply,
}: {
  service: { id: string; name: string; duration_min: number };
  changes: DurationChange[];
  timeZone: string;
  canApply: boolean;
}) {
  const ok = changes.filter((c) => !c.clash);
  const clash = changes.filter((c) => c.clash);
  return (
    <Card className="flex min-w-0 flex-col gap-3 border-brand-300 dark:border-brand-800">
      <div>
        <p className="font-semibold">Ajustar os horários já marcados?</p>
        <p className="text-sm text-stone-600 dark:text-stone-400">
          <b>{service.name}</b> agora leva <b>{formatDuration(service.duration_min)}</b>, mas{" "}
          {changes.length === 1 ? "1 horário marcado daqui para frente ainda está" : `${changes.length} horários marcados daqui para frente ainda estão`}{" "}
          com o tempo antigo. Os atendimentos que já passaram não mudam.
        </p>
      </div>
      <ul className="flex min-w-0 flex-col divide-y divide-stone-100 rounded-xl border border-stone-200 text-sm dark:divide-stone-800 dark:border-stone-800">
        {changes.map((c) => (
          <li key={c.id} className="flex min-w-0 flex-col gap-0.5 px-3 py-2">
            <span className="flex min-w-0 flex-wrap justify-between gap-x-2">
              <span className="font-medium capitalize">{formatDateTime(c.starts_at, timeZone)}</span>
              <span className="whitespace-nowrap text-stone-500">
                termina {formatTime(c.old_ends_at, timeZone)} →{" "}
                <b className={c.clash ? "line-through" : "text-stone-900 dark:text-stone-100"}>{formatTime(c.new_ends_at, timeZone)}</b>
              </span>
            </span>
            <span className="truncate text-stone-500">
              {c.client_name ?? "Cliente"}
              {c.professional_name ? ` · com ${c.professional_name}` : ""}
            </span>
            {c.clash && (
              <span className="text-xs text-red-700 dark:text-red-400">
                Encostaria no horário das {formatTime(c.clash.starts_at, timeZone)}
                {c.clash.client_name ? ` (${c.clash.client_name})` : ""}. Fica como está: mude pela agenda se precisar.
              </span>
            )}
            {!c.clash && c.hitsBlock && (
              <span className="text-xs text-amber-700 dark:text-amber-400">
                Passa a entrar num intervalo/bloqueio do profissional.
              </span>
            )}
          </li>
        ))}
      </ul>
      {clash.length > 0 && (
        <p className="text-xs text-stone-500">
          Nada é mudado de lugar sozinho: {clash.length === 1 ? "o horário em vermelho fica" : `os ${clash.length} horários em vermelho ficam`} com
          o tempo antigo.
        </p>
      )}
      {canApply ? (
        <div className="flex flex-col gap-2 sm:flex-row">
          {ok.length > 0 && (
            <form action={applyDurationToFuture}>
              <input type="hidden" name="id" value={service.id} />
              <Button className="w-full sm:w-auto">
                {ok.length === 1 ? "Ajustar 1 horário" : `Ajustar ${ok.length} horários`}
              </Button>
            </form>
          )}
          <Link
            href="/painel/servicos"
            className="rounded-xl border border-stone-200 px-4 py-2.5 text-center text-sm font-medium text-stone-700 hover:border-stone-400 dark:border-stone-700 dark:text-stone-300"
          >
            {ok.length ? "Agora não" : "Fechar"}
          </Link>
        </div>
      ) : (
        <p className="text-sm text-stone-500">Peça ao dono do salão para ajustar esses horários.</p>
      )}
    </Card>
  );
}

/** Quantos horários futuros de cada serviço ainda estão com um tempo diferente do serviço. */
async function pendingByService(
  supabase: Awaited<ReturnType<typeof requirePermission>>["supabase"],
  salonId: string,
  services: Service[],
) {
  const [{ data: appts }, { data: own }] = await Promise.all([
    supabase
      .from("appointments")
      .select("service_id, professional_id, starts_at, ends_at")
      .eq("salon_id", salonId)
      .eq("status", "confirmed")
      .gt("starts_at", new Date().toISOString())
      .limit(2000)
      .returns<{ service_id: string; professional_id: string; starts_at: string; ends_at: string }[]>(),
    supabase
      .from("professional_services")
      .select("professional_id, service_id")
      .not("duration_min", "is", null)
      .returns<{ professional_id: string; service_id: string }[]>(),
  ]);
  const ownTime = new Set((own ?? []).map((o) => `${o.professional_id}:${o.service_id}`));
  const minutes = new Map(services.map((s) => [s.id, s.duration_min]));
  const count = new Map<string, number>();
  for (const a of appts ?? []) {
    const m = minutes.get(a.service_id);
    if (!m || ownTime.has(`${a.professional_id}:${a.service_id}`)) continue;
    if (Date.parse(a.ends_at) - Date.parse(a.starts_at) === m * 60_000) continue;
    count.set(a.service_id, (count.get(a.service_id) ?? 0) + 1);
  }
  return services.filter((s) => count.has(s.id)).map((s) => ({ service: s, count: count.get(s.id)! }));
}

export default async function ServicosPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string; ok?: string; ajustar?: string; n?: string; ficou?: string }>;
}) {
  const { erro, ok, ajustar, n, ficou } = await searchParams;
  const { supabase, membership } = await requirePermission("precos");
  const prep = hasFeature(await getSalonPlan(membership.salon.id), "preparo_previo");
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

  const tz = membership.salon.timezone;
  const review = ajustar ? await planDurationChange(supabase, membership.salon.id, ajustar).catch(() => null) : null;
  const pending = (await pendingByService(supabase, membership.salon.id, list).catch(() => [])).filter(
    (p) => p.service.id !== review?.service.id,
  );

  return (
    <main className="flex min-w-0 flex-col gap-5 overflow-x-hidden">
      <PageHeader title="Serviços" subtitle="O que aparece para o cliente escolher no link do salão." />
      {erro && <Notice kind="error">{erro}</Notice>}
      {ok && (
        <Notice kind="success">
          {ok === "excluido"
            ? "Serviço excluído."
            : ok === "ajustado"
              ? `Pronto: ${n === "1" ? "1 horário ajustado" : `${n ?? 0} horários ajustados`} para o tempo novo.` +
                (ficou && ficou !== "0" ? ` ${ficou === "1" ? "1 ficou" : `${ficou} ficaram`} como estava${ficou === "1" ? "" : "m"} (veja abaixo).` : "")
              : "Serviço salvo."}
        </Notice>
      )}

      {review && review.changes.length > 0 && (
        <DurationReview
          service={review.service}
          changes={review.changes}
          timeZone={tz}
          canApply={can(membership, "agenda_equipe")}
        />
      )}

      {pending.length > 0 && (
        <Card className="flex min-w-0 flex-col gap-2 border-amber-200 dark:border-amber-900">
          <p className="text-sm">
            <b>Horários já marcados com o tempo antigo.</b> Você mudou o tempo destes serviços depois que os horários foram marcados:
          </p>
          <ul className="flex flex-col gap-1.5 text-sm">
            {pending.map((p) => (
              <li key={p.service.id} className="flex min-w-0 items-center justify-between gap-2">
                <span className="min-w-0 truncate">
                  {p.service.name} <span className="text-stone-500">· {p.count} horário{p.count === 1 ? "" : "s"}</span>
                </span>
                <Link
                  href={`/painel/servicos?ajustar=${p.service.id}`}
                  className="shrink-0 rounded-lg border border-stone-200 px-3 py-1 text-xs font-medium text-brand-700 hover:border-stone-400 dark:border-stone-700 dark:text-brand-300"
                >
                  Revisar
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <details open={list.length === 0} className="group rounded-2xl border border-stone-200/80 bg-white dark:border-stone-800 dark:bg-stone-900">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-medium sm:px-5">
          + Novo serviço
          <span className="text-stone-400 transition group-open:rotate-45">+</span>
        </summary>
        <div className="border-t border-stone-100 p-4 sm:p-5 dark:border-stone-800">
          <ServiceForm prep={prep} owner={membership.role === "owner"} />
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
                        {prep && s.prep_notes && <p className="text-xs text-amber-700 dark:text-amber-400">⚠️ com orientações de preparo</p>}
                      </div>
                      <div className="flex shrink-0 flex-col items-end justify-between">
                        <span className="whitespace-nowrap font-display text-lg font-semibold">{formatPrice(s.price_cents)}</span>
                        <span className="text-xs text-brand-700 group-open:hidden dark:text-brand-300">Editar</span>
                      </div>
                    </summary>
                    <div className="flex flex-col gap-4 border-t border-stone-100 p-4 dark:border-stone-800">
                      <ServiceForm service={s} prep={prep} owner={membership.role === "owner"} />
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
