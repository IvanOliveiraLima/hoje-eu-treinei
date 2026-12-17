import {
  Activity,
  Bike,
  Disc3,
  Footprints,
  Music,
  PersonStanding,
  Volleyball,
  Waves,
  type LucideIcon,
} from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  Corrida: Footprints,
  Caminhada: PersonStanding,
  Ciclismo: Bike,
  'Just Dance': Disc3,
  Futebol: Volleyball,
  Natação: Waves,
  Dança: Music,
}

/** Ícone do tipo de atividade (genérico para tipo livre). */
export function ActivityIcon({
  activityType,
  className,
}: {
  activityType: string
  className?: string
}) {
  const Icon = ICONS[activityType] ?? Activity
  return <Icon className={className} aria-hidden />
}
