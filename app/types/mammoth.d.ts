// mammoth's browser bundle has the same API as the package (its types live in mammoth/lib/index.d.ts)
declare module 'mammoth/mammoth.browser.js' {
  const mammoth: typeof import('mammoth')
  export default mammoth
}
