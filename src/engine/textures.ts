import * as THREE from 'three';

export interface ProceduralTextures {
  grassMap: THREE.CanvasTexture;
  grassNormalMap: THREE.CanvasTexture;
  grassRoughnessMap: THREE.CanvasTexture;
  grassAoMap: THREE.CanvasTexture;
  soilRockMap: THREE.CanvasTexture;
  soilRockNormalMap: THREE.CanvasTexture;
  soilRockRoughnessMap: THREE.CanvasTexture;
  stonePathMap: THREE.CanvasTexture;
  stoneNormalMap: THREE.CanvasTexture;
  stoneRoughnessMap: THREE.CanvasTexture;
  stoneAoMap: THREE.CanvasTexture;
  brickPathMap: THREE.CanvasTexture;
  brickNormalMap: THREE.CanvasTexture;
  brickRoughnessMap: THREE.CanvasTexture;
  brickAoMap: THREE.CanvasTexture;
  woodPathMap: THREE.CanvasTexture;
  woodNormalMap: THREE.CanvasTexture;
  woodRoughnessMap: THREE.CanvasTexture;
  woodAoMap: THREE.CanvasTexture;
  brushedMetalMap: THREE.CanvasTexture;
  brushedMetalNormalMap: THREE.CanvasTexture;
  brushedMetalRoughnessMap: THREE.CanvasTexture;
  facadeStuccoMap: THREE.CanvasTexture;
  facadeStuccoNormalMap: THREE.CanvasTexture;
  facadeStuccoRoughnessMap: THREE.CanvasTexture;
  terracottaRoofMap: THREE.CanvasTexture;
  terracottaRoofNormalMap: THREE.CanvasTexture;
  terracottaRoofRoughnessMap: THREE.CanvasTexture;
  stripeAwningMap: THREE.CanvasTexture;
  fabricNormalMap: THREE.CanvasTexture;
  fabricRoughnessMap: THREE.CanvasTexture;
  parkingAsphaltMap: THREE.CanvasTexture;
  parkingNormalMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  waterNormalMap: THREE.CanvasTexture;
  foliageLeafMap: THREE.CanvasTexture;
  foliageLeafAlphaMap: THREE.CanvasTexture;
  npcFaceMap: THREE.CanvasTexture;
  npcFaceTiredMap: THREE.CanvasTexture;
  npcFacePainMap: THREE.CanvasTexture;
  npcFaceFaintMap: THREE.CanvasTexture;
  npcClothNormalMap: THREE.CanvasTexture;
  petFaceMap: THREE.CanvasTexture;
  rainStreakMap: THREE.CanvasTexture;
}

let cachedTextures: ProceduralTextures | null = null;

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, y: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * valueNoise2D(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function buildNormalFromHeight(
  heightField: Float32Array,
  size: number,
  strength: number,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      const dx = (heightField[y * size + xp] - heightField[y * size + xm]) * strength;
      const dy = (heightField[yp * size + x] - heightField[ym * size + x]) * strength;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const nx = (-dx / len) * 0.5 + 0.5;
      const ny = (-dy / len) * 0.5 + 0.5;
      const nz = (1 / len) * 0.5 + 0.5;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(nx * 255);
      data[idx + 1] = Math.round(ny * 255);
      data[idx + 2] = Math.round(nz * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildGrayscaleFromField(
  field: Float32Array,
  size: number,
  minVal: number,
  maxVal: number,
  maxAnisotropy = 4,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(1, field[i]));
    const byte = Math.round((minVal + v * (maxVal - minVal)) * 255);
    const idx = i * 4;
    data[idx] = byte;
    data[idx + 1] = byte;
    data[idx + 2] = byte;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export interface TextureBuildOptions {
  maxAnisotropy?: number;
  isMobile?: boolean;
}

export function getProceduralTextures(
  maxAnisotropyOrOpts: number | TextureBuildOptions = 4,
): ProceduralTextures {
  if (cachedTextures) return cachedTextures;

  const opts: TextureBuildOptions =
    typeof maxAnisotropyOrOpts === 'number'
      ? { maxAnisotropy: maxAnisotropyOrOpts, isMobile: false }
      : maxAnisotropyOrOpts;
  const isMobile = Boolean(opts.isMobile);
  const maxAnisotropy = isMobile ? Math.min(4, opts.maxAnisotropy ?? 4) : (opts.maxAnisotropy ?? 4);
  const grassRes = isMobile ? 256 : 512;
  const bladeCount = isMobile ? 3200 : 8500;
  const parkRes = isMobile ? 256 : 512;

  // 1. Lush park grass multi-channel PBR set (Diffuse, Normal, Roughness, AO)
  const [grassCanvas, gCtx] = createCanvas(grassRes, grassRes);
  const grassHeights = new Float32Array(256 * 256);
  const grassRough = new Float32Array(256 * 256);
  const grassAo = new Float32Array(256 * 256);

  const gImg = gCtx.createImageData(grassRes, grassRes);
  const freqScale = 512 / grassRes;
  for (let y = 0; y < grassRes; y++) {
    for (let x = 0; x < grassRes; x++) {
      const sx = x * freqScale;
      const sy = y * freqScale;
      const n1 = fbm2D(sx * 0.025, sy * 0.025, 4);
      const n2 = valueNoise2D(sx * 0.14, sy * 0.14);
      const stripe = ((Math.floor(sx / 64) % 2) === 0 ? 1.03 : 0.96);
      const r = Math.min(255, Math.round((56 + n1 * 48 + n2 * 16) * stripe));
      const g = Math.min(255, Math.round((112 + n1 * 60 + n2 * 22) * stripe));
      const b = Math.min(255, Math.round((48 + n1 * 32 + n2 * 12) * stripe));
      const idx = (y * grassRes + x) * 4;
      gImg.data[idx] = r;
      gImg.data[idx + 1] = g;
      gImg.data[idx + 2] = b;
      gImg.data[idx + 3] = 255;
    }
  }
  gCtx.putImageData(gImg, 0, 0);

  // Fine blades and organic micro-clumps
  for (let i = 0; i < bladeCount; i++) {
    const x = hash2D(i, 1.3) * grassRes;
    const y = hash2D(i, 7.9) * grassRes;
    const tone = hash2D(i, 3.7);
    gCtx.fillStyle =
      tone < 0.34
        ? 'rgba(98, 168, 76, 0.36)'
        : tone < 0.68
          ? 'rgba(42, 92, 42, 0.38)'
          : 'rgba(132, 186, 86, 0.25)';
    gCtx.fillRect(x, y, (1.5 + tone * 2.2) / freqScale, (3 + tone * 5.5) / freqScale);
  }
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const h = fbm2D(x * 0.12, y * 0.12, 3) * 0.65 + hash2D(x, y) * 0.35;
      grassHeights[y * 256 + x] = h;
      grassRough[y * 256 + x] = 0.85 + (1 - h) * 0.15;
      grassAo[y * 256 + x] = 0.65 + h * 0.35;
    }
  }
  const grassMap = new THREE.CanvasTexture(grassCanvas);
  grassMap.colorSpace = THREE.SRGBColorSpace;
  grassMap.wrapS = THREE.RepeatWrapping;
  grassMap.wrapT = THREE.RepeatWrapping;
  grassMap.repeat.set(36, 36);
  grassMap.anisotropy = maxAnisotropy;

  const grassNormalMap = buildNormalFromHeight(grassHeights, 256, 0.65, maxAnisotropy);
  grassNormalMap.repeat.set(36, 36);
  const grassRoughnessMap = buildGrayscaleFromField(grassRough, 256, 0.82, 0.99, maxAnisotropy);
  grassRoughnessMap.repeat.set(36, 36);
  const grassAoMap = buildGrayscaleFromField(grassAo, 256, 0.72, 1.0, maxAnisotropy);
  grassAoMap.repeat.set(36, 36);

  // 1b. Soil / Cliff Rock PBR set for sculpted hill slopes
  const [soilCanvas, soCtx] = createCanvas(256, 256);
  const soilHeights = new Float32Array(256 * 256);
  const soilRough = new Float32Array(256 * 256);
  const sImg = soCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = fbm2D(x * 0.06, y * 0.06, 4);
      const ridge = Math.abs(fbm2D(x * 0.14, y * 0.08, 3) - 0.5) * 2.0;
      const h = n * 0.65 + (1 - ridge) * 0.35;
      soilHeights[y * 256 + x] = h;
      soilRough[y * 256 + x] = 0.78 + (1 - h) * 0.2;
      const idx = (y * 256 + x) * 4;
      sImg.data[idx] = Math.round(98 + h * 46);
      sImg.data[idx + 1] = Math.round(92 + h * 42);
      sImg.data[idx + 2] = Math.round(82 + h * 36);
      sImg.data[idx + 3] = 255;
    }
  }
  soCtx.putImageData(sImg, 0, 0);
  const soilRockMap = new THREE.CanvasTexture(soilCanvas);
  soilRockMap.colorSpace = THREE.SRGBColorSpace;
  soilRockMap.wrapS = THREE.RepeatWrapping;
  soilRockMap.wrapT = THREE.RepeatWrapping;
  soilRockMap.repeat.set(22, 22);
  soilRockMap.anisotropy = maxAnisotropy;
  const soilRockNormalMap = buildNormalFromHeight(soilHeights, 256, 1.65, maxAnisotropy);
  soilRockNormalMap.repeat.set(22, 22);
  const soilRockRoughnessMap = buildGrayscaleFromField(soilRough, 256, 0.75, 0.98, maxAnisotropy);
  soilRockRoughnessMap.repeat.set(22, 22);

  // 2. Carved Cobblestone Path PBR set
  const [stoneCanvas, stnCtx] = createCanvas(256, 256);
  const stoneHeights = new Float32Array(256 * 256);
  const stoneRough = new Float32Array(256 * 256);
  const stoneAo = new Float32Array(256 * 256);
  stnCtx.fillStyle = '#5a6270';
  stnCtx.fillRect(0, 0, 256, 256);
  const cols = 8;
  const rows = 8;
  const cw = 256 / cols;
  const ch = 256 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const offset = r % 2 === 0 ? 0 : cw * 0.5;
      const sx = (c * cw + offset) % 256;
      const sy = r * ch;
      const tone = hash2D(c + r * 8, 2.1);
      const shade = 148 + Math.floor(tone * 34);
      const warm = Math.floor(hash2D(r, c) * 10);
      stnCtx.fillStyle = `rgb(${shade + warm}, ${shade + 4}, ${shade + 8})`;
      stnCtx.fillRect(sx + 2, sy + 2, cw - 4, ch - 4);
      if (sx + cw > 256) {
        stnCtx.fillRect(sx - 256 + 2, sy + 2, cw - 4, ch - 4);
      }
      // Subtle highlight edge on upper stone bevel
      stnCtx.fillStyle = 'rgba(255,255,255,0.12)';
      stnCtx.fillRect(sx + 2, sy + 2, cw - 4, 2);
    }
  }
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const ry = y % ch;
      const rowIdx = Math.floor(y / ch);
      const rx = (x + (rowIdx % 2 === 0 ? 0 : cw * 0.5)) % cw;
      const edge = Math.min(rx, cw - rx, ry, ch - ry);
      const isGrout = edge < 2.2;
      const grain = fbm2D(x * 0.18, y * 0.18, 3);
      stoneHeights[y * 256 + x] = isGrout ? 0.08 : Math.min(1, 0.55 + (edge / 8) * 0.35 + grain * 0.2);
      stoneRough[y * 256 + x] = isGrout ? 0.96 : 0.65 + grain * 0.25;
      stoneAo[y * 256 + x] = isGrout ? 0.35 : Math.min(1, 0.72 + (edge / 6) * 0.28);
    }
  }
  const stonePathMap = new THREE.CanvasTexture(stoneCanvas);
  stonePathMap.colorSpace = THREE.SRGBColorSpace;
  stonePathMap.wrapS = THREE.RepeatWrapping;
  stonePathMap.wrapT = THREE.RepeatWrapping;
  stonePathMap.anisotropy = maxAnisotropy;
  const stoneNormalMap = buildNormalFromHeight(stoneHeights, 256, 2.1, maxAnisotropy);
  const stoneRoughnessMap = buildGrayscaleFromField(stoneRough, 256, 0.62, 0.98, maxAnisotropy);
  const stoneAoMap = buildGrayscaleFromField(stoneAo, 256, 0.42, 1.0, maxAnisotropy);

  // 3. Terracotta Herringbone Brick Path PBR set
  const [brickCanvas, bCtx] = createCanvas(256, 256);
  const brickHeights = new Float32Array(256 * 256);
  const brickRough = new Float32Array(256 * 256);
  const brickAo = new Float32Array(256 * 256);
  bCtx.fillStyle = '#4e372b';
  bCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 4; c++) {
      const offset = r % 2 === 0 ? 0 : 32;
      const bx = (c * 64 + offset) % 256;
      const by = r * 32;
      const n = hash2D(c * 7 + r, 5.2);
      const red = 158 + Math.floor(n * 38);
      const grn = 76 + Math.floor(n * 24);
      const blu = 58 + Math.floor(n * 18);
      bCtx.fillStyle = `rgb(${red}, ${grn}, ${blu})`;
      bCtx.fillRect(bx + 2, by + 2, 60, 28);
      if (bx + 64 > 256) bCtx.fillRect(bx - 256 + 2, by + 2, 60, 28);
    }
  }
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const ry = y % 32;
      const rowIdx = Math.floor(y / 32);
      const rx = (x + (rowIdx % 2 === 0 ? 0 : 32)) % 64;
      const edge = Math.min(rx, 64 - rx, ry, 32 - ry);
      const isGrout = edge < 2.2;
      const grain = valueNoise2D(x * 0.25, y * 0.25);
      brickHeights[y * 256 + x] = isGrout ? 0.1 : 0.72 + grain * 0.28;
      brickRough[y * 256 + x] = isGrout ? 0.96 : 0.74 + grain * 0.18;
      brickAo[y * 256 + x] = isGrout ? 0.4 : 0.78 + Math.min(0.22, edge * 0.04);
    }
  }
  const brickPathMap = new THREE.CanvasTexture(brickCanvas);
  brickPathMap.colorSpace = THREE.SRGBColorSpace;
  brickPathMap.wrapS = THREE.RepeatWrapping;
  brickPathMap.wrapT = THREE.RepeatWrapping;
  brickPathMap.anisotropy = maxAnisotropy;
  const brickNormalMap = buildNormalFromHeight(brickHeights, 256, 1.9, maxAnisotropy);
  const brickRoughnessMap = buildGrayscaleFromField(brickRough, 256, 0.72, 0.98, maxAnisotropy);
  const brickAoMap = buildGrayscaleFromField(brickAo, 256, 0.45, 1.0, maxAnisotropy);

  // 4. Veined Hardwood Boardwalk PBR set
  const [woodCanvas, wCtx] = createCanvas(256, 256);
  const woodHeights = new Float32Array(256 * 256);
  const woodRough = new Float32Array(256 * 256);
  const woodAo = new Float32Array(256 * 256);
  wCtx.fillStyle = '#472d19';
  wCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) {
    const shade = 112 + Math.floor(hash2D(r, 9.1) * 30);
    wCtx.fillStyle = `rgb(${shade + 28}, ${shade}, ${shade - 34})`;
    wCtx.fillRect(0, r * 32 + 2, 256, 28);
    // Fine wood grain streaks
    for (let g = 0; g < 10; g++) {
      wCtx.fillStyle = g % 2 === 0 ? 'rgba(40, 22, 10, 0.18)' : 'rgba(220, 175, 125, 0.1)';
      wCtx.fillRect(0, r * 32 + 4 + g * 2.5, 256, 1.2);
    }
  }
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const ry = y % 32;
      const isGap = ry < 2 || ry > 30;
      const grain = fbm2D(x * 0.04, y * 0.42, 3);
      woodHeights[y * 256 + x] = isGap ? 0.08 : 0.65 + grain * 0.35;
      woodRough[y * 256 + x] = isGap ? 0.96 : 0.58 + (1 - grain) * 0.3;
      woodAo[y * 256 + x] = isGap ? 0.32 : 0.78 + grain * 0.22;
    }
  }
  const woodPathMap = new THREE.CanvasTexture(woodCanvas);
  woodPathMap.colorSpace = THREE.SRGBColorSpace;
  woodPathMap.wrapS = THREE.RepeatWrapping;
  woodPathMap.wrapT = THREE.RepeatWrapping;
  woodPathMap.anisotropy = maxAnisotropy;
  const woodNormalMap = buildNormalFromHeight(woodHeights, 256, 1.45, maxAnisotropy);
  const woodRoughnessMap = buildGrayscaleFromField(woodRough, 256, 0.55, 0.98, maxAnisotropy);
  const woodAoMap = buildGrayscaleFromField(woodAo, 256, 0.38, 1.0, maxAnisotropy);

  // 5. Brushed Steel / Architectural Metal PBR set
  const [metalCanvas, mCtx] = createCanvas(256, 256);
  const metalHeights = new Float32Array(256 * 256);
  const metalRough = new Float32Array(256 * 256);
  const mImg = mCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    const streak = fbm2D(0.5, y * 0.48, 3);
    for (let x = 0; x < 256; x++) {
      const micro = valueNoise2D(x * 0.08, y * 0.7) * 0.5 + streak * 0.5;
      const seam = (x % 128 < 2 || y % 128 < 2) ? 0.72 : 1.0;
      metalHeights[y * 256 + x] = micro * seam;
      metalRough[y * 256 + x] = 0.24 + micro * 0.22;
      const shade = Math.round((185 + micro * 42) * seam);
      const idx = (y * 256 + x) * 4;
      mImg.data[idx] = shade;
      mImg.data[idx + 1] = Math.min(255, shade + 4);
      mImg.data[idx + 2] = Math.min(255, shade + 10);
      mImg.data[idx + 3] = 255;
    }
  }
  mCtx.putImageData(mImg, 0, 0);
  const brushedMetalMap = new THREE.CanvasTexture(metalCanvas);
  brushedMetalMap.colorSpace = THREE.SRGBColorSpace;
  brushedMetalMap.wrapS = THREE.RepeatWrapping;
  brushedMetalMap.wrapT = THREE.RepeatWrapping;
  brushedMetalMap.anisotropy = maxAnisotropy;
  const brushedMetalNormalMap = buildNormalFromHeight(metalHeights, 256, 0.85, maxAnisotropy);
  const brushedMetalRoughnessMap = buildGrayscaleFromField(metalRough, 256, 0.22, 0.55, maxAnisotropy);

  // 6. Architectural Plaster / Carved Stone Stucco PBR set (tintable via material.color!)
  const [stuccoCanvas, suCtx] = createCanvas(256, 256);
  const stuccoHeights = new Float32Array(256 * 256);
  const stuccoRough = new Float32Array(256 * 256);
  const suImg = suCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const n = fbm2D(x * 0.09, y * 0.09, 4);
      const seam = y % 64 < 2 ? 0.84 : 1.0;
      stuccoHeights[y * 256 + x] = n * seam;
      stuccoRough[y * 256 + x] = 0.72 + (1 - n) * 0.2;
      const v = Math.round((224 + n * 28) * seam);
      const idx = (y * 256 + x) * 4;
      suImg.data[idx] = v;
      suImg.data[idx + 1] = v;
      suImg.data[idx + 2] = v;
      suImg.data[idx + 3] = 255;
    }
  }
  suCtx.putImageData(suImg, 0, 0);
  const facadeStuccoMap = new THREE.CanvasTexture(stuccoCanvas);
  facadeStuccoMap.colorSpace = THREE.SRGBColorSpace;
  facadeStuccoMap.wrapS = THREE.RepeatWrapping;
  facadeStuccoMap.wrapT = THREE.RepeatWrapping;
  facadeStuccoMap.anisotropy = maxAnisotropy;
  const facadeStuccoNormalMap = buildNormalFromHeight(stuccoHeights, 256, 1.05, maxAnisotropy);
  const facadeStuccoRoughnessMap = buildGrayscaleFromField(stuccoRough, 256, 0.68, 0.94, maxAnisotropy);

  // 7. Scalloped Roof Tiles PBR set (tintable via material.color!)
  const [roofCanvas, rfCtx] = createCanvas(256, 256);
  const roofHeights = new Float32Array(256 * 256);
  const roofRough = new Float32Array(256 * 256);
  const rfImg = rfCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const col = (x % 32) / 32;
      const row = (y % 32) / 32;
      const arch = Math.sin(col * Math.PI) * 0.55 + (1 - row) * 0.45;
      const grain = valueNoise2D(x * 0.16, y * 0.16) * 0.18;
      const h = Math.max(0, Math.min(1, arch + grain));
      roofHeights[y * 256 + x] = h;
      roofRough[y * 256 + x] = 0.52 + (1 - h) * 0.35;
      const shade = Math.round(188 + h * 64);
      const idx = (y * 256 + x) * 4;
      rfImg.data[idx] = shade;
      rfImg.data[idx + 1] = shade;
      rfImg.data[idx + 2] = shade;
      rfImg.data[idx + 3] = 255;
    }
  }
  rfCtx.putImageData(rfImg, 0, 0);
  const terracottaRoofMap = new THREE.CanvasTexture(roofCanvas);
  terracottaRoofMap.colorSpace = THREE.SRGBColorSpace;
  terracottaRoofMap.wrapS = THREE.RepeatWrapping;
  terracottaRoofMap.wrapT = THREE.RepeatWrapping;
  terracottaRoofMap.repeat.set(2, 2);
  terracottaRoofMap.anisotropy = maxAnisotropy;
  const terracottaRoofNormalMap = buildNormalFromHeight(roofHeights, 256, 1.8, maxAnisotropy);
  terracottaRoofNormalMap.repeat.set(2, 2);
  const terracottaRoofRoughnessMap = buildGrayscaleFromField(roofRough, 256, 0.52, 0.9, maxAnisotropy);
  terracottaRoofRoughnessMap.repeat.set(2, 2);

  // 8. Woven Carnival Awning Fabric PBR set
  const [stripeCanvas, stCtx] = createCanvas(256, 256);
  const fabricHeights = new Float32Array(256 * 256);
  const fabricRough = new Float32Array(256 * 256);
  for (let i = 0; i < 8; i++) {
    stCtx.fillStyle = i % 2 === 0 ? '#f8fafc' : '#dc2626';
    stCtx.fillRect(i * 32, 0, 32, 256);
  }
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const weave = ((x % 4 < 2) !== (y % 4 < 2)) ? 0.78 : 0.35;
      fabricHeights[y * 256 + x] = weave;
      fabricRough[y * 256 + x] = 0.85 + (1 - weave) * 0.1;
    }
  }
  const stripeAwningMap = new THREE.CanvasTexture(stripeCanvas);
  stripeAwningMap.colorSpace = THREE.SRGBColorSpace;
  stripeAwningMap.wrapS = THREE.RepeatWrapping;
  stripeAwningMap.wrapT = THREE.RepeatWrapping;
  stripeAwningMap.anisotropy = maxAnisotropy;
  const fabricNormalMap = buildNormalFromHeight(fabricHeights, 256, 0.55, maxAnisotropy);
  const fabricRoughnessMap = buildGrayscaleFromField(fabricRough, 256, 0.82, 0.96, maxAnisotropy);

  // 9. Parking Asphalt with yellow bay lines + normal map
  const [parkCanvas, pCtx] = createCanvas(parkRes, parkRes);
  const parkScale = parkRes / 512;
  const parkHeights = new Float32Array(256 * 256);
  pCtx.save();
  pCtx.scale(parkScale, parkScale);
  pCtx.fillStyle = '#2b303b';
  pCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < (isMobile ? 1400 : 3200); i++) {
    pCtx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    pCtx.fillRect(hash2D(i, 1.1) * 512, hash2D(i, 4.4) * 512, 2, 2);
  }
  pCtx.strokeStyle = '#facc15';
  pCtx.lineWidth = 5;
  for (let x = 64; x < 512; x += 90) {
    pCtx.beginPath();
    pCtx.moveTo(x, 30);
    pCtx.lineTo(x, 190);
    pCtx.moveTo(x, 322);
    pCtx.lineTo(x, 482);
    pCtx.stroke();
  }
  pCtx.restore();
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      parkHeights[y * 256 + x] = hash2D(x, y) * 0.5 + fbm2D(x * 0.25, y * 0.25, 2) * 0.5;
    }
  }
  const parkingAsphaltMap = new THREE.CanvasTexture(parkCanvas);
  parkingAsphaltMap.colorSpace = THREE.SRGBColorSpace;
  parkingAsphaltMap.anisotropy = maxAnisotropy;
  const parkingNormalMap = buildNormalFromHeight(parkHeights, 256, 0.7, maxAnisotropy);

  // 10. Radial soft contact shadow texture
  const [shadowCanvas, shCtx] = createCanvas(128, 128);
  const grad = shCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.54)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);

  // 11. Multi-octave Organic Tileable Water Normal Map
  const wRes = isMobile ? 256 : 512;
  const [waterCanvas, waCtx] = createCanvas(wRes, wRes);
  const waterHeights = new Float32Array(wRes * wRes);
  const waveModes: [number, number, number, number][] = [
    [2, 3, 0.28, 0.4],
    [-4, 3, 0.24, 1.3],
    [5, -4, 0.18, 2.1],
    [7, 6, 0.13, 0.9],
    [-9, 5, 0.09, 2.8],
    [13, -11, 0.06, 1.7],
    [-17, -14, 0.04, 0.5],
  ];
  for (let y = 0; y < wRes; y++) {
    const v = (y / wRes) * Math.PI * 2;
    for (let x = 0; x < wRes; x++) {
      const u = (x / wRes) * Math.PI * 2;
      let h = 0;
      for (let m = 0; m < waveModes.length; m++) {
        const [kx, ky, amp, ph] = waveModes[m];
        const s = Math.sin(u * kx + v * ky + ph);
        // Slightly sharper crests & flatter troughs like real trochoidal capillary ripples
        h += (s + 0.22 * Math.sin(2 * (u * kx + v * ky + ph))) * amp;
      }
      waterHeights[y * wRes + x] = h * 0.5 + 0.5;
    }
  }
  const waImg = waCtx.createImageData(wRes, wRes);
  const wStrength = isMobile ? 2.5 : 3.2;
  for (let y = 0; y < wRes; y++) {
    for (let x = 0; x < wRes; x++) {
      const xm = (x - 1 + wRes) % wRes;
      const xp = (x + 1) % wRes;
      const ym = (y - 1 + wRes) % wRes;
      const yp = (y + 1) % wRes;
      const dx = (waterHeights[y * wRes + xp] - waterHeights[y * wRes + xm]) * wStrength;
      const dy = (waterHeights[yp * wRes + x] - waterHeights[ym * wRes + x]) * wStrength;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * wRes + x) * 4;
      waImg.data[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      waImg.data[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      waImg.data[idx + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      waImg.data[idx + 3] = 255;
    }
  }
  waCtx.putImageData(waImg, 0, 0);
  const waterNormalMap = new THREE.CanvasTexture(waterCanvas);
  waterNormalMap.colorSpace = THREE.NoColorSpace;
  waterNormalMap.wrapS = THREE.RepeatWrapping;
  waterNormalMap.wrapT = THREE.RepeatWrapping;
  waterNormalMap.repeat.set(3.5, 3.5);
  waterNormalMap.anisotropy = maxAnisotropy;

  // 12. Foliage Leaf Cluster Texture + Alpha Cutout Map for AAA Trees
  const [leafCanvas, lCtx] = createCanvas(256, 256);
  const [leafAlphaCanvas, laCtx] = createCanvas(256, 256);
  lCtx.fillStyle = '#3f7d2c';
  lCtx.fillRect(0, 0, 256, 256);
  laCtx.fillStyle = '#000000';
  laCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 65; i++) {
    const ang = hash2D(i, 1.9) * Math.PI * 2;
    const rad = Math.sqrt(hash2D(i, 4.7)) * 88;
    const lx = 128 + Math.cos(ang) * rad;
    const ly = 128 + Math.sin(ang) * rad;
    const rx = 18 + hash2D(i, 7.2) * 18;
    const ry = 10 + hash2D(i, 9.4) * 11;
    const rot = ang + (hash2D(i, 2.3) - 0.5) * 1.2;
    const shade = 140 + Math.floor(hash2D(i, 5.5) * 85);

    lCtx.save();
    lCtx.translate(lx, ly);
    lCtx.rotate(rot);
    lCtx.fillStyle = `rgb(${Math.round(shade * 0.65)}, ${shade}, ${Math.round(shade * 0.52)})`;
    lCtx.beginPath();
    lCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    lCtx.fill();
    lCtx.restore();

    laCtx.save();
    laCtx.translate(lx, ly);
    laCtx.rotate(rot);
    laCtx.fillStyle = '#ffffff';
    laCtx.beginPath();
    laCtx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    laCtx.fill();
    laCtx.restore();
  }
  const foliageLeafMap = new THREE.CanvasTexture(leafCanvas);
  foliageLeafMap.colorSpace = THREE.SRGBColorSpace;
  foliageLeafMap.anisotropy = maxAnisotropy;
  const foliageLeafAlphaMap = new THREE.CanvasTexture(leafAlphaCanvas);
  foliageLeafAlphaMap.colorSpace = THREE.NoColorSpace;

  // 13. Detailed Human Facial Features Map + Cloth Weave Normal Map
  const [faceCanvas, fCtx] = createCanvas(512, 256);
  fCtx.fillStyle = '#ffffff';
  fCtx.fillRect(0, 0, 512, 256);

  const cx = 256;
  const cy = 128;
  const drawCheek = (x: number, y: number) => {
    const g = fCtx.createRadialGradient(x, y, 2, x, y, 26);
    g.addColorStop(0, 'rgba(232, 118, 124, 0.25)');
    g.addColorStop(0.6, 'rgba(232, 118, 124, 0.08)');
    g.addColorStop(1, 'rgba(232, 118, 124, 0)');
    fCtx.fillStyle = g;
    fCtx.beginPath();
    fCtx.arc(x, y, 26, 0, Math.PI * 2);
    fCtx.fill();
  };
  drawCheek(cx - 34, cy + 15);
  drawCheek(cx + 34, cy + 15);

  const drawEye = (ex: number, ey: number, isLeft: boolean) => {
    // Natural brow arch with tapered outer tail
    fCtx.strokeStyle = '#2d1c12';
    fCtx.lineWidth = 3.8;
    fCtx.lineCap = 'round';
    fCtx.beginPath();
    fCtx.moveTo(ex - 11.5, ey - (isLeft ? 15 : 16.5));
    fCtx.quadraticCurveTo(ex, ey - 22, ex + 11.5, ey - (isLeft ? 16.5 : 15));
    fCtx.stroke();

    // Soft eyelid crease
    fCtx.strokeStyle = 'rgba(115, 70, 48, 0.42)';
    fCtx.lineWidth = 1.8;
    fCtx.beginPath();
    fCtx.arc(ex, ey - 2, 11, Math.PI * 1.12, Math.PI * 1.88);
    fCtx.stroke();

    // Sclera with slight soft shadow rim
    fCtx.fillStyle = '#fcfcfd';
    fCtx.beginPath();
    fCtx.ellipse(ex, ey, 9.5, 10.2, 0, 0, Math.PI * 2);
    fCtx.fill();
    fCtx.strokeStyle = 'rgba(30, 18, 14, 0.5)';
    fCtx.lineWidth = 1.4;
    fCtx.stroke();

    // Defined upper eyelash curve
    fCtx.strokeStyle = '#18100d';
    fCtx.lineWidth = 2.6;
    fCtx.beginPath();
    fCtx.ellipse(ex, ey, 9.6, 10.2, 0, Math.PI * 1.08, Math.PI * 1.92);
    fCtx.stroke();

    // Multi-tone realistic iris + dark pupil + specular catchlight
    const irisGrad = fCtx.createRadialGradient(ex, ey + 1.2, 1.5, ex, ey + 0.5, 6.2);
    irisGrad.addColorStop(0, '#5a3921');
    irisGrad.addColorStop(0.65, '#3b2414');
    irisGrad.addColorStop(1, '#1e120a');
    fCtx.fillStyle = irisGrad;
    fCtx.beginPath();
    fCtx.arc(ex, ey + 0.5, 6.0, 0, Math.PI * 2);
    fCtx.fill();

    fCtx.fillStyle = '#0b1120';
    fCtx.beginPath();
    fCtx.arc(ex, ey + 0.5, 3.0, 0, Math.PI * 2);
    fCtx.fill();

    // Primary and secondary catchlights
    fCtx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    fCtx.beginPath();
    fCtx.arc(ex - 2.1, ey - 2.1, 2.0, 0, Math.PI * 2);
    fCtx.fill();
    fCtx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    fCtx.beginPath();
    fCtx.arc(ex + 2.0, ey + 2.2, 0.9, 0, Math.PI * 2);
    fCtx.fill();
  };
  drawEye(cx - 21, cy - 7, true);
  drawEye(cx + 21, cy - 7, false);

  // Subtle nose bridge & natural nostril tip shadow
  fCtx.strokeStyle = 'rgba(115, 68, 45, 0.25)';
  fCtx.lineWidth = 2.2;
  fCtx.beginPath();
  fCtx.moveTo(cx - 1.5, cy - 2);
  fCtx.quadraticCurveTo(cx - 2.5, cy + 5, cx - 1, cy + 8);
  fCtx.stroke();

  fCtx.strokeStyle = 'rgba(120, 68, 44, 0.45)';
  fCtx.lineWidth = 2.4;
  fCtx.beginPath();
  fCtx.arc(cx, cy + 9, 4.4, 0.2 * Math.PI, 0.8 * Math.PI);
  fCtx.stroke();

  // Natural upper/lower lip shading with gentle friendly smile
  fCtx.fillStyle = 'rgba(190, 92, 86, 0.24)';
  fCtx.beginPath();
  fCtx.ellipse(cx, cy + 21.5, 11.5, 4.5, 0, 0, Math.PI * 2);
  fCtx.fill();

  fCtx.strokeStyle = '#9c4036';
  fCtx.lineWidth = 3.2;
  fCtx.lineCap = 'round';
  fCtx.beginPath();
  fCtx.arc(cx, cy + 17.5, 13.5, 0.22 * Math.PI, 0.78 * Math.PI);
  fCtx.stroke();

  const npcFaceMap = new THREE.CanvasTexture(faceCanvas);
  npcFaceMap.colorSpace = THREE.SRGBColorSpace;
  npcFaceMap.anisotropy = maxAnisotropy;

  const buildExpressionFace = (kind: 'tired' | 'pain' | 'faint') => {
    const [eCan, eCtx] = createCanvas(512, 256);
    eCtx.fillStyle = '#ffffff';
    eCtx.fillRect(0, 0, 512, 256);

    const drawSweat = (sx: number, sy: number) => {
      eCtx.fillStyle = '#38bdf8';
      eCtx.beginPath();
      eCtx.moveTo(sx, sy - 10);
      eCtx.quadraticCurveTo(sx + 7, sy + 2, sx, sy + 9);
      eCtx.quadraticCurveTo(sx - 7, sy + 2, sx, sy - 10);
      eCtx.fill();
      eCtx.fillStyle = '#e0f2fe';
      eCtx.beginPath();
      eCtx.arc(sx - 1.5, sy + 2, 2, 0, Math.PI * 2);
      eCtx.fill();
    };

    if (kind === 'tired') {
      // Dark under-eye circles
      [-21, 21].forEach((ox) => {
        eCtx.fillStyle = 'rgba(100, 72, 128, 0.28)';
        eCtx.beginPath();
        eCtx.ellipse(cx + ox, cy + 5, 11, 5.5, 0, 0, Math.PI * 2);
        eCtx.fill();

        // Droopy worried eyebrow
        eCtx.strokeStyle = '#332014';
        eCtx.lineWidth = 3.8;
        eCtx.lineCap = 'round';
        eCtx.beginPath();
        eCtx.moveTo(cx + ox - 10, cy - 16);
        eCtx.lineTo(cx + ox + 10, ox < 0 ? cy - 22 : cy - 22);
        eCtx.stroke();

        // Half-shut sleepy eyes
        eCtx.fillStyle = '#ffffff';
        eCtx.beginPath();
        eCtx.ellipse(cx + ox, cy - 5, 9, 6, 0, 0, Math.PI);
        eCtx.fill();
        eCtx.fillStyle = '#1e293b';
        eCtx.beginPath();
        eCtx.arc(cx + ox, cy - 3.5, 3.8, 0, Math.PI * 2);
        eCtx.fill();
        eCtx.strokeStyle = '#1e1b18';
        eCtx.lineWidth = 3.2;
        eCtx.beginPath();
        eCtx.moveTo(cx + ox - 10, cy - 6);
        eCtx.quadraticCurveTo(cx + ox, cy - 2, cx + ox + 10, cy - 6);
        eCtx.stroke();
      });
      drawSweat(cx + 39, cy - 24);
      // Tired yawn / frown mouth
      eCtx.strokeStyle = '#7c2d12';
      eCtx.lineWidth = 3.6;
      eCtx.lineCap = 'round';
      eCtx.beginPath();
      eCtx.arc(cx, cy + 28, 11, Math.PI * 1.18, Math.PI * 1.82);
      eCtx.stroke();
    } else if (kind === 'pain') {
      // Flushed cheeks
      [-34, 34].forEach((ox) => {
        eCtx.fillStyle = 'rgba(239, 68, 68, 0.34)';
        eCtx.beginPath();
        eCtx.arc(cx + ox, cy + 16, 18, 0, Math.PI * 2);
        eCtx.fill();
      });
      // Furrowed V-brows & squeezed > < eyes
      eCtx.strokeStyle = '#27170e';
      eCtx.lineWidth = 4.2;
      eCtx.lineCap = 'round';
      eCtx.lineJoin = 'round';
      // Left brow + >
      eCtx.beginPath();
      eCtx.moveTo(cx - 30, cy - 22);
      eCtx.lineTo(cx - 12, cy - 15);
      eCtx.stroke();
      eCtx.beginPath();
      eCtx.moveTo(cx - 29, cy - 11);
      eCtx.lineTo(cx - 15, cy - 6);
      eCtx.lineTo(cx - 29, cy - 1);
      eCtx.stroke();
      // Right brow + <
      eCtx.beginPath();
      eCtx.moveTo(cx + 30, cy - 22);
      eCtx.lineTo(cx + 12, cy - 15);
      eCtx.stroke();
      eCtx.beginPath();
      eCtx.moveTo(cx + 29, cy - 11);
      eCtx.lineTo(cx + 15, cy - 6);
      eCtx.lineTo(cx + 29, cy - 1);
      eCtx.stroke();
      drawSweat(cx - 40, cy - 20);
      // Wavy grimace mouth
      eCtx.strokeStyle = '#7f1d1d';
      eCtx.lineWidth = 4;
      eCtx.beginPath();
      eCtx.moveTo(cx - 15, cy + 21);
      eCtx.quadraticCurveTo(cx - 7, cy + 14, cx, cy + 21);
      eCtx.quadraticCurveTo(cx + 7, cy + 27, cx + 15, cy + 20);
      eCtx.stroke();
    } else {
      // faint: pale blue tint + X X eyes + slack open mouth
      [-21, 21].forEach((ox) => {
        eCtx.fillStyle = 'rgba(148, 163, 184, 0.34)';
        eCtx.beginPath();
        eCtx.ellipse(cx + ox, cy + 3, 12, 7, 0, 0, Math.PI * 2);
        eCtx.fill();

        eCtx.strokeStyle = '#0f172a';
        eCtx.lineWidth = 4.2;
        eCtx.lineCap = 'round';
        eCtx.beginPath();
        eCtx.moveTo(cx + ox - 8, cy - 12);
        eCtx.lineTo(cx + ox + 8, cy);
        eCtx.moveTo(cx + ox + 8, cy - 12);
        eCtx.lineTo(cx + ox - 8, cy);
        eCtx.stroke();
      });
      drawSweat(cx + 38, cy - 22);
      // Dizzy open 'o' mouth
      eCtx.fillStyle = '#7f1d1d';
      eCtx.beginPath();
      eCtx.ellipse(cx, cy + 22, 8, 9, 0, 0, Math.PI * 2);
      eCtx.fill();
    }

    const tex = new THREE.CanvasTexture(eCan);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  const npcFaceTiredMap = buildExpressionFace('tired');
  const npcFacePainMap = buildExpressionFace('pain');
  const npcFaceFaintMap = buildExpressionFace('faint');

  const clothHeights = new Float32Array(128 * 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      clothHeights[y * 128 + x] = ((x % 4 < 2) !== (y % 4 < 2)) ? 0.72 : 0.35;
    }
  }
  const npcClothNormalMap = buildNormalFromHeight(clothHeights, 128, 0.4, maxAnisotropy);

  // 14. Pet Face Texture
  const [petCanvas, ptCtx] = createCanvas(256, 128);
  ptCtx.fillStyle = '#ffffff';
  ptCtx.fillRect(0, 0, 256, 128);
  const drawPetEye = (ex: number, ey: number) => {
    ptCtx.fillStyle = '#18181b';
    ptCtx.beginPath();
    ptCtx.arc(ex, ey, 7.5, 0, Math.PI * 2);
    ptCtx.fill();
    ptCtx.fillStyle = '#ffffff';
    ptCtx.beginPath();
    ptCtx.arc(ex - 2.4, ey - 2.4, 2.6, 0, Math.PI * 2);
    ptCtx.fill();
  };
  drawPetEye(128 - 18, 56);
  drawPetEye(128 + 18, 56);
  const petFaceMap = new THREE.CanvasTexture(petCanvas);
  petFaceMap.colorSpace = THREE.SRGBColorSpace;
  petFaceMap.anisotropy = maxAnisotropy;

  // 15. Elongated Rain Streak Sprite Map
  const [rainCanvas, rCtx] = createCanvas(32, 128);
  const rGrad = rCtx.createLinearGradient(0, 0, 0, 128);
  rGrad.addColorStop(0, 'rgba(186, 230, 253, 0)');
  rGrad.addColorStop(0.35, 'rgba(224, 242, 254, 0.72)');
  rGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  rCtx.fillStyle = rGrad;
  rCtx.fillRect(13, 0, 6, 128);
  const rainStreakMap = new THREE.CanvasTexture(rainCanvas);

  cachedTextures = {
    grassMap,
    grassNormalMap,
    grassRoughnessMap,
    grassAoMap,
    soilRockMap,
    soilRockNormalMap,
    soilRockRoughnessMap,
    stonePathMap,
    stoneNormalMap,
    stoneRoughnessMap,
    stoneAoMap,
    brickPathMap,
    brickNormalMap,
    brickRoughnessMap,
    brickAoMap,
    woodPathMap,
    woodNormalMap,
    woodRoughnessMap,
    woodAoMap,
    brushedMetalMap,
    brushedMetalNormalMap,
    brushedMetalRoughnessMap,
    facadeStuccoMap,
    facadeStuccoNormalMap,
    facadeStuccoRoughnessMap,
    terracottaRoofMap,
    terracottaRoofNormalMap,
    terracottaRoofRoughnessMap,
    stripeAwningMap,
    fabricNormalMap,
    fabricRoughnessMap,
    parkingAsphaltMap,
    parkingNormalMap,
    contactShadowMap,
    waterNormalMap,
    foliageLeafMap,
    foliageLeafAlphaMap,
    npcFaceMap,
    npcFaceTiredMap,
    npcFacePainMap,
    npcFaceFaintMap,
    npcClothNormalMap,
    petFaceMap,
    rainStreakMap,
  };

  Object.values(cachedTextures).forEach((tex) => {
    if (tex instanceof THREE.CanvasTexture) {
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
    }
  });

  return cachedTextures;
}
