import Link from "next/link";
import { ImageInput } from "@/components/image-input";
import { Badge, Button, Card, Field, Notice, PageHeader, Select } from "@/components/ui";
import { fmtDate } from "@/lib/admin";
import { LICENSE_STATUS } from "@/lib/license";
import { FEATURES, hasFeature } from "@/lib/plans";
import { FeatureHint } from "@/components/feature-hint";
import { getSalonPlan, requireOwner } from "@/lib/session";
import { isValidPoint } from "@/lib/geo";
import { saveSettings } from "./actions";
import { LocationPicker } from "./location-picker";
import { AmenitiesFields } from "./amenities-fields";

export const metadata = { title: "Ajustes | Agenda Inteligente" };

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <Card className="grid grid-cols-1 gap-4 sm:grid-cols-[220px_minmax(0,1fr)] sm:gap-6">
      <div>
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        {desc && <p className="mt-1 text-sm text-stone-500">{desc}</p>}
      </div>
      <div className="grid content-start gap-3 sm:grid-cols-2">{children}</div>
    </Card>
  );
}

export default async function ConfiguracoesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; erro?: string }>;
}) {
  const q = await searchParams;
  const { membership } = await requireOwner();
  const s = membership.salon;
  const wa = s.whatsapp?.replace(/^55/, "") ?? "";
  const point = { lat: Number(s.latitude), lng: Number(s.longitude) };
  const hasPoint = s.latitude != null && s.longitude != null && isValidPoint(point);
  const plan = await getSalonPlan(s.id);
  const canBrand = hasFeature(plan, "marca_propria");
  const canDomain = hasFeature(plan, "dominio_proprio");
  const included = plan && !plan.all_access ? FEATURES.filter((f) => plan.features.includes(f.key)) : [];

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <PageHeader title="Ajustes" subtitle={`Seu link: /${s.slug}`} />
      <div className="grid grid-cols-2 gap-2">
        <Link
          href="/painel/auditoria"
          className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm font-medium dark:border-stone-800 dark:bg-stone-900"
        >
          🔎 Auditoria
          <span className="block text-xs font-normal text-stone-500">Quem fez o quê e quando</span>
        </Link>
        <Link
          href="/painel/avaliacoes"
          className="rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm font-medium dark:border-stone-800 dark:bg-stone-900"
        >
          ⭐ Avaliações
          <span className="block text-xs font-normal text-stone-500">O que os clientes disseram</span>
        </Link>
      </div>
      {q.ok && <Notice kind="success">Ajustes salvos.</Notice>}
      {q.erro && <Notice kind="error">{q.erro}</Notice>}

      <Card id="plano" className="scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">Meu plano</p>
            <h2 className="font-display text-xl font-semibold">
              {plan?.plan_name ?? (plan?.status === "teste" ? "Teste com tudo liberado" : "Plano completo")}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {plan?.status && <Badge>{LICENSE_STATUS[plan.status as keyof typeof LICENSE_STATUS] ?? plan.status}</Badge>}
            {plan?.next_due && <span className="text-sm text-stone-500">vence em {fmtDate(plan.next_due)}</span>}
          </div>
        </div>
        {plan?.status === "teste" && (
          <p className="mt-2 text-sm text-stone-500">
            {plan.plan_key
              ? "Você está testando este plano: os recursos abaixo são os que ficam liberados."
              : "Durante o teste todos os recursos ficam liberados. Depois vale o plano contratado."}
          </p>
        )}
        {included.length > 0 && (
          <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
            {included.map((f) => (
              <li key={f.key}>
                ✓ {f.label}
                {f.soon && <span className="text-xs text-stone-400"> (em construção)</span>}
                <FeatureHint desc={f.desc} example={f.example} />
              </li>
            ))}
            {plan?.max_professionals != null && <li>✓ Até {plan.max_professionals} profissionais ativos</li>}
          </ul>
        )}
        <Link href="/planos" className="mt-3 inline-block text-sm font-medium text-fuchsia-700 hover:underline dark:text-fuchsia-300">
          Comparar os planos ›
        </Link>
      </Card>

      <form action={saveSettings} className="flex flex-col gap-4">
        <Section title="Aparência" desc="Capa e logo aparecem na página que o cliente abre.">
          <div className="sm:col-span-2">
            <ImageInput
              name="cover"
              label="Foto de capa"
              current={s.cover_url}
              aspect="aspect-[16/7]"
              removeName="remove_cover"
            />
          </div>
          <div className="w-36">
            <ImageInput name="logo" label="Logo" current={s.logo_url} aspect="aspect-square" removeName="remove_logo" />
          </div>
        </Section>

        <Section
          title="Marca própria"
          desc={
            canBrand
              ? "Cores do salão na página, no agendamento e no app do cliente."
              : "Disponível no plano Premium: cores do salão, sem a marca do sistema e endereço próprio."
          }
        >
          {canBrand ? (
            <>
              <input type="hidden" name="brand_section" value="1" />
              <label className="flex items-center gap-3 text-sm">
                <input type="color" name="brand_color" defaultValue={s.brand_color ?? "#946b34"} className="h-10 w-14 rounded-lg" />
                Cor principal
              </label>
              <label className="flex items-center gap-3 text-sm">
                <input type="color" name="brand_color_2" defaultValue={s.brand_color_2 ?? s.brand_color ?? "#1c1917"} className="h-10 w-14 rounded-lg" />
                Cor de apoio (fundo da capa)
              </label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="use_brand_color" defaultChecked={!!s.brand_color} /> Usar as cores do salão
              </label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="hide_platform_brand" defaultChecked={!!s.hide_platform_brand} /> Esconder a marca
                Agenda Inteligente nas telas do cliente
              </label>
              <div className="sm:col-span-2">
                <Field
                  label="Frase de boas-vindas"
                  name="welcome_text"
                  defaultValue={s.welcome_text ?? ""}
                  maxLength={200}
                  placeholder="Ex.: Seu momento, do seu jeito. Café por nossa conta ☕"
                />
              </div>
              {canDomain && (
                <div className="sm:col-span-2">
                  <Field
                    label="Endereço próprio"
                    name="custom_domain"
                    defaultValue={s.custom_domain ?? ""}
                    placeholder="agendar.seusalao.com.br"
                    hint={
                      s.custom_domain_status === "ativo"
                        ? "Ativo. Seus clientes já podem usar este endereço."
                        : s.custom_domain
                          ? "Pendente: no site onde comprou o domínio, crie um registro CNAME com o nome \"agendar\" apontando para cname.vercel-dns.com e avise o suporte."
                          : "Opcional. Compre o domínio (ex.: no registro.br) e coloque aqui o endereço que quer usar."
                    }
                  />
                </div>
              )}
            </>
          ) : (
            <Link href="/planos" className="text-sm font-medium text-fuchsia-700 hover:underline dark:text-fuchsia-300 sm:col-span-2">
              🔒 Ver o plano Premium ›
            </Link>
          )}
        </Section>

        <Section title="Dados do salão">
          <Field label="Nome do salão" name="name" defaultValue={s.name} required />
          <Field label="WhatsApp" name="whatsapp" type="tel" defaultValue={wa} placeholder="11 99999-9999" />
          <Field
            label="Endereço"
            name="address"
            defaultValue={s.address ?? ""}
            placeholder="Rua, número, bairro, cidade"
            hint="Com bairro e cidade fica mais fácil o cliente achar."
          />
          <Field label="Instagram" name="instagram" defaultValue={s.instagram ?? ""} placeholder="@seusalao" />
        </Section>

        <Section
          title="Comodidades e pagamento"
          desc="Aparece na página do salão para o cliente saber o que encontra e como pode pagar. Só aparece o que você marcar."
        >
          <AmenitiesFields
            amenities={s.amenities ?? []}
            parking={s.parking ?? ""}
            parkingNote={s.parking_note ?? ""}
            payments={s.payment_methods ?? []}
            note={s.amenities_note ?? ""}
          />
        </Section>

        <Section
          title="Localização no mapa"
          desc="Com o salão marcado no mapa, ele aparece para os clientes na lista de salões perto deles, com a distância."
        >
          <LocationPicker initial={hasPoint ? point : null} />
        </Section>

        <Section title="Regras">
          <Field
            label="Cliente desmarca até (horas antes)"
            name="cancel_min_hours"
            type="number"
            min={0}
            max={72}
            defaultValue={s.cancel_min_hours}
          />
          <Field
            label="Cliente sumido após (dias)"
            name="inactive_after_days"
            type="number"
            min={1}
            max={365}
            defaultValue={s.inactive_after_days}
            hint="Quando o cliente e o serviço não têm retorno próprio."
          />
        </Section>

        <Section
          title="Agendamento pelo link"
          desc="Escolha se o cliente precisa criar conta para agendar ou se basta informar nome e WhatsApp."
        >
          <input type="hidden" name="guest_section" value="1" />
          <div className="flex flex-col gap-2 sm:col-span-2">
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="guest_booking" value="0" defaultChecked={!s.guest_booking} className="mt-1" />
              <span>
                <b>Exigir cadastro</b>
                <span className="block text-stone-500">
                  O cliente entra na conta antes de agendar. Ele acompanha os horários, pacotes e planos dele no app.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="guest_booking" value="1" defaultChecked={!!s.guest_booking} className="mt-1" />
              <span>
                <b>Agendar sem cadastro</b>
                <span className="block text-stone-500">
                  O link abre direto no agendamento. No fim o cliente informa só nome e WhatsApp, e pode avisar o
                  salão pelo WhatsApp com um toque. O número reconhece o cliente e junta o histórico dele.
                </span>
              </span>
            </label>
          </div>
          <Select
            label="Horários em aberto por WhatsApp (sem cadastro)"
            name="guest_max_open"
            defaultValue={String(s.guest_max_open ?? 2)}
          >
            <option value="1">1 horário</option>
            <option value="2">2 horários</option>
            <option value="3">3 horários</option>
          </Select>
          <p className="self-end text-xs text-stone-500">
            Evita trote: o mesmo número não segura vários horários sem falar com o salão.
          </p>
        </Section>

        <Section
          title="Agendar para mais alguém"
          desc="O cliente marca o horário dele e, no mesmo passo a passo, o do filho, da esposa ou de um amigo. Tudo conta como uma visita só."
        >
          <input type="hidden" name="party_section" value="1" />
          <Select label="Pessoas a mais por agendamento" name="party_max" defaultValue={String(s.party_max ?? 3)}>
            <option value="0">Desligado</option>
            <option value="1">Até 1 pessoa a mais</option>
            <option value="2">Até 2 pessoas a mais</option>
            <option value="3">Até 3 pessoas a mais</option>
          </Select>
          <p className="self-end text-xs text-stone-500">
            Na Agenda aparece, por exemplo, &quot;Joãozinho (de Carlos)&quot;, com o WhatsApp de quem marcou.
          </p>
        </Section>

        {hasFeature(plan, "fidelidade") ? (
        <Section title="Cartão fidelidade" desc="Deixe vazio para desligar.">
          <Field
            label="A cada quantas visitas"
            name="loyalty_visits"
            type="number"
            min={2}
            max={50}
            defaultValue={s.loyalty_visits ?? ""}
            placeholder="Ex.: 10"
          />
          <Field
            label="Prêmio"
            name="loyalty_reward"
            defaultValue={s.loyalty_reward ?? ""}
            placeholder="Ex.: 1 manicure grátis"
          />
        </Section>
        ) : (
          <>
            {/* fora do plano: mantém o que já estava gravado */}
            <input type="hidden" name="loyalty_visits" value={s.loyalty_visits ?? ""} />
            <input type="hidden" name="loyalty_reward" value={s.loyalty_reward ?? ""} />
            <Section title="Cartão fidelidade 🔒" desc="Não está no seu plano. Fale com o suporte para liberar.">
              <span />
            </Section>
          </>
        )}

        <div className="sticky bottom-20 z-10 flex justify-end md:bottom-4">
          <Button className="shadow-lg">Salvar ajustes</Button>
        </div>
      </form>
    </main>
  );
}
