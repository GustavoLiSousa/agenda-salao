// Texto da auditoria em frase completa: quem fez o quê, para quem e com quais detalhes.
// Ex.: "Bruno vendeu o pacote “4 escovas” para Maria Souza · R$ 180,00 · pagamento em 2x"

export type AuditLog = {
  id: number;
  actor_label: string;
  actor_kind: "dono" | "equipe" | "cliente" | "sistema";
  action: "criou" | "alterou" | "apagou";
  entity: string;
  entity_id: string | null;
  details: {
    antes?: Record<string, unknown>;
    depois?: Record<string, unknown>;
    nomes?: Partial<Record<"cliente" | "servico" | "profissional" | "pacote" | "produto" | "pessoa", string>>;
  };
  created_at: string;
};

/** Nomes buscados na hora (para registros antigos, que não guardaram os nomes). */
export type NameMaps = {
  clients: Map<string, string>;
  services: Map<string, string>;
  pros: Map<string, string>;
  packages: Map<string, string>;
  clientPackages: Map<string, { name: string; client: string | null }>;
  products: Map<string, string>;
  /** horários pelo id do registro (alterações só guardam o que mudou) */
  appts: Map<string, { client: string | null; service: string | null; pro: string | null; starts_at: string }>;
};

const money = (v: unknown) =>
  typeof v === "number" ? `R$ ${(v / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "";

const STATUS: Record<string, string> = {
  confirmed: "confirmado",
  completed: "atendido",
  cancelled: "desmarcado",
  no_show: "faltou",
};

const PERM: Record<string, string> = {
  agenda_equipe: "agenda da equipe",
  faturamento: "valores em R$",
  precos: "serviços e preços",
  pacotes: "vender pacotes",
  estoque: "estoque",
  clientes_editar: "editar e excluir clientes",
  acrescentar_servico: "acrescentar serviço no atendimento",
  corrigir_pagamentos: "corrigir pagamentos",
};

const FIELD: Record<string, string> = {
  name: "nome",
  phone: "WhatsApp",
  notes: "observações",
  price_cents: "preço",
  duration_min: "duração",
  active: "ativo",
  category: "grupo",
  description: "descrição",
  birthday: "aniversário",
  return_every_days: "retorno (dias)",
  whatsapp: "WhatsApp",
  address: "endereço",
  logo_url: "logo",
  cover_url: "capa",
  reason: "motivo",
  reply: "resposta",
  hidden: "oculta",
  sort_order: "ordem",
  prep_notes: "orientações de preparo",
  pref_drink: "bebida",
  pref_talk: "conversa",
  pref_ac: "ar-condicionado",
  allergies: "alergias",
  sensitivities: "sensibilidade",
  accepts_marketing: "aceita promoções",
  quantity: "quantidade",
  min_quantity: "estoque mínimo",
  cost_cents: "custo",
  pct: "comissão %",
  fixed_cents: "comissão fixa",
  mode: "tipo de comissão",
  discount_cents: "desconto",
  discount_pct: "desconto %",
  discount_reason: "motivo do desconto",
  total_cents: "valor cobrado",
  method1: "forma",
  amount1_cents: "valor na forma 1",
  method2: "segunda forma",
  amount2_cents: "valor na forma 2",
  tip_cents: "caixinha",
  tip_method: "forma da caixinha",
  free_reason: "não cobrado",
  note: "observação",
};

const METHOD: Record<string, string> = { dinheiro: "dinheiro", pix: "Pix", debito: "débito", credito: "crédito" };
const FREE: Record<string, string> = { pacote: "sessão de pacote", cortesia: "cortesia", outro: "outro motivo" };

const SKIP = new Set([
  "id",
  "salon_id",
  "created_at",
  "updated_at",
  "client_id",
  "user_id",
  "package_id",
  "client_package_id",
  "professional_id",
  "service_id",
  "product_id",
  "prefs_updated_at",
  "low",
  "balance_after",
  "push_state",
  "group_id",
  "extra_of",
  "extra_inside",
  "avatar_url",
  "manage_token",
  "appointment_id",
  "services_cents",
  "created_by",
]);

function val(k: string, v: unknown, tz: string): string {
  if (v === null || v === undefined || v === "") return "vazio";
  if (k === "status" && typeof v === "string") return STATUS[v] ?? v;
  if ((k === "method1" || k === "method2" || k === "tip_method") && typeof v === "string") return METHOD[v] ?? v;
  if (k === "free_reason" && typeof v === "string") return FREE[v] ?? v;
  if (k === "discount_pct") return `${String(v).replace(".", ",")}%`;
  if (k.endsWith("_cents")) return money(v);
  if (typeof v === "boolean") return v ? "sim" : "não";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return when(v, tz);
  if (Array.isArray(v)) return v.map((x) => PERM[String(x)] ?? String(x)).join(", ") || "nenhuma";
  if (typeof v === "object") return "…";
  return String(v).slice(0, 80);
}

function when(iso: unknown, tz: string) {
  if (typeof iso !== "string") return "";
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
  })
    .format(new Date(iso))
    .replace(".", "");
}

const q = (s: string | null | undefined) => (s ? `“${s}”` : "");

/** Lista "campo: antes → depois" do que mudou. */
function changes(l: AuditLog, tz: string) {
  const a = l.details.antes ?? {};
  const d = l.details.depois ?? {};
  return Object.keys(d)
    .filter((k) => !SKIP.has(k) && !k.endsWith("_at"))
    .map((k) => `${FIELD[k] ?? k}: ${val(k, a[k], tz)} → ${val(k, d[k], tz)}`);
}

/** Frase principal + detalhes de um registro. */
export function describe(l: AuditLog, tz: string, maps: NameMaps): { text: string; extra: string[] } | null {
  const row = (l.details.depois ?? l.details.antes ?? {}) as Record<string, unknown>;
  const ap = l.entity === "appointments" && l.entity_id ? maps.appts.get(l.entity_id) : undefined;
  const ownCp = l.entity === "client_packages" && l.entity_id ? maps.clientPackages.get(l.entity_id) : undefined;
  const ownClient = l.entity === "clients" && l.entity_id ? maps.clients.get(l.entity_id) : undefined;
  const before = (l.details.antes ?? {}) as Record<string, unknown>;
  const after = (l.details.depois ?? {}) as Record<string, unknown>;
  const n = l.details.nomes ?? {};
  const id = (k: string) => (typeof row[k] === "string" ? (row[k] as string) : "");
  const cp = maps.clientPackages.get(id("client_package_id")) ?? ownCp;
  const cliente = n.cliente ?? maps.clients.get(id("client_id")) ?? cp?.client ?? ap?.client ?? ownClient ?? null;
  const servico = n.servico ?? maps.services.get(id("service_id")) ?? ap?.service ?? null;
  const pro = n.profissional ?? maps.pros.get(id("professional_id")) ?? ap?.pro ?? null;
  const pacote = n.pacote ?? cp?.name ?? maps.packages.get(id("package_id")) ?? null;
  const produto = n.produto ?? maps.products.get(id("product_id")) ?? (row.product_name as string | undefined) ?? null;
  const who = l.actor_label.replace(/ \(dono\)$/, "");
  const para = cliente ? ` para ${cliente}` : "";
  const com = pro ? ` com ${pro}` : "";
  const extra: string[] = [];
  const name = (row.name as string | undefined) ?? (before.name as string | undefined) ?? "";

  switch (l.entity) {
    case "appointments": {
      const what = `${servico ?? "horário"}${para}${com}`;
      const dia = ap ? ` · ${when(ap.starts_at, tz)}` : "";
      const deQuem = `o horário de ${cliente ?? "cliente"}: ${servico ?? "serviço"}${com}`;
      if (l.action === "criou" && row.extra_of)
        return {
          text: `${who} acrescentou ${servico ?? "um serviço"} no atendimento de ${cliente ?? "cliente"}${com} · ${when(row.starts_at, tz)}`,
          extra: [
            row.extra_inside ? "feito dentro do mesmo horário" : `horário estendido até ${when(row.ends_at, tz).slice(-5)}`,
            money(row.price_cents),
          ].filter(Boolean),
        };
      if (l.action === "apagou" && row.extra_of)
        return { text: `${who} tirou ${servico ?? "o serviço acrescentado"} do atendimento de ${cliente ?? "cliente"} (${when(row.starts_at, tz)})`, extra };
      if (l.action === "criou") return { text: `${who} agendou ${what} · ${when(row.starts_at, tz)}`, extra: notes(row) };
      if (l.action === "apagou") return { text: `${who} apagou o horário de ${cliente ?? "cliente"} (${when(row.starts_at, tz)})`, extra };
      // marcas internas (combo, confirmação do cliente): não viram registro
      const visible = Object.keys(after).filter((k) => !SKIP.has(k));
      if (!visible.length) return null;
      if (visible.every((k) => k === "client_confirmed_at"))
        return { text: `${cliente ?? "Cliente"} confirmou presença: ${servico ?? "horário"}${com}${ap ? ` · ${when(ap.starts_at, tz)}` : ""}`, extra };
      if ("starts_at" in after)
        return {
          text: `${who} remarcou ${what}: ${when(before.starts_at, tz)} → ${when(after.starts_at, tz)}`,
          extra: changes(l, tz).filter((t) => !t.startsWith("starts_at") && !t.startsWith("ends_at")),
        };
      if (after.status === "completed") return { text: `${who} marcou como atendido ${deQuem}${dia}`, extra: priceExtra(after) };
      if (after.status === "cancelled")
        return { text: `${who} desmarcou ${deQuem}${dia}`, extra: [after.cancel_reason ? `motivo: ${after.cancel_reason}` : ""].filter(Boolean) };
      if (after.status === "no_show") return { text: `${who} marcou falta de ${cliente ?? "cliente"}${servico ? ` (${servico})` : ""}`, extra };
      if (after.status === "confirmed") return { text: `${who} voltou para confirmado ${deQuem}${dia}`, extra };
      return { text: `${who} alterou o horário de ${cliente ?? "cliente"}${servico ? ` (${servico})` : ""}`, extra: changes(l, tz) };
    }
    case "clients":
      if (l.action === "criou") return { text: `${who} cadastrou o cliente ${name || "sem nome"}`, extra: row.phone ? [`WhatsApp ${row.phone}`] : [] };
      if (l.action === "apagou") return { text: `${who} excluiu o cliente ${name || before.phone}`, extra };
      if ("user_id" in after && Object.keys(after).every((k) => SKIP.has(k)))
        return after.user_id
          ? { text: `Cadastro de ${cliente ?? "cliente"} ligado a uma conta do app`, extra }
          : { text: `Cadastro de ${cliente ?? "cliente"} desligado da conta do app`, extra };
      if (!changes(l, tz).length) return null;
      return { text: `${who} alterou o cadastro de ${cliente ?? name ?? "cliente"}`, extra: changes(l, tz) };
    case "client_packages":
      if (l.action === "criou")
        return {
          text: `${who} vendeu o pacote ${q(name)}${para} · ${money(row.price_cents)}`,
          extra: [row.notes ? `combinado: ${row.notes}` : "", row.expires_at ? `vale até ${when(row.expires_at, tz).slice(0, 9)}` : ""].filter(Boolean),
        };
      if (after.status === "cancelled") return { text: `${who} cancelou o pacote ${q(cp?.name ?? name)}${para}`, extra };
      return { text: `${who} alterou o pacote ${q(cp?.name ?? name)}${para}`, extra: changes(l, tz) };
    case "client_package_items":
      return { text: `${who} ajustou o saldo do pacote ${q(pacote)}${para}${servico ? ` (${servico})` : ""}`, extra: changes(l, tz) };
    case "package_uses":
      if (l.action === "criou") return { text: `${who} registrou uma sessão do pacote ${q(pacote)}${para}${servico ? `: ${servico}` : ""}`, extra };
      if ("undone_at" in after) return { text: `${who} desfez uma sessão do pacote ${q(pacote)}${para}`, extra };
      break;
    case "package_requests":
      return {
        text:
          l.action === "criou"
            ? `${cliente ?? "Cliente"} pediu o pacote ${q(pacote)} pelo app`
            : `${who} ${after.status === "sold" ? "vendeu" : after.status === "declined" ? "recusou" : "respondeu"} o pedido de pacote ${q(pacote)}${para}`,
        extra,
      };
    case "packages":
      if (l.action === "criou") return { text: `${who} criou o pacote ${q(name)} · ${money(row.price_cents)}`, extra };
      if (l.action === "apagou") return { text: `${who} excluiu o pacote ${q(name)}`, extra };
      return { text: `${who} alterou o pacote ${q(name || pacote)}`, extra: changes(l, tz) };
    case "package_items":
      return { text: `${who} ${l.action === "apagou" ? "tirou" : "colocou"} ${servico ?? "um serviço"} no pacote ${q(pacote)}`, extra: changes(l, tz) };
    case "services":
      if (l.action === "criou") return { text: `${who} criou o serviço ${q(name)} · ${money(row.price_cents)} · ${row.duration_min} min`, extra };
      if (l.action === "apagou") return { text: `${who} excluiu o serviço ${q(name)}`, extra };
      return { text: `${who} alterou o serviço ${q(name || servico)}`, extra: changes(l, tz) };
    case "professional_services":
      return {
        text: `${who} ${l.action === "criou" ? "colocou" : l.action === "apagou" ? "tirou" : "ajustou"} ${servico ?? "um serviço"} ${l.action === "apagou" ? "da lista de" : "para"} ${pro ?? "profissional"}`,
        extra: l.action === "alterou" ? changes(l, tz) : [],
      };
    case "professionals":
      if (l.action === "criou") return { text: `${who} cadastrou o profissional ${name}`, extra };
      if (l.action === "apagou") return { text: `${who} excluiu o profissional ${name}`, extra };
      return { text: `${who} alterou o perfil de ${name || pro}`, extra: changes(l, tz) };
    case "working_hours": {
      const days = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
      const d = days[Number(row.weekday)] ?? "";
      const t = `${String(row.start_time ?? "").slice(0, 5)}–${String(row.end_time ?? "").slice(0, 5)}`;
      return {
        text: `${who} ${l.action === "apagou" ? "tirou" : "definiu"} o horário de ${pro ?? "profissional"} na ${d}: ${t}`,
        extra,
      };
    }
    case "working_day_overrides": {
      const t = `${String(row.start_time ?? "").slice(0, 5)}–${String(row.end_time ?? "").slice(0, 5)}`;
      const dd = String(row.day ?? "");
      const d = /^\d{4}-\d{2}-\d{2}$/.test(dd) ? `${dd.slice(8, 10)}/${dd.slice(5, 7)}` : "";
      return {
        text: `${who} ${l.action === "apagou" ? "tirou o horário especial" : "definiu horário especial"} de ${pro ?? "profissional"} em ${d}: ${t}`,
        extra,
      };
    }
    case "time_blocks":
      return {
        text: `${who} ${l.action === "apagou" ? "removeu a ausência" : "registrou ausência"} de ${pro ?? "profissional"}: ${when(row.starts_at, tz)} até ${when(row.ends_at, tz)}`,
        extra: row.reason ? [`motivo: ${row.reason}`] : [],
      };
    case "reviews":
      return {
        text: `${cliente ?? "Cliente"} avaliou: salão ${row.salon_rating ?? "?"}★${pro ? `, ${pro} ${row.professional_rating ?? "?"}★` : ""}`,
        extra: [row.comment ? `“${row.comment}”` : "", after.reply ? `resposta: ${after.reply}` : "", "hidden" in after ? (after.hidden ? "avaliação escondida" : "avaliação visível") : ""].filter(Boolean),
      };
    case "salon_members": {
      const pessoa = n.pessoa ?? pro ?? "alguém";
      if (l.action === "criou") return { text: `${who} deu acesso ao app para ${pessoa}`, extra };
      if (l.action === "apagou") return { text: `${who} tirou o acesso de ${pessoa}`, extra };
      if ("permissions" in after)
        return { text: `${who} mudou as permissões de ${pessoa}`, extra: [`agora: ${val("permissions", after.permissions, tz)}`] };
      return { text: `${who} alterou o acesso de ${pessoa}`, extra: changes(l, tz) };
    }
    case "salon_join_requests":
      return {
        text:
          l.action === "criou"
            ? `${row.name ?? "Alguém"} pediu para entrar na equipe`
            : `${who} ${after.status === "approved" ? "aprovou" : after.status === "declined" ? "recusou" : "respondeu"} o pedido de ${row.name ?? before.name ?? "alguém"} para entrar na equipe`,
        extra,
      };
    case "salons":
      return { text: `${who} alterou os dados do estabelecimento`, extra: changes(l, tz) };
    case "commission_payouts":
      return {
        text: `${who} ${l.action === "apagou" ? "apagou o pagamento" : "registrou pagamento"} de comissão de ${money(row.amount_cents)} para ${pro ?? "profissional"}`,
        extra: [row.method ? `forma: ${row.method}` : "", row.note ? `obs.: ${row.note}` : ""].filter(Boolean),
      };
    case "professional_commissions":
    case "service_commissions":
      return { text: `${who} ${l.action === "apagou" ? "tirou" : "definiu"} a comissão de ${pro ?? "profissional"}${servico ? ` para ${servico}` : ""}`, extra: changes(l, tz) };
    case "commission_adjustments": {
      const k = row.kind === "bonus" ? "bônus" : row.kind === "desconto" ? "desconto" : "vale";
      return {
        text: `${who} ${l.action === "apagou" ? "desfez" : "lançou"} ${k} de ${money(row.amount_cents)} para ${pro ?? "profissional"}`,
        extra: row.note ? [`obs.: ${row.note}`] : [],
      };
    }
    case "salon_commission_settings":
    case "house_service_commissions":
      return { text: `${who} ajustou a regra de comissão da casa${servico ? ` para ${servico}` : ""}`, extra: changes(l, tz) };
    case "products":
      if (l.action === "criou") return { text: `${who} cadastrou o produto ${q(name)}`, extra };
      if (l.action === "apagou") return { text: `${who} excluiu o produto ${q(name)}`, extra };
      return { text: `${who} alterou o produto ${q(name || produto)}`, extra: changes(l, tz) };
    case "stock_movements": {
      const k = String(row.kind ?? "");
      const qty = Math.abs(Number(row.quantity ?? 0));
      const verb = k === "venda" ? "vendeu" : k === "entrada" ? "deu entrada de" : k === "uso" ? "usou" : k === "perda" ? "registrou perda de" : "ajustou o estoque de";
      if (l.action === "apagou") return { text: `${who} desfez a movimentação de ${q(produto)} (${k})`, extra };
      return {
        text: `${who} ${verb} ${qty} × ${q(produto)}${k === "venda" && cliente ? ` para ${cliente}` : ""}${row.unit_price_cents ? ` · ${money(Number(row.unit_price_cents) * qty)}` : ""}`,
        extra: row.note ? [`obs.: ${row.note}`] : [],
      };
    }
    case "payments":
      return { text: `${who} ${l.action === "criou" ? "gerou" : "atualizou"} pagamento${para} · ${money(row.amount_cents)}`, extra: changes(l, tz) };
    case "appointment_payments": {
      const dia = typeof row.day === "string" ? ` (${row.day.slice(8, 10)}/${row.day.slice(5, 7)})` : "";
      const de = `${cliente ?? "cliente"}${com}${dia}`;
      if (l.action === "apagou") return { text: `${who} desfez a baixa do pagamento de ${de}`, extra: payExtra(before) };
      if (l.action === "alterou") return { text: `${who} corrigiu a baixa do pagamento de ${de}`, extra: changes(l, tz) };
      return { text: `${who} deu baixa no pagamento de ${de}`, extra: payExtra(row) };
    }
    case "payment_skips":
      return { text: `${who} marcou atendido e pulou a baixa do pagamento de ${cliente ?? "cliente"}${com}`, extra };
    case "deposit_rules":
      return { text: `${who} ${l.action === "apagou" ? "tirou" : "ajustou"} a regra de sinal${servico ? ` de ${servico}` : ""}`, extra: changes(l, tz) };
  }
  const verb = l.action === "criou" ? "criou" : l.action === "apagou" ? "apagou" : "alterou";
  return { text: `${who} ${verb} ${l.entity}`, extra: changes(l, tz) };
}

function notes(row: Record<string, unknown>) {
  return [row.price_cents ? money(row.price_cents) : "", row.notes ? `obs.: ${row.notes}` : ""].filter(Boolean);
}
/** "Pix R$ 50,00 + dinheiro R$ 30,00 · desconto R$ 8,00 (10%, cliente fiel) · caixinha R$ 10,00 (Pix)" */
function payExtra(r: Record<string, unknown>) {
  const m = (k: unknown) => METHOD[String(k)] ?? String(k);
  const out: string[] = [];
  if (r.free_reason) out.push(`não cobrado: ${FREE[String(r.free_reason)] ?? r.free_reason}`);
  else if (r.method1)
    out.push(
      [`${m(r.method1)} ${money(r.amount1_cents)}`, r.method2 ? `${m(r.method2)} ${money(r.amount2_cents)}` : ""]
        .filter(Boolean)
        .join(" + "),
    );
  if (Number(r.discount_cents) > 0)
    out.push(
      `desconto ${money(r.discount_cents)}${r.discount_pct ? ` (${String(r.discount_pct).replace(".", ",")}%)` : ""}${r.discount_reason ? ` · motivo: ${r.discount_reason}` : ""}`,
    );
  if (Number(r.tip_cents) > 0) out.push(`caixinha ${money(r.tip_cents)} (${m(r.tip_method)})`);
  if (r.note) out.push(`obs.: ${r.note}`);
  return out;
}
function priceExtra(after: Record<string, unknown>) {
  return after.price_cents ? [`valor: ${money(after.price_cents)}`] : [];
}
