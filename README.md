# Volo

A practice health app (Expo SDK 58, React Native, TypeScript). It reads Android Health Connect
and iOS HealthKit data and shows scores, activity and lab results. It is not a medical device.

## Run

```bash
npm ci
npx expo run:android   # or: npx expo run:ios
```

Expo Go does not work: the app has native modules and needs a development build.

| Variable | Effect |
|---|---|
| `EXPO_PUBLIC_HEALTH_SOURCE=fake` | demo health data, no device permissions needed |
| `EXPO_PUBLIC_LABS_API_URL` | real labs API; unset uses a fake one |

## Check

```bash
npx tsc --noEmit
npx expo lint
CI=1 npx jest
```

Screen renders: `bash scripts/visual/render.sh <state>` (starts its own Android emulator; needs the cached debug build from
`.claude/adw/profile/shared.md` §4, Maestro and ImageMagick).

## Layout

| Path | What |
|---|---|
| `src/app/` | routes |
| `src/features/` | one folder per feature |
| `src/shared/` | shared code, including health and labs data |

Read [docs/architecture.md](docs/architecture.md) before adding a feature. Agent rules: [AGENTS.md](AGENTS.md).
