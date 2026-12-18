# Importação de ficha

Em **Fichas → Importar** dá para importar em **Markdown** (formato
humano, pensado para colar de uma conversa com IA ou escrever à mão) ou
em **JSON** (contrato estruturado, o mesmo da exportação de uma ficha).
Nos dois casos o app valida, mostra uma prévia e só grava na
confirmação, numa transação. Exercícios fora do catálogo viram
personalizados seus. A origem fica registrada na versão da ficha
(`import_markdown` ou `import_json`).

## Markdown

```markdown
# Nome da ficha

Objetivo: hipertrofia
Notas: readaptação nas 2 primeiras semanas

## A - Superiores

Foco: peito, costas e braços

- Supino reto | 4x8-12 | descanso 90s | RIR 2 | alt: Supino com halteres, Supino inclinado
- Remada curvada | 4x10 | descanso 90s

* Rosca direta | 3x12 | descanso 60s

- Prancha | 3x45s | descanso 60s
```

Regras:

- `# Nome` — título da ficha (obrigatório, um só).
- `Objetivo:` e `Notas:` — opcionais, antes das divisões. Dentro de uma
  divisão, `Notas:` vale para aquela divisão e `Foco:` descreve o foco.
- `## A - Superiores` — divisão com código (letra/palavra antes de `-`,
  `—` ou `:`; `## Treino A - Superiores` também vale). Sem código
  (`## Superiores`), os códigos são gerados A, B, C… pulando os usados.
  Códigos repetidos são erro.
- Exercício é item de lista (`-` ou `*`, numerado também vale) com
  segmentos separados por `|`:
  - nome (negrito `**nome**` é aceito e removido);
  - prescrição `NxA-B` (séries × faixa de repetições), `NxA` (reps
    fixas), `NxTs`/`NxTmin` (tempo, ex.: `3x45s`, `1x10min`); `x`
    maiúsculo e `4 séries de 8-12` também valem;
  - `descanso 90s` (ou `pausa 1min`, `90 seg`; um tempo solto como
    `| 60s` também é lido como descanso);
  - `RIR 2` (decimal com vírgula vale: `RIR 1,5`);
  - `alt: A, B` — alternativas separadas por vírgula;
  - `obs: texto` — observação (pode conter `|`; vai até o fim da linha).
- `+` no lugar do `-` marca **supersérie com o exercício anterior**
  (encadear vários `+` mantém o mesmo grupo).
- Defaults quando algo é omitido: **3 séries de 8–12 repetições** e
  **descanso de 90s**; RIR, alternativas e observação ficam vazios.
- Tolerâncias para texto colado: prosa fora das listas é ignorada,
  cercas de código (` ``` `) são ignoradas, e uma linha solta com
  `|` dentro de uma divisão conta como exercício mesmo sem marcador.
- Erros são mostrados em português **com o número da linha**, vários de
  uma vez; com qualquer erro, nada é importado.

Exemplo completo: [`examples/plano-exemplo.md`](examples/plano-exemplo.md)
(o mesmo do botão "Usar exemplo").

## JSON

Payload `formatVersion: 1` validado pelo schema em
`src/domain/plan-import.ts` — é o formato que a exportação de uma ficha
individual gera, então exportar e reimportar fecha o ciclo. Exemplo:
[`examples/plano-exemplo.json`](examples/plano-exemplo.json).

O Markdown é convertido para esse mesmo payload antes de validar e
gravar (`src/features/plans/plan-markdown.ts`); a RPC transacional é a
mesma, só muda a origem registrada (migration
`0007_import_markdown_source.sql`).
