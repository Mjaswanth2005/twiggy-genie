export const runtime = 'nodejs';

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="16" fill="#C2410C" />
  <path
    d="M22 18v12c0 3.3 2.7 6 6 6h0v12M26 18v10M18 18v10M42 18v30M37 22c0-2.8 2.2-5 5-5s5 2.2 5 5v6c0 2.8-2.2 5-5 5s-5-2.2-5-5v-6z"
    fill="none"
    stroke="#FFFFFF"
    stroke-width="3.6"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>`;

export async function GET() {
  return new Response(ICON_SVG, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
