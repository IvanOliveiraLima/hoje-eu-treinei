import { z } from 'zod'

const emailSchema = z
  .string()
  .trim()
  .min(1, 'Informe seu e-mail.')
  .email('Esse e-mail não parece válido.')

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Informe sua senha.'),
})

export type LoginFormValues = z.infer<typeof loginSchema>

export const signupSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .max(80, 'Nome muito longo.')
      .optional()
      .or(z.literal('')),
    email: emailSchema,
    password: z
      .string()
      .min(6, 'A senha precisa de pelo menos 6 caracteres.')
      .max(72, 'A senha pode ter no máximo 72 caracteres.'),
    confirmPassword: z.string().min(1, 'Repita a senha.'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'As senhas não conferem.',
    path: ['confirmPassword'],
  })

export type SignupFormValues = z.infer<typeof signupSchema>
