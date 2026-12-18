# Exportação e backup

A exportação completa fica em **Ajustes → Exportar dados**; uma ficha
específica pode ser exportada sozinha pelo botão **"Exportar ficha"**
no detalhe dela (ver seção própria abaixo). Ela existe porque o
plano gratuito do Supabase não tem backup automático: o arquivo
exportado é a cópia dos dados do usuário para guardar onde quiser
(Drive, arquivos do celular, computador). No celular, o app usa a
Web Share API para compartilhar o arquivo quando o navegador permite
e cai para download quando não permite.

> **Restauração do backup ainda não existe.** Hoje a exportação
> completa é backup e planilha; importar um backup de volta é
> trabalho futuro. O formato abaixo foi desenhado para essa
> restauração ser possível sem perda. (A ficha individual exportada
> é exceção: ela já nasce no formato de importação e pode ser
> reimportada hoje.)

## Backup completo (JSON)

Arquivo `hoje-eu-treinei-backup-AAAA-MM-DD.json` (data local do
aparelho), com todos os dados do usuário. Estrutura (versão 1):

```jsonc
{
  "app": "HojeEuTreinei",
  "formatVersion": 1,
  "exportedAt": "2026-12-18T11:30:00.000Z", // ISO 8601 UTC
  "profile": { "id": "...", "displayName": "...", "timezone": "..." },
  "exercises": [
    // Catálogo visível: do sistema (isSystem: true) e personalizados.
    { "id": "...", "name": "Supino reto", "isSystem": true, "...": "..." },
  ],
  "plans": [
    {
      "id": "...",
      "name": "Hipertrofia",
      "status": "active",
      "currentVersionId": "...",
      "versions": [
        {
          "id": "...",
          "versionNumber": 1,
          "source": "manual", // manual | import_json | import_markdown | ai
          "workouts": [
            {
              "id": "...",
              "code": "A",
              "name": "Superiores",
              "exercises": [
                {
                  "id": "...",
                  "exerciseId": "...",
                  "exerciseName": "Supino reto", // desnormalizado p/ leitura
                  "targetSets": 3,
                  "targetRepsMin": 8,
                  "targetRepsMax": 12,
                  "alternatives": [
                    { "exerciseId": "...", "exerciseName": "..." },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
  "sessions": [
    // Todas, inclusive canceladas e em andamento (backup é íntegro,
    // mesmo que o Histórico só mostre concluídas).
    {
      "id": "...",
      "localDate": "2026-12-17",
      "status": "completed", // in_progress | completed | cancelled
      "exercises": [
        {
          "exerciseName": "Supino reto", // snapshot da sessão
          "sets": [
            { "setNumber": 1, "side": "both", "loadKg": 42.5, "reps": 10 },
          ],
        },
      ],
    },
  ],
  "measurements": [
    { "type": "weight", "value": 64.8, "unit": "kg", "localDate": "..." },
  ],
  "activities": [{ "activityType": "Just Dance", "durationSeconds": 5400 }],
  "importBatches": [
    // Histórico de importações de ficha, com o payload original.
  ],
}
```

Regras do formato:

- **Ids são preservados** em tudo, e as relações viram aninhamento
  (ficha → versões → divisões → prescrições → alternativas; sessão →
  exercícios → séries), para uma restauração futura não depender de
  joins nem de adivinhar o que era o quê.
- **Números são números** (`42.5`, não `"42,5"`); datas locais são
  `YYYY-MM-DD` e timestamps são ISO 8601 UTC.
- Campos de enum (`status`, `source`, `side`, `type` de medida etc.)
  usam os mesmos valores do banco — ver `docs/DATA_MODEL.md`.
- `exerciseName` desnormalizado acompanha os ids para o arquivo
  continuar legível fora do app.

## CSVs para planilha

Pensados para abrir direto no Excel pt-BR: separador `;`, BOM UTF-8,
decimal com vírgula, cabeçalhos em português e escape padrão de CSV
(aspas duplicadas, campo entre aspas quando contém `;`, `"` ou quebra
de linha).

| Arquivo                                     | Conteúdo                                                                                      |
| ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `hoje-eu-treinei-treinos-AAAA-MM-DD.csv`    | Uma linha por série registrada (todas as sessões, inclusive canceladas, com coluna de status) |
| `hoje-eu-treinei-medidas-AAAA-MM-DD.csv`    | Uma linha por medida (data, medida, valor, unidade)                                           |
| `hoje-eu-treinei-atividades-AAAA-MM-DD.csv` | Uma linha por atividade avulsa                                                                |

"Exportar tudo (CSV)" gera os três de uma vez (compartilhados juntos
quando possível; no download, um a um). Não há zip de propósito:
nenhuma biblioteca nova só para empacotar três arquivos pequenos.

## Ficha individual (JSON reimportável)

No detalhe de uma ficha, o botão **"Exportar ficha"** gera
`hoje-eu-treinei-ficha-<slug-do-nome>-AAAA-MM-DD.json` com a **versão
atual** da ficha no formato de importação existente (`formatVersion:
1`, o mesmo schema validado na tela de importar): nome, objetivo,
notas da versão, divisões na ordem, prescrições (séries, reps ou
tempo, descanso, RIR, notas), alternativas e superséries
(`groupKey`). Sem ids e sem histórico — é só a prescrição, pronta
para reimportar no próprio app (Fichas → Importar) ou compartilhar
com outra pessoa. Funciona também com a ficha arquivada, pois é só
leitura. A entrega é a mesma da exportação completa: Web Share API
com arquivo no celular, download como fallback.

Diferença para o backup: o backup guarda tudo (todas as versões,
sessões, medidas) para restauração futura; a ficha individual guarda
uma prescrição para uso imediato.

Nota sobre sessões canceladas: elas entram no backup/CSV enquanto
existem, mas têm retenção de 7 dias — depois disso são apagadas pela
rotina semanal (ou pelo botão em Ajustes) e deixam de aparecer nas
exportações seguintes.
