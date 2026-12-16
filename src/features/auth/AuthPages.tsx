import { zodResolver } from '@hookform/resolvers/zod'
import { LoaderCircle, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { FieldError, Input } from '../../components/ui/input'
import { useAuth } from './auth-context'
import { friendlyAuthError } from './auth-errors'
import {
  loginSchema,
  signupSchema,
  type LoginFormValues,
  type SignupFormValues,
} from './auth-schemas'

function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string
  description: string
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4 py-8">
      <header className="flex items-center gap-3">
        <img src="/icon.svg" alt="" className="size-11 rounded-xl" />
        <div>
          <p className="text-xl font-bold tracking-tight">HojeEuTreinei</p>
          <p className="text-sm text-muted-foreground">
            Suas fichas e treinos, no seu bolso.
          </p>
        </div>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">{children}</CardContent>
      </Card>
      <p className="text-center text-sm text-muted-foreground">{footer}</p>
    </main>
  )
}

export function SupabaseNotConfiguredPage() {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-4 py-8">
      <Card className="border-destructive/50">
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="flex flex-col gap-1.5">
            <CardTitle>Supabase não configurado</CardTitle>
            <CardDescription>
              Copie <code className="text-foreground">.env.example</code> para{' '}
              <code className="text-foreground">.env.local</code> e preencha{' '}
              <code className="text-foreground">VITE_SUPABASE_URL</code> e{' '}
              <code className="text-foreground">VITE_SUPABASE_ANON_KEY</code>{' '}
              (Project Settings → API no painel do Supabase). Depois reinicie o{' '}
              <code className="text-foreground">npm run dev</code>. O passo a
              passo completo está em{' '}
              <code className="text-foreground">docs/SUPABASE_SETUP.md</code>.
            </CardDescription>
          </div>
        </CardHeader>
      </Card>
    </main>
  )
}

export function LoginPage() {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({ resolver: zodResolver(loginSchema) })

  async function onSubmit(values: LoginFormValues) {
    setFormError(null)
    try {
      await signIn(values.email, values.password)
      navigate('/fichas', { replace: true })
    } catch (error) {
      setFormError(friendlyAuthError(error))
    }
  }

  return (
    <AuthShell
      title="Entrar"
      description="Acesse suas fichas e o registro dos treinos."
      footer={
        <>
          Ainda não tem conta?{' '}
          <Link to="/cadastro" className="font-medium text-primary underline">
            Criar conta
          </Link>
        </>
      }
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="text-sm font-medium">
            E-mail
          </label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="voce@exemplo.com"
            {...register('email')}
          />
          <FieldError message={errors.email?.message} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className="text-sm font-medium">
            Senha
          </label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="Sua senha"
            {...register('password')}
          />
          <FieldError message={errors.password?.message} />
        </div>
        <FieldError message={formError ?? undefined} />
        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting && <LoaderCircle className="animate-spin" />}
          {isSubmitting ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
    </AuthShell>
  )
}

export function SignupPage() {
  const { signUp } = useAuth()
  const navigate = useNavigate()
  const [formError, setFormError] = useState<string | null>(null)
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormValues>({ resolver: zodResolver(signupSchema) })

  async function onSubmit(values: SignupFormValues) {
    setFormError(null)
    try {
      const result = await signUp(
        values.email,
        values.password,
        values.displayName?.trim() || undefined,
      )
      if (result.needsEmailConfirmation) {
        setAwaitingConfirmation(true)
      } else {
        navigate('/fichas', { replace: true })
      }
    } catch (error) {
      setFormError(friendlyAuthError(error))
    }
  }

  if (awaitingConfirmation) {
    return (
      <AuthShell
        title="Confirme seu e-mail"
        description="Enviamos um link de confirmação para o seu e-mail. Abra o link e depois volte para entrar."
        footer={
          <Link to="/login" className="font-medium text-primary underline">
            Ir para a tela de login
          </Link>
        }
      >
        <p className="text-sm text-muted-foreground">
          Não chegou? Confira a caixa de spam. O link pode levar alguns minutos.
        </p>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Criar conta"
      description="Uma conta só sua: suas fichas ficam protegidas e só você acessa."
      footer={
        <>
          Já tem conta?{' '}
          <Link to="/login" className="font-medium text-primary underline">
            Entrar
          </Link>
        </>
      }
    >
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="displayName" className="text-sm font-medium">
            Nome (opcional)
          </label>
          <Input
            id="displayName"
            type="text"
            autoComplete="name"
            placeholder="Como quer ser chamado"
            {...register('displayName')}
          />
          <FieldError message={errors.displayName?.message} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="text-sm font-medium">
            E-mail
          </label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="voce@exemplo.com"
            {...register('email')}
          />
          <FieldError message={errors.email?.message} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className="text-sm font-medium">
            Senha
          </label>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            placeholder="Pelo menos 6 caracteres"
            {...register('password')}
          />
          <FieldError message={errors.password?.message} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="confirmPassword" className="text-sm font-medium">
            Repita a senha
          </label>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="A mesma senha de novo"
            {...register('confirmPassword')}
          />
          <FieldError message={errors.confirmPassword?.message} />
        </div>
        <FieldError message={formError ?? undefined} />
        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting && <LoaderCircle className="animate-spin" />}
          {isSubmitting ? 'Criando conta…' : 'Criar conta'}
        </Button>
      </form>
    </AuthShell>
  )
}
