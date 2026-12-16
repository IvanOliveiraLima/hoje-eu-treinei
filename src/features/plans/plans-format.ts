export interface PrescriptionLike {
  targetSets: number
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetDurationSeconds: number | null
  restSeconds: number | null
  targetRir: number | null
}

/** "3 × 6–10 reps" ou "2 × 45s" a partir da prescrição. */
export function formatPrescription(p: PrescriptionLike): string {
  if (p.targetDurationSeconds !== null && p.targetRepsMin === null) {
    return `${p.targetSets} × ${p.targetDurationSeconds}s`
  }
  if (p.targetRepsMin !== null && p.targetRepsMax !== null) {
    return p.targetRepsMin === p.targetRepsMax
      ? `${p.targetSets} × ${p.targetRepsMin} reps`
      : `${p.targetSets} × ${p.targetRepsMin}–${p.targetRepsMax} reps`
  }
  if (p.targetRepsMin !== null) {
    return `${p.targetSets} × ${p.targetRepsMin}+ reps`
  }
  return `${p.targetSets} séries`
}

/** Detalhes secundários: descanso e RIR-alvo, quando existirem. */
export function formatPrescriptionDetails(p: PrescriptionLike): string | null {
  const parts: string[] = []
  if (p.restSeconds !== null) {
    parts.push(
      p.restSeconds >= 60 && p.restSeconds % 60 === 0
        ? `descanso ${p.restSeconds / 60} min`
        : `descanso ${p.restSeconds}s`,
    )
  }
  if (p.targetRir !== null) {
    parts.push(`RIR ${formatNumber(p.targetRir)}`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}

function formatNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso))
}
