/**
 * Separa as falhas do navegador que NÃO são defeito do app:
 * - "versao": o app foi atualizado enquanto a página estava aberta (o botão chamou uma
 *   função que só existia na versão antiga). Resolve recarregando a página.
 * - "conexao": a internet caiu ou oscilou no meio do pedido. Resolve tentando de novo.
 * Essas duas não vão para o relatório de falhas do administrador.
 */
export type ErrorKind = "versao" | "conexao" | null;

export function classifyError(err: unknown): ErrorKind {
  const e = err as { name?: string; message?: string } | null | undefined;
  const name = e?.name ?? "";
  const msg = String(e?.message ?? err ?? "");
  if (
    name === "UnrecognizedActionError" ||
    name === "ChunkLoadError" ||
    /Server Action .* was not found on the server/i.test(msg) ||
    /Loading (CSS )?chunk .* failed/i.test(msg) ||
    /Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(msg)
  )
    return "versao";
  if (
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    // "network error": Chrome quando a internet cai no meio da resposta (leitura do corpo);
    // "The Internet connection appears to be offline" / "A network error occurred": Safari
    /^(TypeError: )?(Failed to fetch|Load failed|network error|fetch failed|NetworkError when attempting to fetch resource\.?|Network request failed|The network connection was lost\.?|The Internet connection appears to be offline\.?|A network error occurred\.?)$/i.test(
      msg.trim(),
    )
  )
    return "conexao";
  return null;
}

const RELOAD_KEY = "agenda-recarregou-versao";

/**
 * Recarrega a página para pegar a versão nova do app. Só uma vez a cada 30 s,
 * para nunca ficar recarregando sem parar. Devolve false se não recarregou.
 */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    // sem sessionStorage (aba anônima antiga): recarrega mesmo assim
  }
  window.location.reload();
  return true;
}
