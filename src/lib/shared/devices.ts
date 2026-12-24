/** Native screen resolutions of common computers and monitors. */
export type Device = { id: string; name: string; group: "Mac" | "Windows & laptops" | "Monitors & TVs"; width: number; height: number };

export const DEVICES: Device[] = [
  { id: "mba13-m", name: "MacBook Air 13″ (M2 and later)", group: "Mac", width: 2560, height: 1664 },
  { id: "mba15", name: "MacBook Air 15″", group: "Mac", width: 2880, height: 1864 },
  { id: "mba13-old", name: "MacBook Air 13″ (2018–2020, M1)", group: "Mac", width: 2560, height: 1600 },
  { id: "mbp13", name: "MacBook Pro 13″", group: "Mac", width: 2560, height: 1600 },
  { id: "mbp14", name: "MacBook Pro 14″", group: "Mac", width: 3024, height: 1964 },
  { id: "mbp16", name: "MacBook Pro 16″", group: "Mac", width: 3456, height: 2234 },
  { id: "imac24", name: "iMac 24″", group: "Mac", width: 4480, height: 2520 },
  { id: "imac27", name: "iMac 27″ (5K)", group: "Mac", width: 5120, height: 2880 },
  { id: "studio", name: "Apple Studio Display", group: "Mac", width: 5120, height: 2880 },
  { id: "xdr", name: "Pro Display XDR", group: "Mac", width: 6016, height: 3384 },

  { id: "win-fhd", name: "Most Windows laptops (Full HD)", group: "Windows & laptops", width: 1920, height: 1080 },
  { id: "win-fhdplus", name: "Laptop with 16:10 screen (FHD+)", group: "Windows & laptops", width: 1920, height: 1200 },
  { id: "win-qhdplus", name: "Laptop with 2.5K screen (QHD+)", group: "Windows & laptops", width: 2560, height: 1600 },
  { id: "win-4kplus", name: "Laptop with 4K+ / OLED screen", group: "Windows & laptops", width: 3840, height: 2400 },
  { id: "win-hd", name: "Budget / older laptop (HD)", group: "Windows & laptops", width: 1366, height: 768 },
  { id: "surface-l13", name: "Surface Laptop 13.5″", group: "Windows & laptops", width: 2256, height: 1504 },
  { id: "surface-l15", name: "Surface Laptop 15″", group: "Windows & laptops", width: 2496, height: 1664 },
  { id: "surface-pro", name: "Surface Pro", group: "Windows & laptops", width: 2880, height: 1920 },
  { id: "chromebook", name: "Chromebook", group: "Windows & laptops", width: 1920, height: 1080 },

  { id: "mon24", name: "24″ monitor", group: "Monitors & TVs", width: 1920, height: 1080 },
  { id: "mon27", name: "27″ monitor (QHD)", group: "Monitors & TVs", width: 2560, height: 1440 },
  { id: "mon4k", name: "27–32″ 4K monitor", group: "Monitors & TVs", width: 3840, height: 2160 },
  { id: "uw34", name: "34″ ultrawide", group: "Monitors & TVs", width: 3440, height: 1440 },
  { id: "uw29", name: "29″ ultrawide", group: "Monitors & TVs", width: 2560, height: 1080 },
  { id: "suw49", name: "49″ super ultrawide", group: "Monitors & TVs", width: 5120, height: 1440 },
  { id: "tv4k", name: "4K TV", group: "Monitors & TVs", width: 3840, height: 2160 },
];
