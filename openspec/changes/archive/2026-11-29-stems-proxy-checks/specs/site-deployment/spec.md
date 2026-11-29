## ADDED Requirements

### Requirement: Range requests never change a stem's response
A range request for `/stems/<file>` SHALL be answered with 206 and exactly the requested bytes, and SHALL NOT change what any later request for the same URL receives: a later request without a `Range` header SHALL get 200 and the whole file. The hosting configuration SHALL keep the edge cache from storing proxied `/stems/` responses, and the hosted build SHALL fail, saying why, if it doesn't.

#### Scenario: Plain request after a range request
- **WHEN** `/stems/<hex>.flac` is requested in production with `Range: bytes=5000-` and then requested again without a `Range` header
- **THEN** the first response is 206 with `Content-Range: bytes 5000-<size - 1>/<size>`, and the second is 200 with a body that hashes to `<hex>`

#### Scenario: Range request after a plain request
- **WHEN** `/stems/<hex>.flac` is requested in production without a `Range` header and then with `Range: bytes=100-199`
- **THEN** the second response is 206 and its body is bytes 100 to 199 of the file

#### Scenario: Unsafe cache configuration blocks the deploy
- **WHEN** the hosting configuration on a pushed branch no longer keeps the edge cache from storing `/stems/` responses
- **THEN** the build fails, the build log names the affected path and explains that a cached 206 would be served as the whole file, and the previous deployment stays live

### Requirement: Track audio served without a filename
A track's audio at `/stems/<hex>.flac` SHALL be served with a `Content-Disposition` that names no filename, so a browser saving it from the track page's download link uses the page's `<piece>--<track>.flac` name.

#### Scenario: Download named for the track in production
- **WHEN** the download link on a production track page is followed in Chromium, Firefox or WebKit
- **THEN** the browser saves `<piece>--<track>.flac`, and the saved bytes hash to the track's `audio`

#### Scenario: Track audio headers
- **WHEN** a track's audio is requested in production
- **THEN** its `Content-Disposition` contains no `filename`

### Requirement: Live check after a deploy
`pnpm run check:live <origin>` SHALL probe the deployment at `<origin>` for every recorded version's frozen manifest, every track's audio and each piece's first stem. For each file it SHALL send a range request and then a plain request, both under a fresh `?probe=` query so the real URL's cache entry is never touched, and SHALL fail unless the stems behave as this capability requires.

#### Scenario: Healthy deployment
- **WHEN** the live check runs against a deployment whose range requests get 206, whose plain requests get 200 with bytes that hash to the file's name, and whose track audio names no filename
- **THEN** it prints `ok` for each probed file, every request it sent carried a `?probe=` query, and it exits 0

#### Scenario: Poisoned edge cache
- **WHEN** the live check runs against a deployment whose edge cache answers a plain request with a 206 it stored for an earlier range request
- **THEN** it names each affected file, says a stored partial response is being served as the whole file, and exits 1

#### Scenario: Track served with a filename
- **WHEN** the live check runs against a deployment that serves a track's audio with `Content-Disposition: inline; filename="<hex>.flac"`
- **THEN** it names the track and the header, and exits 1

#### Scenario: Missing origin
- **WHEN** the live check runs without an origin
- **THEN** it prints its usage and exits 2

#### Scenario: Protected preview
- **WHEN** the live check runs against a protected preview with `VERCEL_AUTOMATION_BYPASS_SECRET` set to the project's protection bypass secret
- **THEN** its requests pass the preview's protection and are checked as for any deployment
