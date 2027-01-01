import { describe, expect, it } from 'vitest'
import { buildCommonsSearchUrl, parseCommonsCommand, parseCommonsVideoResults } from './parse-commons-media'

describe('parseCommonsCommand', () => {
  it('extracts one Commons search directive and preserves the remaining body', () => {
    expect(parseCommonsCommand('Review these clips.\ncommons: ocean rescue\nThanks.')).toEqual({
      query: 'ocean rescue',
      text: 'Review these clips.\nThanks.',
    })
  })

  it('leaves bodies without a directive unchanged and recognizes an empty directive', () => {
    expect(parseCommonsCommand('A video: https://example.com/clip.webm')).toEqual({
      query: null,
      text: 'A video: https://example.com/clip.webm',
    })
    expect(parseCommonsCommand('commons:')).toEqual({ query: '', text: '' })
  })
})

describe('buildCommonsSearchUrl', () => {
  it('uses the fixed Commons API and encodes the search query', () => {
    const url = new URL(buildCommonsSearchUrl('ocean rescue'))
    expect(url.origin + url.pathname).toBe('https://commons.wikimedia.org/w/api.php')
    expect(url.searchParams.get('gsrsearch')).toBe('filetype:video ocean rescue')
    expect(url.searchParams.get('origin')).toBe('*')
    expect(url.searchParams.get('format')).toBe('json')
  })

})

describe('parseCommonsVideoResults', () => {
  it('keeps Commons video files and safe metadata only', () => {
    expect(parseCommonsVideoResults({
      query: {
        pages: {
          1: {
            title: 'File:Ocean.webm',
            imageinfo: [{
              url: 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Ocean.webm',
              descriptionurl: 'https://commons.wikimedia.org/wiki/File:Ocean.webm',
              extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' } },
            }],
          },
          2: {
            title: 'File:Still.jpg',
            imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Still.jpg' }],
          },
          3: {
            title: 'File:Remote.webm',
            imageinfo: [{ url: 'https://example.com/Remote.webm' }],
          },
        },
      },
    })).toEqual([{
      title: 'Ocean.webm',
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Ocean.webm',
      pageUrl: 'https://commons.wikimedia.org/wiki/File:Ocean.webm',
      license: 'CC BY-SA 4.0',
    }])
  })

  it('orders results by search rank before keeping the first few', () => {
    const page = (id: number, index: number) => ({
      title: `File:Clip${index}.webm`,
      index,
      imageinfo: [{ url: `https://upload.wikimedia.org/wikipedia/commons/a/a0/Clip${index}.webm` }],
    })
    const pages = Object.fromEntries([9, 8, 7, 6, 5, 4, 3, 2, 1].map((index, id) => [id + 1, page(id + 1, index)]))
    expect(parseCommonsVideoResults({ query: { pages } }).map((result) => result.title))
      .toEqual(['Clip1.webm', 'Clip2.webm', 'Clip3.webm', 'Clip4.webm', 'Clip5.webm'])
  })

  it('returns no results when the search has no pages and reports API errors', () => {
    expect(parseCommonsVideoResults({ query: {} })).toEqual([])
    expect(() => parseCommonsVideoResults({ error: { code: 'badsearch' } })).toThrow(/could not complete/)
    expect(() => parseCommonsVideoResults(null)).toThrow(/invalid response/)
    expect(() => parseCommonsVideoResults({})).toThrow(/invalid response/)
  })
})
