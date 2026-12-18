/**
 * Entrega de arquivo exportado: Web Share API com arquivo quando o
 * navegador permite (guardar no Drive/arquivos é o uso real no
 * celular), fallback para download via Blob. Compartilhado entre a
 * exportação completa (Ajustes) e a exportação de uma ficha.
 */

export interface ExportFile {
  name: string
  content: string
  type: string
}

export const JSON_TYPE = 'application/json'
export const CSV_TYPE = 'text/csv;charset=utf-8'

function downloadFile(file: ExportFile) {
  const blob = new Blob([file.content], { type: file.type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export type DeliverResult = 'shared' | 'downloaded' | 'cancelled'

/**
 * Compartilha via Web Share API quando dá; qualquer recusa que não
 * seja o usuário cancelando cai para download. Vários arquivos de
 * uma vez só no compartilhamento — no download vão um a um, com
 * respiro entre eles. Cancelar o compartilhamento não baixa nada.
 */
export async function deliverFiles(
  files: ExportFile[],
): Promise<DeliverResult> {
  const shareFiles = files.map(
    (file) => new File([file.content], file.name, { type: file.type }),
  )
  if (
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: shareFiles })
  ) {
    try {
      await navigator.share({ files: shareFiles, title: 'HojeEuTreinei' })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled'
      }
      // Sem gesto válido/permissão: baixa em vez de travar.
    }
  }
  for (const [index, file] of files.entries()) {
    if (index > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 350))
    }
    downloadFile(file)
  }
  return 'downloaded'
}
