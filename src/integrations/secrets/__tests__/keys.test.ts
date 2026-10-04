import { LARGE, secretKey } from '../keys';

test('every secret key string is exactly what phones already hold', () => {
  expect([
    secretKey.llm('deepseek'), secretKey.bankApplicationId, secretKey.bankSession('st4te'), secretKey.mailToken(7),
    secretKey.storeRefresh('lidl'), secretKey.storeAccess('ah'), secretKey.storeMarker('jumbo'),
    secretKey.backupPassphrase, secretKey.aesKey, LARGE.bankKey,
    secretKey.shareKey(3), secretKey.sharePrivate, secretKey.shareToken('drive'),
  ]).toEqual(['llm.key.deepseek', 'eb.applicationId', 'eb.session.st4te', 'mail.token.7', 'lidl.refreshToken', 'ah.accessToken', 'jumbo.signedIn', 'backup.passphrase', 'secrets.aesKey', 'eb.key',
    'share.key.3', 'share.member.private', 'share.token.drive']);
});
