-- Agendar exige conta: o app só chama book_as_guest com o cliente logado.
-- Aqui o banco também passa a recusar chamadas de quem não entrou (anon),
-- para ninguém agendar sem login chamando a API direto.
-- Rodar DEPOIS de publicar a versão do app que pede login para agendar.
revoke execute on function public.book_as_guest(uuid, uuid, timestamptz, text, text) from public, anon;
grant execute on function public.book_as_guest(uuid, uuid, timestamptz, text, text) to authenticated;
