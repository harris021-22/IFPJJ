import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';

const DIMENSION_STEPS_PX = [1200, 960, 720];
const MAX_COMPRESSED_BYTES = 450 * 1024;
const MAX_INPUT_BYTES = 15 * 1024 * 1024;

export function isSupportedImageFile(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name)
  );
}

export function formatStorageUploadError(err: unknown, fallback: string): string {
  const code = (err as { code?: string })?.code ?? '';
  if (code === 'storage/unauthorized') {
    return 'Sem permissão no Firebase Storage para enviar esta foto. Verifique seu perfil ou tente novamente.';
  }
  if (code === 'storage/unauthenticated') {
    return 'Sua sessão expirou. Faça login novamente para enviar fotos.';
  }
  if (code === 'storage/retry-limit-exceeded') {
    return 'Tempo esgotado ao enviar a foto. Verifique sua conexão e tente novamente.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Cota do Firebase Storage atingida no momento.';
  }
  if (code === 'storage/canceled') {
    return 'Envio da foto cancelado.';
  }
  return err instanceof Error && err.message ? err.message : fallback;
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

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Não foi possível comprimir a imagem.'));
        }
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Redimensiona a imagem mantendo a proporção original (até 1200 px) e comprime em JPEG (<= 450 KB).
 */
async function compressPostImageToBlob(file: File): Promise<Blob> {
  if (!isSupportedImageFile(file)) {
    throw new Error('Selecione um arquivo de imagem (JPG, PNG ou WebP).');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('A imagem é muito grande (máximo 15 MB antes da compressão).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);
  const qualities = [0.82, 0.72, 0.6, 0.48, 0.38];

  for (const maxDim of DIMENSION_STEPS_PX) {
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Seu navegador não suporta processamento de imagem.');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    for (const quality of qualities) {
      const blob = await canvasToJpegBlob(canvas, quality);
      if (blob.size <= MAX_COMPRESSED_BYTES) {
        return blob;
      }
    }
  }

  throw new Error('Não foi possível comprimir a imagem o suficiente. Tente outra foto.');
}

async function uploadImageAtPath(
  path: string,
  file: File,
): Promise<{ imageUrl: string; imagePath: string }> {
  if (!storage) {
    throw new Error('Firebase Storage não configurado neste ambiente.');
  }
  const blob = await compressPostImageToBlob(file);
  const storageRef = ref(storage, path);
  try {
    const snap = await uploadBytes(storageRef, blob, {
      contentType: 'image/jpeg',
      cacheControl: 'public, max-age=31536000',
    });
    const imageUrl = await getDownloadURL(snap.ref);
    return { imageUrl, imagePath: path };
  } catch (err: unknown) {
    console.error('Erro no upload de imagem para Firebase Storage:', err);
    throw new Error(formatStorageUploadError(err, 'Erro ao enviar imagem para o servidor.'));
  }
}

/**
 * Envia foto comprimida para aviso do Mural no Firebase Storage (`mural/{uid}/{timestamp}.jpg`).
 */
export async function uploadMuralImage(
  uid: string,
  file: File,
): Promise<{ imageUrl: string; imagePath: string }> {
  if (!uid) {
    throw new Error('Usuário não autenticado.');
  }
  const path = `mural/${uid}/${Date.now()}.jpg`;
  return uploadImageAtPath(path, file);
}

/**
 * Envia foto comprimida de banner do evento (`events/{eventId}/banner.jpg`).
 */
export async function uploadEventImage(
  eventId: string,
  file: File,
): Promise<{ imageUrl: string; imagePath: string }> {
  if (!eventId) {
    throw new Error('Evento inválido.');
  }
  const path = `events/${eventId}/banner.jpg`;
  return uploadImageAtPath(path, file);
}

/**
 * Remove arquivo do Firebase Storage de forma segura (ignora falhas caso não exista).
 */
export async function deleteStorageFileByPath(
  imagePath: string | null | undefined,
): Promise<void> {
  if (!storage || !imagePath) return;
  try {
    await deleteObject(ref(storage, imagePath));
  } catch {
    // Ignora erro caso o arquivo já tenha sido removido
  }
}
