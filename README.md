# Volo

A practice health app (Expo SDK 58, React Native, TypeScript). It reads Android Health Connect
and iOS HealthKit data and shows scores, activity and lab results. It is not a medical device.

## Screens

Android, with demo data.

<p>
  <img src="docs/media/today.png" alt="Today screen" width="19%">
  <img src="docs/media/scores.png" alt="Scores screen" width="19%">
  <img src="docs/media/activity.png" alt="Activity screen" width="19%">
  <img src="docs/media/labs.png" alt="Labs screen" width="19%">
  <img src="docs/media/bio-age.png" alt="Volo Age screen" width="19%">
</p>

<p>
  <img src="docs/media/tour.gif" alt="Tour of the app tabs" width="300">
</p>

### Connecting health data

Health Connect (Android emulator) and Apple Health (iOS simulator), with the real system permission screens. Both devices are empty, so the last step shows no data.

<p>
  <img src="docs/media/connect-android.gif" alt="Health Connect connection flow" width="300">
  <img src="docs/media/connect-ios.gif" alt="Apple Health connection flow" width="300">
</p>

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
