# Standing checks (run on every task; grown from past failures)
- S1 | Is localhost:3000/api/health returning HTTP 200? | verify: curl.exe -sf http://127.0.0.1:3000/api/health
- S2 | Do all 40 eval intents exit 0 cleanly with no teardown crash? | verify: npm run eval
