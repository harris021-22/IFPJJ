import { z } from 'zod';

export const qrPayloadSchema = z.object({
  v: z.literal(1),
  poloId: z.string().min(1, 'Polo inválido no QR Code.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida no QR Code.'),
  token: z.string().min(8, 'Token inválido no QR Code.'),
});

export type QrPayload = z.infer<typeof qrPayloadSchema>;

export function parseQrPayload(rawText: string): QrPayload | null {
  try {
    const trimmed = rawText.trim();
    const parsed = JSON.parse(trimmed) as unknown;
    const result = qrPayloadSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
