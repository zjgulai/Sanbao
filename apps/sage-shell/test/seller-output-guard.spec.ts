import { describe, expect, it } from 'vitest'
import { D04_05_SELLER_SANITIZATION_RULES, scanSellerPayload } from '../src/domain/seller-sanitization-pipeline'
import { createSellerStreamSanitizer, sanitizeSellerOutputPayload, sanitizeSellerOutputText } from '../src/main/domain/seller-output-guard'

describe('seller output guard', () => {
  it('keeps the canonical 24 rules and redacts runtime paths and identifiers', () => {
    expect(D04_05_SELLER_SANITIZATION_RULES).toHaveLength(24)
    const input = 'Error /Users/alice/secret /home/bob/private AGT-005 D04-05 A3'
    expect(sanitizeSellerOutputText(input)).toBe('Error [REDACTED] [REDACTED] [REDACTED] [REDACTED] [REDACTED]')
    expect(sanitizeSellerOutputText('Hello world')).toBe('Hello world')
  })

  it('preserves structural keys but removes internal fields and sanitizes nested text', () => {
    const input = {
      'data-route': 'AGT-005', matterRef: 'AGT-005', artifactId: 'D04-05', quote_id: 'A3',
      requestId: 'AGT-005', receiptRef: 'D04-05', result_id: 'A3',
      nested: { message: '/Users/alice/secret AGT-005', _internal_trace_meta: 'hidden' },
    }
    const output = sanitizeSellerOutputPayload(input)
    expect(output).toEqual({
      'data-route': 'AGT-005', matterRef: 'AGT-005', artifactId: 'D04-05', quote_id: 'A3',
      requestId: 'AGT-005', receiptRef: 'D04-05', result_id: 'A3',
      nested: { message: '[REDACTED] [REDACTED]' },
    })
    expect(scanSellerPayload(output).some((hit) => hit.path === '$.matterRef')).toBe(true)
  })

  it('preserves structural ID arrays without exempting human-readable fields of mixed objects', () => {
    const ids = { ids: ['AGT-005'], refs: ['D04-05'], artifactIds: ['A3'], account_ids: ['MGT-007'] }
    expect(sanitizeSellerOutputPayload({ ...ids, receiptRefs: ['AGT-008', { message: 'A3', id: 'BVS-01' }], labels: ['A3'] }))
      .toEqual({ ...ids, receiptRefs: ['AGT-008', { message: '[REDACTED]', id: 'BVS-01' }], labels: ['[REDACTED]'] })
  })

  it('ends inline URLs before Chinese punctuation and redacts the following prose', () => {
    const url = 'https://example.test/路径?code=D04-05#A3'
    for (const separator of '，。；！？、：）】」”') {
      expect(sanitizeSellerOutputText(`查看 ${url}${separator}席位AGT-005。`)).toBe(`查看 ${url}${separator}席位[REDACTED]。`)
    }
  })

  it('never emits partial identifiers or paths regardless of chunk boundaries', () => {
    const chunks = ['Hello /Use', 'rs/alice/sec', 'ret ', 'AGT-', '005 D0', '4-05 A', '3 ', '/home/', 'bob/secret']
    let output = ''
    const stream = createSellerStreamSanitizer((text) => { output += text })
    for (const chunk of chunks) stream.append(chunk)
    stream.flush()
    expect(output).toBe('Hello [REDACTED] [REDACTED] [REDACTED] [REDACTED] [REDACTED]')
  })

  it('produces the same redaction for every single split and character-wise streaming', () => {
    for (const input of [
      'a /Users/alice/secret b', 'a /home/bob/private b', 'a AGT-005 b',
      '合同 SKUAGT-005 版', 'ABC-A3', 'users/home/abc', 'a/Users/alice', 'https://example.test/路径?code=D04-05，席位AGT-005。',
      'a D04-05 b', 'a A3 b', 'a AD  Agent b', 'a K0-K8 b', 'a SCN-ABC-2 b',
    ]) {
      const expected = sanitizeSellerOutputText(input)
      for (let split = 0; split <= input.length; split += 1) {
        let output = ''
        const stream = createSellerStreamSanitizer((text) => { output += text })
        stream.append(input.slice(0, split))
        stream.append(input.slice(split))
        stream.flush()
        expect(output, `${input}, split ${split}`).toBe(expected)
      }
      let output = ''
      const stream = createSellerStreamSanitizer((text) => { output += text })
      for (const char of input) stream.append(char)
      stream.flush()
      expect(output, `${input}, character-wise`).toBe(expected)
    }
  })

  it('retains normal prose before and after a redaction, including character-wise streams', () => {
    for (const secret of ['/Users/alice/secret', '/home/bob/private', 'AGT-005', 'MGT-006', 'BVS-01', 'D04-05', 'A3']) {
      const input = `正常开始 ${secret} 正常结束`
      const expected = '正常开始 [REDACTED] 正常结束'
      expect(sanitizeSellerOutputText(input)).toBe(expected)
      let output = ''
      const stream = createSellerStreamSanitizer((text) => { output += text })
      for (const char of input) stream.append(char)
      stream.flush()
      expect(output).toBe(expected)
    }
  })

  it('does not modify a structured URL or code', () => {
    const payload = { url: 'https://example.org/AGT-005', code: 'D04-05', message: 'AGT-005' }
    expect(sanitizeSellerOutputPayload(payload)).toEqual({ ...payload, message: '[REDACTED]' })
  })

  it('preserves inline URLs but redacts Unicode home paths containing spaces', () => {
    const url = 'https://store.example.test/AGT-005?code=D04-05#A3'
    const input = `查看 ${url}\n/Users/张三/my secret/机密\n/home/王五/个人 文件`
    expect(sanitizeSellerOutputText(input)).toBe(`查看 ${url}\n[REDACTED]\n[REDACTED]`)
    let output = ''
    const stream = createSellerStreamSanitizer((text) => { output += text })
    for (const char of input) stream.append(char)
    stream.flush()
    expect(output).toBe(sanitizeSellerOutputText(input))
  })

  it('fails closed for overlong path tails across chunks and resumes on the next line', () => {
    let output = ''
    const stream = createSellerStreamSanitizer((text) => { output += text })
    stream.append('/Users/alice/' + 'x'.repeat(16000))
    stream.append(' secret AGT-005\n正常内容')
    stream.flush()
    expect(output).toBe('[REDACTED]\n正常内容')
  })

})
