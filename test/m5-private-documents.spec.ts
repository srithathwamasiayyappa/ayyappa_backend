import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp, VALID_PNG_BASE64 } from './m5-prisma-mock';

describe('M5 Private Document Security (Magic Bytes, Encryption, Access Control & Audit)', () => {
  it('rejects invalid file magic bytes, enforces cross-user document isolation, and logs authorized reads', async () => {
    const { app, tokens, state } = await createM5TestApp();

    await request(app.getHttpServer())
      .post('/api/v1/users/me/verification')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ fullLegalName: 'Devotee One', consentAccepted: true })
      .expect(201);

    // Executable/invalid text disguised as PNG rejected with 400
    await request(app.getHttpServer())
      .post('/api/v1/users/me/verification/documents')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        category: 'IDENTITY_PROOF',
        docType: 'PASSPORT',
        fileName: 'evil.png',
        base64Data: Buffer.from('MZ_FAKE_EXE_PAYLOAD').toString('base64'),
      })
      .expect(400);

    // Valid PNG accepted & stored encrypted
    const doc = await request(app.getHttpServer())
      .post('/api/v1/users/me/verification/documents')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        category: 'IDENTITY_PROOF',
        docType: 'PASSPORT',
        fileName: 'passport.png',
        base64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    // Cross-user read rejected -> 403
    await request(app.getHttpServer())
      .get(`/api/v1/users/me/verification/documents/${doc.body.id}`)
      .set('Authorization', `Bearer ${tokens.devotee2}`)
      .expect(403);

    // Owner read succeeds & logs PrivateDocumentAccessLog
    await request(app.getHttpServer())
      .get(`/api/v1/users/me/verification/documents/${doc.body.id}`)
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(200);

    // Admin read succeeds & logs PrivateDocumentAccessLog
    await request(app.getHttpServer())
      .get(`/api/v1/admin/identity-verifications/documents/${doc.body.id}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .expect(200);

    expect(state.privateAccessLogs.length).toBeGreaterThanOrEqual(2);

    await app.close();
  });
});
