// imagetracerjs (public domain, Unlicense) ships no types; these cover the parts the tracer uses.
declare module "imagetracerjs" {
  type Rgba = { r: number; g: number; b: number; a: number }
  type ImageLike = { width: number; height: number; data: Uint8ClampedArray }
  type Indexed = { array: number[][]; palette: Rgba[] }
  type Options = Record<string, unknown>
  type Layer = unknown[]
  const ImageTracer: {
    versionnumber: string
    checkoptions(options: Options): Options
    colorquantization(image: ImageLike, options: Options): Indexed
    layeringstep(indexed: Indexed, color: number): number[][]
    pathscan(layer: number[][], pathomit: number): unknown
    internodes(paths: unknown, options: Options): unknown
    batchtracepaths(internodes: unknown, ltres: number, qtres: number): Layer
    getsvgstring(tracedata: { layers: Layer[]; palette: Rgba[]; width: number; height: number }, options: Options): string
  }
  export default ImageTracer
}
