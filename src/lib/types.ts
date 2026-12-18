// Tipos das tabelas principais (espelham supabase/migrations).

export type Salon = {
  id: string;
  slug: string;
  name: string;
  whatsapp: string | null;
  address: string | null;
  /** ponto no mapa (para "salões perto de você"); vazio até o dono marcar */
  latitude?: number | null;
  longitude?: number | null;
  instagram: string | null;
  logo_url: string | null;
  cover_url?: string | null;
  timezone: string;
  /** desde quando o salão controla a baixa do pagamento (vazio = SQL da baixa não rodou) */
  baixa_desde?: string | null;
  cancel_min_hours: number;
  inactive_after_days: number;
  loyalty_visits: number | null;
  loyalty_reward: string | null;
  // marca própria (plano Premium)
  brand_color?: string | null;
  brand_color_2?: string | null;
  hide_platform_brand?: boolean;
  welcome_text?: string | null;
  custom_domain?: string | null;
  custom_domain_status?: "pendente" | "ativo" | null;
  // automações (tela Automações)
  auto_reminders?: boolean;
  auto_waitlist?: boolean;
  auto_return?: boolean;
  return_days_first?: number;
  return_days_second?: number | null;
  return_coupon?: string | null;
  auto_nps?: boolean;
  google_review_url?: string | null;
  auto_recovery?: boolean;
  // agendar sem login (Ajustes): só nome e WhatsApp
  guest_booking?: boolean;
  guest_max_open?: number;
  /** agendar para mais alguém: pessoas a mais por vez (0 = desligado) */
  party_max?: number;
  // comodidades e formas de pagamento (Ajustes)
  amenities?: string[] | null;
  parking?: "nao" | "gratis" | "pago" | null;
  parking_note?: string | null;
  payment_methods?: string[] | null;
  amenities_note?: string | null;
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
  /** Orientações de preparo / contraindicação mostradas ao cliente ao agendar. */
  prep_notes?: string | null;
  /** O cliente precisa marcar que leu as orientações para confirmar. */
  prep_confirm?: boolean;
};

export type AppointmentStatus =
  | "confirmed"
  | "completed"
  | "cancelled"
  | "no_show";
