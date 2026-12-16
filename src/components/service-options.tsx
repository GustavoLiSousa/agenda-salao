import type { ReactNode } from "react";
import { serviceGroups } from "@/lib/service-order";

type Svc = { id: string; category?: string | null };

/** <option>s de serviço na ordem do link do cliente; com 2+ categorias, separa em grupos. */
export function ServiceOptions<T extends Svc>({ services, label }: { services: T[]; label: (s: T) => ReactNode }) {
  const groups = serviceGroups(services);
  const opts = (items: T[]) =>
    items.map((s) => (
      <option key={s.id} value={s.id}>
        {label(s)}
      </option>
    ));
  if (groups.length <= 1) return <>{opts(services)}</>;
  return (
    <>
      {groups.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {opts(g.items)}
        </optgroup>
      ))}
    </>
  );
}
