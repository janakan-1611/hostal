import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { env, uploadDirResolved } from '../config/env';

if (!fs.existsSync(uploadDirResolved)) {
  fs.mkdirSync(uploadDirResolved, { recursive: true });
}

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDirResolved);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_TO_EXT[file.mimetype] ?? '';
    const randomName = `${crypto.randomUUID()}${ext}`;
    cb(null, randomName);
  },
});

export const uploadAttachment = multer({
  storage,
  limits: {
    fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
    files: 5,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TO_EXT[file.mimetype]) {
      return cb(new Error('File type not allowed. Only JPEG, PNG, WebP, and GIF images are accepted.'));
    }
    cb(null, true);
  },
});

/**
 * Light magic-byte check to reject disguised executables or invalid files.
 */
export function verifyImageMagicBytes(filePath: string, mimeType: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
    fs.closeSync(fd);
    if (bytesRead < 4) return false;

    if (mimeType === 'image/jpeg') {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    }
    if (mimeType === 'image/gif') {
      return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46;
    }
    if (mimeType === 'image/webp') {
      return (
        bytesRead >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    }
    return false;
  } catch {
    return false;
  }
}

export function safeResolveUploadPath(storedName: string): string {
  const base = path.basename(storedName);
  const full = path.resolve(uploadDirResolved, base);
  if (!full.startsWith(uploadDirResolved)) {
    throw new Error('Invalid file path');
  }
  return full;
}
