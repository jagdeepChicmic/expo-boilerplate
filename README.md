# 🚀 Expo Boilerplate

An opinionated Expo (SDK 58 · React Native 0.88 · React 19 · New Architecture) starter with auth, theming, localization, testing and CI already wired up.

| Area          | What's included                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| Navigation    | React Navigation 7 (native stack + bottom tabs), typed routes, auth-gated stacks                     |
| State         | Redux Toolkit + RTK Query, `redux-persist` backed by **MMKV**                                        |
| Auth          | Login / Signup / Forgot password, token in **expo-secure-store**, automatic logout on 401            |
| i18n          | `i18next` + `expo-localization` (English, Hindi), remembers the user's choice                        |
| Forms         | `react-hook-form` + `zod` schemas (messages are i18n keys), `FormInput` component                    |
| Theming       | Light / dark / device, typed theme colors                                                            |
| UI helpers    | Toast, offline banner, `AppImage` (expo-image), `AppList` (FlashList), Reanimated, Gesture Handler   |
| Notifications | `usePushNotifications` hook (permission, Expo push token, foreground handler)                        |
| Quality       | ESLint (whole repo) + Prettier, Husky + lint-staged + Commitlint, TypeScript strict, Jest, SonarQube |
| Delivery      | `app.config.ts` with development / staging / production variants, `eas.json`, GitHub Actions CI      |

---

## Getting started

Requires **Node ≥ 22.13** (see `.nvmrc`) and **Yarn 1**.

```bash
# 1. create a project from the template
npx create-expo-app my-app --template https://github.com/harjot339/expo-boilerplate

# 2. install
yarn

# 3. environment
cp .env.example .env

# 4. rename the project (name, slug, bundle id)
yarn rename --name "My App" --slug my-app --bundle com.company.myapp

# 5. build a dev client (needed: the app uses native modules, Expo Go will not work)
yarn ios        # or: yarn android
yarn start
```

> ⚠️ Review the repository before you trust it. This template once shipped obfuscated code hidden in `metro.config.js`;
> `yarn security:check` now guards against that (see [Security](#security)).

## Scripts

| Script                                           | Purpose                                                  |
| ------------------------------------------------ | -------------------------------------------------------- |
| `yarn start` / `yarn start:staging`              | Start Metro (development / staging variant)              |
| `yarn ios` / `yarn android`                      | Build & run the dev client                               |
| `yarn lint` / `yarn lint:ci`                     | ESLint over the **entire repo** (with / without `--fix`) |
| `yarn typecheck`                                 | `tsc --noEmit`                                           |
| `yarn test` / `yarn test:watch` / `yarn test:ci` | Jest (`test:ci` also writes coverage)                    |
| `yarn format` / `yarn format:check`              | Prettier                                                 |
| `yarn doctor`                                    | `expo-doctor` dependency / config health check           |
| `yarn security:check`                            | Scan config files for hidden or obfuscated code          |
| `yarn secrets:scan` / `secrets:scan:staged`      | gitleaks over the full git history / over staged changes |
| `yarn rename`                                    | Rename the project (see below)                           |
| `yarn sonar:up` / `sonar:scan` / `sonar:down`    | Local SonarQube (see below)                              |

Git hooks (Husky): **pre-commit** → lint-staged + security check + gitleaks + typecheck · **commit-msg** → Conventional Commits · **pre-push** → tests.

## Environment variables & app variants

`.env` (git-ignored; copy from `.env.example`):

| Variable                   | Description                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_BASE_URL` | API base URL. `EXPO_PUBLIC_*` is inlined in the bundle — **never put secrets here** |
| `APP_VARIANT`              | `development` \| `staging` \| `production`                                          |
| `EAS_PROJECT_ID`           | From `eas init`; required for push tokens                                           |
| `SONAR_*`                  | Local SonarQube ports / DB credentials                                              |

`app.config.ts` derives everything from `APP_VARIANT`, so the three variants can be installed side by side:

| Variant       | App name           | Bundle id / package         | URL scheme           |
| ------------- | ------------------ | --------------------------- | -------------------- |
| `development` | `My App (Dev)`     | `com.company.myapp.dev`     | `my-app-development` |
| `staging`     | `My App (Staging)` | `com.company.myapp.staging` | `my-app-staging`     |
| `production`  | `My App`           | `com.company.myapp`         | `my-app`             |

### Renaming the project

```bash
yarn rename --name "My App" --slug my-app --bundle com.company.myapp
```

Updates `package.json` and the identity constants at the top of `app.config.ts`. Afterwards run `eas init`, then
`yarn prebuild` if you keep native folders.

### Builds (EAS)

`eas.json` defines three profiles that set `APP_VARIANT` for you:

```bash
eas build --profile development   # dev client, internal distribution
eas build --profile staging       # internal distribution, "staging" update channel
eas build --profile production    # store build, auto-incremented version
```

### Over-the-air updates (expo-updates)

`expo-updates` delivers JavaScript/asset fixes to installed apps without a store release. `runtimeVersion`
(`policy: appVersion`) ties a bundle to the native binary it can run on: bump `version` in `package.json` whenever
native code changes. OTA is **off** until you run `eas init` and set `EAS_PROJECT_ID` in `.env`; then publish with
`eas update --channel staging` (channels match the build profiles in `eas.json`).

## Project structure

```
App.tsx                  providers: gestures, safe area, Redux, persist, toast, offline banner
app.config.ts            dynamic Expo config (variants)
src/
  components/            Button, Input, Header, ScreenWrapper, NetworkBanner, AppImage, AppList
  hooks/                 useStyles, useTheme, useNetworkStatus, usePushNotifications ...
  localization/          i18n setup + resources/{en,hi}.json
  navigation/            RootNavigator (auth gate), MainTabs, typed routes
  redux/
    CommonReducer/       slice (theme, session) + thunks (signIn, signOut, restoreSession)
    ApiReducer/          RTK Query endpoints (auth)
    store/               store, api base query (Bearer header, 401 handling)
  screens/               Login, Signup, ForgotPassword, Home, Profile, Onboarding
  storage/               mmkv.ts (plain data) · secureStorage.ts (secrets)
  theme/  utils/         colors, validation, constants, toast helper
  __tests__/             Jest + Testing Library
scripts/                 rename-project.js, check-suspicious-code.js
```

Path aliases (`@components`, `@redux`, `@hooks`, `@navigation`, `@storage`, …) are declared **once** in `tsconfig.json`.
Metro resolves them natively; `package.json → jest.moduleNameMapper` mirrors them for tests. When you add an alias, update both.

## Authentication & storage

- The auth token is stored **only** in `expo-secure-store` (Keychain / Keystore) — see `src/storage/secureStorage.ts`.
  `redux-persist` explicitly blacklists `userToken`.
- Use the thunks, not the raw reducers: `signIn({ token, user })`, `signOut()`; `restoreSession()` runs once at startup
  and the splash screen stays up until it finishes.
- Requests send `Authorization: Bearer <token>`. A **401 while logged in** clears the secure token, logs the user out and
  shows a toast; a 401 on the login request itself (bad credentials) does not.
- MMKV (`src/storage/mmkv.ts`) is for non-sensitive data only (theme, language, cached UI state).
- `redux-persist` stores **only the theme** (`whitelist: ['theme']` in `src/redux/store/index.ts`). User profile data is
  intentionally not persisted: fetch it with RTK Query after startup, or add keys to the whitelist (never secrets).

## Localization

Strings live in `src/localization/resources/*.json`; screens use `useTranslation()`. Zod schemas (`src/utils/schemas.ts`) return i18n **keys**
(e.g. `validation.emailInvalid`) which `FormInput` translates. To add a language: add `resources/xx.json`, register it in
`src/localization/index.ts` (`SUPPORTED_LANGUAGES` + `resources`).

## Push notifications

`usePushNotifications()` requests permission and returns the Expo push token. It needs a **physical device**, an
`EAS_PROJECT_ID`, and (Android) FCM credentials configured in EAS.

## Testing

```bash
yarn test            # Jest + @testing-library/react-native
yarn test:ci         # with coverage (lcov, consumed by SonarQube)
```

Native modules that cannot run in Node are mocked in `jest.setup.ts` (secure-store, MMKV, netinfo, localization, toast,
reanimated, dev plugins). Testing Library v14 is async — `await render(...)`, `await fireEvent.press(...)`.

## SonarQube (code quality)

```bash
yarn sonar:up        # SonarQube + Postgres via docker-compose.yaml → http://localhost:9000 (admin / admin)
# create a token: My Account → Security, then:
export SONAR_TOKEN=<token>
yarn sonar:scan      # runs tests with coverage and uploads the analysis (sonar-project.properties)
yarn sonar:down
```

Data is kept in Docker volumes. Change the default DB credentials in `.env` if you expose the server. On Linux set
`vm.max_map_count=524288`.

## Security

- `yarn security:check` fails on very long lines and on `global[...]`, `eval`, `new Function`, `child_process` in root
  config files. It runs in pre-commit and CI.
- **Secret scanning:** [gitleaks](https://github.com/gitleaks/gitleaks) runs in pre-commit (staged changes) and in the
  `Secret scan` GitHub workflow (full history, on every push/PR and weekly). Install locally with `brew install gitleaks`;
  without it the hook only warns and CI still enforces. Configure allowlists in `.gitleaks.toml`.
- CI runs `yarn audit`; `package.json → resolutions` pins patched `minimatch` / `glob`.
- Never commit `.env`, keystores or tokens. `EXPO_PUBLIC_*` values are public.

## Upgrading Expo

```bash
yarn add expo@latest
yarn expo install --fix
yarn doctor && yarn typecheck && yarn lint:ci && yarn test
```

## Conventions

Conventional Commits are enforced (`feat:`, `fix:`, `chore:` …). Code style is Prettier (2 spaces, single quotes,
trailing commas); ESLint covers every file in the repo.
