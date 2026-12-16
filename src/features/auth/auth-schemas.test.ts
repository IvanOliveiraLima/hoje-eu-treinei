import { describe, expect, it } from 'vitest'
import { loginSchema, signupSchema } from './auth-schemas'

describe('loginSchema', () => {
  it('aceita e-mail e senha preenchidos', () => {
    expect(
      loginSchema.safeParse({ email: 'a@exemplo.com', password: '123456' })
        .success,
    ).toBe(true)
  })

  it('rejeita e-mail inválido e senha vazia com mensagens em pt-BR', () => {
    const result = loginSchema.safeParse({ email: 'não-é-email', password: '' })
    expect(result.success).toBe(false)
    if (!result.success) {
      const messages = result.error.issues.map((issue) => issue.message)
      expect(messages).toContain('Esse e-mail não parece válido.')
      expect(messages).toContain('Informe sua senha.')
    }
  })
})

describe('signupSchema', () => {
  const valid = {
    displayName: '',
    email: 'a@exemplo.com',
    password: 'segredo1',
    confirmPassword: 'segredo1',
  }

  it('aceita cadastro válido sem nome', () => {
    expect(signupSchema.safeParse(valid).success).toBe(true)
  })

  it('rejeita senha curta e confirmação diferente', () => {
    expect(
      signupSchema.safeParse({
        ...valid,
        password: '123',
        confirmPassword: '123',
      }).success,
    ).toBe(false)

    const mismatch = signupSchema.safeParse({
      ...valid,
      confirmPassword: 'outra-senha',
    })
    expect(mismatch.success).toBe(false)
    if (!mismatch.success) {
      expect(mismatch.error.issues[0].path).toEqual(['confirmPassword'])
      expect(mismatch.error.issues[0].message).toBe('As senhas não conferem.')
    }
  })
})
