# Changelog

All notable changes to `@consilioweb/payload-admin-nav` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.20.1] - 2026-12-11

Maintenance release: no schema change, no API change.

### Changed

- Tidier path parsing in the sidebar footer and tidier build script.

## [0.20.0] - 2026-12-11

### Changed

- **Higher version floors, Next.js 15 dropped.** `payload` and `@payloadcms/*` `^3.94.2` (was
  `^3.79.1`), `next` `>=16.4.5 <17.0.0` (was `^15.4.11 || ^16.0.0`), `react` / `react-dom`
  `~19.0.9 || ~19.1.10 || ~19.2.9 || ^19.3.1` (was `^19.0.0`), Node
  `^22.23.5 || ^24.22.3 || >=26.13.1` (was `^18.20.2 || >=20.9.0`). These ranges are stricter than
  Payload's own: `@payloadcms/next` and `@payloadcms/ui` 3.94.2 still accept some Next.js 15 lines
  (15.2 to 15.4). This plugin drops them by choice, because critical security advisories cover them.
  No schema change from this.
- Prepared for the next Payload major on two points, with no effect on 3.x: the preferences
  endpoints state `overrideAccess: true` and the collection states `versions: false`.
- **Preferences belong to `config.admin.user`.** `userCollectionSlug` now defaults to it instead of
  `users`, and the sidebar's availability menu updates the logged-in account's own collection.
  Installs where the old target (`userCollectionSlug`, or `users` when it was not passed) differs
  from `config.admin.user` must empty the stored preferences and migrate: see *Upgrading* in the
  README.
- **A change to the default nav no longer resets stored layouts.** It is merged into them: the user's
  order, labels, visibility, own groups and own entries are kept, new entries are appended, entries
  removed from the app disappear (not those merely hidden by permissions: `GET preferences` reports
  `removed`, computed on the whole default). `resolveLayout` no longer returns `discardStored`. No schema change.

### Fixed

- The editor works from the keyboard without losing input: the row buttons answer Enter and Space
  (dragging by keyboard now starts from the handle), Ctrl+Z stays in text fields, Escape closes the
  innermost panel, dialogs keep the focus and give it back, results are announced, an entry can be
  dropped on an empty group, identifiers stay unique, and sidebar group titles meet 4.5:1.
- Changing the availability no longer signs the user out of the panel; a `defaultCollapsed` group can
  be opened and stays open; the sidebar updates as soon as the editor saves or resets; "Jump to" also
  searches collapsed groups, and ⌘K / Ctrl+K opens the rail to reach it. `collapsedGroups` holds `""`
  when the user opened every group.
- The sidebar no longer ends up empty or partial: Payload's own navigation shows when the menu cannot
  be loaded; `routes.api`, `routes.admin` and Next's `basePath` are followed; label functions are
  rendered; collections added by later plugins are listed; "Browse by folder" stays visible; an icon
  named after an `Object` property no longer breaks it. Auto-discovered labels are now Payload's own
  (usually plural: "Legacies" rather than "Legacy").
- The navigation applies the same visibility rules everywhere: under a custom `routes.admin`, in
  saved layouts (the stored row is left as it is on read), and for `admin.hidden` functions and
  `admin.group: false` (a saved entry for such an entity shows only if your `defaultNav` lists it).
  Auto-discovered links follow `routes.admin`, and so do the `/admin/…` links of menus saved by
  0.19.1.
- The README badge example now counts with the request's own access.
- Deleting a user who has navigation preferences now works on SQLite and Postgres.
- The uninstall steps of the README now go through Payload's migrations, and name the right
  `collectionSlug` option.
- `admin-nav-audit-preferences` now runs through `npx` and `node_modules/.bin`, leaves the database
  schema alone, checks the fields of the collection named by `--collection`, and exits non-zero on
  errors.
- Collapsed groups saved without a custom layout are no longer dropped on the next load.
- The customizer no longer saves over data it did not load: it reads the server before editing, even
  with a fresh tab cache, and disables *Save* with a message when that read fails.
  `useNavPreferences` gains `serverStatus` and a `revalidate` option.
- Per-language sub-item labels are no longer turned into a single string, and the editors offer every
  admin language.

## [0.19.1] - 2026-09-29

Maintenance release. No change to the plugin's runtime code, options or schema: nothing to migrate.

### Changed

- **The README credit links to the page about Payload CMS development.** It pointed to the root
  of consilioweb.fr; it now points to https://consilioweb.fr/services/developpement-web/payload-cms,
  the subject of this package.
- **The build fails on an unresolved relative import in `dist/`.** `scripts/verify-dist-imports.mjs`
  runs after tsup and stops the build when a relative import in `dist/` targets a file that was
  never emitted, the defect that made `payload-admin-ui-pro` 0.5.0–0.7.0 and `payload-support`
  5.0.0–6.0.0 unbuildable in a host application. This package was not affected; the check keeps it
  that way.

### Development

- Dependabot opens security updates only; routine version bumps are off.
- pnpm overrides in `pnpm-workspace.yaml` force the patched versions of transitive toolchain
  dependencies (sass, vitest and the like). None of them reaches a consumer.

## [0.19.0] - 2026-09-08

Quality, accessibility and compliance release, hours after 0.18.0 closed the last of the access
holes. **Nothing here fixes a vulnerability and nothing here is urgent.** It is for teams who have
an accessibility audit to answer (EAA / RGAA, WCAG 2.2), who have watched the sidebar take a whole
admin page down with it, or who still hold preference rows written before 0.17.0 shut the two write
paths. No breaking change, no schema change, no migration.

### Added

- **A render boundary around the two components this plugin mounts inside somebody else's panel, and it is the mount points that make it worth doing.** `AdminNav` is injected into `beforeNavLinks`, so it renders on *every* page of the admin panel, and Payload mounts it straight from the import map — the plugin never controls its parent and cannot be handed an ancestor boundary, which is why the boundary has to live inside the exported module. Until now one throw anywhere in the sidebar — an icon name the registry does not know, a stored layout shaped in a way the 0.17.0 sanitizer did not anticipate, a Payload provider that moved — took the entire page down, with the "Customize" link needed to repair it sitting inside the tree that had just died. The exported `AdminNav` is now a thin wrapper around `AdminNavInner` behind a boundary with `fallback={null}`: on failure the plugin's sidebar simply disappears, Payload's own navigation rendered next to it keeps working, and the error goes to the console named after its mount point. `/admin/nav-customizer` gets the same boundary with the built-in notice instead of `null` — a `role="alert"` panel with a retry button, drawn in `--theme-elevation-*` tokens so it stays readable in dark mode — because that page has nothing else to show and a blank screen tells the integrator nothing. The caught error is never put on screen, only in the console: a server-side message carries paths and implementation detail.

- **What the boundary does not cover, said out loud in the README.** React catches render errors, lifecycle methods and constructors — nothing else. The sidebar's own fetches (`/preferences`, `/default-nav`, `/badges`) reject inside async effects, which go straight past any boundary; they stay guarded by the `try` / `catch` and `.catch()` already at each call site, and that is the right place for them. `NavCustomizerView` itself is a *server* component: a client boundary cannot wrap it, since Payload imports it from the import map and renders it before any client tree exists. Its one new failure point — resolving this plugin's i18n keys through the host's `req.i18n` — is guarded by a `try` / `catch` returning the English string, so a host that replaced `i18n.translations` wholesale gets a working error screen rather than a crash on the screen meant to handle crashes.

- **`npx admin-nav-audit-preferences`, a remediation CLI, published as a `bin`.** 0.17.0 shut two write paths and deliberately did not clean up what had already gone through them; this is the sweep. It is **report-only by default** and writes nothing until `--fix` is passed. It reports `foreign-owner` and `no-owner` (rows whose `user` points at no document in the admin auth collection, or at nothing at all — deleted by `--fix`), `duplicate-owner` (**never touched automatically**: with two rows for one owner, deleting the wrong twin destroys a real layout, so a human decides), `layout-rejected`, `layout-filtered`, `layout-invalid` and `collapsed-invalid`. It finds the collection by its four-field signature rather than by the default slug, so a host that renamed `preferencesSlug` is audited instead of silently reported as clean, and it reads the owner collection off `user.relationTo` rather than assuming `users`. It judges rows by importing the plugin's own `dist/utils/navLayoutValidation.js`, so what it calls broken is exactly what the sidebar refuses to render. It re-execs itself through the host's `payload run` — the only way to load `.env` and a TypeScript `payload.config.ts` — passing its flags through an env var, because that CLI rebuilds `process.argv` from positional arguments only and would swallow `--fix` on the way. `--collection=<slug>`, `--batch=<n>`, `PAYLOAD_CONFIG_PATH` and `--help` are documented in the README and in `--help` itself.

- **README: a *Database and updates* section and an *Upgrading* section.** The first states plainly that this plugin adds a collection to your config but **does not own your schema**, that Payload gives a plugin no way to ship migrations (`payload migrate` reads one directory, the host app's `payload.db.migrationDir`), and what the host-side workflow therefore is: `push` in development, `migrate:create` then `migrate` in production, never `push` there. The second answers the question that follows — **no release of this plugin has ever changed the schema**; `admin-nav-preferences` has carried the same four fields (`user`, `navLayout`, `collapsedGroups`, `version`) since 0.12.1, and every release from now on states whether that is still true. It also carries the 0.16.x → 0.17.0 and 0.17.x → 0.18.0 upgrade notes, including which release left data behind and which did not.

- **56 more vitest tests (134 → 190), in three new suites plus one extended.** 14 on the boundary's contract — that a caught error never replays the children (the mistake that makes a boundary unmount the whole root), that `fallback={null}` renders nothing rather than falling through to the notice, that a reset remounts the subtree instead of only clearing a flag, that the error message never reaches the screen. 4 pinning `AdminNav`'s wrapper and the `fallback={null}` it is given, both invisible from the outside until something crashes in production. 5 on the stylesheet, including one that diffs the selectors of `src/styles/admin-nav.css` against the copy inlined in `StyleInjector.tsx` — the two had already drifted once, which is how a fix ships as fixed and behaves as broken. 30 on the audit script's pure helpers. 3 more on the customizer view, covering the boundary it now wraps and the i18n fallback.

- Two translation keys, `viewCrashed` and `retry`, in `en` and `fr` and in `PluginAdminNavTranslationKeys`.

### Fixed

- **18 controls in the customizer announced to a screen reader as unnamed.** Nine are now wired to a real `<label>` through `useId()` and `htmlFor` — the group title and group id, the item label and URL, and the three fields of the sub-item editor — with `useId()` rather than literal ids because the customizer can mount two editors at once and duplicate ids break the very association they exist to create. In multi-language mode, where the single input is replaced by one per language, the shared label points at the first of them rather than at an id nothing renders, and the language code that used to be a decorative `<span>` is now the `<label>` of its own input. The other nine carry an `aria-label`, because no `<label>` could name them: the two search fields (a placeholder is not a name — it disappears exactly when the user needs it announced), the visually hidden import file input (which announced as "file upload"), the four icon-only buttons of the sub-item list (they carried a `title`, which several screen readers ignore), each tile of the icon picker (whose entire content is a decorative `<svg>`, now `aria-hidden` and `focusable="false"`), and the icon-picker toggle — a `<button>`, which `htmlFor` cannot target at all, so its caption became a `<span>` and the button names itself with its current value included, since for a colour its only content is a bare dot.

- **The jump-to field had no visible focus indicator that met WCAG 2.2 SC 2.4.11.** The input clears its own outline, and the only remaining cue was the wrapper's `:focus-within` ring — a 1 px border plus a 1 px shadow at 30 % of the accent colour, nowhere near the 3:1 contrast a focus indicator has to reach. A solid 2 px outline is now drawn on the field itself, under `:focus-visible` so a mouse click does not paint a ring. Applied to **both** copies of the stylesheet — `src/styles/admin-nav.css` and the one inlined in `StyleInjector.tsx`, which is the one the sidebar actually injects — and a test now fails if their selector sets diverge again.

- **The two modals could only be closed with a mouse.** Clicking the backdrop dismissed them; the keyboard had no equivalent. `Escape` now closes both, which is the parity the backdrop click was missing.

- **Seven buttons inside the editors had no `type`, so they defaulted to `submit`.** Cancel and Save in both editors, the icon-picker toggle and its Close button, and each icon tile. None of them sits in a `<form>` today, which is the only reason this was invisible; a host wrapping the customizer in one would have had Enter submit it.

### Changed

- **A crash in the sidebar now looks different, on purpose.** Where the admin page used to go down, the plugin's sidebar disappears, Payload's own navigation keeps working, and `[admin-nav] AdminNav crashed while rendering:` appears in the console with the error and the component stack. Silent degradation is the deliberate choice for a component that renders on every page — a permanent red panel across the sidebar would be worse than the missing feature, and means nothing to anyone who is not the integrator. **If a sidebar goes missing after this upgrade, the console is where the reason is.** The customizer view keeps a visible notice for the opposite reason: that page has nothing else to render.

- **The modal containers no longer carry an `onClick`.** Both editors used the overlay-plus-`stopPropagation` pattern, which makes a plain `<div>` read as a control to assistive technology. The backdrop now closes only on its own clicks (`event.target === event.currentTarget`) and is marked `role="presentation"`; the inner container is `role="dialog"` with `aria-labelledby` pointing at its heading. Dismissal behaves exactly as before. **`aria-modal` is deliberately not claimed**: nothing confines Tab to the dialog subtree yet, and telling assistive technology the rest of the page is inert while it is still reachable by keyboard is worse than saying nothing. A focus trap is the remaining gap, and it is a real one.

- **The caption above the icon picker is a `<span>`, not a `<label>`.** `htmlFor` only targets form controls and the trigger is a `<button>`. The class already sets `display: block`, so nothing moves on screen.

- `ErrorBoundary` is internal: it is built as a standalone `dist` entry with its own `"use client"` directive — both build passes run with `bundle: false`, so a wrapper shared by the client entry and the RSC view has to be an entry of its own or the emitted relative import points at a file that was never written — but it is not re-exported from `/client` and there is no deep import path to it. `pnpm verify:dist` now asserts that file exists and carries the directive, so a build that drops it fails instead of publishing a sidebar whose boundary resolves to nothing.

- **The published tarball now contains `scripts/`**, because the audit tool ships as a `bin`. `scripts/__tests__` is excluded. The vitest `include` glob was widened to `scripts/__tests__/**/*.test.mjs` for the same reason: a published artefact is covered like the rest of the package.

## [0.18.0] - 2026-09-08

Security release, hours after 0.17.0. 0.16.0 closed the six endpoints and 0.17.0 the preferences
collection — both left the plugin's own admin view guarded by a bare `req.user` check, which
Payload does not supplement for custom views. Anyone whose app declares a second auth collection,
or an admin role that `access.admin` refuses, should upgrade now; a single-auth-collection app is
only affected by the peer-range issue below.

### Security

- **`/admin/nav-customizer` handed the admin shell to any authenticated account, from any auth collection.** Payload does not gate custom admin views: `RootPage` skips its `canAccessAdmin` redirect as soon as `isCustomAdminView` matches the current route, and that helper only compares the URL path against the registered view paths — it tests no visibility or `public` flag, despite what its docblock announces — so authorization is delegated entirely to the view component. This one checked `initPageResult.req.user` and stopped there. The `payload-token` cookie is shared by every auth collection, so an ordinary front-office account (customers, members, subscribers) that logged in through its own collection arrived here authenticated, and received the admin shell plus what `RootPage` had already prepared for it: the full client config — every collection and global with its field schemas — and `visibleEntities`, every non-hidden slug. That is strictly more than what `/default-nav` and `/discover` have refused the same account since 0.16.0. A member of the admin collection whom `access.admin` refuses got the same thing. The view now applies the endpoints' gate before rendering anything and redirects everyone else to the host's unauthorized view. **The hole is as old as the view itself, 0.17.0 included. What leaked is read access — the customizer's writes go through `PATCH /preferences`, which has refused non-admin callers since 0.16.0, so there is no corrupted data to repair. Look instead for hits on `/admin/nav-customizer` (or its equivalent under a renamed `routes.admin`) from sessions that appear nowhere else in the panel, and treat your admin field schemas as having been readable by every account that could log in anywhere.**

- **The peer range still accepted Payload releases with a pre-authentication account takeover.** `peerDependencies.payload` was `^3.0.0`, so installing this plugin told npm that any Payload 3 was a supported host — including the releases affected by [GHSA-hp5w-3hxx-vmwf] (pre-auth account takeover) and by an SQL injection, both fixed upstream in `3.79.1`. The plugin never shipped either flaw, but it also never warned anybody off a host that had them. The floor is now `^3.79.1` for `payload`, `@payloadcms/next`, `@payloadcms/ui` and `@payloadcms/translations`, which ship in lockstep. **Check what your app actually resolves — `npm ls payload` / `pnpm why payload` — rather than what your manifest asks for.**

[GHSA-hp5w-3hxx-vmwf]: https://github.com/payloadcms/payload/security/advisories/GHSA-hp5w-3hxx-vmwf

### Breaking

- **Payload `^3.0.0` → `^3.79.1` in `peerDependencies`**, for `payload`, `@payloadcms/next`, `@payloadcms/ui` and the optional `@payloadcms/translations`. Installing on an older Payload now raises an `ERESOLVE` / peer warning; upgrade the host rather than pinning an older release of this plugin. `next`, `react`, `react-dom` and `engines.node` are unchanged.

- **Non-admin accounts no longer reach the customizer view.** An unauthenticated visitor is sent to the host's login route, and an authenticated caller who is not an admin-panel user — wrong collection, or refused by that collection's `access.admin` — to `admin.routes.unauthorized`. A throwing `access.admin` counts as a denial, as it already did on the endpoints. Apps whose only auth collection is the admin one, and whose administrators all pass `access.admin`, see no change.

- **`NavCustomizerView` is now an async server component.** Its type went from `React.FC<AdminViewServerProps>` to a function returning `Promise<React.ReactElement>`, because the gate has to await the host's `access.admin`. Payload's own view rendering awaits it and needs no change; a wrapper that imported it from `@consilioweb/payload-admin-nav/views` and annotated it as `React.FC` will now fail to typecheck.

### Fixed

- **The view's redirects no longer assume `/admin`.** An unauthenticated visitor was sent to a hardcoded `/admin/login` — a 404 on any app that moved `routes.admin` or renamed `admin.routes.login`. Both redirects are now built with `formatAdminURL` from the host's own `routes.admin` and `admin.routes.login` / `admin.routes.unauthorized`, the way Payload's `handleAuthRedirect` does it.

### Changed

- **The admin check is one implementation shared by the endpoints and the view.** `hasAdminAccess(req)` is the predicate — belong to `config.admin.user`, then pass that collection's `access.admin` when one is declared — and `requireAdmin(req)` is now the thin `Response` wrapper over it. Endpoint behaviour is identical (`401` with no user, `403` otherwise). Neither symbol is exported from the package; the point is that hardening one caller can no longer leave the other behind.
- **`dist/utils/requireAdmin.js` is emitted as a standalone file.** The views build pass runs with `bundle: false`, so the view's relative import needs that file to exist rather than be inlined into the bundled server entry. `pnpm verify:dist` now asserts it is present and carries no `"use client"` directive, so a build that drops it fails instead of publishing a view whose import resolves to nothing.

### Added

- 8 more vitest tests (126 → 134), all on the view's gate: anonymous visitor, front-office account, admin-collection member refused by `access.admin`, host declaring no `admin.user`, a throwing `access.admin` (fail-closed), host-specific admin routes, and the two paths that must keep working — a legitimate administrator renders, and the resolved `basePath` still reaches the client component.
- README: the view gate is documented under *Permission-Aware*, and the requirements tables carry the `3.79.1` floor with the reason for it.

## [0.17.0] - 2026-09-08

Security release. Everything up to and including 0.16.1 is affected by the issues below.

### Security

- **The preferences collection was reachable on the auto-generated REST API by any authenticated account, on any auth collection.** 0.16.0 restricted the six `/api/admin-nav/*` endpoints to admin-panel users, but `admin-nav-preferences` is an ordinary collection: `admin.hidden: true` hides the admin UI entry, never `/api/admin-nav-preferences`. Its `create` rule required only `!!req.user` — true for a front-office customer, member or subscriber — and its `read` / `update` / `delete` rules returned `{ user: { equals: req.user.id } }` without ever looking at `req.user.collection`. A single-target `relationship` is stored as a bare id, so that constraint compares two integers whatever collection they came from: with auto-incremented ids (SQLite, Postgres) front-office customer #3 was handed administrator #3's row and could rewrite or delete it. Every operation now also requires the caller to belong to `userCollectionSlug` (default `users`) — the rule `requireAdmin` already applied to the endpoints. **If your app declares a second auth collection, audit `admin-nav-preferences` for rows their owner did not write.**

- **The `user` field of a preferences row was writable from a request.** Payload's relationship validation checks the *format* of an id, never its existence nor who sent it, and no hook constrained the field. An authenticated caller could create the administrator's row on their behalf — and, `user` being `unique`, squat the index so that administrator could never save their own preferences again — or re-assign an existing row to a colleague by PATCHing `user`. The owner is now set server-side by a `beforeValidate` hook, and the field is refused on `create` and `update` by field access. The plugin's own Local API writes pass the owner explicitly and are unaffected.

- **`navLayout` and `collapsedGroups` were stored unvalidated on that same REST route.** Everything 0.16.0 added lived inside the PATCH endpoint, so writing through the collection bypassed `isSafeHref`, the size cap and the nesting caps entirely. Those rules now live in a shared module and also run as field `validate`, so both doors apply the same thing. They judge the value a request actually *sets*: a field left out of an update is not re-judged against the stored row, so a layout written before this release does not make its row immutable — it is neutralised at render time instead (see below).

- **`GET /badges` returned counters and entry ids for the very entries `GET /default-nav` hides from that user.** It was the only one of the six endpoints that never called the permission filter: it iterated the whole `defaultNav` and ran every badge resolver through the Local API, i.e. with `overrideAccess: true`. Any admin-panel account, including the lowest-privileged role, could poll it at 120 req/min and read the id of each hidden entry plus the live business counter behind it — open tickets, pending orders, failed emails, whatever the host configured as a `groupBadge` / `childBadge`. The handler now filters `defaultNav` with the same primitive as `/default-nav` and `/discover` before resolving anything.

- **Permission filtering failed open, silently, for the whole nav.** `getAccessResults` fans out over every collection and global in a single `Promise.all` and does not isolate a throwing host access function — an explicit `throw new Forbidden()`, or the far more common `user.roles.includes('admin')` on a user whose `roles` is `undefined`, rejects the entire computation. The `catch` then returned the *unfiltered* nav, handing that user the complete map of the panel: every collection and global slug, including the ones `admin.hidden` keeps out of the UI and `autoDiscoverNav` deliberately keeps in, plus every custom admin view path. It now fails closed — every entry pointing at a registered collection or global is dropped, custom routes are kept since they were never filtered anyway — and the failure is logged through `payload.logger.warn` instead of passing unnoticed.

- **The 256 KB ceiling on `PATCH /preferences` was bypassable.** It was read from `Content-Length` alone: a `Transfer-Encoding: chunked` request carries no such header, the guard fell through and `req.json()` buffered the whole stream. Next caps nothing on App Router route handlers and Payload only caps multipart uploads, so one request from the lowest-privileged admin account was enough to exhaust the heap; a 30 req/min limit does not help when one request is enough. The body is now read through a counting stream reader and abandoned with `413` as soon as it goes over. The *stored* value is bounded too — a serialized `navLayout` over 256 KB is refused — so the collection's REST route no longer persists an oversized layout that every subsequent read would re-serialize. Be aware of what that second half does not do: a field `validate` runs after Payload has parsed the request, so an oversized body sent to `/api/admin-nav-preferences` is still buffered before being refused. Set `endpoints: false` on that collection if your consumers never call its REST route.

- **A stored layout was rendered without ever being re-checked.** `isSafeHref` only ever ran on the write paths, so a row that reached the database another way — the REST route above, a migration, a seed script, a restored backup, or a version of this plugin older than the write-side validation — went straight into `<Link href>`. Two consequences: an off-site or scripted `href` wearing the label and icon of a legitimate entry ("Users", "Media") inside the trusted chrome of the admin panel; and a non-string `icon` or a missing `href` throwing inside a component mounted in `beforeNavLinks`, that is on *every* page of the panel, with the "Customize" link needed to repair it sitting in the sidebar that just crashed. The sidebar now re-checks what it reads — from the server *and* from its own cache — drops the entries that fail, keeps the rest of the customization, and falls back to the default nav with a `console.warn` when nothing usable remains. Keys the nav model does not describe are no longer copied out of the row, so an arbitrary blob parked under an arbitrary key no longer reaches the browser.

- **The client-side nav cache survived a logout and was served to the next account in the tab.** Neither tier was scoped to a session: `sessionStorage` lives as long as the tab and the module-level variables as long as the JS context, while logging out and back in is a same-tab client-side navigation. The next viewer inherited the previous one's sidebar *and* their `defaultNav` — already trimmed by the permission filter to what that first user was allowed to see — and the 60-second freshness window meant no fetch went out to correct it. Both tiers are now stamped with the viewer they were filled for, are never read for anybody else, and a cache belonging to a different viewer is cleared on mount.

### Fixed

- `collapsedGroups` was checked with `Array.isArray` alone by the PATCH endpoint and not at all by the collection, so an unbounded array of arbitrary values was accepted and stored. Both apply the same rule now — at most 50 entries, each a string of at most 100 characters — and an over-long list is a diagnosable `400` instead of the opaque `500` a field-level `ValidationError` produced. Non-string entries read back from the cache are dropped rather than rendered.
- The nav cache is neither read nor written while the viewer is unknown, and a `sessionStorage` that is absent or throws (server render, blocked site data) now degrades to a plain fetch in one place instead of being caught at each call site.

### Changed

- **`useNavPreferences` takes a second argument.** `useNavPreferences(basePath = '/api/admin-nav', ownerKey = null)`, where `ownerKey` identifies the viewer the cache belongs to — build it with the new `cacheOwnerKey(user)` from `useAuth()`. The bundled `AdminNav` and `NavCustomizer` already pass it. **Called with one argument, as any custom caller written against 0.16.x does, the hook now caches nothing and fetches on every mount**: an entry with no owner could not be refused to the next account signing in from the same tab. Pass the second argument to get the caching back.
- `AdminNav` and `NavCustomizer` call `useAuth()` from `@payloadcms/ui` and must therefore render inside Payload's admin providers — which is where the plugin mounts them. A copy mounted outside that tree loses its cache rather than raising.
- Restricted roles see fewer badges: `/badges` answers only for the entries that survive permission filtering, at the cost of one `getAccessResults` per poll (the sidebar polls once every 60 s). The result is deliberately not memoized per user — that would trade a confirmed leak for a cache keyed on an identity, which is how stale permissions get served after a role change.
- A `defaultNav` entry that does not satisfy the shape rules — a non-string `icon`, an `href` that is not a safe relative path, a group with no `id` or with a non-string title — is now dropped when the sidebar renders from its cache, as is a group those drops leave empty. The same shape has been refused on write since 0.16.0; fix the entry rather than expect the cached copy to keep showing it.

### Added

- **`cacheOwnerKey(user)`**, exported from `@consilioweb/payload-admin-nav/client` alongside `useNavPreferences`.
- 44 more vitest tests (82 → 126), covering the collection's access rules and owner hook, the read-side sanitizer, the viewer-scoped cache and the bounded body reader.
- Supply-chain hardening of the release pipeline: every GitHub Action is pinned to a commit SHA instead of a mutable tag, a `Security` workflow runs `pnpm audit --audit-level high`, gitleaks and CodeQL (`security-extended`) on push, on pull request and weekly, and Dependabot watches npm and Actions with major bumps of the peer-range packages (`payload`, `react`, `react-dom`, `next`) excluded.

## [0.16.1] - 2026-09-07

### Fixed

- **`endpointBasePath` finally does something.** The option moved the endpoint
  registration, but `AdminNav`, `NavCustomizer` and `useNavPreferences` all called
  `/api/admin-nav` literally, so setting it registered the routes somewhere else and
  the sidebar stopped loading — the option was documented, shipped, and dead. The
  resolved prefix now reaches the client two ways: `AdminNav` receives it as a
  `clientProps.basePath`, and the customizer view reads it from
  `config.custom.adminNav.basePath`, which the plugin now publishes. Hosts on the
  default prefix are unaffected. Four regression tests cover the option end to end.

## [0.16.0] - 2026-09-07

Admin-only endpoints, permission filtering that actually runs, a white-label sidebar header, and an ESM-only package.

### Breaking

- **The sidebar header no longer displays "ConsilioWEB".** The brand header shipped in 0.15.0 with the plugin author's wordmark hardcoded into every consumer's admin panel, with no supported way to remove it (0.12.x and earlier rendered no header at all). The header now resolves the host's identity instead — `admin.meta.title`, then `admin.meta.titleSuffix` (Payload's own `- Payload` default is discarded) — and renders no brand block at all when the host declares neither. The collapse toggle is always rendered, brand or not. To set your own, use the new `brand` option: `adminNavPlugin({ brand: { wordmark: 'Acme', logoPath: '/admin-assets/logo.js#default' } })`; to keep the header empty, `brand: { wordmark: false, logoPath: false }`. A `wordmark` without a `logoPath` is still preceded by the plugin's own built-in mark (a neutral square + ring, no author identity). The host's `admin.components.graphics.Logo` is deliberately *not* used as a default: it is resolved by Payload's server-side importMap and cannot be reached by the client-side dynamic import used here. Anyone hiding the old wordmark through a CSS override can drop it.

- **Navigation items are now really filtered by user permissions.** The filtering announced in 0.12.0 never ran: it read `payload.auth.permissions`, which does not exist on `payload.auth`, so the guard was always false and the full nav was returned. `GET /default-nav` and `GET /discover` now compute permissions through `getAccessResults({ req })` and drop every entry — sub-items included, which were never filtered at all — whose `href` points at an `/admin/collections/<slug>` or `/admin/globals/<slug>` the user cannot read; a group left without a visible item disappears with it, and so does a parent that exists only to open its children — a parent with an `href` of its own stays, with an empty `children`. Items pointing at custom routes, or at a slug that is not a registered collection or global, are untouched, and a default Payload config (access granted to any logged-in user) sees no change. Restricted roles will see a shorter sidebar than on 0.15.0 — that is the intended behaviour, not a regression.

- **`PATCH /preferences` rejects payloads it used to accept.** A body announcing more than 256 KB (`Content-Length` > 262144) is refused with `413` before it is buffered — the check reads that header alone, so a chunked request that sends none is still buffered, bounded only by the per-entry caps below and not by a hard byte limit. `400` now covers: a `navLayout` without a `groups` array (the whole validator used to sit behind `if (layout.groups !== undefined)`, so such a body was stored as-is and read back as a broken layout); any item **or child** missing `href`, `label` or `icon`, or carrying an unusable type — `href` and `icon` must be strings, while `label` still accepts either a string or a per-language object (`{ fr: '…', en: '…' }`); more than 50 `children` on an entry; nesting deeper than 2 levels (items → children); and any `href` that is not a safe relative path — `//evil.com`, `/\evil.com` and tab/newline-obfuscated variants are now rejected alongside `javascript:`, `data:` and `vbscript:`. Stored layouts are not re-validated on read, but re-saving one whose items predate the required `icon`/`label` fields will now fail with `400`.

- **Importing a nav config into the customizer applies the same rules.** `isValidNavConfig` used to check only `id`, `href` and `label` on top-level items; a `nav-config.json` without `icon`, with an unsafe `href` or with unchecked nesting was accepted and then crashed the sidebar (`item.icon.startsWith('#')`). Such files are now refused at import.

- **`useNavPreferences().save()` returns `false` instead of writing a wrong version.** When the nav version is unknown, `save()` now fetches it once from `/default-nav`; if that also fails (server unreachable) it logs a warning, persists nothing and returns `false`. It previously fell back to `version: 1`, which the next mount read as a structure change and used to delete the layout that had just been saved. Callers that ignored the return value should now surface it.

- **CJS output removed.** No more `main`, no `dist/*.cjs`, no `dist/*.d.cts` and no `require` conditions in the `.`, `./client` and `./views` export subpaths. The package is `type: module` and the Payload 3 ecosystem it imports (`payload`, `payload/shared`, `@payloadcms/ui`, `@payloadcms/next`) is ESM-only, so those barrels could only ever throw `ERR_REQUIRE_ESM`. Any `require('@consilioweb/payload-admin-nav')` now fails at resolution instead; use `import`.

- **Supported environment narrowed to what the plugin actually runs on.** `react`/`react-dom`: `^18.0.0 || ^19.0.0` → `^19.0.0`; `next`: `^14.0.0 || ^15.0.0 || ^16.0.0` → `^15.4.11 || ^16.0.0`; `engines.node`: `>=18` → `^18.20.2 || >=20.9.0`. React 18, Next 14 and Next 15.0–15.4.10 installs now raise an `ERESOLVE` / peer warning; upgrade the host app rather than pinning an older release.

- **`@payloadcms/ui` and `@payloadcms/next` are no longer optional peers.** Both are imported statically, so declaring them optional turned a missing dependency into a `Cannot find module` at boot instead of an install-time error. Add them to your app if they are not already there (any Payload 3 admin app has them). `@payloadcms/translations` stays optional.

- **`@dnd-kit/core`, `@dnd-kit/sortable` and `@dnd-kit/utilities` removed from `peerDependencies`.** They are bundled into the customizer build and never resolved at runtime; declaring them as peers only produced `ERESOLVE` conflicts for apps on a different dnd-kit major. If you installed them solely for this plugin, you can drop them.

### Security

- **The six plugin endpoints are restricted to admin-panel users.** `GET/PATCH/DELETE /preferences`, `GET /badges`, `GET /default-nav` and `GET /discover` only checked `req.user`, so an account authenticated against *any* auth collection — front-office customers, members, subscribers — could read the complete map of the admin panel (collections, globals, custom views), read and overwrite its own preferences row, and drive `/badges`, whose badge resolvers run through the Local API without access control. A new `requireAdmin(req)` guard now runs first on all six: the user must belong to `config.admin.user` and pass that collection's `access.admin` when one is declared (a throwing `access.admin` counts as a denial). Unauthenticated requests still get `401`; authenticated non-admin ones now get `403`. Apps whose only auth collection is the admin one are unaffected.

### Added

- **`brand` option** (`AdminNavBrandConfig`) on `adminNavPlugin()`, with `wordmark?: string | false` and `logoPath?: string | false`. `GET /default-nav` returns the resolved `brand: { wordmark, logoPath }` — an additive field older clients ignore. The type is exported from the package root.
- **`isSafeHref(href)`** exported from both `@consilioweb/payload-admin-nav` and `@consilioweb/payload-admin-nav/client` — the single href rule now shared by the PATCH validator, the customizer import and `NavItemEditor`.
- Test suite: 78 vitest tests (`pnpm test`) covering the href rule, the permission filter, the PATCH validator, `requireAdmin` and the stored-layout migration decision.
- **Collapsible 72px rail** — Persistent icon-only mode (per-browser via `localStorage`). Shrinks the host Payload nav column by overriding `--nav-width` through `html:has(.admin-nav--rail)`. Active state, badges (amber dot) and presence (green dot) are preserved as corner overlays; the user avatar is pinned to the bottom (compact `NavUserProfile`, availability popover kept).
- Translation keys `collapseSidebar` / `expandSidebar` (fr + en).

### Changed

- **Visual refonte — Design System "ConsilioWEB v2"** — Sidebar navigation rebuilt to match the v2 mockups:
  - New brand header — built-in mark (ink square + teal ring) and a collapse toggle. The wordmark
    beside it is the host's own, resolved as described under Breaking; it is not the plugin author's.
  - "Tableau de bord" promoted to a primary item (blue resting accent, ink active state).
  - Section counters use the warm cream pill (`--nav-count-*`); items keep the soft-ink active background + left accent bar; Tickets sub-tree keeps colored status dots + mono badges; presence dot preserved.
  - Lighter SVG icons (17px, stroke 1.9) and refined spacing, aligned to Hanken Grotesk / JetBrains Mono.
  - New design tokens: `--nav-panel`, `--nav-dash`, `--nav-logo-ink`, `--nav-logo-ring`, `--nav-count-bg`, `--nav-count-text` (light + dark).

### Fixed

- **The Payload sidebar's own controls are no longer hidden.** `[data-admin-nav] ~ *` matched every sibling of the plugin's nav inside `.nav__wrap`: it removed the logout button, the Payload 3.60+ settings menu and every `afterNavLinks` component injected by other plugins. The rule now targets `.nav-group` and `.browse-by-folder-button` only, fixed in both copies (`src/styles/admin-nav.css` and the inline stylesheet in `StyleInjector.tsx`).
- **A saved layout could be silently deleted on the next page load.** Two paths produced a version mismatch out of thin air and fired the fire-and-forget `DELETE /preferences`: `save()` guessing `version: 1` (see Breaking), and the PATCH handler rewriting a legitimate `version: 0` — the nav fingerprint is an unsigned djb2 hash, so `0` is a valid value — to `1` through `|| 1`. `save()` and `reset()` now also write the version into the client cache, so the next mount no longer starts without one.
- **An unknown icon name is now visible.** A name absent from the registry rendered nothing at all, leaving the item silently icon-less; it now falls back to the `box` glyph and logs one warning per name outside production.
- **A parallel build could publish a component without its `"use client"` directive.** tsup runs the entries of `defineConfig([...])` in parallel, and the post-build step walked the shared `dist/components` directory — one pass rewrote files another was still flushing, and the idempotence guard then froze the truncated result. Each pass now prepends the directive to the explicit list of files it produced and fails the build if one is missing; a new `pnpm verify:dist` re-checks the directives, the barrels that must *not* carry them and the three entrypoints, after `build` and in `prepublishOnly`.
- **Documented icon names that did not exist.** The README advertised "70+" icons and listed names absent from the registry (`menu`, `compass`, `map`, `navigation`, `briefcase`, `trending-up`, `corner-down-right`…), two of them in the Advanced Example that integrators copy. The list now mirrors `src/icons.ts` exactly (61 icons) and the example uses `bar-chart-3` and `shuffle`. The `navFooterSlot` and `brand` options are documented in the options table.

## [0.12.0] - 2026-04-08

### Added
- CSS stylesheet with BEM naming and custom properties for theming
- StyleInjector component for runtime CSS injection
- `beforeunload` guard warns about unsaved changes
- IconPicker closes on click outside
- Shared icon components (EyeIcon, PencilIcon, TrashIcon, GripIcon, etc.)
- Cache TTL (60s) to skip redundant server fetches
- Permission-based nav filtering on default-nav endpoint
- Import JSON file size limit (1MB max)
- PATCH body validation (items: href, label, icon, id with limits)
- URL validation in NavItemEditor (rejects javascript:, data:)

### Changed
- Undo/redo refactored from nested useState to useReducer (atomic state updates)
- CSS migrated from inline styles to BEM classes with custom properties
- SVG icons deduplicated into shared Icons.tsx
- Self-reference import replaced by relative import
- peerDependencies: payload, react, react-dom now required (not optional)
- Rate limiter timer uses .unref()

### Removed
- Dead code: `renderIconSvg` function

## [0.11.0] - 2026-03-12

### Added
- **`admin.custom.navHidden` convention** — Plugin authors can set `admin: { custom: { navHidden: true } }` on collections/globals to hide them from the nav by default while keeping their admin route functional. Unlike `admin.hidden: true` (which causes 404), `navHidden` only affects the sidebar — users can re-enable the item in the Customizer and the link will work.

### Changed
- Auto-discover now reads `admin.custom.navHidden` and sets `visible: false` on matching items

## [0.10.0] - 2026-03-12

### Changed
- **Hidden collections/globals excluded from discovery** — Collections and globals with `admin.hidden: true` are no longer included in auto-discover results. In Payload 3, hidden collections have no admin UI route (`/admin/collections/xxx` → 404), so linking to them was broken. These internal plugin collections are managed via their custom admin views, which are still discovered normally.
- Removed `hiddenByDefault` field from `NavItemConfig` and associated badge/sync logic (no longer needed)

## [0.9.2] - 2026-03-12

### Fixed
- **Discover syncs hidden flags on existing items** — Clicking Discover now updates `hiddenByDefault` and `visible` flags on items already in the nav (not just new items), so users with saved preferences from older versions get the correct badges and hidden state without needing to reset

## [0.9.1] - 2026-03-12

### Fixed
- **SVG eye icon path** — Fixed malformed `<path d>` in SortableItem and SortableGroup visibility toggle icons (14 values instead of required 16 for smooth curveto command), eliminating `Expected number` console errors and potential React #418 hydration mismatches

## [0.9.0] - 2026-03-12

### Added
- **Hidden-by-default support** — Collections and globals with `admin.hidden: true` are now auto-discovered with `visible: false` and a `hiddenByDefault: true` flag, so users don't have to manually hide them after each discover
- **"hidden" badge in Customizer** — Items originating from hidden collections/globals show a red "hidden" badge in the nav Customizer, visually distinguishing them from items manually hidden by the user

### Changed
- `NavItemConfig` type gains optional `hiddenByDefault?: boolean` field

## [0.8.0] - 2026-03-12

### Added
- **Discover button** — New "Discover" button in the Customizer toolbar that scans ALL available routes at runtime (collections, globals, custom views from all plugins) and merges missing items into the current navigation
- **Runtime discover endpoint** — `GET /api/admin-nav/discover` runs auto-discover against the final Payload config (after all plugins have loaded), solving the build-time ordering issue where plugins registered after admin-nav were invisible
- **i18n** — Added discover-related translation keys (EN/FR)

### Fixed
- **Plugin views not discovered** — Views from SEO Analyzer, Maintenance, and other plugins were missing because auto-discover ran at config build time (before those plugins registered). The new runtime endpoint fixes this completely.

## [0.7.0] - 2026-03-12

### Added
- **Plugin-aware auto-discover** — Detects installed plugins (SEO Analyzer, Maintenance, etc.) by inspecting view component package paths and groups their collections, globals, and views together automatically
- **Hidden items inclusion** — Collections and globals with `admin.hidden: true` are now included in the navigation (they were hidden for default nav compatibility, admin-nav replaces the entire nav)
- **Smart view grouping** — Custom admin views are grouped with their parent plugin instead of a generic "Views" group
- **Localized group names** — `admin.group` as `{ en: '...', fr: '...' }` records are now properly handled
- **New icons** — Added `wrench`, `bell`, `history`, `gauge`, `target`, `sitemap`, `webhook`, `code`, `user-cog` to the built-in icon registry
- **Extended slug→icon mappings** — SEO and Maintenance collection/view slugs now have dedicated icon assignments

### Changed
- CSS now hides ALL afterNavLinks siblings (`[data-admin-nav] ~ *`) — plugins' own nav sections are replaced by admin-nav's unified navigation
- `autoDiscover` uses `capitalizeGroupName()` with known abbreviation uppercasing (SEO, CRM, API, etc.)

## [0.6.2] - 2026-03-12

### Fixed
- **SVG icon fix** — Corrected malformed `eye` icon SVG path (was causing `Expected number` console errors)
- **PATCH 400 fix** — Preferences validation now accepts `title` (used by auto-discover) in addition to `label` for group names
- **Hydration fix** — Replaced `useEffect` DOM manipulation with CSS `<style>` injection to hide default Payload nav, eliminating React #418 hydration mismatch errors

### Changed
- Default Payload nav hiding now uses CSS selector `[data-admin-nav] ~ [class]:not([style])` — more reliable and no client-side flash

## [0.6.1] - 2026-03-12

### Fixed
- **Double nav fix** — AdminNav now hides Payload's default nav groups (Collections, Globals) that render alongside the custom navigation, preventing duplicate menu entries

### Changed
- Added `data-admin-nav` attribute to container for DOM identification

## [0.6.0] - 2026-03-12

### Added
- Auto-discovery improvements for collections and globals

## [0.5.0] - 2026-03-12

### Added
- Rate limiting on all endpoints (60/min GET, 30/min PATCH/DELETE per user)
- Input validation on PATCH preferences: validates `navLayout` structure, `groups` array, group `label` and `items` types
- `src/utils/rateLimiter.ts` — shared in-memory rate limiter with auto-cleanup

### Changed
- Replaced `console.log` calls in `plugin.ts` with `payload.logger` (removed verbose init logs)
- Error handling in `preferences.ts` now uses `req.payload.logger.error()` and returns proper 500 responses
- Auth check added on GET `default-nav` endpoint (was unprotected)

### Fixed
- GET preferences catch block now returns 500 with error message instead of silently returning null

## [0.2.0] - 2026-02-21

### Changed
- Professional theme with improved contrasts, font sizes, and opacity
- Unified admin navigation with consistent styling
- Dashboard date display fix

### Fixed
- Database removed from git tracking to protect production data
- Readability improvements across all dashboard views

## [0.1.0] - 2026-02-20

### Added
- Initial release
- Drag & drop sidebar navigation with @dnd-kit
- Per-user preferences stored in database
- 70+ built-in SVG icons (Lucide-compatible)
- Nav Customizer admin view (`/admin/nav-customizer`)
- Show/hide groups and items
- Custom groups and items creation
- Nested sub-items with icon or color dot
- Group and item editor modals
- Icon picker with search and color support
- API endpoints: GET, PATCH, DELETE preferences
- `useNavPreferences` React hook
- TypeScript strict mode, full type exports

[0.20.1]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.20.0...v0.20.1
[0.20.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.19.1...v0.20.0
[0.19.1]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.19.0...v0.19.1
[0.19.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.16.1...v0.17.0
[0.16.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.15.0...v0.16.0
[0.12.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.9.2...v0.10.0
[0.9.2]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.2.0...v0.5.0
[0.2.0]: https://github.com/pOwn3d/payload-nav-studio/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/pOwn3d/payload-nav-studio/releases/tag/v0.1.0
