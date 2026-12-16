# Como editar o catálogo da Mr.Sports

O catálogo da loja vem de uma folha de Google Sheets. Quando alteras a folha, a loja atualiza-se sozinha.

## 1. Criar a folha

Cria uma Google Sheet com a primeira linha exatamente assim (cabeçalhos, sem espaços extra):

| Coluna | O que significa | Exemplo |
|---|---|---|
| `id` | Número único da camisola (não repetir) | `1` |
| `nome` | Nome que aparece ao cliente | `Lisboa FC 24/25 Casa` |
| `clube` | Equipa ou marca da camisola | `Lisboa FC` |
| `categoria` | Só estas palavras: `Camisolas`, `Antigas`, `Crianca`, `Adulto`, `NBA` | `Camisolas` |
| `preco` | Preço normal, com vírgula | `16,50` |
| `preco_personalizada` | Preço com personalização. Deixa vazio se não houver | `20,00` |
| `tamanhos` | Tamanhos separados por `\|` | `S\|M\|L\|XL` |
| `imagem` | Link da foto (ou `img/nome.svg` para fotos guardadas no site) | `https://...` |
| `ativo` | `sim` aparece na loja, `nao` esconde a camisola | `sim` |

Dica: para os kits de criança usa tamanhos como `4\|6\|8\|10\|12`.

## 2. Fotos

1. Tira a foto da camisola e retira o fundo (site gratuito: remove.bg). Guarda em PNG.
2. Carrega a imagem para um sítio com link público (por exemplo Google Drive com partilha "qualquer pessoa com o link", ou Imgur).
3. Cola esse link na coluna `imagem`.

## 3. Publicar a folha como CSV

1. Na folha, vai a **Ficheiro → Partilhar → Publicar na Web**.
2. Em "Ligação", escolhe a folha certa e o formato **Valores separados por vírgulas (.csv)**.
3. Carrega em **Publicar** e copia o link que aparece.

## 4. Ligar à loja

Envia esse link ao Vicente para ele o colar na loja (constante `SHEET_URL`). Depois disso, qualquer alteração na folha aparece na loja sem mexer em código.

Cuidado: não mudes os nomes das colunas nem apagues a primeira linha.
