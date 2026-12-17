# OGG • Minha frequência

Site pessoal de Daniel Victor (@oggdann): a música que está tocando, as últimas ouvidas, playlists públicas, ranking do Spotify e mural de visitantes.

## Rodar

Node 22 ou superior. Execute `npm ci` e configure as variáveis de `.env.example` no ambiente do processo. `npm run dev` abre em localhost:3000; `npm test` executa os testes Node. A Vercel entrega `public/` e as funções de `api/`.

## Reprodução

A seleção manual de YouTube é respeitada: se não houver correspondência ou o vídeo falhar, o áudio anterior é pausado e aparece uma mensagem com a opção explícita de escolher Spotify. Apenas o modo Automático tenta Spotify como reserva. O player informa o nome da faixa selecionada, separadamente da faixa atual do proprietário. Eventos atrasados dos iframes anteriores não retomam a reprodução durante a troca.

O modo Automático tenta a mesma faixa no player oficial do YouTube, sem exigir conta do Spotify. O vídeo e os controles permanecem visíveis; o vídeo aparece na capa e os controles começam compactos, inclusive no celular. Recolher os controles não interrompe o som. Ao rolar depois de visualizar a capa, o mesmo iframe vira um miniplayer fixo: no canto, no PC, e um cartão no rodapé, no celular; ao voltar, ocupa a capa novamente, sem mover o iframe no DOM, recarregar o vídeo ou perder sua posição. O miniplayer tem controles visíveis e área de vídeo de pelo menos 200 × 200 px. A barra compacta fica oculta enquanto ele flutua, evitando duplicação. O botão de opções permite escolher outro player; fechar o miniplayer pausa explicitamente. Sair da aba ainda pausa o YouTube, que tenta retomar ao voltar se o visitante não tiver pausado. A entrada mobile não abre o miniplayer antes de o vídeo ser visto ou solicitado; o autoplay é tentado assim que visível, conforme o navegador permite. O Spotify é alternativa quando não há correspondência ou o vídeo está indisponível. Nunca são iniciados dois players ao mesmo tempo. Bloqueios de autoplay ainda podem exigir interação do visitante. O botão “Ativar som” e os controles oficiais permanecem disponíveis. No Spotify, a sessão do visitante determina reprodução completa ou prévia. Nenhuma credencial do proprietário é entregue ao visitante.

`YOUTUBE_API_KEY`, opcional e somente no servidor, habilita a busca automática de outras faixas. A busca vale só para músicas que o site já mostra: a atual, as 50 recentes, as do ranking e as de uma playlist pública do dono (`/api/video?track=…&playlist=…`); qualquer outra recebe `track_not_in_collection` e toca pelo Spotify. Configure uma chave de projeto Google Cloud com YouTube Data API v3 ativada, restrita a essa API, diretamente nas variáveis Secret da Vercel, em Production e Preview. Não cole chaves no código. Sem ela, apenas as correspondências verificadas em `lib/youtube.js` usam YouTube; as outras faixas continuam no Spotify. A busca tenta até três consultas progressivas, com até 50 resultados por consulta: título completo e artista, título principal e artista, depois título principal. A palavra “audio” não é obrigatória. Compara título, artista, álbum e duração; admite subtítulos ausentes e “Ao Vivo” omitido quando há evidência do mesmo álbum no canal do artista ou em áudio distribuído oficialmente. Rejeita covers, gravações de duração incompatível e vídeos restritos. Não é uma garantia de gravação idêntica. A busca pública é limitada à faixa atual e às 50 recentes do dono, com deduplicação de vídeos e requisições simultâneas; para após a primeira correspondência aceita. Resultados positivos duram até 24 horas no cache; buscas sem resultado duram cinco minutos no servidor e um minuto no navegador. Observe a cota diária da API; não há extração de áudio nem uso de APIs não oficiais.

Referências dos áudios de distribuição oficial verificados: [Hobby + Gestão Inteligente](https://www.youtube.com/watch?v=lQUvn6nFqq0), [Shotta Flow Remix](https://www.youtube.com/watch?v=PX0pgsOA_tA), [Self Esteem](https://www.youtube.com/watch?v=YIEjlOhzcbk), [Клетка](https://www.youtube.com/watch?v=XSsRrlM3tNg) e [Helena Beat](https://www.youtube.com/watch?v=FlBCUzGLce0).

“Acompanhar trocas” segue as mudanças de faixa; não promete sincronização exata de tempo. Escolher uma playlist ou uma faixa recente desativa esse acompanhamento. O visitante pode retomá-lo.

## Dados e permissões

O token do proprietário precisa de `user-read-currently-playing`, `user-read-recently-played`, `playlist-read-private` e `user-top-read`. As duas playlists de `lib/featured-playlists.js` aparecem primeiro; toda playlist criada pelo dono e marcada como pública no perfil entra sozinha em seguida (filtro `public === true` e ID do proprietário, até 50). Playlists privadas e dados como e-mail, país e assinatura não são publicados. `/api/playlist?id=` entrega as primeiras 50 faixas somente dessas playlists, e confere toda vez, inclusive nas duas escolhidas, que a playlist continua pública e do dono; na dúvida, recusa. `/api/biblioteca` informa em `availability.owned` se a lista das outras playlists veio agora (`ready`), de uma cópia salva (`stale`) ou falhou; nesse caso a página mantém as que já mostrava. O código aceita o formato atual da Web API (`items`) e o anterior (`tracks`) e não depende de campos removidos, como seguidores e popularidade.

As respostas públicas usam cache curto na CDN; tokens são reutilizados em instâncias aquecidas até a expiração. Falhas de autorização e indisponibilidade não fingem que o proprietário está offline. As chamadas têm timeout, repetição limitada para 401 e espera para 429. Os segredos ficam nas variáveis Secret da Vercel, nunca no repositório.

O logo orbital original está em `public/assets/ogg-orbital.png`; a página usa a versão leve `ogg-orbital.webp`, e `compartilhar.jpg` é a imagem dos links compartilhados.

O iframe API oficial do Spotify usa avaliação dinâmica de JavaScript. A CSP permite `unsafe-eval` para compatibilidade com esse SDK, mantém scripts inline bloqueados e restringe as origens de scripts. Nenhum HTML de metadados é injetado na página.

A autorização adicional do proprietário usa chave temporária de configuração, estado OAuth assinado, cookie HttpOnly e vínculo com o ID do perfil original. O resultado é criptografado para uma chave privada que não é publicada. Não há endpoint público de troca de credenciais do site.

O player do Spotify oferece “Entrar no Spotify” em uma nova aba na página oficial, com a faixa selecionada como destino, e “Já entrei · tentar novamente” para recriar o Embed e tentar a reprodução automática com a sessão do visitante. O site não coleta senhas nem usa a autorização do proprietário para o login dos visitantes. Fazer login não garante reprodução completa: conta, navegador, DRM e disponibilidade continuam sendo definidos pelo Spotify.

A faixa atual informa também a playlist de origem quando o contexto do Spotify é uma playlist e a API confirma que ela é pública. O bloco mostra nome e link para a página oficial. Contextos privados, indisponíveis e reprodução sem playlist não são publicados; falhas ao consultar essa informação não interrompem a faixa atual.

## Visual

A página é o cartaz da música atual. `coverPalette()` lê as cores da capa e define `--tone` (palco), `--glow` (luz), `--bg`, `--accent` e `--secondary`; os testes garantem contraste de texto em qualquer cor. Cartões de playlists usam a cor da própria capa e, quando ela é preto e branco, seguem a música atual. O título usa a fonte variável Anybody: `layoutPoster()` divide as linhas e estica ou estreita as letras para ocupar a mesma largura. A estrela do logo dá uma volta na órbita por música, conforme a posição no Spotify do dono; com o player do visitante tocando, dá para arrastá-la para avançar ou voltar. Quando nada está tocando, o palco mostra a última faixa ouvida, com horário e botão para ouvir. Quando o visitante escolhe outra música ou playlist, ela ocupa o palco; a linha de cima continua dizendo o que o dono está ouvindo, e o botão "Ouvir junto" volta para o som dele.

As capas seguem as diretrizes do Spotify: inteiras, sem desfoque, corte, rotação ou elementos por cima, com link para o Spotify. O modo palco (botão no topo ou toque na capa) deixa só a música na tela; Esc sai.

O movimento fica em `public/motion.js`, carregado antes de `app.js` e sem bibliotecas externas. Ele desenha o fundo em WebGL com quatro cores da capa (a troca de música espalha a cor nova a partir da capa ou do toque), as letras que reagem ao mouse ou dedo, a órbita e o carrossel das últimas tocadas, cuja capa da frente muda a cor da página. O site funciona sem esse arquivo, e sem WebGL usa um degradê com as mesmas cores. Aparelhos lentos recebem uma versão mais leve, e o desenho para com a aba escondida.

O padrão segue a preferência de redução de movimento do sistema. O Windows liga essa preferência quando a pessoa desliga as animações ou escolhe "melhor desempenho" nos efeitos visuais; por isso o topo mostra o botão "Ligar movimento" nesses aparelhos. A escolha do visitante fica salva no navegador dele.

As estatísticas vêm somente da Web API oficial do Spotify, consultada pelas funções do site na Vercel. Nenhum componente, script, serviço ou comando é instalado ou executado no computador pessoal do proprietário. A faixa atual acompanha a conta do Spotify, independentemente de qual aparelho estiver tocando.

O ranking usa `user-top-read` nos três períodos oficiais: 4 semanas (`short_term`), 6 meses (`medium_term`) e 1 ano (`long_term`). Os dois últimos são pedidos só quando o visitante escolhe (`/api/estatisticas?periodo=semestre|ano`). O total de minutos ouvidos não é disponibilizado pela API e não é estimado.

O mural em `/api/presenca` usa OAuth Spotify com PKCE, estado assinado, cookies Secure/HttpOnly e CSRF nas alterações. O visitante confirma antes de publicar nome, foto e link; pode remover a própria presença e sair. Tokens do visitante não são persistidos e nunca substituem o refresh token do proprietário. São exibidos os últimos 30 dias, até 30 perfis. A repetição de uma marca é limitada a uma atualização por 15 minutos.

O login de presença usa `show_dialog=true` para que o Spotify mostre a autorização e a conta usada, em vez de devolver o visitante automaticamente ao site. A sessão confirmada mostra nome e foto, com opção de conferir/trocar a conta no provedor. As leituras de sessão usam `no-store`; restaurar a página pelo histórico revalida a sessão. Resultados de login são consumidos uma vez, e uma sessão válida tem prioridade sobre mensagens antigas de recusa. Um resultado de callback concluído sem cookie de sessão é distinguido de um HTTP403 do perfil. O site não identifica qual conta está aberta em outro navegador e não transfere credenciais entre navegadores.

O app Spotify permanece em Development Mode: somente contas autorizadas na lista do Spotify podem concluir o login (limite atual de cinco usuários). O site avisa que o acesso está em testes e explica a recusa; não promete login público irrestrito. A liberação para um público maior depende da aprovação de quota do Spotify, fora do controle deste código.

## Renovar o Spotify a cada 6 meses

O Spotify encerra a autorização do dono 180 dias depois do login, e o uso não renova esse prazo. Preencha `SPOTIFY_AUTHORIZED_AT` (AAAA-MM-DD) na Vercel com o dia da autorização: o criador conectado vê a data de vencimento no mural e um alerta nos últimos 30 dias. Visitantes não recebem essa informação.

Para reconectar, sem trocar o Client Secret:

1. Execute `node tools/reconectar.mjs preparar`. Ele cria a pasta `.reconexao`, que fica fora do Git.
2. Copie o conteúdo de `1-variaveis-para-vercel.txt` para as variáveis de Production na Vercel e faça um novo deploy.
3. Em até 2 horas, abra o link do arquivo 2, autorize com a conta do OGG e cole o código exibido no arquivo 3.
4. Execute `node tools/reconectar.mjs abrir`. Copie o conteúdo do arquivo 4 para a Vercel e faça um novo deploy.
5. Apague a pasta `.reconexao` e as três variáveis `OGG_SETUP_*` da Vercel.

O acesso do criador fica em `/criador` e não tem link na página pública.
