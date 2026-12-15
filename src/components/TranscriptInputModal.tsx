'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ChangeEvent,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowsLeftRight,
  CheckCircle,
  CloudArrowUp,
  FileDoc,
  FilePdf,
  FileText,
  Play,
  SpinnerGap,
  Trash,
  UploadSimple,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { toast } from 'sonner';
import type { ParsedFileResponse } from '@/engine/types';
import { uploadTranscriptFile } from '@/lib/api';
import { cn } from '@/lib/cn';

export interface TranscriptInputModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTranscript1: string;
  initialTranscript2: string;
  isAnalyzing: boolean;
  onSubmit: (transcript1: string, transcript2: string) => void;
}

type SlotKey = 't1' | 't2';

const MIN_TRANSCRIPT_CHARS = 20;
const ACCEPTED_EXTENSIONS = ['.txt', '.docx', '.pdf'] as const;

interface TranscriptMetrics {
  lines: number;
  chars: number;
  estimatedTurns: number;
  isValid: boolean;
}

function computeTranscriptMetrics(text: string): TranscriptMetrics {
  const trimmed = text.trim();
  if (!trimmed) {
    return { lines: 0, chars: 0, estimatedTurns: 0, isValid: false };
  }
  const lines = text.split(/\r?\n/).length;
  const chars = trimmed.length;
  const qMatches = text.match(/^\s*(?:Q\.|Q:|QUESTION:)/gim);
  const estimatedTurns = qMatches ? qMatches.length : 0;
  return {
    lines,
    chars,
    estimatedTurns,
    isValid: chars >= MIN_TRANSCRIPT_CHARS,
  };
}

function formatFileBadge(meta: ParsedFileResponse): string {
  const typeLabel = meta.fileType.toUpperCase();
  if (meta.fileType === 'pdf' && meta.pageCount !== null && meta.pageCount > 0) {
    return `${typeLabel} · ${meta.pageCount} ${meta.pageCount === 1 ? 'page' : 'pages'}`;
  }
  return `${typeLabel} · ${meta.charCount.toLocaleString()} chars`;
}

function isSupportedTranscriptFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function FileTypeIcon({ fileType }: { fileType: ParsedFileResponse['fileType'] }) {
  if (fileType === 'pdf') {
    return <FilePdf size={13} weight="duotone" className="text-[#F87171]" />;
  }
  if (fileType === 'docx') {
    return <FileDoc size={13} weight="duotone" className="text-[#60A5FA]" />;
  }
  return <FileText size={13} weight="duotone" className="text-[#C9A45A]" />;
}

export function TranscriptInputModal({
  open,
  onOpenChange,
  initialTranscript1,
  initialTranscript2,
  isAnalyzing,
  onSubmit,
}: TranscriptInputModalProps) {
  const [transcript1, setTranscript1] = useState(initialTranscript1);
  const [transcript2, setTranscript2] = useState(initialTranscript2);
  const [fileMeta1, setFileMeta1] = useState<ParsedFileResponse | null>(null);
  const [fileMeta2, setFileMeta2] = useState<ParsedFileResponse | null>(null);
  const [uploadingSlot, setUploadingSlot] = useState<SlotKey | null>(null);
  const [draggingSlot, setDraggingSlot] = useState<SlotKey | null>(null);

  const fileInput1Ref = useRef<HTMLInputElement | null>(null);
  const fileInput2Ref = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTranscript1(initialTranscript1);
      setTranscript2(initialTranscript2);
      setFileMeta1(null);
      setFileMeta2(null);
      setDraggingSlot(null);
    }
  }, [open, initialTranscript1, initialTranscript2]);

  const metrics1 = useMemo(() => computeTranscriptMetrics(transcript1), [transcript1]);
  const metrics2 = useMemo(() => computeTranscriptMetrics(transcript2), [transcript2]);
  const canSubmit =
    metrics1.isValid && metrics2.isValid && !isAnalyzing && uploadingSlot === null;

  const processFile = useCallback(async (slot: SlotKey, file: File) => {
    if (!isSupportedTranscriptFile(file.name)) {
      toast.error(`Unsupported file type "${file.name}". Upload .txt, .docx, or .pdf.`);
      return;
    }

    setUploadingSlot(slot);
    try {
      const parsed = await uploadTranscriptFile(file);
      if (slot === 't1') {
        setTranscript1(parsed.text);
        setFileMeta1(parsed);
      } else {
        setTranscript2(parsed.text);
        setFileMeta2(parsed);
      }
      toast.success(
        `Loaded ${parsed.filename} (${formatFileBadge(parsed)}) into ${slot === 't1' ? 'Deposition 1' : 'Deposition 2'}.`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : `Failed to parse "${file.name}".`;
      toast.error(message);
    } finally {
      setUploadingSlot(null);
    }
  }, []);

  const handleFileInputChange = useCallback(
    (slot: SlotKey) => (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) {
        void processFile(slot, file);
      }
    },
    [processFile],
  );

  const handleDragOver = useCallback((slot: SlotKey) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (draggingSlot !== slot) {
      setDraggingSlot(slot);
    }
  }, [draggingSlot]);

  const handleDragLeave = useCallback((slot: SlotKey) => (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const related = event.relatedTarget as Node | null;
    if (!related || !event.currentTarget.contains(related)) {
      setDraggingSlot((prev) => (prev === slot ? null : prev));
    }
  }, []);

  const handleDrop = useCallback(
    (slot: SlotKey) => (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setDraggingSlot(null);
      const file = event.dataTransfer.files?.[0];
      if (file) {
        void processFile(slot, file);
      }
    },
    [processFile],
  );

  const handleSwapTranscripts = () => {
    setTranscript1(transcript2);
    setTranscript2(transcript1);
    setFileMeta1(fileMeta2);
    setFileMeta2(fileMeta1);
    toast.info('Swapped Deposition 1 and Deposition 2 transcripts.');
  };

  const handleRunAnalysis = () => {
    if (!canSubmit) {
      toast.error('Both Deposition 1 and Deposition 2 need at least 20 characters.');
      return;
    }
    onSubmit(transcript1, transcript2);
  };

  const renderSlot = (slot: SlotKey) => {
    const isFirst = slot === 't1';
    const title = isFirst ? 'Deposition 1' : 'Deposition 2';
    const subtitle = isFirst ? 'Prior Sworn Testimony' : 'Subsequent Sworn Testimony';
    const value = isFirst ? transcript1 : transcript2;
    const setValue = isFirst ? setTranscript1 : setTranscript2;
    const fileMeta = isFirst ? fileMeta1 : fileMeta2;
    const clearFileMeta = () => (isFirst ? setFileMeta1(null) : setFileMeta2(null));
    const metrics = isFirst ? metrics1 : metrics2;
    const inputRef = isFirst ? fileInput1Ref : fileInput2Ref;
    const isUploading = uploadingSlot === slot;
    const isDragging = draggingSlot === slot;

    return (
      <div
        onDragOver={handleDragOver(slot)}
        onDragEnter={handleDragOver(slot)}
        onDragLeave={handleDragLeave(slot)}
        onDrop={handleDrop(slot)}
        className={cn(
          'relative flex min-h-0 flex-1 flex-col rounded-xl border transition-all duration-150',
          isDragging
            ? 'border-[#C9A45A]/70 bg-[#C9A45A]/[0.07] shadow-[0_0_32px_-12px_rgba(214,178,110,0.55)]'
            : 'border-white/[0.08] bg-[#090C13]',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".txt,.docx,.pdf"
          onChange={handleFileInputChange(slot)}
          className="hidden"
          aria-label={`Upload ${title} transcript file`}
        />

        {/* Slot Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={cn(
                'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border font-mono text-[11px] font-semibold',
                isFirst
                  ? 'border-[#C9A45A]/35 bg-[#C9A45A]/12 text-[#D8B56D]'
                  : 'border-[#60A5FA]/35 bg-[#3B82F6]/12 text-[#93C5FD]',
              )}
            >
              {isFirst ? 'D1' : 'D2'}
            </span>
            <div className="min-w-0">
              <p className="truncate font-serif text-[15px] font-medium text-[#F2EFE9]">
                {title}
              </p>
              <p className="truncate font-mono text-[10px] uppercase tracking-[0.12em] text-[#667085]">
                {subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {fileMeta && (
              <span
                title={fileMeta.filename}
                className="inline-flex max-w-[190px] items-center gap-1.5 rounded-md border border-[#C9A45A]/30 bg-[#C9A45A]/[0.09] px-2 py-1 font-mono text-[10.5px] font-medium text-[#D8B56D]"
              >
                <FileTypeIcon fileType={fileMeta.fileType} />
                <span className="truncate">{formatFileBadge(fileMeta)}</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploadingSlot !== null || isAnalyzing}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-md border border-white/[0.09] bg-[#121724] px-2.5 text-[11.5px] font-medium text-[#D6D9E0] transition-colors',
                'hover:border-[#C9A45A]/45 hover:bg-[#171E2E] hover:text-[#F2EFE9]',
                'disabled:cursor-not-allowed disabled:opacity-45',
              )}
            >
              {isUploading ? (
                <SpinnerGap size={13} weight="bold" className="animate-spin text-[#C9A45A]" />
              ) : (
                <UploadSimple size={13} weight="regular" className="text-[#C9A45A]" />
              )}
              <span>{isUploading ? 'Parsing...' : 'Upload'}</span>
            </button>

            {value.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setValue('');
                  clearFileMeta();
                }}
                disabled={isUploading || isAnalyzing}
                aria-label={`Clear ${title}`}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.07] bg-white/[0.02] text-[#7D879B] transition-colors hover:border-[#EF4444]/40 hover:bg-[#EF4444]/10 hover:text-[#FCA5A5] disabled:opacity-40"
              >
                <Trash size={13} weight="regular" />
              </button>
            )}
          </div>
        </div>

        {/* Textarea with Drop Overlay */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <textarea
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              if (fileMeta) {
                clearFileMeta();
              }
            }}
            spellCheck={false}
            placeholder={`Paste ${title} transcript text here, or drag & drop a .txt, .docx, or .pdf deposition file...\n\nExample:\nDEPOSITION OF MARCUS VANCE\nDate: March 14, 2023\nQ: Did you review the safety audit before signing?\nA: No, I never saw that report prior to launch.`}
            className="h-[320px] w-full flex-1 min-h-[340px] resize-y bg-transparent px-3.5 py-3 font-mono text-[12px] leading-[1.65] text-[#F2EFE9] placeholder:text-[#4F5A70] focus:outline-none obsidian-scroll sm:h-[380px]"
          />

          {isDragging && (
            <div className="pointer-events-none absolute inset-2 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#C9A45A]/75 bg-[#12100E]/92 backdrop-blur-sm">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#C9A45A]/40 bg-[#C9A45A]/15 text-[#D8B56D]">
                <CloudArrowUp size={24} weight="duotone" />
              </span>
              <p className="mt-2.5 font-serif text-[16px] font-medium text-[#F2EFE9]">
                Drop file into {title}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#9BA4B5]">
                Supports .txt, .docx, and .pdf transcripts
              </p>
            </div>
          )}

          {isUploading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#090C13]/85 backdrop-blur-xs">
              <SpinnerGap size={26} weight="bold" className="animate-spin text-[#C9A45A]" />
              <p className="mt-2 font-mono text-[11.5px] text-[#D8B56D]">
                Extracting transcript text...
              </p>
            </div>
          )}
        </div>

        {/* Slot Footer Metrics */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] bg-[#0B0F17] px-3.5 py-2 font-mono text-[10.5px] text-[#7D879B]">
          <div className="flex items-center gap-3 tabular-nums">
            <span>{metrics.lines.toLocaleString()} lines</span>
            <span className="text-[#364054]">·</span>
            <span>{metrics.chars.toLocaleString()} chars</span>
            {metrics.estimatedTurns > 0 && (
              <>
                <span className="text-[#364054]">·</span>
                <span className="text-[#9BA4B5]">~{metrics.estimatedTurns} Q&amp;A turns</span>
              </>
            )}
          </div>

          {metrics.isValid ? (
            <span className="inline-flex items-center gap-1 text-[#34D399]">
              <CheckCircle size={12} weight="duotone" />
              <span>Ready</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[#FBBF24]">
              <WarningCircle size={12} weight="duotone" />
              <span>Min {MIN_TRANSCRIPT_CHARS} chars</span>
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[95vw] max-w-[1220px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#12100E] text-[#F2EFE9] shadow-[0_32px_90px_-18px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.06)] focus:outline-none">
          {/* Champagne top specular accent */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#C9A45A]/45 to-transparent"
          />

          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#C9A45A]">
                  Custom Deposition Ingestion
                </span>
                <span className="rounded border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9.5px] text-[#9BA4B5]">
                  .TXT · .DOCX · .PDF
                </span>
              </div>
              <Dialog.Title className="mt-1 font-serif text-[21px] font-medium tracking-[-0.015em] text-[#F2EFE9]">
                Upload or Edit Deposition Transcripts
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[12.5px] text-[#9BA4B5]">
                Paste sworn Q&amp;A testimony or drag-and-drop transcript files into either column
                to run deterministic Stage 1–3 contradiction verification.
              </Dialog.Description>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleSwapTranscripts}
                disabled={isAnalyzing || uploadingSlot !== null}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.09] bg-[#121724] px-2.5 text-[12px] font-medium text-[#CBD5E1] transition-colors hover:border-[#C9A45A]/40 hover:bg-[#171E2E] hover:text-[#F2EFE9] disabled:opacity-45"
              >
                <ArrowsLeftRight size={14} weight="regular" className="text-[#C9A45A]" />
                <span className="hidden sm:inline">Swap Transcripts</span>
              </button>

              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close transcript editor"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#9BA4B5] transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-[#F2EFE9]"
                >
                  <X size={15} weight="bold" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Dual-Column Transcript Editors */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5 obsidian-scroll sm:p-6">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {renderSlot('t1')}
              {renderSlot('t2')}
            </div>
          </div>

          {/* Footer CTA Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0A0D14] px-5 py-3.5 sm:px-6">
            <div className="flex items-center gap-2 text-[12px] text-[#8B95A9]">
              <FileText size={14} weight="duotone" className="shrink-0 text-[#C9A45A]/80" />
              <span>
                Counsel objections are isolated automatically; quotes are grounded strictly to
                witness answers.
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="inline-flex h-9 items-center rounded-lg border border-white/[0.09] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#CBD5E1] transition-colors hover:border-white/[0.18] hover:bg-white/[0.07] hover:text-[#F2EFE9]"
                >
                  Cancel
                </button>
              </Dialog.Close>

              <button
                type="button"
                onClick={handleRunAnalysis}
                disabled={!canSubmit}
                className={cn(
                  'inline-flex h-9 items-center gap-2 rounded-lg bg-[#C9A45A] px-4 text-[12.5px] font-semibold text-[#0C0A08] transition-colors',
                  'hover:bg-[#D8B56D] active:bg-[#C6A15D]',
                  'disabled:cursor-not-allowed disabled:opacity-45',
                  'shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_22px_-8px_rgba(214,178,110,0.55)]',
                )}
              >
                {isAnalyzing ? (
                  <SpinnerGap size={15} weight="bold" className="animate-spin text-[#0C0A08]" />
                ) : (
                  <Play size={14} weight="fill" className="text-[#0C0A08]" />
                )}
                <span>{isAnalyzing ? 'Running Analysis...' : 'Run Contradiction Analysis'}</span>
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
