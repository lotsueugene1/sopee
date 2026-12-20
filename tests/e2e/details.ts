import type { Locator, Page } from '@playwright/test'

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A drop-down named `label`; its button also says what's chosen ("Access for Ann: Approver. Change") */
export const picker = (scope: Page | Locator, label: string) => scope.getByRole('button', { name: new RegExp(`^${escaped(label)}: `) })
/** Opens the drop-down named `label` and chooses `option`, matched on its whole name */
export async function choose(scope: Page | Locator, label: string, option: string) {
  await picker(scope, label).click()
  const page = 'goto' in scope ? scope : scope.page()
  await page.getByRole('option', { name: new RegExp(`^${escaped(option)}(\\s|$)`) }).click()
}
