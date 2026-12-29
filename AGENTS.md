# My Kharcha: guide for coding agents

Read this before changing anything. It describes the version handed over on 28 December 2026. The owner has changed the code since with Copilot and Codex, so **if this file and the code disagree, the code is right**. Update this file when you change behaviour.

## 1. Product
A privacy-conscious expense tracker with user-scoped Firebase accounts. Keep the first-run experience blank and guided; never impose the original owner's personal account list on new users.

Owner’s requirements: super easy to use, everything clear, lightweight, easy to update, professional.

- English UI, PKR shown as `Rs`, mobile first (360px wide).
- Blue graphite and silver UI follows the system light/dark preference; blur stays on the balance card, tab bar, sheets, and Add actions. The stationary Add button opens an accessible labeled five-action glass list (Spent, Transfer, Received, Lent, Borrowed); its FAB and actions use the same GlassLayer material as the tab bar. An action grows into its entry dialog from the tapped button. Reduced-motion preferences bypass the dialog morph.
- Buttons use a shared glass treatment with electric blue as the primary accent and limited gold highlights. The header exposes a replayable tutorial and a separate Settings screen for account management, preferences, data, privacy, and sign-out.
- Show clear busy and completion feedback for delayed actions, keep saves optimistic where snapshots update the UI, and explain when offline changes are only queued or cannot be saved.
- New users start with no accounts and create their own. Preserve existing users' accounts when normalizing settings.
- Features: spending with categories, money received, transfers, lending and borrowing, monthly limit, history, balances, per-account currencies, and a selected display currency.
- Account creation searches a curated list of Pakistani banks and wallets as the user types. Keep the picker unavailable offline, save the selected brand name exactly, and keep custom names available for accounts such as Binance. The picker has no helper or attribution lines below its search input.

## 2. Stack
- Plain HTML, CSS and JavaScript (ES modules), built with Vite.
- Firebase SDK packages: Email/Password and Google popup Auth, plus Cloud Firestore.
- PWA: `manifest.json` and `sw.js`.
- Code on GitHub, deployed by Vercel on push.

Keep it this way unless the owner agrees to a change.

## 3. Files
| File | Purpose |
|---|---|
| `index.html` | All markup, styles and logic |
| `firebase-config.js` | Web config, `export default {...}` |
| `src/main.js` | Application UI and flows |
| `src/data-model.js` | Validation and pure calculations |
| `src/currency-service.js` | Reference rates and offline rate cache |
| `src/google-drive-backup.js` | User-authorized Drive backup upload |
| `src/firestore-repository.js` | Firebase data operations |
| `src/styles.css` | Responsive styles |
| `firestore.rules` | Each user reads and writes only their own data. **Pushing does not deploy it**: paste into the Firebase console and publish |
| `sw.js` | Network first, cached copy when offline |
| `manifest.json`, `icon-192.png`, `icon-512.png` | Install details |

## 4. Data model
Everything is in `users/{uid}/items`.

**Entry** (document ID = `id`):
`{ id, type, amt, acc, to?, toAmt?, cat?, person?, note, date: "YYYY-MM-DD" }`

**Settings** (document ID `settings`):
`{ id, accounts: [{ id, name, start, currency?, archived? }], limit, budgets?, displayCurrency?, limitCurrency?, budgetsCurrency?, recurring? }`

Recurring rules are monthly `out` or `in` templates with an account ID, amount, day (1–28), `nextMonth`, optional `lastGenerated`, note, and optional expense category. Entries are created when the app is opened online; writes are transactionally guarded and use deterministic IDs.

| `type` | Meaning | Effect on `acc` |
|---|---|---|
| `out` | Spent | minus |
| `in` | Received | plus |
| `move` | Transfer | minus, and plus on `to` |
| `lend` | I lent | minus |
| `getback` | My loan returned | plus |
| `borrow` | I borrowed | plus |
| `payback` | I repaid | minus |

## 5. Rules that must not break
- Balance = `start` + all entry effects. It is never stored.
- Setting a balance changes `start`; it creates no entry.
- A transfer never changes the total and is not spending.
- Only `out` counts toward the monthly spending and limit. Warning at 80%, over at 100%.
- Loan per person: `lend + payback − getback − borrow`. Positive means they owe the owner.
- Account IDs never change. Entries point to them. Archive accounts instead of removing history-bearing accounts.
- An account with linked entries must be archived, not permanently deleted. A zero-balance account with no linked entries may be permanently deleted.
- Old data must still load. Give new fields a safe default or write a migration.

## 6. Developer cautions
- Escape all user text with `esc()` before using `innerHTML`.
- Don’t `await` a Firestore write to update the screen. Offline, it resolves only after reconnecting; `onSnapshot` updates the UI at once.
- Keep the snapshot guard: an empty cached result must not be treated as real data, or default settings could overwrite saved ones.
- Settings is one document, so edits from two devices can overwrite each other.
- If you add a file or change the Firebase version, update `FILES` in `sw.js`. One missing file makes the whole install fail.
- The Firebase web config is meant to be public. Security comes from the rules. Never commit service account keys.
- Sign-up should stay disabled in Firebase while only the owner uses the app.
- Dates are local (`en-CA` format). `toISOString()` would give the wrong day just after midnight in Pakistan.
- Support light and dark mode and safe-area insets.

## 7. Known limits
- History renders up to 200 matches at once; Firestore still loads the user's full collection.
- Restore currently uses a single atomic Firestore batch and therefore has a size ceiling.
- Amounts are JavaScript decimals. Round carefully in new calculations.
- Currency conversion uses the latest Frankfurter reference rates and caches them on the device. Account currencies are locked after funds or entries exist; cross-currency transfers snapshot the destination amount.
- Drive backup is a manual upload and needs `VITE_GOOGLE_CLIENT_ID`; it requests only `drive.file` scope. Automatic sync and Drive restore are not implemented.
- Recurring entries are monthly expense/income only. Generation happens when the app is opened online, so it is not a background scheduler. Paused rules advance past due months when the app is online.
- Predictive insights use a simple local spending pace estimate; richer predictive insights are not implemented.
  - The privacy lock defaults to five minutes and supports 1/5/15 minutes or off. It locks after the selected idle interval; hiding, closing, or reloading the app does not force a lock, and a reload starts a fresh idle interval while Firebase keeps the signed-in session. Unlock reauthenticates the current Firebase email/password or Google user with that provider. It is a casual-access screen lock, not protection from someone with browser developer tools or access to the signed-in device profile.
- Sign-in supports email/password and Google popup authentication. Google popup sign-in requires the provider enabled in Firebase Authentication and the deployed domain authorized there.

## 8. Test before every push
Browser tests at handover used a stand-in for Firebase, so check these on the real app:

1. Sign in and out; reload keeps data.
2. Each entry type changes the right balances.
3. Transfer to the same account is blocked; a low balance warns but still saves.
4. Deleting an entry reverses its effect.
5. Limit warnings at 80% and 100%.
6. Offline entry syncs after reconnecting.
7. 360px width, light and dark, installed app picks up an update.

## 9. How to work
- Keep changes small and preserve old data with safe defaults or migrations.
- Ask before changing the data model, stack or security rules unless the owner explicitly requested that change in the current conversation.
- Favour fewer taps over more features.

## 10. User feedback (owner to fill in)
- [ ] Feedback:
