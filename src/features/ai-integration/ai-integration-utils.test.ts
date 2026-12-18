import { describe, expect, it } from 'vitest'
import {
  TOKEN_PLACEHOLDER,
  auditStatusLabel,
  connectionInstructions,
  formatDateTime,
  gatewayUrls,
  isTokenActive,
  scopeLabel,
  selectedScopes,
  SCOPE_OPTIONS,
} from './ai-integration-utils'

describe('gatewayUrls', () => {
  it('monta URLs MCP e REST a partir da URL do Supabase', () => {
    expect(gatewayUrls('https://projeto.supabase.co')).toEqual({
      mcpUrl: 'https://projeto.supabase.co/functions/v1/ai-gateway/mcp',
      restBaseUrl: 'https://projeto.supabase.co/functions/v1/ai-gateway/v1',
    })
  })

  it('ignora barra final e devolve null sem URL', () => {
    expect(gatewayUrls('https://projeto.supabase.co/')?.mcpUrl).toBe(
      'https://projeto.supabase.co/functions/v1/ai-gateway/mcp',
    )
    expect(gatewayUrls(null)).toBeNull()
    expect(gatewayUrls('')).toBeNull()
    expect(gatewayUrls(undefined)).toBeNull()
  })
})

describe('connectionInstructions', () => {
  const urls = gatewayUrls('https://projeto.supabase.co')!

  it('sem token, usa placeholder e nunca inventa um token', () => {
    const text = connectionInstructions(urls)
    expect(text).toContain(TOKEN_PLACEHOLDER)
    expect(text).toContain(urls.mcpUrl)
    expect(text).toContain(`Authorization: Bearer ${TOKEN_PLACEHOLDER}`)
  })

  it('com token recém-criado, inclui o token e config MCP válida', () => {
    const token = 'het_abc123'
    const text = connectionInstructions(urls, token)
    expect(text).toContain(`Bearer ${token}`)
    const jsonStart = text.indexOf('{')
    const jsonEnd = text.indexOf('\n\nREST')
    const config = JSON.parse(text.slice(jsonStart, jsonEnd)) as {
      mcpServers: Record<
        string,
        { url: string; headers: Record<string, string> }
      >
    }
    expect(config.mcpServers['hoje-eu-treinei'].url).toBe(urls.mcpUrl)
    expect(config.mcpServers['hoje-eu-treinei'].headers.Authorization).toBe(
      `Bearer ${token}`,
    )
  })
})

describe('rótulos e datas', () => {
  it('traduz escopos e status de auditoria', () => {
    expect(scopeLabel('read')).toBe('Leitura')
    expect(scopeLabel('propose')).toBe('Propor ficha')
    expect(scopeLabel('write_logs')).toBe('Registrar atividade/medida')
    expect(scopeLabel('outro')).toBe('outro')
    expect(auditStatusLabel('ok')).toBe('ok')
    expect(auditStatusLabel('denied')).toBe('negado')
    expect(auditStatusLabel('rate_limited')).toBe('limite atingido')
  })

  it('formata data/hora e trata nulo como "nunca"', () => {
    expect(formatDateTime(null)).toBe('nunca')
    expect(formatDateTime('não é data')).toBe('—')
    expect(formatDateTime('2026-12-18T12:00:00.000Z')).toMatch(/18\/12\/2026/)
  })
})

describe('isTokenActive', () => {
  const now = new Date('2026-12-18T12:00:00.000Z')

  it('ativo sem revogação nem expiração (padrão)', () => {
    expect(isTokenActive({ revoked_at: null, expires_at: null }, now)).toBe(
      true,
    )
  })

  it('revogado ou expirado não está ativo', () => {
    expect(
      isTokenActive(
        { revoked_at: '2026-12-18T10:00:00.000Z', expires_at: null },
        now,
      ),
    ).toBe(false)
    expect(
      isTokenActive(
        { revoked_at: null, expires_at: '2026-12-18T11:00:00.000Z' },
        now,
      ),
    ).toBe(false)
    expect(
      isTokenActive(
        { revoked_at: null, expires_at: '2027-01-18T11:00:00.000Z' },
        now,
      ),
    ).toBe(true)
  })
})

describe('selectedScopes', () => {
  it('leitura sempre entra, na ordem canônica', () => {
    expect(selectedScopes({ propose: false, writeLogs: false })).toEqual([
      'read',
    ])
    expect(selectedScopes({ propose: true, writeLogs: false })).toEqual([
      'read',
      'propose',
    ])
    expect(selectedScopes({ propose: false, writeLogs: true })).toEqual([
      'read',
      'write_logs',
    ])
    expect(selectedScopes({ propose: true, writeLogs: true })).toEqual([
      'read',
      'propose',
      'write_logs',
    ])
  })

  it('todos os escopos estão disponíveis na Fase 3', () => {
    expect(SCOPE_OPTIONS.every((option) => option.available)).toBe(true)
  })
})
