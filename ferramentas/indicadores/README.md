# Indicadores das bacias

Scripts que geram os dados da página pública `cbhto.org/indicadores` (pasta `assets/dados/indicadores/`). Usam apenas módulos nativos do Node.js 20 ou superior; não há `npm install`.

## Arquivos

- `fetcher.js`: busca as fontes (comitês do site, IDSC-BR, Atlas Brasil via Ipeadata, IBGE e SICONFI) e grava um cache fora do repositório, no arquivo indicado por `CACHE_INDICADORES` ou na pasta temporária do sistema.
- `aggregator.js`: cálculos por estado, comitê e município.
- `exportar-estatico.js`: grava os arquivos JSON e CSV lidos pela página.
- `atualizar.js`: faz tudo de uma vez. Busca, valida (139 municípios, 7 comitês, IDSC-BR em pelo menos 130 municípios, malha com 139 feições e cobertura das fontes complementares sem queda brusca) e só então substitui o conteúdo de `assets/dados/indicadores/`. Se a validação falhar, sai com código 1 e não altera nada. Se os dados não mudaram, mantém os arquivos publicados.

## Como usar

Na raiz do site:

```sh
node ferramentas/indicadores/atualizar.js
```

A busca leva alguns minutos. Para gravar em outra pasta, use `--destino <pasta>`.

## Atualização automática

O workflow `.github/workflows/atualizar-indicadores.yml` roda `atualizar.js` todo dia 5 e quando o administrador usa o botão "Atualizar dados agora" na aba Aprovações do painel. Se houver dados novos, ele faz o commit na `main` e o Cloudflare Pages publica o site em seguida. O botão do painel depende do secret `GITHUB_TOKEN_INDICADORES` no projeto `cbhto` do Cloudflare Pages.
