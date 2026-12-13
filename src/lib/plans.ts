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

type Feature = { key: string; label: string; desc: string; group: string; soon?: boolean; example?: string };

/**
 * Catálogo de recursos. "soon" = ainda em construção: aparece nos planos como
 * "em breve" e passa a valer sozinho quando a tela ficar pronta.
 */
export const FEATURES: Feature[] = [
  // Agenda
  { key: "agenda", group: "Agenda", label: "Agenda online 24h", desc: "Cliente marca pelo link, sem ligar e sem esperar resposta.", example: "A cliente abre o link do salão às 23h, escolhe \"Escova com a Ana\" para sábado às 10h e pronto: o horário já aparece na sua agenda." },
  { key: "app_instalavel", group: "Agenda", label: "App do salão no celular", desc: "Atalho com o logo do salão na tela do cliente, sem loja de apps.", example: "No primeiro acesso a cliente toca em \"Criar atalho\" e o logo do salão fica na tela do celular, ao lado do WhatsApp." },
  { key: "lembretes", group: "Agenda", label: "Lembretes de horário", desc: "Aviso para o cliente e para o profissional, com Google Agenda.", example: "Um dia antes chega: \"Oi, Júlia! Amanhã às 14h você tem Manicure com a Carla.\" O profissional também recebe o aviso." },
  { key: "preparo_previo", group: "Agenda", label: "Avisos de preparo", desc: "\"Vá sem maquiagem\", \"teste de mecha\": aviso na hora de agendar.", example: "Ao escolher \"Design de sobrancelha com henna\", a cliente lê: \"Venha sem maquiagem na região dos olhos\"." },
  { key: "multi_servicos", group: "Agenda", label: "Combo de serviços no mesmo dia", desc: "Mão, pé e sobrancelha em sequência, cruzando a agenda da equipe.", example: "Mão às 9h com a Carla, pé às 9h40 com a Bia e sobrancelha às 10h20 com a Ana, tudo marcado de uma vez." },
  { key: "confirmacao_ativa", group: "Agenda", label: "Confirmação anti-falta", desc: "Pedido de confirmação 24h e 2h antes, com botão Confirmar ou Reagendar.", example: "24h antes: \"Confirma sua escova amanhã às 10h?\" A cliente toca em Confirmar ou Reagendar, sem precisar ligar." },
  { key: "lista_espera", group: "Agenda", label: "Lista de espera", desc: "Desmarcou? Quem está na fila é avisado na hora para ocupar a vaga.", example: "Sábado está lotado e a Paula entra na fila. Alguém desmarca às 11h e a Paula recebe o aviso na hora para ficar com a vaga." },
  // Clientes
  { key: "clientes", group: "Clientes", label: "Ficha de clientes", desc: "Histórico, frequência, aniversário e clientes sumidos.", example: "Na ficha da Renata: veio 6 vezes, última há 52 dias, aniversário dia 12, prefere a profissional Ana." },
  { key: "fidelidade", group: "Clientes", label: "Cartão fidelidade", desc: "A cada X visitas, um prêmio.", example: "A cada 10 cortes, o 11º sai grátis. A cliente acompanha quantos faltam." },
  { key: "avaliacoes", group: "Clientes", label: "Avaliações", desc: "Nota do salão e de cada profissional na página.", example: "Depois do atendimento a cliente dá 5 estrelas para a Carla, e a nota aparece na página do salão." },
  { key: "preferencias_cliente", group: "Clientes", label: "Preferências do cliente", desc: "Café ou água, conversa ou silêncio, alergias: aparece para o profissional.", example: "Antes de atender, a profissional vê: \"Prefere café sem açúcar, gosta de silêncio, alergia a esmalte X\"." },
  { key: "nps", group: "Clientes", label: "Pesquisa de satisfação", desc: "Nota 5 vai para o Google; nota baixa vira alerta para o dono.", example: "Após o serviço a cliente dá nota 5 e é convidada a avaliar no Google. Se der nota 2, o dono recebe um alerta para resolver." },
  { key: "campanhas_retorno", group: "Clientes", label: "Campanha de retorno", desc: "Cliente sumido há 30/45 dias recebe convite ou cupom sozinho.", example: "A Marina não aparece há 45 dias e recebe: \"Sentimos sua falta! Volte esta semana com 10% de desconto.\"" },
  { key: "carrinho_abandonado", group: "Clientes", label: "Agendamento abandonado", desc: "Começou e não terminou? Recebe uma mensagem oferecendo ajuda.", example: "A cliente escolheu o serviço mas não finalizou. Uma hora depois recebe: \"Ficou alguma dúvida para agendar?\"" },
  // Gestão
  { key: "relatorios", group: "Gestão", label: "Relatórios completos", desc: "Faturamento, serviços, clientes e planilha para baixar.", example: "No fim do mês: R$ 18.400 faturados, Escova foi o serviço mais vendido, 32 clientes novas, e a planilha para baixar." },
  { key: "comissoes", group: "Gestão", label: "Comissões da equipe", desc: "Porcentagem ou valor fixo, com extrato individual para cada profissional.", example: "A Carla ganha 40% nos serviços e 10% nos produtos. Ela vê o próprio extrato e o dono vê quanto fica para o estabelecimento." },
  { key: "estoque", group: "Gestão", label: "Controle de estoque", desc: "Produtos à venda e aviso quando estiver acabando.", example: "O esmalte vermelho chegou a 2 unidades e o sistema avisa que está acabando." },
  { key: "pacotes", group: "Gestão", label: "Pacotes e combos", desc: "Venda de pacotes com saldo de sessões.", example: "A cliente compra \"4 escovas por R$ 180\" e a cada visita o saldo baixa sozinho: restam 3." },
  { key: "auditoria", group: "Gestão", label: "Auditoria", desc: "Quem mudou o quê e quando.", example: "\"Bruno remarcou o horário da Júlia de sábado 10h para 11h\", com dia e hora de quem mudou." },
  { key: "arte_horarios", group: "Gestão", label: "Arte de horários livres", desc: "Imagem pronta para postar no Instagram.", example: "Toque em \"Gerar arte\" e sai uma imagem com os horários livres de amanhã, pronta para o story." },
  // Pagamentos
  { key: "sinal_pix", group: "Pagamentos", label: "Sinal por Pix", desc: "Serviços longos ou caros só confirmam com sinal pago.", soon: true, example: "Mechas de 3 horas só ficam confirmadas depois que a cliente paga R$ 50 de sinal no Pix." },
  { key: "clube_assinatura", group: "Pagamentos", label: "Clube de assinatura", desc: "\"4 escovas por R$ 160\" com cobrança automática no cartão.", soon: true, example: "A cliente assina \"4 escovas por R$ 160 por mês\" e o cartão é cobrado todo mês automaticamente." },
  // Marca e atendimento
  { key: "marca_propria", group: "Marca", label: "Marca própria", desc: "Cores do salão e sem a marca do sistema na página do cliente.", example: "A página do cliente fica com as cores e o logo do salão, sem aparecer o nome do sistema." },
  { key: "dominio_proprio", group: "Marca", label: "Endereço próprio", desc: "agendar.seusalao.com.br em vez do link do sistema.", example: "Em vez do link do sistema, a cliente acessa agendar.studiobella.com.br." },
  { key: "agente_whatsapp", group: "Marca", label: "Atendente de IA no WhatsApp", desc: "Responde a cliente no WhatsApp do salão com um link que já abre a agenda com a conta dela.", example: "A cliente manda \"oi, tem horário sábado?\" no WhatsApp e recebe na hora um link que já abre a agenda do salão com ela logada." },
  // Suporte
  { key: "suporte_chamados", group: "Suporte", label: "Suporte por chamado", desc: "Abra um chamado pelo app e acompanhe a resposta.", example: "Algo não funcionou? Abra um chamado pelo app e acompanhe a resposta ali mesmo." },
  { key: "suporte_prioritario", group: "Suporte", label: "Suporte prioritário", desc: "Atendimento na frente da fila, pelo WhatsApp.", example: "Seu chamado passa na frente da fila e o atendimento é pelo WhatsApp." },
];

export const FEATURE_KEYS = FEATURES.map((f) => f.key);
export const featureLabel = (k: string) => FEATURES.find((f) => f.key === k)?.label ?? k;
export const FEATURE_GROUPS = [...new Set(FEATURES.map((f) => f.group))];

/**
 * O salão pode usar o recurso? Só o salão sem plano escolhido usa tudo.
 * Com plano escolhido vale o plano (mais os extras), mesmo durante o teste.
 */
export function hasFeature(plan: SalonPlan | null, key: string) {
  if (!plan || !plan.plan_key) return true;
  return plan.features.includes(key);
}

/** Endereço do painel -> recurso do plano que a tela usa. */
export const NAV_FEATURE: Record<string, string> = {
  "/painel/clientes": "clientes",
  "/painel/relatorios": "relatorios",
  "/painel/pacotes": "pacotes",
  "/painel/comissoes": "comissoes",
  "/painel/estoque": "estoque",
  "/painel/avaliacoes": "avaliacoes",
  "/painel/auditoria": "auditoria",
};

/** Menor plano (dos ativos) que libera o recurso, para mostrar no cadeado. */
export function cheapestPlanWith(plans: Pick<Plan, "name" | "features" | "sort_order">[], key: string) {
  return [...plans].sort((a, b) => a.sort_order - b.sort_order).find((p) => p.features.includes(key))?.name ?? null;
}

/** Preço do ano em quantos meses de mensalidade (para "2 meses grátis"). */
export function yearlyFreeMonths(p: Pick<Plan, "price_month_cents" | "price_year_cents">) {
  if (!p.price_year_cents || !p.price_month_cents) return 0;
  return Math.max(0, Math.round(12 - p.price_year_cents / p.price_month_cents));
}
