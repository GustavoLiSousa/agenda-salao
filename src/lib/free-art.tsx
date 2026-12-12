import { ImageResponse } from "next/og";
import type { ReactNode } from "react";
import { parseHex } from "./brand";
import { ART_COLORS, type ArtColor, type ArtFormat, type ArtModel } from "./art-options";

export { isArtColor, isArtModel } from "./art-options";

export type ArtSalon = {
  name: string;
  slug: string;
  logo_url: string | null;
  brand_color?: string | null;
  brand_color_2?: string | null;
};
export type ArtEntry = {
  pro: { id: string; name: string; photo_url: string | null };
  /** horários de início, já formatados (09:00) */
  times: string[];
  /** faixas seguidas (09:00–11:30) */
  ranges: string[];
};
/** Vários dias numa arte só: para cada dia, as faixas livres de cada profissional. */
export type ArtWeekDay = { day: string; rows: { pro: ArtEntry["pro"]; ranges: string[] }[] };

function hexToRgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Mistura a cor com preto (0..1) para escurecer, sem depender de color-mix. */
function darken(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(c * (1 - amount));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function palette(color: ArtColor, salon: ArtSalon) {
  const c1 = parseHex(salon.brand_color);
  if (color === "salao" && c1) {
    const c2 = parseHex(salon.brand_color_2) ?? c1;
    return { stops: [darken(c1, 0.75), darken(c1, 0.35), c1, c2], accent: darken(c1, 0.35) };
  }
  const p = ART_COLORS.find((x) => x.id === color) ?? ART_COLORS[0];
  return { stops: [...p.stops], accent: p.accent };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Monta a arte (PNG) com os horários livres de um dia, no modelo escolhido. */
export function freeArt({
  salon,
  list,
  day,
  host,
  model = "etiquetas",
  color = "rosa",
  background = null,
  format = "feed",
  week = null,
  lastDay = null,
}: {
  salon: ArtSalon;
  list: ArtEntry[];
  day: string;
  /** com vários dias, a arte mostra um bloco por dia (o modelo escolhido não muda o desenho) */
  week?: ArtWeekDay[] | null;
  lastDay?: string | null;
  host: string;
  model?: ArtModel;
  color?: ArtColor;
  /** URL da foto que fica por baixo do degradê */
  background?: string | null;
  format?: ArtFormat;
}) {
  const W = 1080;
  const H = format === "story" ? 1920 : 1350;
  const tall = format === "story";
  const pal = palette(color, salon);
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("pt-BR", { ...o, timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
  const dayLabel =
    week && lastDay
      ? `${fmt(day, { day: "numeric" })}${day.slice(0, 7) === lastDay.slice(0, 7) ? "" : ` de ${fmt(day, { month: "short" }).replace(".", "")}`} a ${fmt(lastDay, { day: "numeric", month: "long" })}`
      : capitalize(fmt(day, { weekday: "long", day: "numeric", month: "long" }));
  const centered = model === "elegante";
  const maxPros = tall ? 7 : 5;
  const pros = list.slice(0, maxPros);
  const single = pros.length === 1 ? pros[0] : null;

  // Com foto, o degradê fica translúcido para a foto aparecer por baixo
  const alpha = background ? 0.78 : 1;
  const gradient = `linear-gradient(160deg, ${pal.stops
    .map((c, i) => `${hexToRgba(c, i === 0 ? Math.min(1, alpha + 0.12) : alpha)} ${Math.round((i / (pal.stops.length - 1)) * 100)}%`)
    .join(", ")})`;

  const logo = salon.logo_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={salon.logo_url}
      alt=""
      width={centered ? 150 : 130}
      height={centered ? 150 : 130}
      style={{ borderRadius: centered ? 999 : 32, objectFit: "cover", border: "4px solid rgba(255,255,255,0.6)" }}
    />
  ) : (
    <div
      style={{
        width: centered ? 150 : 130,
        height: centered ? 150 : 130,
        borderRadius: centered ? 999 : 32,
        background: "rgba(255,255,255,0.18)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 70,
        fontWeight: 800,
      }}
    >
      {salon.name.slice(0, 1).toUpperCase()}
    </div>
  );

  const header = centered ? (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
      {logo}
      <div style={{ display: "flex", fontSize: 30, letterSpacing: 8, textTransform: "uppercase", opacity: 0.85 }}>
        {salon.name}
      </div>
      <div style={{ display: "flex", fontSize: 92, fontWeight: 300, lineHeight: 1, letterSpacing: -1 }}>Horários livres</div>
      <div style={{ display: "flex", width: 120, height: 3, background: "rgba(255,255,255,0.7)", marginTop: 8 }} />
      <div style={{ display: "flex", fontSize: 36, opacity: 0.92 }}>{dayLabel}</div>
    </div>
  ) : (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
        {logo}
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 30, letterSpacing: 6, textTransform: "uppercase", opacity: 0.85 }}>
            {salon.name}
          </div>
          <div style={{ display: "flex", fontSize: 78, fontWeight: 800, lineHeight: 1.05 }}>Horários livres</div>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          marginTop: 40,
          alignSelf: "flex-start",
          padding: "14px 30px",
          borderRadius: 999,
          background: "white",
          color: pal.accent,
          fontSize: 38,
          fontWeight: 800,
        }}
      >
        {dayLabel}
      </div>
    </div>
  );

  const proLabel = (x: ArtEntry, big: boolean) => (
    <div style={{ display: "flex", alignItems: "center", gap: 18, justifyContent: centered ? "center" : "flex-start" }}>
      {big && x.pro.photo_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={x.pro.photo_url}
          alt=""
          width={96}
          height={96}
          style={{ borderRadius: 999, objectFit: "cover", border: "3px solid white" }}
        />
      )}
      <div style={{ display: "flex", fontSize: big ? 50 : 40, fontWeight: 700 }}>
        {big ? `com ${x.pro.name}` : x.pro.name}
      </div>
    </div>
  );

  const weekBody = week ? weekView(week, tall, pal.accent, centered) : null;

  const body = weekBody ? (
    weekBody
  ) : pros.length === 0 ? (
    <div style={{ display: "flex", fontSize: 44, opacity: 0.9, justifyContent: centered ? "center" : "flex-start" }}>
      Agenda cheia neste dia. Chama para outro dia!
    </div>
  ) : (
    <div style={{ display: "flex", flexDirection: "column", gap: single ? 30 : tall ? 40 : 30 }}>
      {pros.map((x) => (
        <div key={x.pro.id} style={{ display: "flex", flexDirection: "column", gap: single ? 26 : 14 }}>
          {proLabel(x, !!single)}
          {slotsFor(model, x, !!single, tall, pal.accent, pros.length)}
        </div>
      ))}
    </div>
  );

  return new ImageResponse(
    <div
      style={{
        width: W,
        height: H,
        display: "flex",
        position: "relative",
        color: "white",
        fontFamily: "sans-serif",
        background: `linear-gradient(160deg, ${pal.stops.join(", ")})`,
      }}
    >
      {background && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={background}
          alt=""
          width={W}
          height={H}
          style={{ position: "absolute", top: 0, left: 0, width: W, height: H, objectFit: "cover" }}
        />
      )}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: W,
          height: H,
          display: "flex",
          flexDirection: "column",
          padding: tall ? "110px 70px" : 70,
          background: gradient,
        }}
      >
        {header}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            marginTop: 50,
            marginBottom: 30,
            overflow: "hidden",
            justifyContent: centered || tall ? "center" : "flex-start",
          }}
        >
          {body}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "28px 30px",
            borderRadius: 36,
            background: centered ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.35)",
            border: centered ? "2px solid rgba(255,255,255,0.4)" : "none",
          }}
        >
          <div style={{ display: "flex", fontSize: 40, fontWeight: 800 }}>Agende pelo link</div>
          <div style={{ display: "flex", fontSize: 36, opacity: 0.9, marginTop: 6 }}>{`${host}/${salon.slug}`}</div>
        </div>
      </div>
    </div>,
    { width: W, height: H },
  );
}

/** Vários dias: um bloco por dia, com as faixas livres de cada profissional. Corta o que não cabe. */
function weekView(week: ArtWeekDay[], tall: boolean, accent: string, centered: boolean): ReactNode {
  const days = week.filter((d) => d.rows.some((r) => r.ranges.length));
  if (!days.length) {
    return (
      <div style={{ display: "flex", fontSize: 44, opacity: 0.9, justifyContent: centered ? "center" : "flex-start" }}>
        Agenda cheia nesses dias. Chama no WhatsApp!
      </div>
    );
  }
  const pros = new Map<string, ArtEntry["pro"]>();
  for (const d of days) for (const r of d.rows) if (r.ranges.length) pros.set(r.pro.id, r.pro);
  const single = pros.size === 1 ? [...pros.values()][0] : null;
  // espaço em pixels que sobra entre o topo e o "Agende pelo link"; o que não cabe vira "+ N dias"
  let budget = (tall ? 1150 : 660) - (single ? 100 : 0);
  const perRow = 3; // faixas por linha (o resto vira "+N"), para cada linha ter uma altura só
  const shown: { day: string; rows: { pro: ArtEntry["pro"]; ranges: string[] }[] }[] = [];
  let hidden = 0;
  for (const d of days) {
    const rows = d.rows.filter((r) => r.ranges.length);
    const cost = single ? 82 : Math.max(72, rows.length * 54) + 18;
    if (budget - cost < 0) {
      hidden = days.length - shown.length;
      break;
    }
    budget -= cost;
    shown.push({ day: d.day, rows });
  }
  const label = (d: string) => {
    const dt = new Date(`${d}T12:00:00Z`);
    const wd = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(dt).replace(".", "");
    const dm = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(dt);
    return { wd: wd.charAt(0).toUpperCase() + wd.slice(1), dm };
  };
  const chips = (ranges: string[], size: number) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, flex: 1 }}>
      {ranges.slice(0, perRow).map((r) => (
        <div
          key={r}
          style={{
            display: "flex",
            padding: "6px 16px",
            borderRadius: 999,
            background: "rgba(255,255,255,0.14)",
            border: "2px solid rgba(255,255,255,0.35)",
            fontSize: size,
            fontWeight: 700,
          }}
        >
          {r}
        </div>
      ))}
      {ranges.length > perRow && (
        <div style={{ display: "flex", alignItems: "center", fontSize: size - 4, opacity: 0.8 }}>{`+${ranges.length - perRow}`}</div>
      )}
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: single ? 12 : 18 }}>
      {single && (
        <div style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 8 }}>
          {single.photo_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={single.photo_url}
              alt=""
              width={84}
              height={84}
              style={{ borderRadius: 999, objectFit: "cover", border: "3px solid white" }}
            />
          )}
          <div style={{ display: "flex", fontSize: 46, fontWeight: 700 }}>{`com ${single.name}`}</div>
        </div>
      )}
      {shown.map((d) => {
        const l = label(d.day);
        const dayTag = (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              width: 120,
              padding: "6px 0",
              borderRadius: 20,
              background: "white",
              color: accent,
              flexShrink: 0,
            }}
          >
            <div style={{ display: "flex", fontSize: 22, fontWeight: 800, textTransform: "uppercase", letterSpacing: 2 }}>
              {l.wd}
            </div>
            <div style={{ display: "flex", fontSize: 28, fontWeight: 800, lineHeight: 1.1 }}>{l.dm}</div>
          </div>
        );
        return single ? (
          <div key={d.day} style={{ display: "flex", alignItems: "center", gap: 20 }}>
            {dayTag}
            {chips(d.rows[0].ranges, 30)}
          </div>
        ) : (
          <div key={d.day} style={{ display: "flex", alignItems: "center", gap: 20 }}>
            {dayTag}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minHeight: 72, justifyContent: "center" }}>
              {d.rows.map((r) => (
                <div key={r.pro.id} style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ display: "flex", width: 120, fontSize: 28, fontWeight: 700, flexShrink: 0, overflow: "hidden" }}>
                    {r.pro.name.split(/\s+/)[0]}
                  </div>
                  {chips(r.ranges, 26)}
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {hidden > 0 && (
        <div style={{ display: "flex", fontSize: 28, opacity: 0.85 }}>{`+ ${hidden} ${hidden === 1 ? "dia" : "dias"} com vaga no link`}</div>
      )}
    </div>
  );
}

/** Desenha os horários de um profissional no modelo escolhido. */
function slotsFor(model: ArtModel, x: ArtEntry, big: boolean, tall: boolean, accent: string, count: number): ReactNode {
  const limit = (n: number) => x.times.slice(0, tall ? Math.round(n * 1.5) : n);

  if (model === "lista") {
    // linhas cabem num espaço fixo: com mais profissionais, menos linhas para cada um
    const rows = x.ranges.slice(0, big ? (tall ? 12 : 8) : Math.max(1, Math.floor((tall ? 16 : 8) / count)));
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: big ? 14 : 8 }}>
        {rows.map((r) => (
          <div
            key={r}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: big ? "18px 30px" : "10px 24px",
              borderRadius: 20,
              background: "rgba(255,255,255,0.12)",
              borderLeft: "8px solid white",
            }}
          >
            <div style={{ display: "flex", fontSize: big ? 46 : 32, fontWeight: 800 }}>{r.replace("–", " às ")}</div>
            <div style={{ display: "flex", fontSize: big ? 28 : 22, letterSpacing: 3, textTransform: "uppercase", opacity: 0.8 }}>
              livre
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (model === "grade") {
    const list = limit(big ? 16 : 8);
    const size = big ? 216 : 104;
    return (
      <div style={{ display: "flex", flexWrap: "wrap", gap: big ? 20 : 12 }}>
        {list.map((t) => (
          <div
            key={t}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              width: size,
              height: big ? 150 : 76,
              borderRadius: big ? 28 : 18,
              background: "white",
              color: accent,
            }}
          >
            <div style={{ display: "flex", fontSize: big ? 54 : 30, fontWeight: 800 }}>{t}</div>
            {big && <div style={{ display: "flex", fontSize: 20, letterSpacing: 3, opacity: 0.7 }}>LIVRE</div>}
          </div>
        ))}
      </div>
    );
  }

  if (model === "turnos") {
    const hour = (t: string) => Number(t.slice(0, 2));
    const groups = [
      { label: "Manhã", list: x.times.filter((t) => hour(t) < 12) },
      { label: "Tarde", list: x.times.filter((t) => hour(t) >= 12 && hour(t) < 18) },
      { label: "Noite", list: x.times.filter((t) => hour(t) >= 18) },
    ].filter((g) => g.list.length);
    const per = big ? (tall ? 12 : 8) : 5;
    return (
      <div style={{ display: "flex", gap: 16 }}>
        {groups.map((g) => (
          <div
            key={g.label}
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              gap: big ? 10 : 4,
              padding: big ? "22px 24px" : "12px 18px",
              borderRadius: 26,
              background: "rgba(0,0,0,0.25)",
              border: "2px solid rgba(255,255,255,0.25)",
            }}
          >
            <div
              style={{ display: "flex", fontSize: big ? 30 : 22, letterSpacing: 4, textTransform: "uppercase", opacity: 0.8 }}
            >
              {g.label}
            </div>
            {big ? (
              g.list.slice(0, per).map((t) => (
                <div key={t} style={{ display: "flex", fontSize: 44, fontWeight: 800 }}>
                  {t}
                </div>
              ))
            ) : (
              <div style={{ display: "flex", fontSize: 28, fontWeight: 700, lineHeight: 1.3 }}>
                {g.list.slice(0, per).join("  ")}
              </div>
            )}
            {g.list.length > per && (
              <div style={{ display: "flex", fontSize: big ? 26 : 20, opacity: 0.8 }}>{`+${g.list.length - per}`}</div>
            )}
          </div>
        ))}
      </div>
    );
  }

  if (model === "elegante") {
    const list = limit(big ? 18 : 8);
    return (
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          fontSize: big ? 50 : 34,
          fontWeight: 300,
          lineHeight: 1.5,
          textAlign: "center",
        }}
      >
        {list.map((t, i) => (
          <div key={t} style={{ display: "flex", alignItems: "center" }}>
            <div style={{ display: "flex" }}>{t}</div>
            {i < list.length - 1 && <div style={{ display: "flex", margin: big ? "0 22px" : "0 14px", opacity: 0.6 }}>·</div>}
          </div>
        ))}
      </div>
    );
  }

  // etiquetas (modelo original)
  const list = limit(big ? 28 : 14);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: big ? 18 : 12 }}>
      {list.map((t) => (
        <div
          key={t}
          style={{
            display: "flex",
            padding: big ? "14px 26px" : "8px 16px",
            borderRadius: 999,
            background: "rgba(255,255,255,0.14)",
            border: "2px solid rgba(255,255,255,0.35)",
            color: "white",
            fontSize: big ? 40 : 28,
            fontWeight: 700,
          }}
        >
          {t}
        </div>
      ))}
    </div>
  );
}
