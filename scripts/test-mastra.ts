import { createEvalUserAndToken } from '../src/lib/auth';
import { runGenieTurn } from '../src/lib/agent';
import { resetDbClientForTests } from '../src/lib/db';

async function main() {
  const { user } = await createEvalUserAndToken({
    diet: 'veg',
    allergens: ['peanut'],
    city: 'Bengaluru',
    budget: 500,
  });

  console.log('Running live Mastra + Groq turn...');
  const res = await runGenieTurn(
    user,
    { message: 'order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian' },
    (ev) => {
      if (ev.type === 'tool_result') {
        const p = ev.payload as { name: string; ok: boolean; summary: string };
        console.log(`  [TOOL] ${p.name} (${p.ok ? 'OK' : 'ERR'}): ${p.summary}`);
      }
    }
  );
  console.log('\nMETA:', JSON.stringify(res.meta, null, 2));
  console.log('\nREPLY:\n', res.reply);
}

main()
  .catch((err) => {
    console.error('Mastra smoke test failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    resetDbClientForTests();
  });
