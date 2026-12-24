declare module "libheif-js/libheif-wasm/libheif-bundle.mjs" {
  type Pixels = { data: Uint8ClampedArray; width: number; height: number };
  type HeifImage = {
    get_width(): number;
    get_height(): number;
    is_primary(): boolean;
    display(into: Pixels, done: (result: Pixels | null) => void): void;
  };
  export default function libheif(): { HeifDecoder: new () => { decode(file: Uint8Array): HeifImage[] } };
}
