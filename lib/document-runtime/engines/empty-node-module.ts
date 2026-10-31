// Stands in for Node built-ins (fs, path, crypto) in browser bundles. qpdf-wasm's Emscripten loader
// only requires them when running under Node, which the browser worker never does.
export {}
