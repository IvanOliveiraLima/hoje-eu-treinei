import {
  Minus,
  Pencil,
  Ruler,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { Suspense, lazy, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { FieldError, Input } from '../../components/ui/input'
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import { AgentSourceBadge } from '../ai-integration/AgentSourceBadge'
import {
  isValidLocalDate,
  localDateInTimezone,
} from '../sessions/session-utils'
import {
  FORM_MEASUREMENT_TYPES,
  MEASUREMENT_TYPES,
  METRIC_GROUPS,
  formatMeasurementDate,
  formatMeasurementDelta,
  formatMeasurementValue,
  groupMeasurementsByDate,
  measurementMeta,
  metricGroup,
  parseMeasurementInput,
  seriesForType,
  sideDifference,
  summarizeSeries,
  validateMeasurementValue,
  type MeasurementMetricKey,
  type MeasurementType,
  type MeasurementTypeMeta,
} from './measurement-utils'
import {
  useDeleteMeasurement,
  useMeasurements,
  useSaveMeasurements,
} from './measurements-hooks'
import type { MeasurementEntry } from './measurements-api'

// Recharts é pesado: só carrega quando a tela de medidas abre.
const MeasurementChart = lazy(() => import('./MeasurementChart'))

const GOAL_STORAGE_KEY = 'hoje-eu-treinei:weight-goal'

function loadWeightGoal(): number | null {
  try {
    const raw = window.localStorage.getItem(GOAL_STORAGE_KEY)
    const value = raw ? Number(raw) : NaN
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

type FormValues = Record<MeasurementType, string>

const emptyForm = (): FormValues =>
  Object.fromEntries(
    MEASUREMENT_TYPES.map((meta) => [meta.type, '']),
  ) as FormValues

function DeltaBadge({
  delta,
  unit,
}: {
  delta: number
  unit: 'kg' | 'cm' | '%'
}) {
  const Icon = delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus
  return (
    <span className="inline-flex items-center gap-1 font-medium text-foreground">
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      {formatMeasurementDelta(delta, unit)}
    </span>
  )
}

export function MeasurementsPage() {
  const today = localDateInTimezone(new Date())
  const { data: measurements, isLoading, error } = useMeasurements()
  const saveMeasurements = useSaveMeasurements()
  const deleteMeasurement = useDeleteMeasurement()

  const [date, setDate] = useState(today)
  const [values, setValues] = useState<FormValues>(emptyForm)
  const [notes, setNotes] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<MeasurementType, string>>
  >({})
  const [savedMessage, setSavedMessage] = useState<string | null>(null)
  const [metric, setMetric] = useState<MeasurementMetricKey>('weight')
  const [weightGoal, setWeightGoal] = useState<number | null>(loadWeightGoal)
  const [goalInput, setGoalInput] = useState(() => {
    const goal = loadWeightGoal()
    return goal !== null ? String(goal).replace('.', ',') : ''
  })
  const formRef = useRef<HTMLDivElement>(null)

  const all = useMemo(() => measurements ?? [], [measurements])
  const group = metricGroup(metric)
  // Séries da métrica com dados (membro: direito, esquerdo, sem lado).
  const chartSeries = useMemo(
    () =>
      group.series
        .map((seriesMeta) => ({
          label: seriesMeta.label,
          points: seriesForType(all, seriesMeta.type),
        }))
        .filter((item) => item.points.length > 0),
    [all, group],
  )
  const points = useMemo(() => chartSeries[0]?.points ?? [], [chartSeries])
  const summary = useMemo(
    () => (group.sided ? null : summarizeSeries(points)),
    [group.sided, points],
  )
  const sides = useMemo(
    () => (group.sided ? sideDifference(all, group) : null),
    [all, group],
  )
  const distinctDates = new Set(
    chartSeries.flatMap((item) => item.points.map((point) => point.localDate)),
  ).size
  const groups = useMemo(() => groupMeasurementsByDate(all), [all])
  const groupsWithData = METRIC_GROUPS.filter(
    (item) =>
      item.key === 'weight' ||
      item.series.some((seriesMeta) =>
        all.some((measurement) => measurement.type === seriesMeta.type),
      ),
  )

  async function onSave() {
    setSavedMessage(null)
    if (!isValidLocalDate(date)) {
      setFormError('Escolha uma data válida.')
      return
    }
    if (date > today) {
      setFormError('A data não pode ser no futuro.')
      return
    }
    const errors: Partial<Record<MeasurementType, string>> = {}
    const entries: MeasurementEntry[] = []
    for (const meta of MEASUREMENT_TYPES) {
      const text = values[meta.type]
      const error = validateMeasurementValue(meta, text)
      if (error) {
        errors[meta.type] = error
        continue
      }
      const value = parseMeasurementInput(text)
      if (value !== null) {
        entries.push({
          type: meta.type,
          value,
          unit: meta.unit,
          ...(meta.type === 'weight'
            ? { notes: notes.trim() === '' ? null : notes.trim() }
            : {}),
        })
      }
    }
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      setFormError('Confira os valores destacados.')
      return
    }
    if (entries.length === 0) {
      setFormError('Preencha pelo menos um valor para registrar.')
      return
    }
    setFormError(null)
    try {
      await saveMeasurements.mutateAsync({ localDate: date, entries })
      setSavedMessage(`Registro de ${formatMeasurementDate(date)} salvo. 💪`)
      setValues(emptyForm())
      setNotes('')
    } catch (saveError) {
      // Erro de rede não apaga o formulário: os valores continuam aqui.
      setFormError(friendlySupabaseError(saveError))
    }
  }

  function editDay(localDate: string) {
    const dayMeasurements = all.filter((item) => item.localDate === localDate)
    const next = emptyForm()
    for (const item of dayMeasurements) {
      next[item.type] = String(item.value).replace('.', ',')
    }
    setDate(localDate)
    setValues(next)
    setNotes(
      dayMeasurements.find((item) => item.type === 'weight')?.notes ?? '',
    )
    setFormError(null)
    setSavedMessage(null)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function onDelete(id: string, label: string, localDate: string) {
    const confirmed = window.confirm(
      `Excluir o registro de ${label.toLowerCase()} de ${formatMeasurementDate(localDate)}?`,
    )
    if (!confirmed) return
    try {
      await deleteMeasurement.mutateAsync(id)
    } catch (deleteError) {
      setFormError(friendlySupabaseError(deleteError))
    }
  }

  function onSaveGoal() {
    const value = parseMeasurementInput(goalInput)
    try {
      if (value === null) {
        window.localStorage.removeItem(GOAL_STORAGE_KEY)
        setWeightGoal(null)
      } else {
        window.localStorage.setItem(GOAL_STORAGE_KEY, String(value))
        setWeightGoal(value)
      }
    } catch {
      setWeightGoal(value)
    }
  }

  function renderField(meta: MeasurementTypeMeta, fullWidth = false) {
    return (
      <label
        key={meta.type}
        className={cn(
          'flex flex-col gap-1.5 text-sm font-medium',
          fullWidth && 'col-span-2',
        )}
      >
        {meta.label} ({meta.unit})
        <Input
          inputMode="decimal"
          placeholder={meta.placeholder}
          value={values[meta.type]}
          aria-invalid={Boolean(fieldErrors[meta.type])}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              [meta.type]: event.target.value,
            }))
          }
        />
        <FieldError message={fieldErrors[meta.type]} />
      </label>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Peso e medidas</h1>
        <p className="text-sm text-muted-foreground">
          Acompanhe a evolução do corpo junto com os treinos.
        </p>
      </header>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {friendlySupabaseError(error)}
        </p>
      )}

      <div ref={formRef} className="scroll-mt-4">
        <Card>
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <Ruler className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Registrar</CardTitle>
              <CardDescription>
                Preencha só o que mediu hoje. Salvar na mesma data atualiza o
                registro existente.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Data
              <Input
                type="date"
                value={date}
                max={today}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              {FORM_MEASUREMENT_TYPES.map((meta) => {
                // Membro: direito e esquerdo sempre na mesma linha.
                if (meta.type.endsWith('_left')) return null
                if (meta.type.endsWith('_right')) {
                  const leftMeta = FORM_MEASUREMENT_TYPES.find(
                    (item) =>
                      item.type === meta.type.replace('_right', '_left'),
                  )
                  return (
                    <div
                      key={meta.type}
                      className="col-span-2 grid grid-cols-2 gap-3"
                    >
                      {renderField(meta)}
                      {leftMeta && renderField(leftMeta)}
                    </div>
                  )
                }
                return renderField(meta, meta.type === 'weight')
              })}
            </div>

            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Observação do peso (opcional)
              <Input
                placeholder="Ex.: em jejum, depois do treino..."
                value={notes}
                maxLength={200}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>

            <FieldError message={formError ?? undefined} />
            {savedMessage && (
              <p role="status" className="text-sm font-medium text-primary">
                {savedMessage}
              </p>
            )}
            <Button
              size="lg"
              className="min-h-12 w-full text-base"
              disabled={saveMeasurements.isPending}
              onClick={() => void onSave()}
            >
              {saveMeasurements.isPending ? 'Salvando...' : 'Salvar registro'}
            </Button>
          </CardContent>
        </Card>
      </div>

      <section aria-label="Evolução">
        <Card>
          <CardHeader className="flex-col items-start gap-3 space-y-0">
            <div className="flex flex-col gap-1.5">
              <CardTitle>Evolução</CardTitle>
              <CardDescription>
                {group.sided
                  ? `Direito e esquerdo de ${group.label.toLowerCase()} no mesmo gráfico, para acompanhar a proporção entre os lados.`
                  : summary
                    ? `Último registro de ${group.label.toLowerCase()}: ${formatMeasurementValue(summary.latest.value, group.unit)} em ${formatMeasurementDate(summary.latest.localDate, 'weekday')}.`
                    : 'Registre suas medidas de hoje para começar a curva.'}
              </CardDescription>
            </div>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Métrica do gráfico"
            >
              {groupsWithData.map((item) => (
                <Button
                  key={item.key}
                  size="sm"
                  variant={metric === item.key ? 'default' : 'outline'}
                  className="min-h-10"
                  aria-pressed={metric === item.key}
                  onClick={() => setMetric(item.key)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Carregando...</p>
            ) : chartSeries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum registro de {group.label.toLowerCase()} ainda. O gráfico
                aparece a partir do primeiro registro.
              </p>
            ) : (
              <>
                {group.sided && sides && (sides.right || sides.left) && (
                  <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                    <span className="text-muted-foreground">
                      {group.label}:{' '}
                      <strong className="text-base text-foreground">
                        {sides.right
                          ? `${group.series[0].label} ${formatMeasurementValue(sides.right.value, group.unit)}`
                          : `${group.series[0].label} —`}
                        {' · '}
                        {sides.left
                          ? `${group.series[1].label} ${formatMeasurementValue(sides.left.value, group.unit)}`
                          : `${group.series[1].label} —`}
                      </strong>
                    </span>
                    {sides.difference !== null && (
                      <span className="text-muted-foreground">
                        diferença{' '}
                        <strong className="text-foreground">
                          {formatMeasurementValue(sides.difference, group.unit)}
                        </strong>
                      </span>
                    )}
                  </div>
                )}
                {summary && (
                  <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                    <span className="text-muted-foreground">
                      Atual{' '}
                      <strong className="text-base text-foreground">
                        {formatMeasurementValue(
                          summary.latest.value,
                          group.unit,
                        )}
                      </strong>
                    </span>
                    {summary.deltaPrevious !== null && (
                      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <DeltaBadge
                          delta={summary.deltaPrevious}
                          unit={group.unit}
                        />
                        vs. anterior
                      </span>
                    )}
                    {summary.deltaReference !== null &&
                      summary.referenceLabel && (
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <DeltaBadge
                            delta={summary.deltaReference}
                            unit={group.unit}
                          />
                          {summary.referenceLabel}
                        </span>
                      )}
                    {metric === 'weight' && weightGoal !== null && (
                      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <Target className="size-4" aria-hidden />
                        {summary.latest.value >= weightGoal
                          ? `meta de ${formatMeasurementValue(weightGoal, 'kg')} alcançada 🎉`
                          : `faltam ${formatMeasurementValue(Math.round((weightGoal - summary.latest.value) * 100) / 100, 'kg')} para a meta`}
                      </span>
                    )}
                  </div>
                )}
                {distinctDates === 1 ? (
                  <p className="text-sm text-muted-foreground">
                    Um registro por enquanto — a curva aparece com o segundo.
                  </p>
                ) : (
                  <Suspense
                    fallback={
                      <p className="text-sm text-muted-foreground">
                        Carregando gráfico...
                      </p>
                    }
                  >
                    <MeasurementChart
                      series={chartSeries}
                      unit={group.unit}
                      showMovingAverage={metric === 'weight'}
                      goal={metric === 'weight' ? weightGoal : null}
                    />
                  </Suspense>
                )}
              </>
            )}

            {metric === 'weight' && (
              <div className="flex flex-wrap items-end gap-2 border-t border-border pt-4">
                <label className="flex min-w-40 flex-1 flex-col gap-1.5 text-sm font-medium">
                  Meta de peso (kg, opcional)
                  <Input
                    inputMode="decimal"
                    placeholder="Ex.: 75"
                    value={goalInput}
                    onChange={(event) => setGoalInput(event.target.value)}
                  />
                </label>
                <Button
                  variant="secondary"
                  className="min-h-11"
                  onClick={onSaveGoal}
                >
                  Salvar meta
                </Button>
                <p className="w-full text-xs text-muted-foreground">
                  A meta fica salva neste aparelho e aparece como linha no
                  gráfico. Deixe vazio e salve para remover.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      <section
        aria-label="Histórico de medidas"
        className="flex flex-col gap-3"
      >
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Histórico
        </h2>
        {groups.length === 0 ? (
          <Card>
            <CardContent className="pt-6 text-sm text-muted-foreground">
              Nenhum registro ainda. Registre suas medidas de hoje para começar
              a curva — peso, braço direito e esquerdo, peito e cintura entram
              quando você medir.
            </CardContent>
          </Card>
        ) : (
          groups.map((group) => (
            <Card key={group.localDate}>
              <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
                <CardTitle className="text-base">
                  {formatMeasurementDate(group.localDate, 'weekday')}
                </CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-10"
                  onClick={() => editDay(group.localDate)}
                >
                  <Pencil />
                  Editar dia
                </Button>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col divide-y divide-border">
                  {group.measurements.map((item) => {
                    const meta = measurementMeta(item.type)
                    return (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                            {meta.label}
                            <AgentSourceBadge
                              source={item.source}
                              sourceTokenName={item.sourceTokenName}
                            />
                          </span>
                          {item.notes && (
                            <span className="truncate text-xs text-muted-foreground">
                              {item.notes}
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <strong>
                            {formatMeasurementValue(item.value, item.unit)}
                          </strong>
                          <Button
                            size="sm"
                            variant="ghost"
                            className={cn(
                              'min-h-10 min-w-10 px-2 text-destructive',
                            )}
                            aria-label={`Excluir ${meta.label.toLowerCase()} de ${formatMeasurementDate(group.localDate)}`}
                            disabled={deleteMeasurement.isPending}
                            onClick={() =>
                              void onDelete(
                                item.id,
                                meta.label,
                                group.localDate,
                              )
                            }
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </CardContent>
            </Card>
          ))
        )}
      </section>
    </div>
  )
}
