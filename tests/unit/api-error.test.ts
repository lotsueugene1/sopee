import { describe, expect, it } from 'vitest'
import { apiError, serverSentence } from '../../app/composables/useApi'

// Each failure as $fetch hands it over: the HTTP status, its name, and the answer, read as JSON when it was JSON
const PAGE = 'Could not load the channel list. Try again.'
const written = { status: 403, statusMessage: 'Only owners and admins can connect integrations', data: { statusCode: 403, statusMessage: 'Only owners and admins can connect integrations' } }
// Nitro's answer to an error nobody wrote a sentence for
const unexpected = { status: 500, statusMessage: 'Server Error', data: { error: true, url: '/api/integrations/slack/channels', statusCode: 500, statusMessage: 'Server Error', message: 'Server Error' } }
// Something other than the server answered: a proxy's page, or nothing at all, and the HTTP status's name
const proxy = { status: 502, statusMessage: 'Bad Gateway', data: '<html><body><h1>502 Bad Gateway</h1></body></html>' }
const bare = { status: 500, statusMessage: 'Internal Server Error', data: undefined }

describe('apiError', () => {
  it('shows the sentence the server wrote', () => {
    expect(apiError(written, PAGE)).toBe('Only owners and admins can connect integrations')
  })

  it('shows the page’s own sentence for a failure nobody wrote one for, never Nitro’s “Server Error”', () => {
    expect(apiError(unexpected, PAGE)).toBe(PAGE)
  })

  it('shows the page’s own sentence when only the HTTP status’s name came back', () => {
    expect(apiError(proxy, PAGE)).toBe(PAGE)
    expect(apiError(bare, PAGE)).toBe(PAGE)
    expect(apiError({ status: 500, statusMessage: 'Internal Server Error', data: { statusCode: 500 } }, PAGE)).toBe(PAGE)
  })

  it('shows the page’s own sentence when the server’s is empty', () => {
    expect(apiError({ status: 500, data: { statusMessage: '  ' } }, PAGE)).toBe(PAGE)
  })

  it('without a sentence from the page, says something went wrong', () => {
    expect(apiError(unexpected)).toBe('Something went wrong. Try again.')
  })

  it('says the server couldn’t be reached when nothing answered', () => {
    expect(apiError(new TypeError('Failed to fetch'), PAGE)).toBe('Could not reach the server. Check your connection and try again.')
  })
})

describe('serverSentence', () => {
  it('is the sentence the server wrote, or null', () => {
    expect(serverSentence(written.data)).toBe('Only owners and admins can connect integrations')
    expect(serverSentence(unexpected.data)).toBeNull()
    expect(serverSentence(proxy.data)).toBeNull()
    expect(serverSentence(null)).toBeNull()
    expect(serverSentence({ statusMessage: 7 })).toBeNull()
  })
})
