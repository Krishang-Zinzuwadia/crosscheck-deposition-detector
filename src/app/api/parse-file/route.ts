import { NextResponse } from 'next/server';
import type { ParsedFileResponse } from '@/engine/types';
import {
  FileParseError,
  MAX_UPLOAD_FILE_BYTES,
  parseUploadedFile,
} from '@/server/fileParser';

export const runtime = 'nodejs';

interface ErrorResponseBody {
  error: string;
  code: string;
}

function getUploadedFilename(file: Blob): string {
  if ('name' in file && typeof file.name === 'string' && file.name.trim().length > 0) {
    return file.name;
  }
  return 'transcript.txt';
}

export async function POST(
  request: Request,
): Promise<NextResponse<ParsedFileResponse | ErrorResponseBody>> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        error: 'Invalid multipart/form-data payload. Please upload a transcript file under the "file" field.',
        code: 'INVALID_FORM_DATA',
      },
      { status: 400 },
    );
  }

  const fileEntry = formData.get('file');
  if (!fileEntry || typeof fileEntry === 'string' || !(fileEntry instanceof Blob)) {
    return NextResponse.json(
      {
        error: 'Missing uploaded file. Please attach a .txt, .md, .docx, or .pdf transcript under the "file" form field.',
        code: 'MISSING_FILE',
      },
      { status: 400 },
    );
  }

  if (fileEntry.size === 0) {
    return NextResponse.json(
      {
        error: 'Uploaded file is empty. Please provide a non-empty transcript file.',
        code: 'EMPTY_FILE',
      },
      { status: 400 },
    );
  }

  if (fileEntry.size > MAX_UPLOAD_FILE_BYTES) {
    return NextResponse.json(
      {
        error: `File exceeds the maximum allowed size of ${MAX_UPLOAD_FILE_BYTES / (1024 * 1024)} MB.`,
        code: 'FILE_TOO_LARGE',
      },
      { status: 413 },
    );
  }

  try {
    const arrayBuffer = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const filename = getUploadedFilename(fileEntry);
    const mimeType = fileEntry.type || undefined;

    const parsed = await parseUploadedFile(buffer, filename, mimeType);
    return NextResponse.json(parsed, { status: 200 });
  } catch (err) {
    if (err instanceof FileParseError) {
      const status =
        err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 400;
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
        },
        { status },
      );
    }

    const message =
      err instanceof Error ? err.message : 'Unexpected error while parsing uploaded file.';
    return NextResponse.json(
      {
        error: message,
        code: 'PARSE_FAILED',
      },
      { status: 500 },
    );
  }
}
