// Both builds expose the same subset of the toolkit used by the reader.
declare module 'verovio-compat/esm' {
  export { VerovioToolkit } from 'verovio/esm'
}
declare module 'verovio-compat/wasm' {
  export { default } from 'verovio/wasm'
}
