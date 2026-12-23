import type { Repo } from '../../data/repo';
import type { Attachment } from '../../data/types';

const MB = 1024 * 1024;
export const MAX_FILE_BYTES = 20 * MB;
/** Ảnh chụp vượt một trong hai mức này thì được thu nhỏ, để repo dữ liệu và app không phình nhanh. */
const PHOTO_BYTES = MB;
const PHOTO_SIDE = 2048;

/** Các loại hiện được thành ảnh. Không có SVG vì trong đó có thể chứa mã. */
export const isImage = ({ type }: Pick<Attachment, 'type'>): boolean =>
  /^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(type);

const isHeic = (file: File) => /^image\/hei[cf]$/.test(file.type) || /\.hei[cf]$/i.test(file.name);

/** Thu nhỏ ảnh JPEG lớn, đổi HEIC của iPhone sang JPEG để máy nào cũng xem được. */
async function shrinkPhoto(file: File): Promise<File> {
  const heic = isHeic(file);
  if (!heic && file.type !== 'image/jpeg') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
    if (!heic && scale === 1 && file.size <= PHOTO_BYTES) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    if (!blob || (!heic && blob.size >= file.size)) return file;
    return new File([blob], file.name.replace(/\.hei[cf]$/i, '.jpg'), { type: 'image/jpeg' });
  } catch {
    return file; // trình duyệt không đọc được ảnh này: giữ nguyên bản gốc
  }
}

/** Cất các file vào máy. File hỏng hay quá lớn thì bỏ qua và nêu trong `problems`. */
export async function addFiles(
  repo: Repo,
  files: File[],
): Promise<{ added: Attachment[]; problems: string[] }> {
  const added: Attachment[] = [];
  const problems: string[] = [];
  for (const original of files) {
    const file = await shrinkPhoto(original);
    if (file.size > MAX_FILE_BYTES) {
      problems.push(`${file.name} lớn hơn ${MAX_FILE_BYTES / MB} MB`);
      continue;
    }
    try {
      const sha = await repo.addAttachment(new Uint8Array(await file.arrayBuffer()));
      added.push({ sha, name: file.name || 'file', type: file.type, size: file.size });
    } catch {
      problems.push(`không lưu được ${file.name}, có thể máy đã đầy`);
    }
  }
  return { added, problems };
}

/** Thêm vào sau, bỏ file đã có sẵn trong ghi chú. */
export const mergeAttachments = (old: Attachment[] = [], added: Attachment[]): Attachment[] => [
  ...new Map([...old, ...added].map((a) => [a.sha, a])).values(),
];

/** File trong lần dán. Dán từ Word hay Excel kèm cả ảnh chụp đoạn chữ, khi đó chỉ lấy chữ. */
export const pastedFiles = (data: DataTransfer): File[] =>
  data.types.includes('text/plain') ? [] : [...data.files];
