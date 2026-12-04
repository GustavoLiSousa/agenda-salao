import { redirect } from "next/navigation";

/** "Meus números" agora fica dentro de Relatórios, na aba "Meus ganhos". */
export default async function MeusNumerosPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const q = new URLSearchParams(await searchParams).toString();
  redirect(`/painel/relatorios/ganhos${q ? `?${q}` : ""}`);
}
