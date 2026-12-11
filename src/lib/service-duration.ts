import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/** Um horário futuro do serviço e como ele fica com o novo tempo. */
export type DurationChange = {
  id: string;
  starts_at: string;
  old_ends_at: string;
  new_ends_at: string;
  client_name: string | null;
  professional_name: string | null;
  /** Encostaria em outro atendimento (do mesmo profissional ou do mesmo cliente): fica como está. */
  clash: { starts_at: string; client_name: string | null } | null;
  /** Passa a entrar num bloqueio/intervalo do profissional (só aviso, o tempo é aplicado). */
  hitsBlock: boolean;
};

type Row = {
  id: string;
  professional_id: string;
  client_id: string;
  starts_at: string;
  ends_at: string;
  clients: { name: string | null } | null;
  professionals: { name: string | null } | null;
};

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

/**
 * Horários marcados daqui para frente com este serviço, e como ficam com o tempo atual do serviço.
 * Não entram: os que já passaram ou já começaram, os desmarcados/realizados, e os profissionais
 * que têm um tempo próprio para o serviço (esses não mudam com o tempo do serviço).
 */
export async function planDurationChange(supabase: Db, salonId: string, serviceId: string) {
  const { data: svc } = await supabase
    .from("services")
    .select("id, name, duration_min")
    .eq("id", serviceId)
    .eq("salon_id", salonId)
    .maybeSingle<{ id: string; name: string; duration_min: number }>();
  if (!svc) return null;

  const now = new Date().toISOString();
  const [{ data: appts }, { data: own }] = await Promise.all([
    supabase
      .from("appointments")
      .select("id, professional_id, client_id, starts_at, ends_at, clients(name), professionals(name)")
      .eq("salon_id", salonId)
      .eq("service_id", serviceId)
      .eq("status", "confirmed")
      .gt("starts_at", now)
      .order("starts_at")
      .limit(500)
      .returns<Row[]>(),
    supabase
      .from("professional_services")
      .select("professional_id")
      .eq("service_id", serviceId)
      .not("duration_min", "is", null)
      .returns<{ professional_id: string }[]>(),
  ]);
  const ownTime = new Set((own ?? []).map((o) => o.professional_id));
  const minutes = svc.duration_min * 60_000;
  const todo = (appts ?? []).filter(
    (a) => !ownTime.has(a.professional_id) && Date.parse(a.ends_at) - Date.parse(a.starts_at) !== minutes,
  );
  if (!todo.length) return { service: svc, changes: [] as DurationChange[] };

  // vizinhos: outros atendimentos e bloqueios no período que pode ser afetado
  const from = todo[0].starts_at;
  const until = new Date(Math.max(...todo.map((a) => Date.parse(a.starts_at) + Math.max(minutes, Date.parse(a.ends_at) - Date.parse(a.starts_at))))).toISOString();
  const pros = [...new Set(todo.map((a) => a.professional_id))];
  const clients = [...new Set(todo.map((a) => a.client_id))];
  const [{ data: others }, { data: blocks }] = await Promise.all([
    supabase
      .from("appointments")
      .select("id, professional_id, client_id, starts_at, ends_at, clients(name)")
      .eq("salon_id", salonId)
      .eq("status", "confirmed")
      .lt("starts_at", until)
      .gt("ends_at", from)
      .or(`professional_id.in.(${pros.join(",")}),client_id.in.(${clients.join(",")})`)
      .returns<Omit<Row, "professionals">[]>(),
    supabase
      .from("time_blocks")
      .select("professional_id, starts_at, ends_at")
      .in("professional_id", pros)
      .lt("starts_at", until)
      .gt("ends_at", from)
      .returns<{ professional_id: string; starts_at: string; ends_at: string }[]>(),
  ]);

  const changes: DurationChange[] = todo.map((a) => {
    const start = Date.parse(a.starts_at);
    const end = start + minutes;
    const oldEnd = Date.parse(a.ends_at);
    const clash =
      (others ?? []).find(
        (o) =>
          o.id !== a.id &&
          (o.professional_id === a.professional_id || o.client_id === a.client_id) &&
          overlaps(start, end, Date.parse(o.starts_at), Date.parse(o.ends_at)),
      ) ?? null;
    // só avisa do bloqueio quando o novo tempo entra nele (se já estava dentro antes, nada muda)
    const hitsBlock = (blocks ?? []).some(
      (b) =>
        b.professional_id === a.professional_id &&
        overlaps(start, end, Date.parse(b.starts_at), Date.parse(b.ends_at)) &&
        !overlaps(start, oldEnd, Date.parse(b.starts_at), Date.parse(b.ends_at)),
    );
    return {
      id: a.id,
      starts_at: a.starts_at,
      old_ends_at: a.ends_at,
      new_ends_at: new Date(end).toISOString(),
      client_name: a.clients?.name ?? null,
      professional_name: a.professionals?.name ?? null,
      clash: clash ? { starts_at: clash.starts_at, client_name: clash.clients?.name ?? null } : null,
      hitsBlock,
    };
  });
  return { service: svc, changes };
}
