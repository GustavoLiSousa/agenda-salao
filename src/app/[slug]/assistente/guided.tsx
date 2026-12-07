"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Notice } from "@/components/ui";
import { ProposalCard } from "./chat";
import { guideSlots, guideStart, type GuideDay, type GuidePro, type GuideService, type GuideSlots, type GuideStart } from "./guide-actions";

type Step = "service" | "pro" | "day" | "time" | "confirm";

function greeting() {
  const h = new Date().getHours();
  return h >= 5 && h < 12 ? "Bom dia" : h >= 12 && h < 18 ? "Boa tarde" : "Boa noite";
}

function Bot({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-[90%] self-start rounded-2xl rounded-tl-sm bg-stone-100 px-4 py-2.5 text-sm dark:bg-stone-800">
      {children}
    </div>
  );
}

function Me({ text, onChange }: { text: string; onChange?: () => void }) {
  return (
    <div className="flex max-w-[85%] items-center gap-2 self-end">
      {onChange && (
        <button type="button" onClick={onChange} className="text-xs text-stone-500 underline hover:text-stone-800 dark:hover:text-stone-200">
          trocar
        </button>
      )}
      <span className="rounded-2xl rounded-tr-sm bg-stone-900 px-4 py-2.5 text-sm text-white dark:bg-stone-100 dark:text-stone-900">{text}</span>
    </div>
  );
}

const option =
  "flex w-full items-center gap-3 rounded-xl border border-stone-200 bg-white p-3 text-left text-sm transition hover:border-stone-400 dark:border-stone-700 dark:bg-stone-900 dark:hover:border-stone-500";
const chip =
  "rounded-full border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium transition hover:border-stone-500 dark:border-stone-700 dark:bg-stone-900";

function Avatar({ name, photo }: { name: string; photo: string | null }) {
  if (photo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photo} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />;
  }
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-stone-200 font-semibold text-stone-600 dark:bg-stone-700 dark:text-stone-200">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * Atendimento passo a passo: a cliente toca nas opções, uma de cada vez, como
 * numa conversa. Serviço › profissional › dia › horário › confirmar.
 */
export function GuidedBooking({
  slug,
  salonName,
  firstName,
  askPhone,
}: {
  slug: string;
  salonName: string;
  firstName: string | null;
  askPhone: boolean;
}) {
  const [data, setData] = useState<GuideStart | null>(null);
  const [step, setStep] = useState<Step>("service");
  const [service, setService] = useState<GuideService | null>(null);
  const [pro, setPro] = useState<GuidePro | null>(null);
  const [day, setDay] = useState<GuideDay | null>(null);
  const [slots, setSlots] = useState<GuideSlots | null>(null);
  const [picked, setPicked] = useState<GuideSlots["slots"][number] | null>(null);
  const [hello, setHello] = useState("Olá");
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHello(greeting());
    startTransition(async () => setData(await guideStart(slug)));
  }, [slug]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [step, slots, pending, data]);

  const prosForService = service && data ? data.pros.filter((p) => p.service_ids.includes(service.id)) : [];
  const onlyOnePro = prosForService.length === 1;

  function chooseService(s: GuideService) {
    setService(s);
    setDay(null);
    setSlots(null);
    setPicked(null);
    const pros = data?.pros.filter((p) => p.service_ids.includes(s.id)) ?? [];
    if (pros.length === 1) {
      setPro(pros[0]);
      setStep("day");
    } else {
      setPro(null);
      setStep("pro");
    }
  }

  function choosePro(p: GuidePro | null) {
    setPro(p);
    setDay(null);
    setSlots(null);
    setPicked(null);
    setStep("day");
  }

  function chooseDay(d: GuideDay) {
    if (!service) return;
    setDay(d);
    setPicked(null);
    setSlots(null);
    setStep("time");
    startTransition(async () => setSlots(await guideSlots(slug, service.id, pro?.id ?? "", d.key)));
  }

  function goTo(s: Step) {
    setPicked(null);
    if (s === "service") {
      setService(null);
      setPro(null);
    }
    if (s === "service" || s === "pro") setDay(null);
    if (s !== "confirm") setSlots(s === "time" ? slots : null);
    setStep(s);
  }

  const order: Step[] = ["service", "pro", "day", "time", "confirm"];
  const reached = (s: Step) => order.indexOf(step) >= order.indexOf(s);

  // serviços agrupados por categoria, na ordem do salão
  const groups = new Map<string, GuideService[]>();
  for (const s of data?.services ?? []) {
    const k = s.category?.trim() || "";
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }

  return (
    <div className="flex flex-col gap-3">
      <Bot>
        {hello}
        {firstName ? `, ${firstName}` : ""}! 👋 Que bom ter você aqui no {salonName}. Vou te ajudar a marcar seu horário, é só
        tocar nas opções.
      </Bot>

      {!data && <Bot>carregando os serviços...</Bot>}
      {data?.error && <Notice kind="error">{data.error}</Notice>}
      {data && !data.error && !data.services.length && (
        <Bot>Este salão ainda não tem serviços abertos para agendamento. Fale com o salão pelo WhatsApp.</Bot>
      )}

      {data && data.services.length > 0 && (
        <>
          <Bot>Qual serviço você quer fazer?</Bot>
          {step === "service" ? (
            <div className="flex flex-col gap-3">
              {[...groups.entries()].map(([cat, list]) => (
                <div key={cat || "-"} className="flex flex-col gap-2">
                  {cat && groups.size > 1 && <p className="px-1 text-xs font-semibold uppercase tracking-wide text-stone-500">{cat}</p>}
                  {list.map((s) => (
                    <button key={s.id} type="button" onClick={() => chooseService(s)} className={option}>
                      {s.image_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.image_url} alt="" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{s.name}</span>
                        {s.description && <span className="line-clamp-2 block text-xs text-stone-500">{s.description}</span>}
                        <span className="block text-xs text-stone-500">{s.duration_label}</span>
                      </span>
                      <span className="shrink-0 font-semibold">{s.price_label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            service && <Me text={service.name} onChange={() => goTo("service")} />
          )}
        </>
      )}

      {service && reached("pro") && (
        <>
          {onlyOnePro ? (
            <Bot>Esse serviço é feito por {prosForService[0].name}.</Bot>
          ) : (
            <Bot>Com quem você prefere?</Bot>
          )}
          {step === "pro" && !onlyOnePro ? (
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => choosePro(null)} className={option}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-lg dark:bg-brand-900">✨</span>
                <span className="flex-1">
                  <span className="block font-semibold">Sem preferência</span>
                  <span className="block text-xs text-stone-500">Mostro o primeiro horário livre de qualquer profissional</span>
                </span>
              </button>
              {prosForService.map((p) => (
                <button key={p.id} type="button" onClick={() => choosePro(p)} className={option}>
                  <Avatar name={p.name} photo={p.photo_url} />
                  <span className="flex-1 font-semibold">{p.name}</span>
                </button>
              ))}
            </div>
          ) : (
            !onlyOnePro && reached("day") && <Me text={pro?.name ?? "Sem preferência"} onChange={() => goTo("pro")} />
          )}
        </>
      )}

      {service && reached("day") && data && (
        <>
          <Bot>Para qual dia?</Bot>
          {step === "day" ? (
            <div className="flex flex-wrap gap-2">
              {data.days.map((d) => (
                <button key={d.key} type="button" onClick={() => chooseDay(d)} className={chip}>
                  {d.label}
                </button>
              ))}
            </div>
          ) : (
            day && <Me text={day.label} onChange={() => goTo("day")} />
          )}
        </>
      )}

      {service && day && reached("time") && (
        <>
          {pending && !slots && <Bot>procurando horários livres...</Bot>}
          {slots?.error && <Notice kind="error">{slots.error}</Notice>}
          {slots && !slots.error && !slots.slots.length && (
            <Bot>
              Não encontrei horário livre {pro ? `com ${pro.name} ` : ""}nos próximos dias. Tente outro profissional ou fale com o
              salão pelo WhatsApp.
            </Bot>
          )}
          {slots && slots.slots.length > 0 && (
            <>
              <Bot>
                {slots.moved
                  ? `Esse dia já está cheio. O próximo dia com vaga é ${slots.dayLabel.toLowerCase()}. Escolha o horário:`
                  : "Escolha o horário:"}
              </Bot>
              {step === "time" ? (
                <div className="flex flex-wrap gap-2">
                  {slots.slots.map((s) => (
                    <button
                      key={s.proposal.starts_at}
                      type="button"
                      onClick={() => {
                        setPicked(s);
                        setStep("confirm");
                      }}
                      className={chip}
                      title={pro ? undefined : `com ${s.proposal.professional_name}`}
                    >
                      {s.time}
                    </button>
                  ))}
                </div>
              ) : (
                picked && (
                  <Me
                    text={`${slots.moved ? `${slots.dayLabel}, ` : ""}${picked.time}${pro ? "" : ` com ${picked.proposal.professional_name}`}`}
                    onChange={() => goTo("time")}
                  />
                )
              )}
            </>
          )}
        </>
      )}

      {step === "confirm" && picked && (
        <>
          <Bot>Prontinho! Confira os dados e toque em Confirmar horário.</Bot>
          <ProposalCard slug={slug} proposal={picked.proposal} askPhone={askPhone} askName={!firstName} />
        </>
      )}
      <div ref={endRef} />
    </div>
  );
}
