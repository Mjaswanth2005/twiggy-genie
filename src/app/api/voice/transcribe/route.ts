import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { jsonError } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Server-side Speech-to-Text via Groq Whisper (`whisper-large-v3-turbo`).
 * Works in all browsers (Chrome, Brave, Arc, Edge, Firefox, Safari) without
 * relying on Chrome's proprietary SpeechRecognition backend.
 */
export async function POST(req: Request) {
  try {
    await requireAuth(req);

    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GROQ_API_KEY is not configured for voice transcription.', code: 'VOICE_UNCONFIGURED' },
        { status: 503 }
      );
    }

    const form = await req.formData();
    const audio = form.get('audio');
    const langMode = String(form.get('lang') ?? 'english').toLowerCase();
    if (!(audio instanceof Blob) || audio.size === 0) {
      return NextResponse.json(
        { error: 'No audio recording received.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }
    if (audio.size > 10 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Audio recording exceeds 10 MB limit.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }

    const groqForm = new FormData();
    const ext = audio.type.includes('mp4') ? 'mp4' : audio.type.includes('ogg') ? 'ogg' : 'webm';
    groqForm.append('file', audio, `voice-order.${ext}`);
    groqForm.append('model', 'whisper-large-v3-turbo');
    groqForm.append('response_format', 'json');
    if (langMode === 'english') {
      groqForm.append('language', 'en');
    }
    groqForm.append(
      'prompt',
      langMode === 'hinglish'
        ? 'Indian food delivery order in Hinglish (Hindi + English mix written in Latin script). Words like bhai, ek plate, paneer, biryani, masala dosa, teekha, mirchi, kam spicy, 300 rupaye ke andar, no peanuts, haan kar do, veg, Jain.'
        : 'Indian food delivery order in English or Hinglish. Dishes like paneer, biryani, masala dosa, pav bhaji, chole bhature, idli, under 300 rupees, no peanuts, vegetarian, Jain.'
    );

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: groqForm,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return NextResponse.json(
        { error: `Transcription failed (${res.status}): ${errText.slice(0, 180)}`, code: 'TRANSCRIBE_FAILED' },
        { status: 502 }
      );
    }

    const data = (await res.json()) as { text?: string };
    return NextResponse.json({ text: (data.text ?? '').trim() });
  } catch (err) {
    return jsonError(err);
  }
}
