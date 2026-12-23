# Changelog

## 0.175.1

### Fixed
- `reconcile()` (also `refresh()` / `reload()` and the live update of `<sdc-list-view>`) no longer moves kept DOM
  nodes that are already in place, so a focused field keeps its focus. If a move is necessary (e.g. reordered
  rows), focus, selection and scroll position are restored afterwards.
- `reconcile()` no longer empties a list when its first row is deleted, and applies a changed row order.

## 0.175.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.175.0 (`update(..., sdc_notify=True)`
notifies connected clients) and SimpleDomControlMCP 0.175.0.

## 0.174.0

### Fixed
- `reconcile()` (also `refresh()` / `reload()`) matches `<textarea>` and `<select>` by `name` and `id`, as it
  already did for `<input>`. Before, removing the first of several such fields kept the first DOM node under the
  second one's name, so the remaining field showed the removed field's typed value or selection. Fields without
  `name` or `id` and with the same content are still matched by position.

## 0.173.0

### Added
- `serverCall(name, args, {onProgress, timeout})` (also `callServer(..., options)`): `onProgress(value)` gets every
  `send_progress` of the server method before the promise resolves (WebSocket message `sdc_progress`; over HTTP
  the values come with the result as `_sdc_progress`). `timeout` in ms (default `window.SDC_SERVER_CALL_TIMEOUT`,
  none if unset, `0` switches it off) rejects with `{timeout: true}`; a late reply is ignored. An error
  thrown in `onProgress` is logged and does not affect the call. Needs SimpleDomControl with
  `send_progress` (same version).

## 0.172.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.172.0 (`sdc_new_model --field` /
`--access` generate model fields and the access rule; agent benchmark statistics and held-out tasks) and
SimpleDomControlMCP 0.172.0.

## 0.171.2

No changes of the client runtime; released in lockstep with SimpleDomControl 0.171.2 (an MCP condition for the
agent benchmark, development only) and SimpleDomControlMCP 0.171.2.

## 0.171.1

No changes of the client runtime; released in lockstep with SimpleDomControl 0.171.1 (MCP/REST accept the primary
key in `fields`; `sdc_teach` lists only primary keys the client sets).

## 0.171.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.171.0 (`sdc_eval_ai --agent mcp`
evaluates AI agents on the MCP endpoint, server-side).

## 0.170.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.170.0 (MCP: the application's own
instructions and files as resources `sdc://app/<name>`, server-side).

## 0.169.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.169.0 (client filters may no longer
follow relations unless listed in `SdcMeta.filter_relations`, server-side; breaking for such filters).

## 0.168.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.168.0 (model forms can receive
the requesting user via `sdc_pass_user`, server-side).

## 0.167.1

No changes of the client runtime; released in lockstep with SimpleDomControl 0.167.1 (Jest in projects: the
bundled apps' JavaScript is marked as ES modules, and the project template maps `sdc_client`).

## 0.167.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.167.0 (applications can add their
own MCP tools and API-token privileges, server-side).

## 0.166.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.166.0 (AI assistant click
safety via explicit `data-ai-click` / `aiSafeActions` declarations, server-side).

## 0.165.1

### Fixed
- `SdcQuerySet`: a model connection refused twice in a row (e.g. `sdc-model-form` requesting a form after a refused
  `get()`) no longer throws `Cannot read properties of undefined (reading '1')`. Every connection attempt opens a new
  socket; events of a replaced socket are now ignored, so its late `onclose` no longer rejects the requests of the
  new socket.
- A socket the client closes after a refused `connect` is no longer logged as "Socket closed unexpectedly" (a
  `console.debug` names the refusal); the remaining requests are rejected with the server's `SdcModelError`
  instead of the close event, and `noOpenRequests()` waiters are released on close.
- `view()`, `detailView()`, `listView()` and `form()` pass a refused connection to `cbReject` instead of leaving an
  unhandled promise rejection; queued `isConnected()` callers get the error.

## 0.165.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.165.0 (`sdc_agent where --show`
and a shorter generated controller, both server-side).

## 0.164.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.164.0 (agent kit, `manage.py
sdc_agent` and smaller MCP answers, all server-side).

## 0.163.0

No changes of the client runtime; released in lockstep with SimpleDomControl 0.163.0 (API tokens with
privileges and the MCP endpoint, both server-side).

## 0.162.0

### Added
- Gulp step `check_dependencies` (export `sdc_check_dependencies`), run after `link_files` in the default build and
  bundle series: reads `<app>/Assets/sdc_app.json` of every SDC app in `Assets/libs`, adds the packages the apps
  need to the project's `package.json` and stops the build until they are installed; incompatible ranges (also
  between apps) and missing or outdated installs are reported. New dependency `semver`.

## 0.161.0

### Changed
- Content protocol: the answer of a content request (`_method=content`) is `{html, data}` (JSON). `data` is passed
  to `onLoad(html, data)` and stored in `controller.contentData` (also after `app.reloadController()`); cached
  content keeps its data. A plain HTML answer is still accepted (`data` is `{}`). Needs SimpleDomControl 0.161.0.

## 0.160.0 – 0.160.4

### Added
- `SdcQuerySet.load(modelQuery, { limit })` loads at most `limit` instances; the server slices the query (needs SimpleDomControl with `limit` support, the same release).

## 0.159.0

### Added
- `datetime-local` and `date` form inputs are synced with model `DateTimeField` / `DateField` values.
- `SdcQuerySet.create(data)` and `SdcModel.create(data)` accept the data object directly, in addition to `create({ elem, data })` / `create({ data })`.
- `test_utils.login(user)` / `test_utils.logout()` switch the `sessionid` cookie using the session ids in the global `SDC_TEST_USER`.

### Changed (breaking)
- `DateField` and `DateTimeField` values are now `Date` objects instead of numeric timestamps. Empty or invalid values become `null`. Date-only strings (`YYYY-MM-DD`) are read as local dates.
- When a model is serialized, `DateField` values are sent as `YYYY-MM-DD` and `DateTimeField` values as ISO 8601 strings.
- `jquery` and `lodash` are now peer dependencies. They have always been used as the globals `$` and `_`. `bootstrap`, `@popperjs/core` and `esm` are no longer dependencies. Projects created with `sdc_init` already install all of them.
- `gulp` is now a peer dependency. The build helpers used by `sdc_client/gulp/gulp.jsx` (`gulp-sass`, `sass`, `gulp-exec`, `dotenv`, `through2`) are now regular dependencies.

### Fixed
- `childController` / `iterateAllChildren()` are rebuilt correctly after `reload()`, `reconcile()` and
  `<this.*>` renders (they were emptied), so `submit_model_form_success/error` reach child controllers.
- `app.get()` / `app.post()` follow `send_redirect()` responses (HTTP 301) instead of rejecting.
- `msg` / `header` in a server-call return value show a message over WebSocket as well as over HTTP.
- Reconcile moves `sdcDom` (JSX) `on*` listeners to the DOM node it keeps, so handlers are not stale.
- Calling `app.init_sdc()` again no longer re-creates the global controllers.
- `app.registerGlobal()` returns `{addMixin}` like `app.register()`.
- `getEvents()` no longer changes event maps shared between controller instances.
- `serverCall()` arguments that are not an object are passed as `arg0` (the check never worked);
  the error for a `contentUrl` without `sdc_view/<app>` names the controller tag.
- Model form submit passes the create response to `submit_model_form_success` (was `undefined`).
- `SdcModel.querySet()` (static) uses the model name (typo `modeName`).
- `TextField`, `SlugField` and all integer field types (incl. `BigAutoField`) are converted and validated.
- `JSONField` accepts JSON strings; `FileField` size/type limits are enforced by `validate()` instead of
  storing an error string as value.
- Deletes: querysets handle the new `on_delete` event (rows are removed; `onDelete`, falling back to
  `onUpdate`, is called), and `delete()` removes the item locally.
- The automatic reconnect of a model socket repeats the `connect` handshake, so live updates continue.
- `setIds()` with a model or queryset works (was `DataCloneError`) and keeps models that are already in the
  queryset, so references to related models stay valid.
- `listView()` responses fill the queryset like `load()`.
- `syncModelToForm()` fills create forms; `syncForm()` and live form edits no longer throw on invalid
  values; edits in one form are shown in the other forms of the model.
- The develop watchers of `gulp/gulp.jsx` rebuild when files are added or deleted, not only changed.

### Removed
- The build no longer injects `_on_init_params` into controllers, and `this.params` no longer requires an
  `onInit()` method. `onInit()` is deprecated (it has not been called since 0.158.7).

### Internal
- Added the MIT `LICENSE` file (the package was already declared MIT).
- `yarn lint:js` passes (the ESLint config declares the `$` / `_` globals and allows relative imports); CI
  runs the linter and tests on Node 22 and 24.
- File uploads of models pass errors from reading the file on to the request (the async Promise executor
  swallowed them).
- Switched to Yarn 4 with the `node-modules` linker.
- The published package contains only `dist/`, `src/`, `gulp/`, `README.md` and `CHANGELOG.md`.
