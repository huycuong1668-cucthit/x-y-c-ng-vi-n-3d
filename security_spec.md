# PARK EMPIRE 3D – Firestore Security Specification

## 1. Data Invariants
1. All Firestore reads and writes are denied by default (`match /{document=**}`).
2. Only authenticated, email-verified users (`request.auth != null && request.auth.token.email_verified == true`) may access their own `/users/{userId}` profile and `/users/{userId}/saves/{saveId}` documents.
3. No user can read, list, create, update, or delete another user's profile or cloud saves (`userId == request.auth.uid` and `data.ownerId == request.auth.uid`).
4. Every document ID (`userId`, `saveId`) must pass `isValidId` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. `ParkSave` requires strict field allowlisting (`keys().hasAll(...)` and `keys().hasOnly(...)`), type verification, string `.size()` limits, bounded list `.size()` limits (preventing unbounded arrays/DoS), immutable `ownerId` and `createdAt`, and server-enforced `request.time` on `createdAt`/`updatedAt`.
6. No PII (email, phone, address) is stored in Firestore documents.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: `request.auth == null` reading `/users/u1/saves/autosave`.
2. **Unverified email write**: `request.auth.token.email_verified == false` writing to `/users/u1/saves/autosave`.
3. **Cross-user read/list**: User `u2` listing or reading `/users/u1/saves`.
4. **Identity spoofing on create**: User `u1` creating `/users/u1/saves/s1` with `ownerId: "u2"`.
5. **Owner reassignment on update**: User `u1` updating `ownerId` to `"u2"`.
6. **Shadow field injection**: User `u1` adding ghost key `isAdmin: true` or `role: "superuser"` to `ParkSave`.
7. **ID poisoning**: Document `saveId` exceeding 128 chars or containing invalid characters (`../foo`, spaces).
8. **Timestamp spoofing**: Client setting `createdAt` or `updatedAt` to a manual past/future timestamp instead of `serverTimestamp()` (`request.time`).
9. **Immutable field mutation**: Client modifying `createdAt` or `slotId` on `update`.
10. **Array DoS / Unbounded list**: Sending `buildings` with `> 500` items or `paths` with `> 1500` items.
11. **Oversized string poisoning**: Sending `parkName` or `slotName` > 80 chars.
12. **Invalid enum/type poisoning**: Setting `weather: "tornado"` or `money: "unlimited"`.
