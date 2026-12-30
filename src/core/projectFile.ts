/**
 * Loyiha bitta faylda (.rico): loyiha JSON i va yuklangan fayllarning o‘zi.
 * Tuzilishi: belgi (8 bayt) · sarlavha uzunligi (uint32) · sarlavha JSON · fayllar ketma-ket.
 */
import type { Project } from './types';

const MAGIC = 'RICOAI1\n';

interface Header {
  project: Project;
  files: { id: string; size: number; type: string }[];
}

export function packProject(project: Project, blobOf: (assetId: string) => Blob | undefined): Blob {
  const blobs: Blob[] = [];
  const files: Header['files'] = [];
  for (const asset of project.assets) {
    const blob = blobOf(asset.id);
    if (!blob) continue;
    blobs.push(blob);
    files.push({ id: asset.id, size: blob.size, type: blob.type });
  }
  const header = new TextEncoder().encode(JSON.stringify({ project, files } satisfies Header));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, header.length, true);
  return new Blob([MAGIC, length.buffer, header, ...blobs], { type: 'application/octet-stream' });
}

export async function unpackProject(file: Blob): Promise<{ project: Project; files: [string, Blob][] }> {
  const start = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (start.length < 12 || new TextDecoder().decode(start.subarray(0, 8)) !== MAGIC) {
    throw new Error('Bu rico ai loyiha fayli emas.');
  }
  const broken = 'Loyiha fayli shikastlangan yoki to‘liq emas.';
  let at = 12 + new DataView(start.buffer).getUint32(8, true);
  let header: Header;
  try {
    header = JSON.parse(await file.slice(12, at).text()) as Header;
  } catch {
    throw new Error(broken);
  }
  if (header.project?.version !== 1 || !Array.isArray(header.files)) throw new Error('Bu loyiha fayli boshqa versiyada yaratilgan.');
  const files = header.files.map(({ id, size, type }): [string, Blob] => {
    const blob = file.slice(at, at + size, type);
    at += size;
    return [id, blob];
  });
  if (at !== file.size) throw new Error(broken);
  return { project: header.project, files };
}
