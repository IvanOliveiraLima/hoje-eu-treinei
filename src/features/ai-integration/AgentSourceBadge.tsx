import { Bot } from 'lucide-react'

/**
 * Selo discreto de origem para registros feitos por um agente de IA
 * (escopo write_logs, migration 0010). Registro manual não mostra
 * nada — o selo só aparece no que o agente lançou, com o nome dele
 * quando conhecido.
 */
export function AgentSourceBadge({
  source,
  sourceTokenName,
}: {
  source: 'manual' | 'agent'
  sourceTokenName: string | null
}) {
  if (source !== 'agent') return null
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-violet-500/50 px-2 py-0.5 text-xs font-medium text-violet-600 dark:text-violet-400"
      title={
        sourceTokenName
          ? `Registrado pelo agente ${sourceTokenName}`
          : 'Registrado por um agente de IA'
      }
    >
      <Bot className="size-3" aria-hidden />
      via agente{sourceTokenName ? ` · ${sourceTokenName}` : ''}
    </span>
  )
}
