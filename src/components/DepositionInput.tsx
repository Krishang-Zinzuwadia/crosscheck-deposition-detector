'use client';

import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { UploadSimple } from '@phosphor-icons/react';
import type { ParsedFileResponse } from '@/engine/types';
import { uploadTranscriptFile } from '@/lib/api';
import { cn } from '@/lib/cn';
import { LIMIT_PHRASE, overLimitNote } from '@/lib/limits';
import type { TranscriptPreview } from '@/lib/preview';
import { Button, Spinner, TextButton } from '@/components/ui';

const ACCEPTED = ['.txt', '.docx', '.pdf'];
const capitalizedLimit = LIMIT_PHRASE.charAt(0).toUpperCase() + LIMIT_PHRASE.slice(1);

export interface DepositionInputValue {
  text: string;
  file: ParsedFileResponse | null;
}

interface DepositionInputProps {
  id: string;
  label: string;
  description: string;
  value: DepositionInputValue;
  preview: TranscriptPreview;
  readOnly: boolean;
  onChange: (value: DepositionInputValue) => void;
  onUploadingChange: (uploading: boolean) => void;
}

function fileSummary(file: ParsedFileResponse): string {
  if (file.pageCount) return `${file.filename} (${file.pageCount} ${file.pageCount === 1 ? 'page' : 'pages'})`;
  return file.filename;
}

export function DepositionInput({
  id,
  label,
  description,
  value,
  preview,
  readOnly,
  onChange,
  onUploadingChange,
}: DepositionInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const loadFile = async (file: File) => {
    setUploadError(null);
    if (!ACCEPTED.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      setUploadError(`“${file.name}” is not a .txt, .docx or .pdf file.`);
      return;
    }
    setUploading(true);
    onUploadingChange(true);
    try {
      const parsed = await uploadTranscriptFile(file);
      onChange({ text: parsed.text, file: parsed });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : `Could not read “${file.name}”.`);
    } finally {
      setUploading(false);
      onUploadingChange(false);
    }
  };

  const onFileChosen = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void loadFile(file);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (readOnly) return;
    e.preventDefault();
    if (!dragging) setDragging(true);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !e.currentTarget.contains(next)) setDragging(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (readOnly) return;
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  const status = (() => {
    if (!value.text.trim()) return null;
    const parts: string[] = [];
    if (preview.witnessName) parts.push(preview.witnessName);
    parts.push(preview.depositionDate ?? 'no date found in the text');
    parts.push(`${preview.words.toLocaleString()} ${preview.words === 1 ? 'word' : 'words'}`);
    return parts.join(' · ');
  })();

  const tooLong = overLimitNote(value.text);
  const textareaId = `${id}-text`;
  const statusId = `${id}-status`;

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex items-end justify-between gap-4">
        <div>
          <label htmlFor={textareaId} className="block text-[18px] font-semibold text-ink">
            {label}
          </label>
          <p className="text-[15px] text-ink-2">{description}</p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".txt,.docx,.pdf"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={onFileChosen}
        />
        <Button
          variant="secondary"
          disabled={readOnly || uploading}
          onClick={() => inputRef.current?.click()}
          aria-label={`Upload a file for the ${label.toLowerCase()}`}
        >
          {uploading ? <Spinner className="h-3.5 w-3.5 text-muted" /> : <UploadSimple size={17} aria-hidden="true" />}
          {uploading ? 'Reading file' : 'Upload file'}
        </Button>
      </div>

      <div
        className="relative mt-3"
        onDragOver={onDragOver}
        onDragEnter={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <textarea
          id={textareaId}
          value={value.text}
          readOnly={readOnly || uploading}
          aria-describedby={statusId}
          aria-invalid={tooLong ? true : undefined}
          spellCheck={false}
          onChange={(e) => onChange({ text: e.target.value, file: null })}
          placeholder="Paste the transcript here, or drop a .txt, .docx or .pdf file."
          className={cn(
            'pane-scroll block h-[240px] w-full resize-y rounded-[4px] border border-rule-strong bg-sheet px-4 py-3 font-serif text-[16px] leading-[1.55] text-ink placeholder:text-muted sm:h-[250px]',
            'focus:border-accent focus-visible:outline-none',
            tooLong && 'border-direct',
            readOnly && 'text-ink-2',
          )}
        />
        {dragging && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[4px] border border-dashed border-ink-2 bg-raised">
            <p className="text-[16px] font-semibold text-ink">Drop the file to load it</p>
          </div>
        )}
      </div>

      <div id={statusId} className="mt-2 flex min-h-[24px] items-start justify-between gap-4 text-[15px]">
        {uploadError ? (
          <p className="text-direct">{uploadError}</p>
        ) : tooLong ? (
          <p className="min-w-0 text-direct">{tooLong}</p>
        ) : status ? (
          <p className="min-w-0 text-ink-2">
            {value.file && <span>From {fileSummary(value.file)} · </span>}
            {status}
          </p>
        ) : (
          <p className="text-muted">
            Accepts pasted text, or a .txt, .docx or .pdf file. {capitalizedLimit}.
          </p>
        )}
        {value.text && !readOnly && (
          <TextButton
            className="shrink-0"
            onClick={() => {
              setUploadError(null);
              onChange({ text: '', file: null });
            }}
          >
            Clear
          </TextButton>
        )}
      </div>
    </div>
  );
}
