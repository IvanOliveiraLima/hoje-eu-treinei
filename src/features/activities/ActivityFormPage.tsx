import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { buttonVariants } from '../../components/ui/button-variants'
import { Card, CardContent } from '../../components/ui/card'
import { FieldError, Input, Textarea } from '../../components/ui/input'
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import { localDateInTimezone } from '../sessions/session-utils'
import {
  ACTIVITY_INTENSITIES,
  ACTIVITY_PRESETS,
  validateActivityForm,
  type ActivityFormErrors,
  type ActivityIntensity,
} from './activity-utils'
import { useCreateActivity } from './activities-hooks'

function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-background text-foreground hover:border-primary/60',
      )}
    >
      {children}
    </button>
  )
}

/**
 * Só criação: atividade feita se mantém íntegra, sem edição depois.
 * Errou no registro, exclui no Histórico e registra de novo.
 */
export function NewActivityPage() {
  const navigate = useNavigate()
  const createActivity = useCreateActivity()
  const today = localDateInTimezone(new Date())

  const [selectedType, setSelectedType] = useState<string | null>(null)
  const [customType, setCustomType] = useState('')
  const [date, setDate] = useState(today)
  const [durationText, setDurationText] = useState('')
  const [distanceText, setDistanceText] = useState('')
  const [intensity, setIntensity] = useState<ActivityIntensity | null>(null)
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<ActivityFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)

  async function onSave() {
    const { errors: nextErrors, value } = validateActivityForm({
      selectedType,
      customType,
      localDate: date,
      todayLocalDate: today,
      durationText,
      distanceText,
      notes,
    })
    setErrors(nextErrors)
    if (!value) {
      setFormError('Confira os campos destacados.')
      return
    }
    setFormError(null)
    try {
      await createActivity.mutateAsync({ ...value, intensity })
      navigate('/historico')
    } catch (saveError) {
      // Erro de rede não apaga o formulário: tudo continua preenchido.
      setFormError(friendlySupabaseError(saveError))
    }
  }

  const labelClasses = 'flex flex-col gap-1.5 text-sm font-medium'

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3">
        <Link
          to="/historico"
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'sm' }),
            'min-h-11 self-start px-2',
          )}
        >
          <ArrowLeft />
          Histórico
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">
            Registrar atividade
          </h1>
          <p className="text-sm text-muted-foreground">
            Corrida, Just Dance, bike… o que você fez fora da musculação também
            entra no diário.
          </p>
        </div>
      </header>

      <Card>
        <CardContent className="flex flex-col gap-5 pt-5">
          <div className={labelClasses}>
            <span>Tipo de atividade</span>
            <div className="flex flex-wrap gap-2">
              {ACTIVITY_PRESETS.map((preset) => (
                <Chip
                  key={preset}
                  selected={selectedType === preset}
                  onClick={() => setSelectedType(preset)}
                >
                  {preset}
                </Chip>
              ))}
              <Chip
                selected={selectedType === 'Outro'}
                onClick={() => setSelectedType('Outro')}
              >
                Outro
              </Chip>
            </div>
            {selectedType === 'Outro' && (
              <Input
                value={customType}
                onChange={(event) => setCustomType(event.target.value)}
                placeholder="Ex.: Boxe, escalada, tênis…"
                maxLength={60}
                aria-label="Qual foi a atividade"
              />
            )}
            <FieldError message={errors.type} />
          </div>

          <label className={labelClasses}>
            Data
            <Input
              type="date"
              value={date}
              max={today}
              onChange={(event) => setDate(event.target.value)}
            />
            <FieldError message={errors.localDate} />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className={labelClasses}>
              Duração
              <Input
                value={durationText}
                onChange={(event) => setDurationText(event.target.value)}
                placeholder="Ex.: 45 ou 1h30"
                inputMode="text"
                autoComplete="off"
              />
              <span className="text-xs font-normal text-muted-foreground">
                Minutos ou no formato 1h30.
              </span>
              <FieldError message={errors.duration} />
            </label>
            <label className={labelClasses}>
              Distância (km, opcional)
              <Input
                value={distanceText}
                onChange={(event) => setDistanceText(event.target.value)}
                placeholder="Ex.: 5,2"
                inputMode="decimal"
                autoComplete="off"
              />
              <FieldError message={errors.distance} />
            </label>
          </div>

          <div className={labelClasses}>
            <span>Intensidade (opcional)</span>
            <div className="flex flex-wrap gap-2">
              <Chip
                selected={intensity === null}
                onClick={() => setIntensity(null)}
              >
                Não informar
              </Chip>
              {ACTIVITY_INTENSITIES.map((item) => (
                <Chip
                  key={item.value}
                  selected={intensity === item.value}
                  onClick={() => setIntensity(item.value)}
                >
                  {item.label}
                </Chip>
              ))}
            </div>
          </div>

          <label className={labelClasses}>
            Observações (opcional)
            <Textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Ex.: com a turma, no parque, bati meu recorde…"
              maxLength={500}
              className="min-h-20"
            />
            <FieldError message={errors.notes} />
          </label>

          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              size="lg"
              className="min-h-12 flex-1"
              disabled={createActivity.isPending}
              onClick={() => void onSave()}
            >
              {createActivity.isPending ? 'Salvando…' : 'Registrar atividade'}
            </Button>
            <Link
              to="/historico"
              className={cn(
                buttonVariants({ variant: 'outline', size: 'lg' }),
                'min-h-12',
              )}
            >
              Cancelar
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
