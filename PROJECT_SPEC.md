# Books & Friends — Project Specification

**Product:** Web application  
**Backend:** Supabase  
**Version:** MVP / v1  
**Status:** V1 core implemented; owner-reported main-workflow and 400px mobile testing; release edge cases remain  
**Date:** November 11, 2026; implementation audit November 13, 2026

## 1. Product overview

Books & Friends helps people read a book together, share chapter-based progress, and discuss their reading in one shared conversation.

Anyone can register. A registered member can create a public or private reading session containing exactly one book. Other registered members can join, update their own progress, post comments, and react to comments using multiple emoji.

The MVP prioritizes a small, understandable experience: one book, one participant list, and one flat discussion per session.

## 2. Goals and success measures

### Goals

- Make it easy to start and join a shared reading session.
- Make each participant's reading progress visible through a chapter-based progress bar.
- Support ongoing conversation without nested threads or complex moderation roles.
- Keep private sessions out of public discovery and restrict their content to participants.

### Suggested success measures

These are product measures, not required analytics integrations for v1:

- Activation: percentage of registered members who create or join a session.
- Participation: percentage of session participants who record progress or post a comment.
- Reading completion: percentage of participants who reach the final chapter.
- Continued use: percentage of participants who return to a session within seven days of joining.

Targets can be set after initial usage establishes a baseline.

## 3. Confirmed scope

| Area               | v1 requirement                                                    |
| ------------------ | ----------------------------------------------------------------- |
| Registration       | Anyone can register and become a member.                          |
| Session creation   | Any registered member can create a session.                       |
| Session visibility | The creator chooses public or private when creating the session.  |
| Host permissions   | The host receives no additional ongoing permissions.              |
| Books              | Each session contains exactly one book.                           |
| Book details       | Book title, author, and chapter information are entered manually. |
| Progress           | Count completed chapters and display progress as a bar.           |
| Discussion         | One flat discussion per session; no nested replies.               |
| Reactions          | A member can use multiple distinct emoji on the same comment.     |
| Notifications      | Excluded.                                                         |
| Search             | Excluded.                                                         |

## 4. Working assumptions

These decisions describe the implemented V1. Verification status is recorded in Section 12 and IMPLEMENTATION_PLAN.md:

1. **Private access:** Private sessions use an unguessable shareable invitation link. A registered member with the link can join without approval. Participants can copy and share this same link; hosts have no exclusive invitation controls. Private means unlisted and access-restricted, rather than individually approved membership.
2. **Chapter input:** The creator enters a positive total chapter count. Custom chapter titles and chapter content are outside v1.
3. **Progress input:** Members select their last completed chapter, from zero through the total. Chapters are assumed to be read in order, and members may correct their progress downward.
4. **Account access:** Email/password is the implemented sign-in method; email confirmation is configured in Supabase rather than enforced by frontend code. The recommended project setup enables it.
5. **Scheduling:** Sessions have no required dates, deadlines, or automatic closure.
6. **Fixed session setup:** Book details and visibility cannot be changed after creation. This avoids adding host-only edit permissions and keeps existing progress meaningful.
7. **Member content controls:** Members can edit and delete their own comments. There are no in-app moderation roles in v1.
8. **Spoilers:** Discussion may contain spoilers. Chapter-based comment visibility and spoiler filtering are outside v1.

## 5. Members and permissions

“Host” identifies the member who created a session; it is attribution, not a separate authorization role. Creating a session automatically joins its creator as a participant.

| Action                                                                   | Visitor | Registered nonparticipant  | Session participant           |
| ------------------------------------------------------------------------ | ------- | -------------------------- | ----------------------------- |
| Register or sign in                                                      | Yes     | Already signed in          | Already signed in             |
| View public session directory and previews                               | No      | Yes                        | Yes                           |
| Create a session                                                         | No      | Yes                        | Yes                           |
| Preview a private session                                                | No      | With valid invitation link | Yes                           |
| Join a public session                                                    | No      | Yes                        | Already joined                |
| Join a private session                                                   | No      | With valid invitation link | Already joined                |
| Read session discussion and participant progress                         | No      | No                         | Yes                           |
| Update own progress                                                      | No      | No                         | Yes                           |
| Post comments and add or remove own reactions                            | No      | No                         | Yes                           |
| Edit or delete own comments                                              | No      | No                         | Yes                           |
| Copy private invitation link                                             | No      | No                         | Yes, for that private session |
| Leave a session                                                          | No      | No                         | Yes                           |
| Edit session settings, remove participants, or moderate others' comments | No      | No                         | No                            |

The creator follows the same rules as all other participants, including the ability to leave. Sessions do not require an active host to remain usable.

## 6. Core user journeys

### 6.1 Register and sign in

1. A visitor registers with email, password, and display name.
2. The member verifies their email when required by the Supabase project configuration, then signs in.
3. The application opens their session dashboard.
4. The member can sign out, reset a forgotten password, and update their display name.

Normal successful sign-in opens `#/home` for the current account. Same-tab sign-in from an intentional `#/invitation/...` link preserves that route for authenticated preview/join. If email verification or recovery opens another tab, the member returns to the original invitation link; V1 does not persist tokens for automatic cross-tab restoration. Restoring an existing signed-in session or refreshing its token preserves a valid current room route.

### 6.2 Create a reading session

1. A member selects **Create session**.
2. They enter the book title, author, total chapters, and session visibility.
3. A review state makes the selected visibility and fixed book details clear.
4. Submission creates the session and creator membership together, with progress set to zero.
5. After confirmation, public creation returns to My reading room with the new session visible; private creation opens the saved room and presents copyable invitation controls. After closing confirmation, the member can open a public session from its saved library card.

Use the book title as the session's display title. Separate sessions may use the same book details; they remain independent groups.

### 6.3 Discover and join a public session

1. A member opens the public sessions directory.
2. The directory lists public sessions, newest first, with pagination and no search controls.
3. A session preview shows the book title, author, chapter count, creator, creation date, and participant count.
4. Selecting **Join session** adds the member with zero completed chapters.
5. The member can now read the discussion and participant progress.

### 6.4 Join a private session

1. A person opens a private invitation link.
2. If signed out, they register or sign in before seeing a preview.
3. The server validates the invitation and returns limited book and session details.
4. Selecting **Join session** validates the invitation again and creates membership.
5. The member opens the full session page.

Invalid invitation links show a generic unavailable state. A session ID alone must not grant access to a private session or its preview.

### 6.5 Record reading progress

1. A participant selects **Update progress**.
2. They choose a completed chapter count between zero and the book's total.
3. Saving updates their progress bar and textual progress label.
4. Other participants see the saved value when the session data refreshes.

Example: for a 20-chapter book, completing chapter 5 displays **5 / 20 chapters · 25%**. Zero chapters displays **Not started**; all chapters displays **Completed**.

### 6.6 Discuss and react

1. A participant posts a plain-text comment in the session's single discussion.
2. The comment appears in chronological order with author, timestamp, and reaction controls.
3. Participants can toggle emoji reactions on the comment.
4. A participant can add several distinct emoji, but each emoji counts at most once per member per comment.
5. Authors can edit or delete their own comments. Edited comments display an edited indicator.

There are no replies, subthreads, direct messages, or notification delivery.

### 6.7 Leave and rejoin

Leaving immediately removes access to session content and removes the member from the active participant list. Their comments and reactions remain attributed to them. If they rejoin, their previous progress is restored. Rejoining a private session requires a valid invitation link.

## 7. Screens and navigation

| Screen                   | Main content and actions                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Welcome / authentication | Product explanation, register, sign in, reset password, email verification states.                                                 |
| My sessions              | Active memberships, each book, own progress, open session, create session, browse public sessions.                                 |
| Public sessions          | Paginated public session cards and empty state; no search.                                                                         |
| Create session           | Book title, author, chapter count, public/private selector, validation, create action.                                             |
| Session preview          | Limited metadata and join action; invitation validation for private sessions.                                                      |
| Session detail           | Book summary, visibility, own progress, participant list, flat discussion, leave action, invitation link for private participants. |
| Account                  | Display-name editing, password reset access, sign out.                                                                             |

The session discussion uses **Load older comments** to fetch earlier history and initially opens on the latest comments. Participant reads also paginate internally when needed; the UI presents the loaded active participant list.

## 8. Functional requirements

### Accounts

- Require authentication for all session data and actions.
- Store a display name separately from the authentication record.
- Display names need not be unique. Internal user IDs identify members.
- Never expose email addresses in participant lists or comments.

### Edit profile (small V1 enhancement)

**Requested scope:** each authenticated member can inspect their own saved profile and update their own display name (1–50 characters after trimming). Keep stable Supabase UUIDs for membership, progress, sessions, and comment authorship. Reflect the saved name and initials consistently in navigation, participant lists, and existing comment authors; preserve the result after refresh. Clear account-specific drafts/cached state on sign-out or account switch and reject writes intended for another identity.

**Supported implementation scope:** display-name editing through the existing Auth metadata update and profile-sync trigger. Display names remain nonunique. Username editing is requested only where an existing unique, authorized backend field/operation supports it; the current schema has no such support, so usernames are not implemented. Do not bypass this with unchecked Auth metadata. Profile photo uploads, email changes, and new password-change functionality are excluded from this enhancement.

**Implementation/verification status:** implemented with automated identity-isolation, confirmation, persistence, and regression tests. The owner reports main Edit profile workflows manually verified and core layouts tested at 400px; exhaustive cross-tab races, deployed Auth/CORS failures and accessibility checks are not individually certified. See IMPLEMENTATION_PLAN.md and PROFILE_TEST.md for evidence and remaining checks.

### Sessions and books

- Require title, author, positive integer chapter count, and visibility.
- Trim text input and reject empty values.
- Implemented server limits: title 200 characters, author 200 characters, display name 50 characters, and 1–1,000 chapters. Frontend validation follows these bounds.
- Create the session, invitation credential when applicable, and creator membership atomically.
- Prevent duplicate memberships and make repeated join requests safe.
- Keep session setup fixed after creation; no session deletion, archiving, or host transfer UI in v1.
- A session with no active participants remains stored. Public sessions remain discoverable; private sessions remain accessible through valid invitation links.

### Automatic book covers

- After a reading session is successfully created from its title and author, automatically resolve a representative real cover through Open Library when displaying the saved book. Cover lookup must never delay, fail, or repeat session creation; show the existing generated cover immediately while lookup/image loading is pending.
- Prefer the existing verified title-and-author cover mappings. For other books, compare both title and author carefully; uncertain, ambiguous, or mismatched results must retain the generated cover rather than guess. This is an automatic visual enhancement, not a user-facing book-search or catalog-selection feature.
- Support existing sessions without modifying their saved data. Use the same shared cover resolution in My Reading Room, Explore Sessions, previews, and Reading Room details, for both public and authorized private sessions.
- Preserve the saved cover style as the default fallback when no matching cover exists, the external API fails/times out/rate-limits, or an image is missing, blank, or fails to load. Image failure must not affect authentication, invitations, membership, progress, or access control.
- Preserve the current cover frame, responsive layout, and artwork proportions without cropping or stretching. Covers represent a matched book and need not identify the member's physical edition because sessions do not store edition identifiers.
- Deduplicate repeated/concurrent lookups and use bounded caching for matches, misses, and failures, with conservative request pacing and no retry loops. Follow Open Library's API/cover usage guidelines and retain source attribution.
- Send only book title/author and the minimum lookup parameters to Open Library, including for authorized private-session books. Do not send session/member IDs, credentials, invitation tokens, comments, or progress. Avoid persisting private book metadata in browser storage; do not add a database dependency for cover selection.

### Progress

- Store completed chapters as an integer rather than storing a percentage.
- Calculate percentage as `completed_chapters / total_chapters × 100`.
- Round displayed percentages to the nearest whole number; retain the exact chapter count.
- Permit only active participants to update their own progress.
- Reject out-of-range values even if the request bypasses the UI.
- Show each active participant's display name, progress bar, chapter count, and completion state.
- Provide an accessible label and numeric values for every progress bar; do not rely on color alone.

### Discussion

- Require active membership to read or write comments.
- Accept plain text, with a maximum of 5,000 characters. Reject whitespace-only comments.
- Render user text safely, without interpreting HTML.
- Use a stable chronological order, with comment ID breaking timestamp ties.
- Preserve comment creation time when edited; record the most recent edit time separately.
- Deleting a comment also removes its reactions. No reply placeholder is needed because discussion is flat.
- Prevent duplicate posts caused by retrying the same submission, using a client-generated request identifier.

### Emoji reactions

- Provide the fixed supported emoji controls: 👍 ❤️ 😂 🎉 🤔 📚.
- A member may add any number of distinct supported emoji to the same comment.
- Toggling a selected emoji removes only that member's matching reaction.
- Show aggregate counts and highlight the current member's selections.
- Validate supported emoji and enforce uniqueness on the server.
- Do not provide a separate reaction system for session cards or progress updates in v1.

## 9. Supabase backend design

Use Supabase Auth for authentication and a PostgreSQL database for application data. The web app may use the client API for operations protected by Row Level Security (RLS). Use narrowly scoped database functions or server endpoints for operations that require transactions or invitation validation.

### Implemented data model

| Table                                  | Key fields                                                                                                   | Purpose                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| `profiles`                             | `id` linked to Auth user, `display_name`, `created_at`, `updated_at`                                         | Public-facing member identity.                                             |
| `reading_sessions`                     | `id`, `created_by`, `book_title`, `book_author`, `total_chapters`, `visibility`, `cover_style`, `created_at` | One immutable book setup per session.                                      |
| `bookclub_private.session_invitations` | `session_id`, `token`, `token_hash`, `created_at`                                                            | Private invitation credential, inaccessible through ordinary client reads. |
| `session_memberships`                  | `session_id`, `user_id`, `completed_chapters`, `joined_at`, `left_at`, `progress_updated_at`                 | Membership and latest progress; null `left_at` means active.               |
| `comments`                             | `id`, `session_id`, `author_id`, `body`, `client_request_id`, `created_at`, `updated_at`                     | Flat session discussion.                                                   |
| `comment_reactions`                    | `comment_id`, `user_id`, `emoji`, `created_at`                                                               | Individual emoji selections.                                               |

Book details are embedded in the session for v1. There is no shared book catalog or separate thread table: each session inherently owns one discussion.

### Constraints and indexes

- Primary or unique key on `(session_id, user_id)` for memberships.
- Unique key on `(comment_id, user_id, emoji)` for reactions.
- Unique key on `(author_id, client_request_id)` for comment submission retries.
- Foreign keys for creators, members, authors, comments, and sessions.
- Check constraints for visibility, positive chapter totals, supported emoji, and nonnegative completed chapters.
- Validate completed chapters against the session total in the protected progress write path or a database trigger.
- Index public sessions by visibility and creation time; memberships by user and active state; comments by session, timestamp, and ID; reactions by comment.

### Access control and protected operations

- Enable RLS on every application table; default to denying access without an explicit rule.
- Allow signed-in members to read public session metadata. Private session metadata is visible only to active participants, except for a limited preview returned after invitation validation.
- Restrict membership lists, progress, comments, and reactions to active participants in the corresponding session.
- Allow progress changes only for the authenticated member's active membership.
- Allow comment creation only with the authenticated member as author, and edits or deletion only by that author while actively participating.
- Allow reaction creation and deletion only for the authenticated member, on a comment in a session they actively participate in.
- Expose display names only where needed for public creator attribution or authorized session participation; do not expose a browsable profile directory.
- Disallow direct client writes to session setup, membership state, and invitation credentials. Use protected create, join, leave, and invitation-sharing operations.
- Validate private invitation credentials on the server. Store a lookup hash and the raw reusable token in the non-exposed `bookclub_private` table; provide active participants a copyable token through `get_session_invitation`. This is access-controlled storage, not application-layer encryption. Never include tokens in public lists or application logs.
- Invitation links are reusable and do not expire in v1. Revocation, rotation, and per-person invitations are outside scope.
- Protected operations derive the acting user from authentication, check membership explicitly, and reject attempts to set another user's identity.
- Any privileged database function must restrict its callable surface and perform authorization checks rather than relying on its elevated privileges.
- Keep backend secrets and service-role credentials off the browser.

### Application operations

Required operations include account/profile access, public-session listing, own-session listing, session creation, invitation preview, join, leave, progress update, participant listing, comment pagination and CRUD, reaction toggling, and authorized invitation sharing.

Use cursor pagination for session and comment feeds. Return consistent errors for validation failures, authentication requirements, missing access, and unavailable resources. Avoid revealing whether an inaccessible private session exists.

### Data freshness

V1 implements no realtime subscriptions. Relevant views refresh on page entry, successful mutations, and explicit refresh; other members' comments, reactions, progress, and profile names are snapshots until refreshed. This creates no notifications. Backend access revocation denies future reads/writes but cannot remotely erase content already delivered to an open page. Concurrent paginated reads are not a transactional snapshot.

## 10. UX, reliability, and accessibility

- Support mobile and desktop layouts, including a usable comment composer on small screens.
- Include loading, empty, error, saving, and permission-denied states.
- Preserve a comment draft if submission fails; show an explicit retry action.
- Reflect saved progress and reactions promptly. If using optimistic UI, roll back failed writes and explain the failure.
- Confirm leaving a session and deleting a comment. Explain that leaving preserves existing contributions.
- Present a visible spoiler notice near the discussion.
- Support keyboard navigation, visible focus, labeled controls, sufficient contrast, and accessible emoji names.
- Use server-generated timestamps and display them in the member's local timezone.
- Return only the fields needed by each screen; paginate large collections.
- Rate-limit registration-sensitive endpoints, invitation validation, comments, and reaction mutations through appropriate backend controls.
- Keep application logs free of passwords, invitation tokens, and unnecessary comment content.

## 11. Acceptance criteria

1. A new person can register, verify their email, sign in, reset their password, and sign out.
2. A member can create a public or private session with exactly one book and valid chapter information, and is automatically joined.
3. Invalid creation input cannot leave behind a partial session or membership.
4. Public sessions appear in the directory; private sessions do not appear in that directory or unauthorized responses.
5. A registered member can join a public session without approval and a private session using a valid invitation link.
6. Guessing a private session ID does not expose its preview, participant progress, comments, reactions, or invitation credential.
7. Participants can update only their own progress, and invalid chapter counts are rejected by the backend.
8. Completing 5 of 20 chapters displays a 25% progress bar and the correct chapter count. Completing all chapters displays completion.
9. Participants can view one flat discussion, post comments, and edit or delete only their own comments.
10. One member can add both 👍 and ❤️ to a comment. Removing 👍 leaves their ❤️ and other members' reactions intact.
11. Repeated join, comment retry, and reaction requests do not create duplicate records.
12. A creator cannot edit session settings, remove members, or change another member's progress or comments.
13. Leaving removes content access immediately. Rejoining restores previous progress; private rejoining requires a valid link.
14. Existing comments and reactions remain after their author leaves, and deleting an owned comment removes its reactions.
15. No search, notification, nested reply, or multi-book session feature is present.
16. Core flows work on mobile and with keyboard navigation; progress and reactions have understandable text equivalents.
17. Automatic covers match both title and author consistently across new/existing public and authorized private sessions, retain generated covers on lookup/image failures, and never block session creation.

## 12. Verification and delivery

### Implementation phases

1. **Foundation:** Configure environments, Auth, database migrations, constraints, and RLS policies.
2. **Reading sessions:** Build account flows, session creation, public discovery, private invitation access, membership, and progress.
3. **Conversation:** Add the flat discussion, own-comment controls, and multiple emoji reactions.
4. **Release readiness:** Verify access boundaries, retry behavior, responsive layouts, accessibility, and production configuration.

### Required validation

- Integration tests for public/private access, cross-user write rejection, invitation validation, and access removal after leaving.
- Database tests for progress bounds, duplicate membership and reaction prevention, atomic creation, and comment retry handling.
- End-to-end checks covering registration, session creation, public and private joining, progress updates, comments, reactions, and leaving/rejoining.
- Manual responsive and keyboard checks for the main screens.
- Cover lookup tests for verified mappings, careful title/author matching, unknown/ambiguous books, external API/image failures, cache/request limits, existing/new sessions, and public/private listings and details. Verify live cover rendering and fallbacks in Chrome separately from mocked tests.

### Current verification evidence

The owner reports that core V1 main workflows have been manually tested, including layouts at 400px. Milestones 1–5, automatic covers, Edit profile, and the post-login fix are implemented; this does not certify every acceptance criterion on every environment. The login fix has automated regressions; its dedicated Chrome retest was not individually reported. IMPLEMENTATION_PLAN.md distinguishes source/automated evidence from owner reports and lists remaining edge cases. V1_AUDIT.md records repository readiness and current check results. The assistant performed no hosted-data writes or new browser-account testing during the documentation audit.

### Deliverables

- Responsive web application connected to Supabase.
- Versioned schema migrations and access policies.
- Environment configuration example without secrets.
- Setup and deployment instructions.
- Verification results for the acceptance criteria.

The frontend is React/TypeScript with Vite. A hosting provider has not been selected/configured in this repository; the current build assumes static hosting at the origin root. Open Library provides the automatic book-cover enhancement described in Section 8. No email-notification or analytics integration is required beyond account authentication email delivery.

## 13. Explicitly outside v1

- Search, including book, session, participant, and comment search.
- Product notifications, notification preferences, and unread badges.
- Host moderation powers, approval queues, bans, or participant removal.
- Session setup editing, deletion, archiving, host transfer, or visibility changes.
- Multiple books per session, user-facing book catalog lookup, ISBN lookup, and cover uploads. The automatic title-and-author cover lookup in Section 8 is included; it does not add a catalog/search UI.
- Pages-based progress, custom chapter labels, reading schedules, and deadlines.
- Nested replies, multiple discussion threads, direct messages, and attachments.
- Spoiler filtering or chapter-restricted discussion.
- Social following, recommendations, ratings, achievements, and payments.
- Self-service account deletion; any launch requirement for account/data removal needs a separately defined operational process.

## 14. V1 decisions and future changes

- Private access uses reusable links shareable by any active participant; V1 has no host approval, expiry or revocation UI.
- Creation accepts a total chapter count, not custom chapter titles/content.
- Session details are fixed; no session deletion or host transfer UI is included.
- Email/password and the six supported emoji controls are implemented.

These are implemented V1 decisions, not unresolved prerequisites. Any later change should be separately scoped and reflected in requirements, authorization and acceptance tests. This audit adds no feature work.
