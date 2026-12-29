# jardim digital

Mapa mental minimalista de ideias. Cada ideia é um card com textos, links e imagens, e pode ter sub-ideias, que formam o mapa.

Site estático (HTML, CSS e JavaScript puro, sem build), feito para o GitHub Pages. O login e os dados ficam no [Supabase](https://supabase.com) (plano gratuito).

## Como usar

- **+ ideia** ou clique no centro: cria uma ideia principal.
- Clique numa ideia para abrir o card. Lá dá para:
  - escrever um título;
  - adicionar texto, link ou imagem;
  - criar sub-ideias.
- O **+** ao lado de cada ideia no mapa cria uma sub-ideia direto.
- **Colar** dentro do card:
  - um print: vira um bloco de imagem;
  - um link: vira um bloco de link.
- **Arrastar** imagens para o card também funciona.
- Ideia sem título e sem conteúdo some ao fechar o card.
- **Navegação:** arrastar move o mapa; roda do mouse ou pinça dão zoom; ⤢ enquadra tudo.
- **Organizar** (botão ao lado do zoom): tira os deslocamentos manuais e reacomoda o mapa sem nada sobreposto, cada sub-ideia junto do seu pai. A ordem entre irmãos segue a altura em que estavam. Por alguns segundos o botão vira **desfazer**.
- **Página de uma ideia:** dois cliques numa ideia (ou **ver só esta ↗** no card) abrem uma página só com ela e suas sub-ideias, com endereço próprio (`#/ideia/<id>`). A trilha no topo volta para os níveis acima; dois cliques no centro sobem um nível.
- **Mover uma ideia:** com o mouse (ou o dedo), arraste uma ideia e solte em cima ou bem perto de outra (um aviso perto do cursor mostra onde ela vai entrar); ela (com suas sub-ideias) vira sub-ideia dessa outra. Soltar no centro faz ela voltar a ser uma ideia principal. No card, a seção **fica dentro de → mover para…** faz o mesmo por busca. Se a cor da ideia vinha do pai antigo, ela passa a herdar a do novo.
- **Modo lista** (botão ao lado de + ideia): o jardim como pastas. Uma ideia com sub-ideias é uma pasta: tocar entra nela, e o **⋯** abre o card. Uma ideia sem sub-ideias abre o card direto. No topo da pasta fica a própria ideia (tocar abre o card dela), e a trilha do topo volta para os níveis acima. A busca acha qualquer ideia, em qualquer nível, pelo título ou pelo texto. O app lembra o último modo usado; no celular, o primeiro acesso já abre em lista.
- **Recolher ramos:** o botão ao lado de uma ideia com sub-ideias recolhe o ramo (fica **+N**, quantas ideias estão escondidas) ou volta a mostrar. No celular, o mapa abre mostrando só dois níveis; o resto fica recolhido até você abrir. O que você abre ou recolhe fica lembrado no aparelho.
- **Completas:** no card, **✓ completo** tira a ideia (com as sub-ideias dela) do mapa e da lista, mas ela não é apagada. O histórico aparece no card da ideia de cima, na seção **completas** (com a data), e no fim de cada pasta do modo lista. Ali dá para abrir uma ideia completa e **reabrir**.
- **Quadro** (botão do pincel no topo, endereço `#/quadro`): um quadro livre para desenhar e escrever, o canto criativo do jardim.
  - Ferramentas (barra da esquerda, com atalho no teclado): **selecionar e mover** (V), **arrastar o quadro** (H), **pincel** (B), **marca-texto** (M), **borracha** (E), **linha** (L), **seta** (A), **retângulo** (R), **círculo** (O) e **texto** (T).
  - Barra de cima (logo abaixo do topo): cor (12 cores ou qualquer outra no arco-íris), tamanho e, conforme a ferramenta, fonte do texto (**à mão**, **limpa**, **máquina**), estilos do texto e **preencher** para formas.
  - Estilos do texto, que se combinam: **negrito** (N, ctrl+B), *itálico* (I, ctrl+I), sublinhado (S, ctrl+U) e ~~riscado~~ (ab, ctrl+shift+X). Os atalhos funcionam enquanto se escreve.
  - **Ícones, logos e imagens** (botão da imagem, atalho I): uma busca por ícones e logos de marcas, com filtros **tudo**, **logos**, **ícones** e **emoji**. Tocar num resultado coloca no quadro. Vem do [Iconify](https://iconify.design) (gratuito, sem chave; palavras comuns em português são traduzidas para a busca). Ícones de uma cor só aceitam a cor escolhida; logos ficam com as cores originais.
  - Imagens próprias: **+ enviar imagem** no mesmo painel, colar um print (ctrl+V) ou arrastar um arquivo para o quadro. Na nuvem vão para o bucket `ideas`; no modo local ficam no aparelho.
  - Com um ícone ou imagem selecionado: o tamanho muda pela barra de cima e **baixar png** baixa só ele, em PNG com fundo transparente.
  - Com algo selecionado (ou um texto recém-escrito), mudar cor, tamanho ou fonte muda aquele elemento. Arrastar move; Delete apaga; dois cliques num texto editam.
  - Shift ao desenhar linha/seta trava em 45°; em retângulo/círculo deixa os lados iguais.
  - Navegação: arrastar o fundo com a seta, segurar espaço, botão do meio ou dois dedos movem o quadro; ctrl + roda ou pinça dão zoom.
  - Barra da direita: desfazer/refazer (ctrl+Z / ctrl+shift+Z), zoom, enquadrar tudo, trocar o fundo (quadro negro, lousa verde, papel), baixar como PNG e limpar.
  - Imagens apagadas do quadro saem também do Storage quando não dá mais para desfazer (ou na próxima vez que o quadro abrir).
  - Salva sozinho, na nuvem, e aparece igual em qualquer aparelho. Usa a tabela de `supabase/005-quadro.sql`; sem ela, o quadro vira um arquivo no bucket `ideas` (continua na nuvem). Se a nuvem cair, salva no aparelho e, quando ela volta, leva o que ficou no aparelho para a nuvem.
- **REF** (botão REF no topo, endereço `#/ref`): um mural preto só de imagens de referência, num grid ordenado mas com cada foto levemente torta e fora do lugar, algumas com fita adesiva. O "torto" de cada foto é fixo, não muda a cada visita.
  - **Categorias:** a REF abre nas categorias, cada uma um montinho com as primeiras fotos dela. **ALL** vem sempre primeiro e abre o mural inteiro, como antes. **+ nova categoria** cria uma (ex.: CASA). Dentro de uma categoria, o que você envia já entra nela; o **⋯** ao lado do nome renomeia ou apaga a categoria (as fotos continuam em ALL). Cada categoria tem endereço próprio (`#/ref/<id>`, ALL é `#/ref/all`).
  - A etiqueta no canto de cada foto marca em quais categorias ela está (pode estar em várias). Dentro de uma categoria, o × só tira a foto dela; em ALL, tira do mural.
  - Enviar (botão de envio ou U), colar um print (ctrl+V) ou arrastar arquivos para o mural. As novas entram no começo do grid.
  - Arrastar uma foto muda a ordem (no celular, segure um instante antes de arrastar). Tocar abre a imagem grande; as setas passam para a próxima.
  - Fotos maiores ou menores pelos botões da barra (ou + e −).
  - O × no canto (ou Delete) tira a imagem do mural; ctrl+Z desfaz por uns 20 segundos. Depois disso o arquivo é apagado do Storage também.
  - Salva sozinho, na nuvem, e aparece igual em qualquer aparelho. Usa a tabela de `supabase/006-ref.sql`; sem ela, a lista vira um arquivo no bucket `ideas` (continua na nuvem). Imagens que tinham ficado salvas só num aparelho vão para a nuvem na próxima vez que a REF abrir nele.
- **Sub-cores:** uma sub-ideia com a mesma cor do pai aparece num tom mais fraco, e o tom vai enfraquecendo a cada geração. Escolher outra cor recomeça com a cor cheia.

Sem o Supabase configurado, o app roda em **modo local**: os dados ficam só no navegador, e o selo "local" aparece no topo.

## Configurar o login (uma vez)

1. Crie um projeto em supabase.com.
2. Em **SQL Editor**, rode o conteúdo de `supabase/schema.sql`. Se o projeto já existia, rode só os arquivos numerados (`002-…`, `003-…`, `004-…`, `005-…`, `006-…`) que ainda não rodou. Ele cria as tabelas `ideas`, `boards` e `refs`, o bucket de imagens `ideas` e as regras de acesso, para que só o dono veja os próprios dados.
3. Em **Authentication → Sign In / Providers**, desative **Allow new users to sign up**. Assim ninguém mais consegue criar conta.
4. Em **Authentication → Users → Add user**, crie o seu usuário com **seu email** e o **código de acesso** que você escolher como senha (mínimo de 6 caracteres). Marque **Auto Confirm User**.
5. Em **Project Settings → API**, copie a **Project URL** e a chave **anon public** e cole em `js/config.js`:

```js
export const config = {
  supabaseUrl: 'https://SEU-PROJETO.supabase.co',
  supabaseAnonKey: 'SUA-CHAVE-ANON'
};
```

A chave anon é pública por natureza. Quem protege os dados são as regras do `schema.sql`.

No site, você entra uma vez em cada aparelho com seu email e o código. A sessão fica salva e é renovada sozinha, então você continua logado até clicar em sair.

## Publicar no GitHub Pages

1. Envie o projeto para um repositório no GitHub.
2. Em **Settings → Pages**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)`.
3. O site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

## Rodar localmente

```bash
python3 -m http.server 8000
```

Depois abra `http://localhost:8000`.

## Estrutura

```
index.html
css/app.css
js/main.js                   inicialização e ligação entre as partes
js/garden.js                 modelo das ideias (árvore, edição, salvamento)
js/map-layout.js             cálculo das posições do mapa
js/map-view.js               desenho do mapa, zoom e arrastar
js/card-view.js              card da ideia
js/list-view.js              modo lista (pastas e busca)
js/board-view.js             quadro de desenho e escrita
js/ref-view.js               mural de referências (REF)
js/blocks.js                 blocos de texto, link e imagem
js/image.js                  compressão de imagens antes do envio
js/auth.js                   login no Supabase
js/stores/local-store.js     armazenamento no navegador
js/stores/supabase-store.js  armazenamento no Supabase
supabase/schema.sql          banco, bucket e regras de acesso
```
