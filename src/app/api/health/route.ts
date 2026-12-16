import { NextResponse } from 'next/server';
import type { HealthResponse } from '@/engine/types';
import { getHealth } from '@/server/health';

export async function GET(): Promise<NextResponse<HealthResponse>> {
  return NextResponse.json(getHealth());
}
