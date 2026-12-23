// Vitest config for the detection eval (see README.md). It is kept apart from the unit tests:
// a real run calls Amazon Bedrock. Impact analysis's search is pointed at memory-search.ts.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  root: at('..'),
  resolve: {
    alias: [
      { find: '#shared', replacement: at('../shared') },
      { find: '~~', replacement: at('..') },
      // Of the files the eval loads, only impact.ts imports '../retrieval'
      { find: /^\.\.\/retrieval$/, replacement: at('./memory-search.ts') },
    ],
  },
  test: {
    dir: at('.'),
    include: ['**/*.eval.ts'],
    environment: 'node',
    testTimeout: 60 * 60 * 1000,
    fileParallelism: false,
    silent: false,
  },
})
