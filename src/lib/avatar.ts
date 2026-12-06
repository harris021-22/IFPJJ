import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';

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
const MAX_BLOB_BYTES = 250 * 1024;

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

async function renderCroppedAvatarCanvas(file: File): Promise<HTMLCanvasElement> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem (JPG, PNG ou WebP).');
  }

  if (file.size > 15 * 1024 * 1024) {
    throw new Error('A imagem é muito grande (máximo 15 MB antes da compressão).');
  }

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

  const minSide = Math.min(img.width, img.height);
  const sx = (img.width - minSide) / 2;
  const sy = (img.height - minSide) / 2;
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, TARGET_SIZE, TARGET_SIZE);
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
 * Redimensiona e recorta (1:1 centralizado) a imagem no navegador para uso como avatar
 * em Data URL leve (JPEG), usado como fallback caso o Storage não esteja configurado.
 */
export async function compressAvatarImage(file: File): Promise<string> {
  const canvas = await renderCroppedAvatarCanvas(file);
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
 * Redimensiona e recorta (1:1 centralizado) a imagem como Blob JPEG otimizado para envio ao Firebase Storage.
 */
export async function compressAvatarToBlob(file: File): Promise<Blob> {
  const canvas = await renderCroppedAvatarCanvas(file);
  const qualities = [0.82, 0.72, 0.6, 0.48];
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
export async function uploadUserAvatar(uid: string, file: File): Promise<string> {
  if (!storage || !uid) {
    return compressAvatarImage(file);
  }
  const blob = await compressAvatarToBlob(file);
  const avatarRef = ref(storage, `avatars/${uid}/profile.jpg`);
  const snap = await uploadBytes(avatarRef, blob, {
    contentType: 'image/jpeg',
    cacheControl: 'public, max-age=31536000',
  });
  return getDownloadURL(snap.ref);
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
  const snap = await uploadBytes(avatarRef, blob, {
    contentType: blob.type || 'image/jpeg',
    cacheControl: 'public, max-age=31536000',
  });
  return getDownloadURL(snap.ref);
}
