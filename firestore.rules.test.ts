/**
 * Security Rules Test Specification (Dirty Dozen Adversarial Cases)
 * Documents expected PERMISSION_DENIED assertions for /users/{userId} and /users/{userId}/series/{seriesId}.
 */
export const dirtyDozenCases = [
  { id: 1, name: 'Cross-user get denied', path: '/users/userA/series/simpsons', actor: 'userB', expect: 'PERMISSION_DENIED' },
  { id: 2, name: 'Cross-user list denied', path: '/users/userA/series', actor: 'userB', expect: 'PERMISSION_DENIED' },
  { id: 3, name: 'OwnerId spoofing on create denied', path: '/users/userA/series/s1', actor: 'userA', payload: { ownerId: 'userB' }, expect: 'PERMISSION_DENIED' },
  { id: 4, name: 'Unverified email denied', path: '/users/userA/series/s1', actor: 'userA_unverified', expect: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow field on create denied', path: '/users/userA/series/s1', actor: 'userA', payload: { isAdmin: true }, expect: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow field on update denied', path: '/users/userA/series/s1', actor: 'userA', payload: { shadow: 1 }, expect: 'PERMISSION_DENIED' },
  { id: 7, name: 'OwnerId mutation on update denied', path: '/users/userA/series/s1', actor: 'userA', payload: { ownerId: 'userB' }, expect: 'PERMISSION_DENIED' },
  { id: 8, name: 'Client timestamp tampering denied', path: '/users/userA/series/s1', actor: 'userA', payload: { createdAt: '2020-01-01T00:00:00Z' }, expect: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized title / ID poisoning denied', path: '/users/userA/series/bad$id', actor: 'userA', payload: { title: 'x'.repeat(200) }, expect: 'PERMISSION_DENIED' },
  { id: 10, name: 'Invalid subStatus or missingCount denied', path: '/users/userA/series/s1', actor: 'userA', payload: { subStatus: 'bad', missingCount: 99 }, expect: 'PERMISSION_DENIED' },
  { id: 11, name: 'Invalid airDate / episodeExpr regex denied', path: '/users/userA/series/s1', actor: 'userA', payload: { airDate: '20/12', episodeExpr: '<script>' }, expect: 'PERMISSION_DENIED' },
  { id: 12, name: 'Unauthenticated read denied', path: '/users/userA', actor: 'anonymous', expect: 'PERMISSION_DENIED' },
];
