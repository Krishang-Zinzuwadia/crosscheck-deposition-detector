import { NextResponse } from 'next/server';
import { SAMPLE_CASES } from '@/data/sampleCases';
import type { SampleCase } from '@/engine/types';

export interface CasesResponse {
  cases: SampleCase[];
}

export async function GET(): Promise<NextResponse<CasesResponse>> {
  return NextResponse.json(
    { cases: SAMPLE_CASES },
    {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
      },
    },
  );
}
