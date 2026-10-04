// The one place that spells a secret's storage key. Phones already hold values under these exact strings:
// changing one signs the owner out of Lidl, AH, Gmail, the bank and the household (pinned by __tests__/keys.test.ts).
export const secretKey = {
  llm: (providerId: string) => `llm.key.${providerId}`,
  bankApplicationId: 'eb.applicationId',
  bankSession: (state: string) => `eb.session.${state}`,
  mailToken: (accountId: number) => `mail.token.${accountId}`,
  storeRefresh: (sourceId: string) => `${sourceId}.refreshToken`,
  storeAccess: (sourceId: string) => `${sourceId}.accessToken`,
  storeMarker: (sourceId: string) => `${sourceId}.signedIn`,
  backupPassphrase: 'backup.passphrase',
  aesKey: 'secrets.aesKey',
  shareKey: (gen: number) => `share.key.${gen}`,
  sharePrivate: 'share.member.private',
  shareToken: (carrierId: string) => `share.token.${carrierId}`,
};

/** Names in the LargeSecretStore (documents/secrets/<name>.enc). */
export const LARGE = { bankKey: 'eb.key' } as const;
