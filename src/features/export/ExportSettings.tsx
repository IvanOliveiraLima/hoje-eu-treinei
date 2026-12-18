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

interface ExportFile {
  name: string
  content: string
  type: string
}

const JSON_TYPE = 'application/json'
const CSV_TYPE = 'text/csv;charset=utf-8'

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

function downloadFile(file: ExportFile) {
  const blob = new Blob([file.content], { type: file.type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

type DeliverResult = 'shared' | 'downloaded' | 'cancelled'

/**
 * Compartilha via Web Share API quando dá (guardar no Drive é o uso
 * real no celular); qualquer recusa que não seja o usuário cancelando
 * cai para download. Vários arquivos de uma vez só no compartilhamento
 * — no download vão um a um, com respiro entre eles.
 */
async function deliverFiles(files: ExportFile[]): Promise<DeliverResult> {
  const shareFiles = files.map(
    (file) => new File([file.content], file.name, { type: file.type }),
  )
  if (
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: shareFiles })
  ) {
    try {
      await navigator.share({ files: shareFiles, title: 'HojeEuTreinei' })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled'
      }
      // Sem gesto válido/permissão: baixa em vez de travar.
    }
  }
  for (const [index, file] of files.entries()) {
    if (index > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 350))
    }
    downloadFile(file)
  }
  return 'downloaded'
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
              abrem em planilha.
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
