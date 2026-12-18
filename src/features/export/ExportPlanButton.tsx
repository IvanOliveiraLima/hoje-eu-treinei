import { FileJson, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/button'
import { planImportSchema } from '../../domain/plan-import'
import { friendlySupabaseError } from '../../lib/errors'
import type { PlanDetail } from '../plans/plans-api'
import { localDateInTimezone } from '../sessions/session-utils'
import { deliverFiles, JSON_TYPE } from './export-delivery'
import { buildPlanImportExport, planExportFileName } from './plan-export'

/**
 * Botão "Exportar ficha" do detalhe da ficha: gera o JSON da versão
 * atual no formato de importação (reimportável/compartilhável) e
 * entrega pela mesma via da exportação completa — Web Share com
 * arquivo no celular, download como fallback. Funciona também com a
 * ficha arquivada: é só leitura dos dados já carregados na tela.
 */
export function ExportPlanButton({ plan }: { plan: PlanDetail }) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onExport() {
    if (busy) return
    setBusy(true)
    setStatus(null)
    setError(null)
    try {
      // Valida no schema de importação antes de entregar: o arquivo
      // que sai daqui tem que entrar de volta sem ajuste.
      const payload = planImportSchema.parse(buildPlanImportExport(plan))
      const result = await deliverFiles([
        {
          name: planExportFileName(plan.name, localDateInTimezone(new Date())),
          content: JSON.stringify(payload, null, 2),
          type: JSON_TYPE,
        },
      ])
      setStatus(
        result === 'cancelled'
          ? 'Compartilhamento cancelado — nenhum arquivo foi salvo.'
          : result === 'shared'
            ? 'Ficha compartilhada — o arquivo pode ser importado de volta pelo app.'
            : 'Ficha baixada — o arquivo pode ser importado de volta pelo app.',
      )
    } catch (caught) {
      setError(friendlySupabaseError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="outline"
        disabled={busy || plan.workouts.length === 0}
        onClick={() => void onExport()}
      >
        {busy ? <LoaderCircle className="animate-spin" /> : <FileJson />}
        {busy ? 'Gerando…' : 'Exportar ficha'}
      </Button>
      <div aria-live="polite" className="flex flex-col gap-1">
        {status && <p className="text-sm text-muted-foreground">{status}</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
