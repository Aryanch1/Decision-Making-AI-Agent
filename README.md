# Verdict — Decision Making AI Agent

**Not a pros and cons list. A complete decision governance framework.**

Verdict governs a decision end to end, the way a good board would, then hands you one clear recommendation with a confidence level, an action plan, and a review date. It runs on Windows desktop, Android, and the web from one codebase family, with an offline engine that always works and an optional Google Gemini layer that explains the decision and challenges your thinking.

Built by **Aryanmouli Cherupalli**. MIT License.

## Download and use

| Platform | Get it |
| --- | --- |
| Windows desktop | [Verdict.exe](https://github.com/Aryanch1/Decision-Making-AI-Agent/releases/download/exe-v1.0.0/Verdict.exe) — download and double click, no install |
| Android | [Verdict.apk](https://github.com/Aryanch1/Decision-Making-AI-Agent/releases/download/apk-v1.0.0/Verdict.apk) — download and install |
| Web | Live Expo web version on Vercel (link in the repository About section) |

The Windows exe is unsigned, so SmartScreen may ask once: choose **More info**, then **Run anyway**. The APK is debug signed, so Android may ask you to allow installing from your browser or files the first time.

## The governance framework

Every decision passes through the same complete structure:

1. **Define the decision clearly** — one title, one question.
2. **Goals and constraints** — what the decision must serve, and the lines it cannot cross.
3. **Options generation** — every real option, always including **do nothing**.
4. **Criteria and weights** — impact, cost efficiency, speed, risk safety, reversibility, weighted by you and normalized automatically.
5. **Evidence and assumptions check** — each assumption carries a confidence percent and its evidence; unsupported assumptions count as guesses and lower confidence.
6. **Pros and cons** — argued for every option, not just your favourite.
7. **Cost benefit** — cost, benefit, downside, and the cost benefit ratio.
8. **Risk and reversibility** — risk score, effort hours, and whether the move can be undone.
9. **Expected value** — probability weighted benefit minus certain cost minus probability weighted downside.
10. **Worst case and regret check** — how bad it can get, and how far behind the best possible outcome that leaves you.
11. **Bias check** — sunk cost, confirmation, anchoring, status quo, overconfidence, recency, loss aversion, and planning fallacy checks run on your own wording and numbers.
12. **Sensitivity test** — weights shifted, odds cut, costs raised, benefits cut across 13 scenarios; you see exactly what would flip the answer.
13. **Recommendation with confidence** — one winner, a confidence percent, and the reasons in plain words.
14. **Action plan** — next steps with owner and due dates.
15. **Review date and outcome tracking** — a review date 30 days out, saved in history.
16. **Decision history and audit trail** — every governed decision is saved with its full trail, on device and desktop.

The final score blends 60 percent weighted criteria score with 40 percent expected value scaled across your options, so neither gut feel nor raw math decides alone.

## Gemini AI: explain and challenge

Gemini never decides. The deterministic engine decides; Gemini then explains the governed report in plain words and challenges you hard: weakest assumption, missing option, bias risk, and what evidence would flip the answer.

**Without a key, everything still works.** The full offline engine runs, and the challenge is clearly labelled **demo mode**. No key is ever embedded in this repository.

### Get a free Gemini key

1. Go to [Google AI Studio](https://aistudio.google.com) and sign in with your Google account.
2. Open **Get API key** (left sidebar) and choose **Create API key**.
3. Copy the key. It is free for personal use within the free tier limits.

### Set the key on Windows desktop

The desktop app reads the key only from the `GEMINI_API_KEY` environment variable.

1. Press the Windows key, type **environment variables**, and open **Edit the system environment variables**.
2. Choose **Environment Variables**, then **New** under your user variables.
3. Name: `GEMINI_API_KEY` — Value: paste your key. Save with OK.
4. Launch `Verdict.exe`. The header shows **Gemini live** when the key is found, and **Demo mode** when it is not.

Quick one time alternative in PowerShell:

```powershell
$env:GEMINI_API_KEY = "paste-your-key-here"
.\Verdict.exe
```

### Set the key on Android mobile

1. Open Verdict and scroll to **Gemini key (optional)**.
2. Paste your free key. It is stored only on your device, never sent anywhere except Google's Gemini API.
3. Govern a decision, then tap **Gemini: explain and challenge me**.

### Set the key on the web version

The web app calls a small serverless endpoint (`api/ask.js`) that reads `GEMINI_API_KEY` from the Vercel project environment. The key never reaches the browser. If you deploy your own copy, add `GEMINI_API_KEY` in Vercel under **Project Settings, Environment Variables**, then redeploy. You can also paste your own key in the web app, exactly like mobile.

## Run from source

### Desktop and CLI (Python 3.10+, standard library only)

```bash
cd desktop
python app.py                 # desktop window
python cli.py --sample        # govern the sample decision in the terminal
python cli.py --file ../examples/sample-decision.json --challenge
```

Set `GEMINI_API_KEY` in your environment first if you want the live Gemini challenge; without it the challenge is labelled demo mode.

### Mobile and web (Expo)

```bash
npm install
node scripts/decode-icons.js
npm run web        # web version
npm start          # scan the QR code with Expo Go for mobile
npm test           # JavaScript engine tests
npm run typecheck
npm run lint
```

### Tests

```bash
npm test                                  # 10 JavaScript engine tests
python -m pytest tests/test_engine.py -q  # 10 Python engine tests
```

Both engines implement the identical governance math, and the test suites assert the same expected value, ranking, bias, sensitivity, and regret behaviour.

## Project structure

```
app/            Expo screens (mobile and web)
lib/engine.js   Decision governance engine (JavaScript)
lib/gemini.ts   Gemini explain and challenge client
api/ask.js      Vercel serverless Gemini endpoint (key from env only)
desktop/        Windows desktop app, CLI, and Python engine mirror
tests/          Engine tests for both implementations
examples/       Sample decision JSON
.github/        GitHub Actions: Windows exe and Android APK releases
```

## How the releases are built

- **Windows exe**: GitHub Actions `windows-latest` runner, PyInstaller one file build of `desktop/app.py`, published to the `exe-v1.0.0` release.
- **Android APK**: GitHub Actions Ubuntu runner, Expo prebuild plus Gradle `assembleRelease`, published to the `apk-v1.0.0` release.
- **Web**: Expo web export deployed on Vercel.

## License

MIT License, Copyright (c) 2026 Aryanmouli Cherupalli. See [LICENSE](LICENSE).
