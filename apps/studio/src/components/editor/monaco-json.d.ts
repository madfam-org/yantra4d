declare module 'monaco-editor/esm/vs/language/json/tokenization.js' {
  import type { languages } from 'monaco-editor/esm/vs/editor/editor.api.js'
  export function createTokenizationSupport(supportComments: boolean): languages.TokensProvider
}
