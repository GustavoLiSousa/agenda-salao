/** Planos que o administrador vende aos salões e os recursos que cada um libera. */

export type Plan = {
  key: string;
  name: string;
  tagline: string | null;
  price_month_cents: number;
  price_year_cents: number | null;
  setup_fee_cents: number;
  setup_includes: string | null;
  max_professionals: number | null;
  features: string[];
  highlight: boolean;
  active: boolean;
  sort_order: number;
};

export type SalonPlan = {
  plan_key: string | null;
  plan_name: string | null;
  status: string | null;
  next_due: string | null;
  all_access: boolean;
  features: string[];
  max_professionals: number | null;
};

type Feature = { key: string; label: string; desc: string; group: string; soon?: boolean };

/**
 * Catálogo de recursos. "soon" = ainda em construção: aparece nos planos como
 * "em breve" e passa a valer sozinho quando a tela ficar pronta.
 */
export const FEATURES: Feature[] = [
  // Agenda
  { key: "agenda", group: "Agenda", label: "Agenda online 24h", desc: "Cliente marca pelo link, sem ligar e sem esperar resposta." },
  { key: "app_instalavel", group: "Agenda", label: "App do salão no celular", desc: "Atalho com o logo do salão na tela do cliente, sem loja de apps." },
  { key: "lembretes", group: "Agenda", label: "Lembretes de horário", desc: "Aviso para o cliente e para o profissional, com Google Agenda." },
  { key: "preparo_previo", group: "Agenda", label: "Avisos de preparo", desc: "\"Vá sem maquiagem\", \"teste de mecha\": aviso na hora de agendar.", soon: true },
  { key: "multi_servicos", group: "Agenda", label: "Combo de serviços no mesmo dia", desc: "Mão, pé e sobrancelha em sequência, cruzando a agenda da equipe.", soon: true },
  { key: "confirmacao_ativa", group: "Agenda", label: "Confirmação anti-falta", desc: "Pedido de confirmação 24h e 2h antes, com botão Confirmar ou Reagendar.", soon: true },
  { key: "lista_espera", group: "Agenda", label: "Lista de espera", desc: "Desmarcou? Quem está na fila é avisado na hora para ocupar a vaga.", soon: true },
  // Clientes
  { key: "clientes", group: "Clientes", label: "Ficha de clientes", desc: "Histórico, frequência, aniversário e clientes sumidos." },
  { key: "fidelidade", group: "Clientes", label: "Cartão fidelidade", desc: "A cada X visitas, um prêmio." },
  { key: "avaliacoes", group: "Clientes", label: "Avaliações", desc: "Nota do salão e de cada profissional na página." },
  { key: "preferencias_cliente", group: "Clientes", label: "Preferências do cliente", desc: "Café ou água, conversa ou silêncio, alergias: aparece para o profissional.", soon: true },
  { key: "nps", group: "Clientes", label: "Pesquisa de satisfação", desc: "Nota 5 vai para o Google; nota baixa vira alerta para o dono.", soon: true },
  { key: "campanhas_retorno", group: "Clientes", label: "Campanha de retorno", desc: "Cliente sumido há 30/45 dias recebe convite ou cupom sozinho.", soon: true },
  { key: "carrinho_abandonado", group: "Clientes", label: "Agendamento abandonado", desc: "Começou e não terminou? Recebe uma mensagem oferecendo ajuda.", soon: true },
  // Gestão
  { key: "relatorios", group: "Gestão", label: "Relatórios completos", desc: "Faturamento, serviços, clientes e planilha para baixar." },
  { key: "comissoes", group: "Gestão", label: "Comissões da equipe", desc: "Porcentagem ou valor fixo, com extrato individual para cada profissional." },
  { key: "estoque", group: "Gestão", label: "Controle de estoque", desc: "Produtos à venda e aviso quando estiver acabando.", soon: true },
  { key: "pacotes", group: "Gestão", label: "Pacotes e combos", desc: "Venda de pacotes com saldo de sessões." },
  { key: "auditoria", group: "Gestão", label: "Auditoria", desc: "Quem mudou o quê e quando." },
  { key: "arte_horarios", group: "Gestão", label: "Arte de horários livres", desc: "Imagem pronta para postar no Instagram." },
  // Pagamentos
  { key: "sinal_pix", group: "Pagamentos", label: "Sinal por Pix", desc: "Serviços longos ou caros só confirmam com sinal pago.", soon: true },
  { key: "clube_assinatura", group: "Pagamentos", label: "Clube de assinatura", desc: "\"4 cortes por R$ 120\" com cobrança automática no cartão.", soon: true },
  // Marca e atendimento
  { key: "marca_propria", group: "Marca", label: "Marca própria", desc: "Cores do salão e sem a marca do sistema na página do cliente." },
  { key: "dominio_proprio", group: "Marca", label: "Endereço próprio", desc: "agendar.seusalao.com.br em vez do link do sistema." },
  { key: "agente_whatsapp", group: "Marca", label: "Atendente de IA no WhatsApp", desc: "Responde e marca horários sozinho no WhatsApp do salão.", soon: true },
  // Suporte
  { key: "suporte_chamados", group: "Suporte", label: "Suporte por chamado", desc: "Abra um chamado pelo app e acompanhe a resposta." },
  { key: "suporte_prioritario", group: "Suporte", label: "Suporte prioritário", desc: "Atendimento na frente da fila, pelo WhatsApp." },
];

export const FEATURE_KEYS = FEATURES.map((f) => f.key);
export const featureLabel = (k: string) => FEATURES.find((f) => f.key === k)?.label ?? k;
export const FEATURE_GROUPS = [...new Set(FEATURES.map((f) => f.group))];

/** O salão pode usar o recurso? Sem plano (ou em teste) libera tudo. */
export function hasFeature(plan: SalonPlan | null, key: string) {
  if (!plan || plan.all_access) return true;
  return plan.features.includes(key);
}

/** Menor plano (dos ativos) que libera o recurso, para mostrar no cadeado. */
export function cheapestPlanWith(plans: Pick<Plan, "name" | "features" | "sort_order">[], key: string) {
  return [...plans].sort((a, b) => a.sort_order - b.sort_order).find((p) => p.features.includes(key))?.name ?? null;
}

/** Preço do ano em quantos meses de mensalidade (para "2 meses grátis"). */
export function yearlyFreeMonths(p: Pick<Plan, "price_month_cents" | "price_year_cents">) {
  if (!p.price_year_cents || !p.price_month_cents) return 0;
  return Math.max(0, Math.round(12 - p.price_year_cents / p.price_month_cents));
}
