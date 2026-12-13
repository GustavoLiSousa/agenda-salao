"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePush } from "@/components/avisos";
import {
  guideBook,
  guideLeaveWaitlist,
  guideSlots,
  guideWaitlist,
  guideStart,
  type GuidePro,
  type GuideService,
  type GuideSlot,
  type GuideSlots,
  type GuideStart,
} from "./guide-actions";

type Step = "name" | "push" | "services" | "pro" | "when" | "phone" | "done";

const MAX_SERVICES = 4;

type WaitState = { open: boolean; token?: string; day?: string; error?: string; left?: boolean };

function dayText(k: string) {
  return new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${k}T12:00:00Z`),
  );
}

function greeting() {
  const h = new Date().getHours();
  return h >= 5 && h < 12 ? "Bom dia" : h >= 12 && h < 18 ? "Boa tarde" : "Boa noite";
}

function Bot({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-[88%] self-start rounded-2xl rounded-tl-sm bg-white px-4 py-2.5 text-sm shadow-sm ring-1 ring-stone-200 dark:bg-stone-800 dark:ring-stone-700">
      {children}
    </div>
  );
}

function Me({ text }: { text: string }) {
  return (
    <div className="max-w-[85%] self-end rounded-2xl rounded-tr-sm bg-stone-900 px-4 py-2.5 text-sm text-white dark:bg-stone-100 dark:text-stone-900">
      {text}
    </div>
  );
}

function Label({ children, hint }: { children: React.ReactNode; hint?: boolean }) {
  return (
    <div className="flex items-end justify-between gap-2 px-0.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">{children}</p>
      {hint && <p className="text-[10px] uppercase tracking-wide text-stone-400">arraste para o lado →</p>}
    </div>
  );
}

const primary =
  "w-full rounded-xl bg-stone-900 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-800 active:scale-[0.99] disabled:opacity-40 dark:bg-stone-100 dark:text-stone-900";
const secondary =
  "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-medium text-stone-700 transition hover:border-stone-500 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200";
const input =
  "w-full rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-base outline-none focus:border-stone-500 dark:border-stone-700 dark:bg-stone-900";
const rail = "-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-2 [scrollbar-width:thin]";

function Initial({ name }: { name: string }) {
  return (
    <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-500 to-stone-800 text-3xl font-semibold text-white">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * Atendimento passo a passo, em forma de conversa: a assistente pergunta e a
 * cliente toca nas opções. Nome › avisos › serviços › profissional › dia e
 * hora › telefone (só se faltar) › marcado.
 */
export function GuidedBooking({
  slug,
  salonName,
  firstName,
  askPhone,
  pushKey,
  initialPhone,
  guest,
  waitlist,
}: {
  slug: string;
  salonName: string;
  firstName: string | null;
  askPhone: boolean;
  pushKey: string;
  /** WhatsApp que ficou guardado neste aparelho (quem agenda sem conta) */
  initialPhone?: string;
  /** salão que aceita agendar sem login: sem conta não há avisos no celular */
  guest?: boolean;
  /** dia cheio: oferece entrar na lista de espera */
  waitlist?: boolean;
}) {
  const push = usePush(pushKey);
  const [data, setData] = useState<GuideStart | null>(null);
  const [step, setStep] = useState<Step>(firstName ? "push" : "name");
  const [name, setName] = useState(firstName ?? "");
  const [nameInput, setNameInput] = useState("");
  const [pushAnswer, setPushAnswer] = useState<string | null>(null);
  const [chosen, setChosen] = useState<GuideService[]>([]);
  const [servicesSent, setServicesSent] = useState(false);
  const [pro, setPro] = useState<GuidePro | null | undefined>(undefined); // null = sem preferência
  const [day, setDay] = useState<string | null>(null);
  const [slots, setSlots] = useState<GuideSlots | null>(null);
  const [slot, setSlot] = useState<GuideSlot | null>(null);
  const [phone, setPhone] = useState(initialPhone ?? "");
  const [error, setError] = useState<string | null>(null);
  const [hello, setHello] = useState("Olá");
  const [wait, setWait] = useState<WaitState>({ open: false });
  const [anyPro, setAnyPro] = useState(false);
  const [loadingSlots, startSlots] = useTransition();
  const [waiting, startWaiting] = useTransition();
  const [booking, startBooking] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHello(greeting());
    guideStart(slug).then(setData);
  }, [slug]);

  // avisos já ligados (ou o aparelho não tem): pula a pergunta
  useEffect(() => {
    if (step !== "push") return;
    if (guest) setStep("services");
    else if (push.state === "on" || push.state === "unsupported" || push.state === "denied") setStep("services");
  }, [step, push.state, guest]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [step, slots, slot, data, error, push.state]);

  const ids = chosen.map((s) => s.id);
  const pros = data ? data.pros.filter((p) => ids.every((id) => p.service_ids.includes(id))) : [];

  function loadDay(key: string, who: GuidePro | null) {
    setDay(key);
    setSlot(null);
    setSlots(null);
    setWait({ open: false });
    startSlots(async () => setSlots(await guideSlots(slug, ids, who?.id ?? "", key)));
  }

  function sendServices() {
    if (!chosen.length) return;
    setServicesSent(true);
    const list = data?.pros.filter((p) => ids.every((id) => p.service_ids.includes(id))) ?? [];
    if (list.length === 1) {
      setPro(list[0]);
      setStep("when");
      loadDay(data!.days[0].key, list[0]);
    } else {
      setPro(undefined);
      setStep("pro");
    }
  }

  function choosePro(p: GuidePro | null) {
    setPro(p);
    setStep("when");
    loadDay(data!.days[0].key, p);
  }

  function book() {
    if (!slot) return;
    setError(null);
    startBooking(async () => {
      const res = await guideBook(slug, slot.items, name, phone);
      if (res?.error) setError(res.error);
    });
  }

  function joinWaitlist() {
    if (!day || !chosen.length) return;
    setWait((w) => ({ ...w, error: undefined }));
    startWaiting(async () => {
      const res = await guideWaitlist(slug, chosen[0].id, anyPro ? null : (pro?.id ?? null), day, name, phone);
      setWait(res.token ? { open: true, token: res.token, day } : { open: true, error: res.error ?? "Não deu certo. Tente de novo." });
    });
  }

  function sendWhen() {
    if (!slot) return;
    if (askPhone) setStep("phone");
    else {
      setStep("done");
      book();
    }
  }

  const reached = (s: Step) => {
    const order: Step[] = ["name", "push", "services", "pro", "when", "phone", "done"];
    return order.indexOf(step) >= order.indexOf(s);
  };

  return (
    <div className="flex flex-col gap-3">
      <Bot>
        {hello}! 👋 Sou a assistente virtual do <b>{salonName}</b> e cuido do agendamento dos serviços por aqui, tá bom?
      </Bot>

      {/* nome */}
      {!firstName && (
        <>
          <Bot>Qual o seu nome? Escreva seu nome e sobrenome, por favor.</Bot>
          {step === "name" ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const n = nameInput.trim();
                if (n.length < 2) return;
                setName(n);
                setStep("push");
              }}
            >
              <input value={nameInput} onChange={(e) => setNameInput(e.target.value)} placeholder="Seu nome e sobrenome" autoComplete="name" className={input} />
              <button type="submit" disabled={nameInput.trim().length < 2} className={primary}>
                Enviar
              </button>
            </form>
          ) : (
            <Me text={name} />
          )}
        </>
      )}

      {/* avisos no celular */}
      {reached("push") && (
        <>
          {name && <Bot>Como vai, {name.split(/\s+/)[0]}? Tudo bem?</Bot>}
          {!guest && ((step === "push" && push.state !== "loading") || pushAnswer) ? (
            <>
              <Bot>Para lembrarmos você do horário, ative as notificações tocando abaixo:</Bot>
              {step === "push" ? (
                <div className="flex flex-col gap-2">
                  {push.state === "ios-install" ? (
                    <p className="rounded-xl bg-brand-50 p-3 text-xs text-brand-950 dark:bg-brand-950 dark:text-brand-100">
                      No iPhone, os avisos chegam com o app na tela de início: no Safari, toque em Compartilhar › Adicionar à Tela de
                      Início.
                    </p>
                  ) : (
                    <button
                      type="button"
                      className={primary}
                      onClick={async () => {
                        await push.enable();
                        setPushAnswer("Ativar notificações");
                        setStep("services");
                      }}
                    >
                      Ativar notificações
                    </button>
                  )}
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => {
                      setPushAnswer("Pular");
                      setStep("services");
                    }}
                  >
                    Pular
                  </button>
                </div>
              ) : (
                pushAnswer && <Me text={pushAnswer} />
              )}
            </>
          ) : null}
        </>
      )}

      {/* serviços */}
      {reached("services") && (
        <>
          <Bot>Por qual serviço você está procurando?</Bot>
          {!data && <p className="text-sm text-stone-500">carregando os serviços...</p>}
          {data?.error && <p className="text-sm text-red-600">{data.error}</p>}
          {data && !data.error && !data.services.length && (
            <Bot>Este salão ainda não abriu serviços para agendamento. Fale com o salão pelo WhatsApp.</Bot>
          )}
          {data && data.services.length > 0 && step === "services" && (
            <div className="flex flex-col gap-2">
              <Label hint={data.services.length > 2}>
                {(data.max ?? MAX_SERVICES) <= 1 ? "Selecione o serviço" : "Selecione os serviços"}
              </Label>
              <div className={rail}>
                {data.services.map((s) => {
                  const on = chosen.some((x) => x.id === s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setChosen((list) =>
                          on
                            ? list.filter((x) => x.id !== s.id)
                            : (data.max ?? MAX_SERVICES) <= 1
                              ? [s]
                              : list.length >= (data.max ?? MAX_SERVICES)
                                ? list
                                : [...list, s],
                        )
                      }
                      className={`relative h-44 w-36 shrink-0 snap-start overflow-hidden rounded-2xl text-left shadow-sm transition ${
                        on ? "ring-[3px] ring-brand-500" : "ring-1 ring-stone-200 dark:ring-stone-700"
                      }`}
                    >
                      {s.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.image_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
                      ) : (
                        <span className="absolute inset-0 bg-gradient-to-br from-stone-500 to-stone-900" />
                      )}
                      <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                      <span
                        className={`absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-md border-2 text-sm font-bold ${
                          on ? "border-brand-400 bg-brand-500 text-white" : "border-white/80 bg-white/20 text-transparent"
                        }`}
                      >
                        ✓
                      </span>
                      <span className="absolute inset-x-0 bottom-0 flex flex-col gap-1 p-3 text-white">
                        <span className="line-clamp-2 text-sm font-semibold leading-tight">{s.name}</span>
                        <span className="flex justify-between text-xs text-white/80">
                          <span>{s.price_label}</span>
                          <span>{s.duration_label}</span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <button type="button" disabled={!chosen.length} onClick={sendServices} className={primary}>
                {chosen.length > 1 ? `Enviar (${chosen.length} serviços)` : "Enviar"}
              </button>
            </div>
          )}
          {servicesSent && step !== "services" && <Me text={chosen.map((s) => s.name).join(" + ")} />}
        </>
      )}

      {/* profissional */}
      {servicesSent && reached("pro") && data && (
        <>
          {pros.length === 1 ? (
            <Bot>Esse atendimento é feito por {pros[0].name}.</Bot>
          ) : (
            <Bot>Ok! E qual profissional você prefere?</Bot>
          )}
          {!pros.length && <Bot>Nenhum profissional faz esses serviços juntos. Volte e escolha um serviço de cada vez.</Bot>}
          {step === "pro" && pros.length > 1 && (
            <div className="flex flex-col gap-2">
              <Label hint={pros.length > 2}>Selecione o profissional</Label>
              <div className={rail}>
                <button
                  type="button"
                  onClick={() => choosePro(null)}
                  className="flex w-32 shrink-0 snap-start flex-col overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 ring-stone-200 transition hover:ring-stone-400 dark:bg-stone-900 dark:ring-stone-700"
                >
                  <span className="flex h-32 w-full items-center justify-center bg-brand-100 text-4xl dark:bg-brand-950">✨</span>
                  <span className="p-2.5 text-sm font-semibold leading-tight">Sem preferência</span>
                </button>
                {pros.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => choosePro(p)}
                    className="flex w-32 shrink-0 snap-start flex-col overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 ring-stone-200 transition hover:ring-stone-400 dark:bg-stone-900 dark:ring-stone-700"
                  >
                    <span className="block h-32 w-full overflow-hidden">
                      {p.photo_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.photo_url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <Initial name={p.name} />
                      )}
                    </span>
                    <span className="truncate p-2.5 text-sm font-semibold">{p.name}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={secondary}
                onClick={() => {
                  setServicesSent(false);
                  setStep("services");
                }}
              >
                Voltar
              </button>
            </div>
          )}
          {pros.length > 1 && reached("when") && <Me text={pro ? pro.name : "Sem preferência"} />}
        </>
      )}

      {/* dia e hora */}
      {reached("when") && data && pro !== undefined && (
        <>
          <Bot>Certo! E qual o melhor dia e horário para você?</Bot>
          {step === "when" ? (
            <div className="flex flex-col gap-3">
              <Label hint>Selecione o dia e o horário</Label>
              <div className={rail}>
                {data.days.map((d) => {
                  const on = d.key === day;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => loadDay(d.key, pro)}
                      className={`flex w-14 shrink-0 snap-start flex-col items-center rounded-xl py-2 transition ${
                        on
                          ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                          : "bg-white ring-1 ring-stone-200 hover:ring-stone-400 dark:bg-stone-900 dark:ring-stone-700"
                      }`}
                    >
                      <span className="text-[10px] font-semibold">{d.weekday}</span>
                      <span className={`font-bold ${d.today ? "text-sm leading-6" : "text-xl leading-6"}`}>{d.today ? "HOJE" : d.day}</span>
                      <span className="text-[9px] opacity-70">{d.month}</span>
                    </button>
                  );
                })}
              </div>

              {loadingSlots && <p className="text-center text-sm text-stone-500">procurando horários livres...</p>}
              {slots?.error && <p className="rounded-xl bg-red-50 p-3 text-center text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{slots.error}</p>}
              {slots && !slots.error && !slots.slots.length && (
                <div className="flex flex-col items-center gap-2 rounded-xl bg-stone-100 p-4 text-center text-sm dark:bg-stone-800">
                  <p className="font-semibold uppercase tracking-wide">Neste dia, todos os horários já foram reservados.</p>
                  {slots.nextDay ? (
                    <button type="button" onClick={() => loadDay(slots.nextDay!, pro)} className="font-medium text-brand-700 underline dark:text-brand-300">
                      Ver o próximo dia com vaga
                    </button>
                  ) : (
                    <p className="text-stone-500">Não há vagas nos próximos dias. Tente outro profissional.</p>
                  )}
                </div>
              )}
              {waitlist && day && slots && !slots.error && !slots.slots.length && (
                <WaitlistOffer
                  state={wait}
                  serviceName={chosen[0]?.name ?? ""}
                  more={chosen.length > 1}
                  dayLabel={dayText(day)}
                  needPhone={askPhone}
                  phoneValue={phone}
                  onPhone={setPhone}
                  proName={pro && pros.length > 1 ? pro.name : null}
                  anyPro={anyPro}
                  onAnyPro={setAnyPro}
                  guest={!!guest}
                  pushOff={!guest && push.state !== "on" && push.state !== "unsupported" && push.state !== "loading" && push.state !== "ios-install" && push.state !== "denied"}
                  onPush={() => push.enable()}
                  saving={waiting}
                  onOpen={() => setWait({ open: true })}
                  onJoin={joinWaitlist}
                  onLeave={() => {
                    const t = wait.token;
                    setWait({ open: false, left: true });
                    if (t) startWaiting(() => guideLeaveWaitlist(t));
                  }}
                />
              )}
              {slots && slots.slots.length > 0 && (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {slots.slots.map((s) => {
                    const on = slot?.items[0].starts_at === s.items[0].starts_at;
                    return (
                      <button
                        key={s.items[0].starts_at}
                        type="button"
                        onClick={() => setSlot(s)}
                        className={`rounded-xl py-2.5 text-sm font-semibold transition ${
                          on
                            ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900"
                            : "bg-white ring-1 ring-stone-200 hover:ring-stone-400 dark:bg-stone-900 dark:ring-stone-700"
                        }`}
                      >
                        {s.time}
                      </button>
                    );
                  })}
                </div>
              )}

              {slot && (
                <div className="flex flex-col gap-1.5 rounded-xl bg-white p-3 text-sm ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700">
                  <p className="text-center font-semibold first-letter:uppercase">{slot.when_label}</p>
                  <p className="text-center text-xs text-stone-500">com {slot.professional_name}</p>
                  {slot.lines.map((l) => (
                    <p key={l.name} className="flex justify-between border-t border-stone-100 pt-1.5 dark:border-stone-800">
                      <span>{l.name}</span>
                      <span className="font-medium">{l.price_label}</span>
                    </p>
                  ))}
                  {slot.lines.length > 1 && (
                    <p className="flex justify-between border-t border-stone-100 pt-1.5 font-semibold dark:border-stone-800">
                      <span>Total</span>
                      <span>{slot.total_label}</span>
                    </p>
                  )}
                </div>
              )}
              <button type="button" disabled={!slot} onClick={sendWhen} className={primary}>
                Enviar
              </button>
              <button
                type="button"
                className={secondary}
                onClick={() => {
                  setSlot(null);
                  setSlots(null);
                  if (pros.length > 1) setStep("pro");
                  else {
                    setServicesSent(false);
                    setStep("services");
                  }
                }}
              >
                Voltar
              </button>
            </div>
          ) : (
            slot && <Me text={`${slot.when_label}${pro ? "" : ` com ${slot.professional_name}`}`} />
          )}
        </>
      )}

      {/* telefone, só quando a conta ainda não tem */}
      {askPhone && reached("phone") && slot && (
        <>
          <Bot>Que bom! Qual o seu WhatsApp com DDD?</Bot>
          {step === "phone" ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (phone.replace(/\D/g, "").length < 10) return;
                setStep("done");
                book();
              }}
            >
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(11) 91234-5678"
                inputMode="tel"
                autoComplete="tel"
                className={input}
              />
              <button type="submit" disabled={phone.replace(/\D/g, "").length < 10} className={primary}>
                Enviar
              </button>
              <button type="button" className={secondary} onClick={() => setStep("when")}>
                Voltar
              </button>
            </form>
          ) : (
            <Me text={phone} />
          )}
        </>
      )}

      {step === "done" && (
        <>
          {booking && <Bot>Marcando seu horário...</Bot>}
          {error && (
            <>
              <Bot>Não consegui marcar: {error}</Bot>
              <button
                type="button"
                className={primary}
                onClick={() => {
                  setError(null);
                  setStep("when");
                  if (day) loadDay(day, pro ?? null);
                }}
              >
                Escolher outro horário
              </button>
            </>
          )}
        </>
      )}
      <div ref={endRef} />
    </div>
  );
}

/** Dia cheio: "Me avise se abrir vaga". */
function WaitlistOffer(p: {
  state: WaitState;
  serviceName: string;
  more: boolean;
  dayLabel: string;
  needPhone: boolean;
  phoneValue: string;
  onPhone: (v: string) => void;
  proName: string | null;
  anyPro: boolean;
  onAnyPro: (v: boolean) => void;
  guest: boolean;
  pushOff: boolean;
  onPush: () => void;
  saving: boolean;
  onOpen: () => void;
  onJoin: () => void;
  onLeave: () => void;
}) {
  const { state } = p;
  if (state.token) {
    return (
      <div className="flex flex-col gap-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-950 ring-1 ring-emerald-200 dark:bg-emerald-950 dark:text-emerald-100 dark:ring-emerald-900">
        <p className="font-semibold">Pronto! Você está na lista de espera ✅</p>
        <p>
          Se alguém desmarcar <b>{p.serviceName}</b> em {p.dayLabel}, a gente avisa{" "}
          {p.guest ? "no seu WhatsApp" : "no seu celular"}. Quem marcar primeiro garante o horário.
        </p>
        {p.pushOff && (
          <button type="button" onClick={p.onPush} className={primary}>
            Ativar notificações para ser avisado
          </button>
        )}
        <button type="button" onClick={p.onLeave} className="self-start text-xs font-medium underline">
          Sair da lista de espera
        </button>
      </div>
    );
  }
  if (!state.open) {
    return (
      <div className="flex flex-col gap-2">
        {state.left && <p className="text-center text-xs text-stone-500">Você saiu da lista de espera.</p>}
        <button type="button" onClick={p.onOpen} className={secondary}>
          🔔 Me avise se abrir vaga neste dia
        </button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-xl bg-white p-4 text-sm ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700"
      onSubmit={(e) => {
        e.preventDefault();
        p.onJoin();
      }}
    >
      <p className="font-semibold">Lista de espera</p>
      <p className="text-stone-500">
        Se alguém desmarcar {p.serviceName}
        {p.more ? " (o primeiro serviço que você escolheu)" : ""} em {p.dayLabel}, você
        recebe um aviso {p.guest ? "no WhatsApp" : "no celular"}.
      </p>
      {p.needPhone && (
        <input
          value={p.phoneValue}
          onChange={(e) => p.onPhone(e.target.value)}
          placeholder="Seu WhatsApp com DDD"
          inputMode="tel"
          autoComplete="tel"
          className={input}
        />
      )}
      {p.proName && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={p.anyPro} onChange={(e) => p.onAnyPro(e.target.checked)} className="h-4 w-4" />
          Pode ser com qualquer profissional (não só {p.proName})
        </label>
      )}
      {state.error && <p className="rounded-lg bg-red-50 p-2 text-red-700 dark:bg-red-950 dark:text-red-200">{state.error}</p>}
      <button type="submit" disabled={p.saving || (p.needPhone && p.phoneValue.replace(/\D/g, "").length < 10)} className={primary}>
        {p.saving ? "Entrando…" : "Entrar na lista de espera"}
      </button>
    </form>
  );
}
