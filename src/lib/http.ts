import { NextResponse } from 'next/server';
import { DomainError } from './types';

export async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new DomainError('VALIDATION_ERROR', 'Request body must be valid JSON.', 400);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DomainError('VALIDATION_ERROR', 'Request body must be a JSON object.', 400);
  }
  return raw as Record<string, unknown>;
}

export function jsonError(err: unknown) {
  if (err instanceof DomainError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        ...(err.details ? { details: err.details } : {}),
      },
      { status: err.status }
    );
  }
  console.error('[API Error]', err);
  return NextResponse.json(
    {
      error: err instanceof Error ? err.message : 'Internal server error',
      code: 'INTERNAL_ERROR',
    },
    { status: 500 }
  );
}
