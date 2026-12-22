import { reseedForce } from '../src/lib/db';

async function main() {
  const result = await reseedForce();
  console.log(`Seeded Twiggy DB: ${result.restaurants} restaurants, ${result.dishes} dishes.`);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
