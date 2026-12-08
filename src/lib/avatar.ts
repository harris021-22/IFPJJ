import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';
import { formatStorageUploadError, isSupportedImageFile } from './media';

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function isBase64ImageUrl(url: string | null | undefined): boolean {
  return Boolean(url && /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(url.trim()));
}

const TARGET_SIZE = 400;
const MAX_DATA_URL_LENGTH = 180_000;
const MAX_BLOB_BYTES = 350 * 1024;

export const AVATAR_CROP_MIN_ZOOM = 1;
export const AVATAR_CROP_MAX_ZOOM = 3;

export interface AvatarCropRect {
  sx: number;
  sy: number;
  size: number;
}

export interface AvatarCropTransform {
  zoom: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Escala base para que a menor dimensão da imagem cubra exatamente o círculo de recorte.
 */
export function getAvatarBaseScale(
  naturalWidth: number,
  naturalHeight: number,
  cropSize: number,
): number {
  return cropSize / Math.max(1, Math.min(naturalWidth, naturalHeight));
}

/**
 * Limita o deslocamento (offsetX/offsetY) para nunca expor bordas vazias dentro do círculo.
 */
export function clampAvatarOffset(params: {
  naturalWidth: number;
  naturalHeight: number;
  cropSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
}): { offsetX: number; offsetY: number } {
  const safeZoom = Math.min(
    AVATAR_CROP_MAX_ZOOM,
    Math.max(AVATAR_CROP_MIN_ZOOM, params.zoom),
  );
  const scale =
    getAvatarBaseScale(params.naturalWidth, params.naturalHeight, params.cropSize) *
    safeZoom;
  const maxX = Math.max(0, (params.naturalWidth * scale - params.cropSize) / 2);
  const maxY = Math.max(0, (params.naturalHeight * scale - params.cropSize) / 2);

  return {
    offsetX: Math.min(maxX, Math.max(-maxX, params.offsetX)) || 0,
    offsetY: Math.min(maxY, Math.max(-maxY, params.offsetY)) || 0,
  };
}

/**
 * Converte zoom e deslocamento em retângulo quadrado (sx, sy, size) nas coordenadas originais da imagem.
 */
export function computeAvatarCropRect(params: {
  naturalWidth: number;
  naturalHeight: number;
  cropSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
}): AvatarCropRect {
  const safeZoom = Math.min(
    AVATAR_CROP_MAX_ZOOM,
    Math.max(AVATAR_CROP_MIN_ZOOM, params.zoom),
  );
  const scale =
    getAvatarBaseScale(params.naturalWidth, params.naturalHeight, params.cropSize) *
    safeZoom;
  const clamped = clampAvatarOffset(params);
  const size = Math.min(
    params.naturalWidth,
    params.naturalHeight,
    params.cropSize / scale,
  );
  const rawSx = (params.naturalWidth - size) / 2 - clamped.offsetX / scale;
  const rawSy = (params.naturalHeight - size) / 2 - clamped.offsetY / scale;
  const sx = Math.min(Math.max(0, rawSx), Math.max(0, params.naturalWidth - size));
  const sy = Math.min(Math.max(0, rawSy), Math.max(0, params.naturalHeight - size));

  return { sx, sy, size };
}

export function validateAvatarFile(file: File): void {
  if (!isSupportedImageFile(file)) {
    throw new Error('Selecione um arquivo de imagem (JPG, PNG ou WebP).');
  }

  if (file.size > 15 * 1024 * 1024) {
    throw new Error('A imagem é muito grande (máximo 15 MB antes da compressão).');
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Arquivo de imagem inválido ou corrompido.'));
    img.src = src;
  });
}

async function renderCroppedAvatarCanvas(
  file: File,
  crop?: AvatarCropRect,
): Promise<HTMLCanvasElement> {
  validateAvatarFile(file);

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_SIZE;
  canvas.height = TARGET_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Seu navegador não suporta processamento de imagem.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);

  if (
    crop &&
    Number.isFinite(crop.size) &&
    crop.size > 0 &&
    Number.isFinite(crop.sx) &&
    Number.isFinite(crop.sy)
  ) {
    const size = Math.min(img.width, img.height, Math.max(1, crop.size));
    const sx = Math.min(Math.max(0, crop.sx), Math.max(0, img.width - size));
    const sy = Math.min(Math.max(0, crop.sy), Math.max(0, img.height - size));
    ctx.drawImage(img, sx, sy, size, size, 0, 0, TARGET_SIZE, TARGET_SIZE);
  } else {
    const minSide = Math.min(img.width, img.height);
    const sx = (img.width - minSide) / 2;
    const sy = (img.height - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, TARGET_SIZE, TARGET_SIZE);
  }
  return canvas;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Não foi possível gerar a imagem comprimida.'));
        }
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Redimensiona e recorta (1:1) a imagem no navegador para uso como avatar
 * em Data URL leve (JPEG), usado como fallback caso o Storage não esteja configurado.
 */
export async function compressAvatarImage(
  file: File,
  crop?: AvatarCropRect,
): Promise<string> {
  const canvas = await renderCroppedAvatarCanvas(file, crop);
  const qualities = [0.82, 0.7, 0.58, 0.45];
  for (const quality of qualities) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= MAX_DATA_URL_LENGTH) {
      return dataUrl;
    }
  }

  throw new Error('Não foi possível comprimir a imagem o suficiente. Tente outra foto.');
}

/**
 * Redimensiona e recorta (1:1) a imagem como Blob JPEG otimizado para envio ao Firebase Storage.
 */
export async function compressAvatarToBlob(
  file: File,
  crop?: AvatarCropRect,
): Promise<Blob> {
  const canvas = await renderCroppedAvatarCanvas(file, crop);
  const qualities = [0.82, 0.72, 0.6, 0.48, 0.38];
  for (const quality of qualities) {
    const blob = await canvasToJpegBlob(canvas, quality);
    if (blob.size <= MAX_BLOB_BYTES) {
      return blob;
    }
  }

  throw new Error('Não foi possível comprimir a imagem o suficiente. Tente outra foto.');
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64$/i.exec(parts[0] ?? '');
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(parts[1] ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Envia o avatar otimizado para o Firebase Storage (`avatars/{uid}/profile.jpg`) com cache agressivo
 * e retorna a URL curta de download (evitando trafegar imagens Base64 dentro do Firestore).
 */
export async function uploadUserAvatar(
  uid: string,
  file: File,
  crop?: AvatarCropRect,
): Promise<string> {
  if (!storage || !uid) {
    return compressAvatarImage(file, crop);
  }
  const blob = await compressAvatarToBlob(file, crop);
  const avatarRef = ref(storage, `avatars/${uid}/profile.jpg`);
  try {
    const snap = await uploadBytes(avatarRef, blob, {
      contentType: 'image/jpeg',
      cacheControl: 'public, max-age=31536000',
    });
    return await getDownloadURL(snap.ref);
  } catch (err: unknown) {
    console.error('Erro ao enviar foto de perfil para Firebase Storage:', err);
    throw new Error(formatStorageUploadError(err, 'Erro ao enviar foto de perfil.'));
  }
}

/**
 * Migra uma foto antiga salva em Base64 para o Firebase Storage e retorna a URL curta.
 */
export async function uploadAvatarDataUrl(uid: string, dataUrl: string): Promise<string> {
  if (!storage || !uid || !isBase64ImageUrl(dataUrl)) {
    return dataUrl;
  }
  const blob = dataUrlToBlob(dataUrl);
  const avatarRef = ref(storage, `avatars/${uid}/profile.jpg`);
  try {
    const snap = await uploadBytes(avatarRef, blob, {
      contentType: blob.type || 'image/jpeg',
      cacheControl: 'public, max-age=31536000',
    });
    return await getDownloadURL(snap.ref);
  } catch (err: unknown) {
    console.error('Erro ao migrar avatar em Base64 para Firebase Storage:', err);
    throw new Error(formatStorageUploadError(err, 'Erro ao enviar foto de perfil.'));
  }
}
