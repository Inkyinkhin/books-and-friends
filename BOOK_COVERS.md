# Automatic Open Library covers

**Current verification status (November 13, 2026 audit):** the owner reports core V1 main workflows manually tested, including mobile layouts at 400px. This guide remains a detailed checklist, not a claim that every failure, concurrency, authorization, device or accessibility case passed. See [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) for current feature status and remaining checks. Earlier implementation-specific observations below are historical unless explicitly updated.

This UI change uses the shared `Cover` component for My reading room, Explore cards/previews, and saved room details. It also keeps shared demo covers consistent. It does not change any book/session record, RPC, Supabase configuration, membership, or authentication behavior. Private invitations, real discussion and emoji reactions remain intact.

## Verified sources

On November 13, 2026, the edition JSON records below were retrieved and each selected medium cover was downloaded temporarily for visual inspection. All three images loaded and showed the correct book title/author.

| Book                                                     | Selected representative edition                                                                | ISBN in edition record | Cover ID |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------- | -------- |
| Atomic Habits — James Clear                              | [OL32336498M](https://openlibrary.org/books/OL32336498M), Avery, 2018                          | 9780735211292          | 12886417 |
| The Little Prince — Antoine de Saint-Exupéry             | [OL48619M](https://openlibrary.org/books/OL48619M), Harcourt, 2000, Richard Howard translation | 9780152023980          | 115508   |
| Harry Potter and the Philosopher's Stone — J. K. Rowling | [OL25726767M](https://openlibrary.org/books/OL25726767M), Bloomsbury Publishing, 1997          | 9780747532699          | 7355968  |

The app stores no ISBN or edition selection in sessions. These fixed display editions remain the first choice and require both title and author to match. For other titles, automatic lookup uses the [Open Library Search API](https://openlibrary.org/dev/docs/api/search). Sessions are never edited to store a cover URL.

## Automatic lookup and caching

- A displayed book uses its saved title and author to request at most ten records with `key,title,author_name,author_key,cover_i,cover_edition_key`. Unicode, accents, case, spacing, and punctuation are normalized; full title and a single full author must match. Initials are not guessed; the sole reviewed alias group L. M. Montgomery / Lucy Maud Montgomery requires the returned author authority OL39485A. Subtitles are not discarded. Repeated rows for one normalized work ID are deduplicated; distinct works or conflicting author/cover/edition evidence remain unavailable. Edition counts or search rank do not prove work equivalence. Adaptations/coauthors remain excluded. A miss is preferable to an incorrect cover. This is not a user-facing catalog/search feature.
- The shared `Cover` component handles all lists, previews, and saved details. Creation displays its cover after the existing save is confirmed; lookup never blocks creation or triggers an additional create RPC. Existing records need no migration or update.
- The bounded in-memory cache holds up to 256 title/author pairs. Matches live for one day, misses for one hour, and API errors for five minutes. Same-book requests share one promise. A separate bounded cache suppresses failed images for five minutes. The cache is shared across screen navigation in the current tab, but intentionally resets after full reload. No title, author, or invitation is written to local/session storage by this feature.
- Unique metadata lookups are serialized at least 1.1 seconds apart and time out after eight seconds. HTTP 429/503 starts a one-minute global cooldown; other queued books use their fallback during that interval. No automatic retries, background full-library scan, or extra result pages are added. Revisit/remount after expiry to retry, or reload the page. Browser HTTP caching can still reuse image bytes.
- Only title, author, and minimal lookup fields are sent externally. This also applies to private-session book metadata once it is authorized for display; no user/session IDs, Auth credentials, invitation tokens, comments, or progress are sent. Browser requests omit credentials and referrers.
- Live source check: Open Library returned a matching Deep Work / Cal Newport work (`OL17713267W`) with cover ID `7988607`. Its medium image was retrieved and visually checked. Dynamic results represent a work's cover, not a verified physical edition. Actual Chrome session rendering still needs manual verification.

## Source use and fallback behavior

The [Open Library Covers API guidelines](https://openlibrary.org/dev/docs/api/covers) ask public sites to use image sources on `covers.openlibrary.org`, avoid crawling, and appreciate a courtesy link. The app links to Open Library in its footer and hotlinks curated or carefully matched cover IDs. It does not bundle or rehost the downloaded verification files. Availability through this API does not imply that cover artwork is public domain or transfer copyright ownership.

Images use `https://covers.openlibrary.org/b/id/<cover-id>-M.jpg?default=false`. Cover IDs avoid the ISBN-specific rate limit described in the API documentation. Requests are lazy loaded with asynchronous decoding and no referrer. `default=false` makes missing images return an error rather than a blank placeholder. HTTP/image errors and unusable one-pixel images leave the generated design visible. There are no automatic retry loops.

The generated cover remains underneath while loading. On success, an image fills the same cover frame with `object-fit: contain`: it is neither stretched nor cropped. The surrounding cover dimensions, rotation, shadows, cover-color stage, typography, and card layout stay intact. Minor neutral margins accommodate edition proportions. Cover images are decorative to assistive technology because adjacent text already names the book and author.

## Chrome verification

1. Run `npm run dev`, open the printed URL, and sign in normally. Open DevTools → Network and filter for `openlibrary.org`.
2. Inspect Atomic Habits, The Little Prince, or Philosopher’s Stone wherever existing authorized sessions are available. Their verified cover IDs should be used without Search API requests. Existing public/private access rules remain unchanged.
3. Inspect an existing session for an unmapped book, or create a session using **Deep Work** / **Cal Newport**. Creation must succeed independently of the external API. Initially expect the generated cover; the matching real cover should appear if the live catalog still supplies a unique match. The live source check returned cover ID `7988607`, but catalog data can change. Creation must not query on each keystroke or submit again because of a cover result.
4. Compare My Reading Room, Explore (public sessions only), invitation previews (authorized access only), and saved details. Within the current tab, the same title/author should reuse its lookup result rather than issue another metadata search. Multiple groups reading the same book share that result; their Supabase records/progress stay independent.
5. For no-result behavior, use an existing unknown book if available, or intentionally create a test session with a clearly fictional title/author. Expect the chosen generated style to remain, with no error in the session creation flow. Reopening the same book within the tab should not repeat the lookup for an hour.
6. Block `*openlibrary.org/search.json*` in DevTools and reload. Unmapped books must retain generated covers and remain usable. Confirm creating/joining/opening sessions still works. Verified mappings can still show their image because they do not need a search request. Unblock and reload to retry immediately.
7. Block `*covers.openlibrary.org*`, disable cache, and reload. Generated covers must replace all failed images without broken-image icons or changed frames. Unblock and reload to restore images. No automatic image retry loop should appear in Network.
8. Inspect request parameters: title/author only, limited fields, limit 10, and no session/member identifiers or invitation tokens. Unique metadata requests should start at least 1.1 seconds apart; image loading follows the browser's normal lazy-loading/cache behavior. Cached metadata is intentionally lost on full reload, so fresh searches after a reload are expected.
9. Check both existing public and private sessions. Private books must remain absent from public Explore; unauthorized direct room URLs must still hide details. The enhancement does not create books automatically or modify stored cover styles. Only create test sessions deliberately through the form.
10. Check phone/tablet/desktop widths, complete image proportions, footer attribution, keyboard navigation, progress, and invitation workflows. Cover arrival should not change card dimensions. Browser/native dialog and device layout checks are still manual.

## Verification status and limitations

Implemented with automated coverage for verified mappings; known/unknown/mismatched/ambiguous lookups; API/network/timeout/invalid responses; image failure; normalized cache keys; concurrent requests; TTL expiry; bounded cache; pacing/backoff; old-book response isolation; existing public/private cards; Explore; authorized private details; and new creation continuing while lookup is pending. Full existing regression tests also run. Tests use explicit transport mocks and do not contact Open Library or hosted Supabase.

The Deep Work source response/image was checked separately. Live Chrome new/existing session workflows, private/public comparisons, current CORS/catalog behavior, clipboard/auth integration, and responsive layout have not been independently verified for this enhancement; use the steps above before marking those checks complete.

Strict matching can leave covers unavailable for subtitles, translations, spelling differences, initials versus full names, coauthors, or duplicate catalog records. Only the first ten search results are examined. Cache is per tab, not persistent or shared across users. Browser clients follow the anonymous [one-request-per-second guideline](https://openlibrary.org/developers/api); they do not claim identified-client limits or invent a contact email. High-traffic/shared-IP use would require a separately scoped deployment approach agreed with Open Library. No backend service is introduced here.

## Diagnosis of the reported classics

The live Search API requests succeeded. Available images are not sufficient evidence of a unique match:

| Saved title and author                           | Original cause                                                                                              | Current safe result for the captured live response                                                                         |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Anne of Green Gables / L. M. Montgomery          | API author Lucy Maud Montgomery failed exact normalization; several separate work IDs also match the title. | Verified author alias is recognized, but unresolved distinct works still produce the generated cover.                      |
| Little Women / Louisa May Alcott                 | Exact candidates belong to multiple work IDs, including a Book One record; the matcher rejected ambiguity.  | Generated cover remains until the catalog response is unambiguous. No selection based only on popularity/rank.             |
| Alice's Adventures in Wonderland / Lewis Carroll | One candidate survives the exact title/single-author checks.                                                | Cover 10527843, linked to [Macmillan 1866 edition OL31754751M](https://openlibrary.org/books/OL31754751M), work OL138052W. |

The [Montgomery author record](https://openlibrary.org/authors/OL39485A.json) documents the initials alias. Candidate covers 14641084 (Anne), 8775559 (Little Women), and 10527843 (Alice) were retrieved and visually checked. Alice's is a red cloth design with a central gold rabbit. Anne and Little Women have suitable candidate artwork, but choosing one would still require resolving their separate catalog identities. No additional curated book overrides were added to hide this.

Public API response snapshots are stored under `src/lib/fixtures/openLibrary-*.json` for offline regression tests. They contain catalog metadata only, no session or user records. Their edition counts are diagnostic facts, not selection thresholds.

### Chrome checks for this diagnosis

1. Restart Vite if needed, then fully reload Chrome. This clears the app's in-memory negative cache; no Supabase or local-storage reset is necessary.
2. Verify the saved authors exactly as above. Anne and Little Women can correctly retain generated covers while the live response has unresolved work identities. A generated cover does not by itself prove network failure.
3. In Network, inspect successful `search.json` responses. Check work `key`, `author_name`, `author_key`, `cover_i`, and `cover_edition_key`; identical work IDs are duplicates, while different IDs must not be assumed identical books. Confirm lookup requests now include the two identity fields.
4. Inspect Alice's image URL. If it is `https://covers.openlibrary.org/b/id/10527843-M.jpg?default=false`, it is the edition-associated cover verified above. A different URL needs its own edition check; the user's current image URL was not supplied or inspected.
5. Check the original three curated books: they should still display their verified images without a search request. This tests mappings, not the automatic path. Deep Work / Cal Newport remains a useful unambiguous automatic lookup example if such an authorized session already exists.
6. Check existing public/private lists and details, own-progress saving, and invitation access. Block the API/image domains to confirm generated fallback remains. No records need editing and no new books are inserted by this fix.
7. Cached misses expire after one hour without extending their life on reads. Revisit/remount after expiry to revalidate, or reload immediately to clear the cache. An unchanged mounted cover does not poll automatically.

The source association and regression behavior were verified; the current Chrome DOM, its actual Alice URL, and responsive layout were not independently inspected during this diagnosis. Milestones 4 and 5 were subsequently implemented.
