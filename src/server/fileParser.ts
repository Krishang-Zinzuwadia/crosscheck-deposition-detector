import path from 'node:path';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import type { ParsedFileResponse } from '../engine/types';

export const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export type FileParseErrorCode =
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FILE_TYPE'
  | 'PARSE_FAILED';

export class FileParseError extends Error {
  public readonly code: FileParseErrorCode;
  public readonly statusCode: number;

  constructor(message: string, code: FileParseErrorCode, statusCode: number) {
    super(message);
    this.name = 'FileParseError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

type SupportedFileType = ParsedFileResponse['fileType'];

const EXTENSION_TO_TYPE: Record<string, SupportedFileType> = {
  '.txt': 'txt',
  '.md': 'txt',
  '.docx': 'docx',
  '.pdf': 'pdf',
};

const MIME_TO_TYPE: Record<string, SupportedFileType> = {
  'text/plain': 'txt',
  'text/markdown': 'txt',
  'text/x-markdown': 'txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'docx',
  'application/pdf': 'pdf',
};

function resolveFileType(
  filename: string,
  mimeType?: string,
): SupportedFileType {
  const ext = path.extname(filename).toLowerCase();
  if (ext) {
    const extType = EXTENSION_TO_TYPE[ext];
    if (!extType) {
      throw new FileParseError(
        `Unsupported file extension "${ext}". Supported formats: .txt, .md, .docx, .pdf.`,
        'UNSUPPORTED_FILE_TYPE',
        415,
      );
    }
    return extType;
  }

  const normalizedMime = (mimeType ?? '').split(';')[0]?.trim().toLowerCase();
  if (normalizedMime) {
    const mimeTypeMatch = MIME_TO_TYPE[normalizedMime];
    if (mimeTypeMatch) {
      return mimeTypeMatch;
    }
  }

  throw new FileParseError(
    'Unable to determine a supported file format. Please upload a .txt, .md, .docx, or .pdf transcript.',
    'UNSUPPORTED_FILE_TYPE',
    415,
  );
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .trim();
}

async function parseDocxBuffer(buffer: Buffer): Promise<string> {
  try {
    const result = await mammoth.extractRawText({ buffer });
    return normalizeExtractedText(result.value);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Invalid DOCX archive';
    throw new FileParseError(
      `Failed to parse DOCX transcript: ${detail}`,
      'PARSE_FAILED',
      422,
    );
  }
}

async function parsePdfBuffer(
  buffer: Buffer,
): Promise<{ text: string; pageCount: number }> {
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { totalPages, text: pages } = await extractText(pdf, {
      mergePages: false,
    });

    const formatted =
      pages.length > 1
        ? pages
            .map((pageText, index) => {
              const cleaned = normalizeExtractedText(pageText);
              return cleaned ? `--- Page ${index + 1} ---\n${cleaned}` : '';
            })
            .filter((section) => section.length > 0)
            .join('\n\n')
        : normalizeExtractedText(pages[0] ?? '');

    return {
      text: formatted,
      pageCount: totalPages,
    };
  } catch (err) {
    if (err instanceof FileParseError) {
      throw err;
    }
    const detail = err instanceof Error ? err.message : 'Invalid PDF binary';
    throw new FileParseError(
      `Failed to parse PDF transcript: ${detail}`,
      'PARSE_FAILED',
      422,
    );
  } finally {
    if (pdf) {
      await pdf.destroy();
    }
  }
}

export async function parseUploadedFile(
  buffer: Buffer,
  filename: string,
  mimeType?: string,
): Promise<ParsedFileResponse> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new FileParseError(
      'Uploaded file is empty. Please provide a non-empty transcript file.',
      'EMPTY_FILE',
      400,
    );
  }

  if (buffer.length > MAX_UPLOAD_FILE_BYTES) {
    throw new FileParseError(
      `File exceeds the maximum allowed size of ${MAX_UPLOAD_FILE_BYTES / (1024 * 1024)} MB.`,
      'FILE_TOO_LARGE',
      413,
    );
  }

  const safeFilename = path.basename(filename?.trim() || 'transcript.txt');
  const fileType = resolveFileType(safeFilename, mimeType);

  let text = '';
  let pageCount: number | null = null;

  if (fileType === 'txt') {
    text = normalizeExtractedText(buffer.toString('utf8'));
  } else if (fileType === 'docx') {
    text = await parseDocxBuffer(buffer);
  } else {
    const pdfResult = await parsePdfBuffer(buffer);
    text = pdfResult.text;
    pageCount = pdfResult.pageCount;
  }

  if (text.length === 0) {
    throw new FileParseError(
      'No readable text could be extracted from the uploaded file.',
      'EMPTY_FILE',
      422,
    );
  }

  return {
    text,
    filename: safeFilename,
    fileType,
    charCount: text.length,
    pageCount,
  };
}
