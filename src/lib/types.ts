// Tipos das tabelas principais (espelham supabase/migrations).

export type Salon = {
  id: string;
  slug: string;
  name: string;
  whatsapp: string | null;
  address: string | null;
  instagram: string | null;
  logo_url: string | null;
  cover_url?: string | null;
  timezone: string;
  cancel_min_hours: number;
  inactive_after_days: number;
  loyalty_visits: number | null;
  loyalty_reward: string | null;
  payments_enabled?: boolean;
  deposit_refund_hours?: number;
};

export type Professional = {
  id: string;
  salon_id: string;
  name: string;
  photo_url: string | null;
  bio: string | null;
  active: boolean;
  slot_step_min: number;
  release_mode: "rolling" | "weekly";
  release_days_ahead: number;
  release_weekday: number | null;
  release_time: string | null;
  release_weeks_ahead: number;
};

export type Service = {
  id: string;
  salon_id: string;
  name: string;
  description: string | null;
  category: string | null;
  price_cents: number;
  duration_min: number;
  return_every_days: number | null;
  active: boolean;
  image_url?: string | null;
  deposit_kind?: "fixed" | "percent" | null;
  deposit_value?: number | null;
};

/** Sinal que o serviço pede (mesma regra do banco: mínimo R$ 5,00). */
export function depositFor(
  s: Pick<Service, "deposit_kind" | "deposit_value">,
  priceCents: number,
  paymentsEnabled: boolean | undefined,
) {
  if (!paymentsEnabled || !s.deposit_kind || !s.deposit_value || priceCents <= 0) return null;
  let v = s.deposit_kind === "fixed" ? Math.min(s.deposit_value, priceCents) : Math.round((priceCents * s.deposit_value) / 100);
  if (v <= 0) return null;
  if (v < 500) {
    if (priceCents < 500) return null;
    v = 500;
  }
  return v;
}

export type AppointmentStatus =
  | "confirmed"
  | "completed"
  | "cancelled"
  | "no_show";
