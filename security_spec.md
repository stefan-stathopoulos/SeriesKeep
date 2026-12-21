# Firestore Security Specification — SeriesKeep

## 1. Data Invariants
1. **User Isolation**: Every document under `/users/{userId}` and `/users/{userId}/series/{seriesId}` is strictly owned by `userId`. No user can read, list, create, update, or delete another user's preferences or series entries.
2. **Verified Identity**: Write and read operations require an authenticated user (`request.auth != null`) with a verified email (`request.auth.token.email_verified == true`).
3. **Owner Binding**: `ownerId` inside both `UserPreferences` and `SeriesEntry` must equal `request.auth.uid` and `userId` in the path, and is immutable on update.
4. **Strict Schema & Bounds**: All strings have explicit `.size()` bounds and regex checks where applicable (`airDate`, `episodeExpr`, `ownerId`); `season` is an integer between `1` and `99`; `missingCount` is an integer between `0` and `4`; `subStatus` is strictly `'ok' | 'missing' | 'star'`.
5. **Temporal Integrity**: `createdAt == request.time` on creation and immutable on update; `updatedAt == request.time` on both creation and update.
6. **No Shadow Fields**: `keys().hasAll(...)` + `keys().hasOnly(...)` on create, and `affectedKeys().hasOnly(...)` on update.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Cross-User Read**: User B attempts `get(/users/userA/series/simpsons)`.
2. **Cross-User List**: User B attempts `list(/users/userA/series)`.
3. **Identity Spoofing on Create**: User A attempts to create `/users/userA/series/s1` with `ownerId: "userB"`.
4. **Unverified Email Bypass**: User A with `email_verified: false` attempts to create `/users/userA/series/s1`.
5. **Shadow Field Injection on Create**: User A sends `isAdmin: true` in `/users/userA/series/s1`.
6. **Shadow Field Injection on Update**: User A sends `extraField: "hack"` in an update to `/users/userA/series/s1`.
7. **Owner Mutation on Update**: User A attempts to update `ownerId` on `/users/userA/series/s1`.
8. **CreatedAt Tampering**: User A attempts to set `createdAt` to a client timestamp or alter `createdAt` on update.
9. **Resource Exhaustion (ID Poisoning)**: User A attempts to create `/users/userA/series/<200-char-invalid-id>` or inject a 2KB `title`.
10. **Invalid Status Enum**: User A attempts to set `subStatus: "admin_override"` or `missingCount: 99`.
11. **Malformed Episode / Date Regex**: User A attempts to set `airDate: "not-a-date"` or `episodeExpr: "<script>"`.
12. **Unauthenticated Access**: Anonymous/signed-out request attempts `get` or `list` on `/users/userA`.
