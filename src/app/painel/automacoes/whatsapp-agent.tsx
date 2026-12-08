import { Button, Card, Field, Notice } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";
import { saveWhatsAppAgent } from "./actions";

export type AgentStatus = {
  enabled: boolean;
  verify_token: string;
  has_app_secret: boolean;
  meta_connected: boolean;
  /** só a partir do SQL da fase 10 */
  provider?: string | null;
};

function Step({ n, title, done, open, children }: { n: number; title: string; done?: boolean; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group rounded-xl border border-stone-200 dark:border-stone-800">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
            done ? "bg-emerald-600 text-white" : "bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-100"
          }`}
        >
          {done ? "✓" : n}
        </span>
        <span className="flex-1 font-medium">{title}</span>
        <span aria-hidden className="text-stone-400 transition group-open:rotate-90">›</span>
      </summary>
      <div className="flex flex-col gap-3 px-3 pb-3 text-sm text-stone-600 dark:text-stone-300">{children}</div>
    </details>
  );
}

function Copy({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-stone-500">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-lg bg-stone-100 px-2.5 py-1.5 text-xs dark:bg-stone-800">{value}</code>
        <CopyButton text={value} label="Copiar" />
      </div>
    </div>
  );
}

/**
 * Atendente no WhatsApp: a cliente manda mensagem para o número do salão e
 * recebe uma resposta só, com o link pessoal que abre o assistente de agenda
 * já com a conta dela. Passo a passo para o dono configurar no app da Meta.
 */
export function WhatsAppAgent({
  status,
  webhookUrl,
  allowed,
  qrMode,
}: {
  status: AgentStatus | null;
  webhookUrl: string;
  allowed: boolean;
  /** WhatsApp por QR code: só liga/desliga, sem passos na Meta */
  qrMode: boolean;
}) {
  if (qrMode && status) return <QrAgent status={status} allowed={allowed} />;
  return (
    <Card className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-lg font-semibold">Atendente no WhatsApp</h2>
        <p className="text-sm text-stone-500">
          A cliente manda qualquer mensagem para o WhatsApp do salão e recebe na hora uma resposta só, com &quot;Bom dia&quot;,
          &quot;Boa tarde&quot; ou &quot;Boa noite&quot; e um link pessoal. O link abre o salão já com a conta dela e guia passo a
          passo: serviço, profissional, dia e horário, até confirmar. Sem conversa fora do assunto. O link vale uma vez, por 30
          minutos. A cliente também pode agendar direto pelo app, como sempre.
        </p>
      </div>
      {!allowed && (
        <Notice>
          O atendente faz parte dos planos mais completos e pode ser contratado à parte nos outros. Fale com o suporte para
          liberar.
        </Notice>
      )}
      {!status ? (
        <Notice kind="error">O atendente ainda não foi ativado no banco de dados. Peça ao suporte para rodar o SQL da atualização.</Notice>
      ) : (
        <>
          {status.enabled && (
            <Notice kind="success">Atendente ligado. Mande um &quot;oi&quot; de outro celular para o número do salão para testar.</Notice>
          )}
          <div className="flex flex-col gap-2">
            <Step n={1} title="Conectar o número pela API oficial (Meta)" done={status.meta_connected} open={!status.meta_connected}>
              <p>
                Use o cartão &quot;WhatsApp do salão&quot; logo acima, na opção <b>API oficial do WhatsApp (Meta)</b>. É o mesmo
                número que envia os lembretes. A Meta permite usar o número no app WhatsApp Business e na API ao mesmo tempo.
              </p>
            </Step>
            <Step n={2} title="Copiar a chave secreta do app da Meta" done={status.has_app_secret} open={status.meta_connected && !status.has_app_secret}>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  Entre em <b>developers.facebook.com</b> › <b>Meus apps</b> e abra o app que você criou para o WhatsApp.
                </li>
                <li>
                  No menu da esquerda: <b>Configurações do app</b> › <b>Básico</b>.
                </li>
                <li>
                  Em <b>Chave secreta do aplicativo</b>, toque em <b>Mostrar</b>, confirme sua senha e copie (são 32 letras e
                  números).
                </li>
                <li>Cole no passo 4, abaixo. Ela garante que só a Meta consegue falar com o atendente do seu salão.</li>
              </ol>
            </Step>
            <Step n={3} title="Ligar o webhook no app da Meta" open={status.meta_connected && status.has_app_secret && !status.enabled}>
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  No mesmo app: <b>WhatsApp</b> › <b>Configuração</b> › em <b>Webhook</b>, toque em <b>Editar</b>.
                </li>
                <li>Cole os dois valores abaixo e toque em <b>Verificar e salvar</b>.</li>
              </ol>
              <Copy label="URL de retorno de chamada" value={webhookUrl} />
              <Copy label="Token de verificação" value={status.verify_token} />
              <p>
                Depois, em <b>Campos do webhook</b>, toque em <b>Gerenciar</b> e marque <b>messages</b>.
              </p>
            </Step>
            <Step n={4} title="Ligar o atendente" done={status.enabled} open={status.meta_connected && !status.enabled}>
              <form action={saveWhatsAppAgent} className="flex flex-col gap-3">
                <Field
                  label="Chave secreta do aplicativo (App Secret)"
                  name="app_secret"
                  autoComplete="off"
                  placeholder={status.has_app_secret ? "Já salva. Cole outra só se quiser trocar." : "32 letras e números"}
                />
                <label className="flex items-center gap-3 rounded-xl border border-stone-200 p-3 dark:border-stone-800">
                  <input type="checkbox" name="enabled" defaultChecked={status.enabled} className="h-5 w-5 accent-emerald-600" />
                  <span className="font-medium">Responder as mensagens do WhatsApp com o link de agendamento</span>
                </label>
                <div>
                  <Button>Salvar atendente</Button>
                </div>
              </form>
            </Step>
          </div>
          <p className="text-xs text-stone-500">
            Na implantação a equipe da Agenda Inteligente ajuda você nesses passos. A Meta não cobra pela resposta a uma mensagem
            que a cliente mandou nas últimas 24 horas.
          </p>
        </>
      )}
    </Card>
  );
}

/** Com o WhatsApp ligado por QR code a resposta automática é só um botão. */
function QrAgent({ status, allowed }: { status: AgentStatus; allowed: boolean }) {
  const connected = status.provider === "qrcode";
  return (
    <Card className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-lg font-semibold">Resposta automática com o link</h2>
        <p className="text-sm text-stone-500">
          Quando alguém manda mensagem para o WhatsApp do salão, recebe na hora uma resposta só: &quot;Olá, Fulano! Boa tarde 👋&quot;
          e um link pessoal que abre o atendimento passo a passo (serviço, profissional, dia e horário). A mesma pessoa só recebe
          o link de novo depois de 6 horas, e o resto da conversa continua com você, no WhatsApp, normalmente.
        </p>
      </div>
      {!allowed && (
        <Notice>
          A resposta automática faz parte dos planos mais completos e pode ser contratada à parte nos outros. Fale com o suporte
          para liberar.
        </Notice>
      )}
      {!connected ? (
        <Notice>Conecte o WhatsApp do salão pelo QR code, logo acima, para ligar a resposta automática.</Notice>
      ) : (
        <form action={saveWhatsAppAgent} className="flex flex-col gap-3">
          <label className="flex items-center gap-3 rounded-xl border border-stone-200 p-3 dark:border-stone-800">
            <input type="checkbox" name="enabled" defaultChecked={status.enabled} className="h-5 w-5 accent-emerald-600" />
            <span className="font-medium">Responder quem chama o salão com o link de agendamento</span>
          </label>
          <div>
            <Button>Salvar</Button>
          </div>
          {status.enabled && (
            <p className="text-xs text-stone-500">Para testar, mande um &quot;oi&quot; de outro celular para o número do salão.</p>
          )}
        </form>
      )}
    </Card>
  );
}
