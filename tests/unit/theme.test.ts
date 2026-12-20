import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveLook, SIGN_IN_PATHS } from '../../app/config/theme'

describe('resolveLook', () => {
  const look = (appearance: 'light' | 'dark' | 'system', theme: 'default' | 'dracula' | 'solarized', systemDark: boolean, followSystem = false) =>
    resolveLook({ appearance, theme, systemDark, followSystem })

  it('follows the computer unless the person chose light or dark', () => {
    expect(look('system', 'default', true)).toEqual({ dark: true, theme: 'default' })
    expect(look('system', 'default', false)).toEqual({ dark: false, theme: 'default' })
    expect(look('light', 'default', true)).toEqual({ dark: false, theme: 'default' })
    expect(look('dark', 'default', false)).toEqual({ dark: true, theme: 'default' })
  })

  it('lets a theme built for one appearance decide it', () => {
    expect(look('light', 'dracula', false)).toEqual({ dark: true, theme: 'dracula' })
    expect(look('dark', 'solarized', true)).toEqual({ dark: false, theme: 'solarized' })
  })

  it('on the sign-in pages ignores every saved choice and follows the computer', () => {
    expect(look('light', 'default', true, true)).toEqual({ dark: true, theme: 'default' })
    expect(look('dark', 'dracula', false, true)).toEqual({ dark: false, theme: 'default' })
    expect(look('light', 'solarized', true, true)).toEqual({ dark: true, theme: 'default' })
  })
})

describe('SIGN_IN_PATHS', () => {
  const pagesDir = join(__dirname, '../../app/pages')
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.vue') ? [join(dir, e.name)] : []))
  // app/pages/invite/[token].vue -> /invite/x, app/pages/library/index.vue -> /library
  const route = (file: string) => '/' + relative(pagesDir, file).replace(/\.vue$/, '').replace(/(^|\/)index$/, '').replace(/\[+[^\]]+\]+/g, 'x')

  it('names exactly the pages that use the sign-in layout', () => {
    const pages = files(pagesDir)
    expect(pages.length).toBeGreaterThan(10)
    for (const file of pages) {
      const signIn = /layout:\s*'auth'/.test(readFileSync(file, 'utf8'))
      expect([route(file), SIGN_IN_PATHS.test(route(file))]).toEqual([route(file), signIn])
    }
  })

  it('matches a trailing slash but not longer paths that only start the same', () => {
    expect(SIGN_IN_PATHS.test('/login/')).toBe(true)
    expect(SIGN_IN_PATHS.test('/invite')).toBe(false)
    expect(SIGN_IN_PATHS.test('/login-help')).toBe(false)
    expect(SIGN_IN_PATHS.test('/invite/abc/more')).toBe(false)
  })
})
