// Verovio 6.1+ requires the WebAssembly exception tag section. Check the
// actual binary feature before loading a large module on older WebViews.
export function supportsWasmTags() {
  return (
    typeof WebAssembly !== 'undefined' &&
    WebAssembly.validate(
      new Uint8Array([
        0,
        97,
        115,
        109,
        1,
        0,
        0,
        0, // module header
        1,
        4,
        1,
        96,
        0,
        0, // one () -> () type
        13,
        3,
        1,
        0,
        0, // one exception tag referencing type 0
      ]),
    )
  )
}

export async function loadScoreEngine(modern = supportsWasmTags()) {
  const [{ VerovioToolkit }, { default: factory }] = modern
    ? await Promise.all([import('verovio/esm'), import('verovio/wasm')])
    : await Promise.all([import('verovio-compat/esm'), import('verovio-compat/wasm')])
  const module = await factory()
  return () => new VerovioToolkit(module)
}

let engine: ReturnType<typeof loadScoreEngine> | undefined

export async function createScoreToolkit() {
  if (typeof WebAssembly === 'undefined') throw Error('此设备不支持 WebAssembly，请更新系统 WebView 后重试')
  try {
    engine ??= loadScoreEngine()
    const create = await engine
    return create()
  } catch (error) {
    engine = undefined
    console.error('排版引擎初始化失败', error)
    throw Error('无法启动乐谱排版引擎，请重试或更新系统 WebView。也可以导入 PDF 或图片。')
  }
}
