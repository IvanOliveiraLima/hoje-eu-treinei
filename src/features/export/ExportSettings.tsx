import { Download, FileJson, FileSpreadsheet, LoaderCircle } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { friendlySupabaseError } from '../../lib/errors'
import { localDateInTimezone } from '../sessions/session-utils'
import { fetchExportData } from './export-api'
import {
  CSV_TYPE,
  deliverFiles,
  JSON_TYPE,
  type ExportFile,
} from './export-delivery'
import {
  buildActivitiesCsv,
  buildBackup,
  buildMeasurementsCsv,
  buildWorkoutsCsv,
  exportFileName,
  formatExportSummary,
  summarizeExport,
  type ExportData,
  type ExportKind,
} from './export-utils'

/**
 * Seção "Exportar dados" das Configurações: backup completo em JSON
 * e CSVs para planilha. No celular, compartilha o arquivo (Drive,
 * arquivos, WhatsApp...) quando o navegador permite; senão baixa.
 */

type ExportAction = ExportKind | 'all-csv'

function buildFiles(
  action: ExportAction,
  data: ExportData,
  localDate: string,
): ExportFile[] {
  const csv = (kind: 'treinos' | 'medidas' | 'atividades'): ExportFile => ({
    name: exportFileName(kind, localDate),
    content:
      kind === 'treinos'
        ? buildWorkoutsCsv(data)
        : kind === 'medidas'
          ? buildMeasurementsCsv(data)
          : buildActivitiesCsv(data),
    type: CSV_TYPE,
  })

  switch (action) {
    case 'backup':
      return [
        {
          name: exportFileName('backup', localDate),
          content: JSON.stringify(
            buildBackup(data, new Date().toISOString()),
            null,
            2,
          ),
          type: JSON_TYPE,
        },
      ]
    case 'all-csv':
      return [csv('treinos'), csv('medidas'), csv('atividades')]
    default:
      return [csv(action)]
  }
}

export function ExportSettings() {
  const [busy, setBusy] = useState<ExportAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  // Reaproveita a busca entre exportações na mesma visita à tela.
  const cachedData = useRef<ExportData | null>(null)

  async function runExport(action: ExportAction) {
    if (busy) return
    setBusy(action)
    setError(null)
    setStatus(null)
    try {
      const data = cachedData.current ?? (await fetchExportData())
      cachedData.current = data
      const files = buildFiles(action, data, localDateInTimezone(new Date()))
      const result = await deliverFiles(files)
      if (result === 'cancelled') {
        setStatus('Compartilhamento cancelado — nenhum arquivo foi salvo.')
      } else {
        const verb = result === 'shared' ? 'Compartilhado' : 'Baixado'
        setStatus(`${verb}: ${formatExportSummary(summarizeExport(data))}.`)
      }
    } catch (caught) {
      setError(friendlySupabaseError(caught))
    } finally {
      setBusy(null)
    }
  }

  const button = (
    action: ExportAction,
    label: string,
    icon: ReactNode,
    variant: 'default' | 'secondary' | 'outline' = 'secondary',
  ) => (
    <Button
      variant={variant}
      className="min-h-11"
      disabled={busy !== null}
      onClick={() => void runExport(action)}
    >
      {busy === action ? <LoaderCircle className="animate-spin" /> : icon}
      {busy === action ? 'Gerando…' : label}
    </Button>
  )

  return (
    <section aria-label="Exportar dados">
      <Card>
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <Download className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1.5">
            <CardTitle>Exportar dados</CardTitle>
            <CardDescription>
              Seu backup: baixe ou compartilhe todos os seus dados para guardar
              onde quiser (Drive, arquivos). O JSON é o backup completo; os CSVs
              abrem em planilha. Para exportar uma ficha só, use "Exportar
              ficha" no detalhe dela — o arquivo pode ser importado de volta.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {button('backup', 'Backup completo (JSON)', <FileJson />, 'default')}
          <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
            {button('treinos', 'CSV de treinos', <FileSpreadsheet />)}
            {button('medidas', 'CSV de medidas', <FileSpreadsheet />)}
            {button('atividades', 'CSV de atividades', <FileSpreadsheet />)}
          </div>
          {button(
            'all-csv',
            'Exportar tudo (CSV)',
            <FileSpreadsheet />,
            'outline',
          )}
          <div aria-live="polite" className="flex flex-col gap-1">
            {status && (
              <p className="text-sm text-muted-foreground">{status}</p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
