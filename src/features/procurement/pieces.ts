import { z } from 'zod';
import { rowSchema, editSchema, settingsSchema, demandSchema } from './model';
import { packOrder, unpackOrder } from './storage';

export const pieceSize = 128;
const payload = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('rows'),
      items: z.array(rowSchema).max(pieceSize),
    })
    .strict(),
  z
    .object({
      kind: z.literal('edits'),
      items: z.array(editSchema).max(pieceSize),
    })
    .strict(),
  z
    .object({
      kind: z.literal('demand'),
      items: z.array(demandSchema).max(pieceSize),
    })
    .strict(),
  z
    .object({
      kind: z.literal('settings'),
      items: z.array(settingsSchema).length(1),
    })
    .strict(),
]);
export type Part = z.infer<typeof payload>;
export type Encoded = { id: string; body: string; size: number };
export async function pieceId(raw: string) {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)),
  );
  return (
    'piece-' + [...digest].map((n) => n.toString(16).padStart(2, '0')).join('')
  );
}
export async function encodePieces(parts: Part[]): Promise<Encoded[]> {
  const result: Encoded[] = [];
  for (const part of parts) {
    const test = payload.safeParse(part);
    if (!test.success)
      throw Error(
        '明细超出容量或格式错误 · ' + test.error.issues[0].path.join('.'),
      );
    const raw = JSON.stringify(part);
    result.push({
      id: await pieceId(raw),
      body: packOrder(raw, 8192),
      size: raw.length,
    });
  }
  return result;
}
export async function decodePiece(id: string, body: string) {
  const raw = unpackOrder(body);
  if ((await pieceId(raw)) !== id) throw Error('草稿分块内容已变更');
  return {
    value: payload.parse(JSON.parse(raw)),
    encoded: { id, body, size: raw.length },
  };
}
