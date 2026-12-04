import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp, VALID_PNG_BASE64 } from './m5-prisma-mock';

describe('M5 Purpose-Specific Devotee KYC & Policy Enforcement', () => {
  it('allows free browsing without KYC, enforces identity/address policy when configured, and supports Admin approval/rejection', async () => {
    const { app, tokens } = await createM5TestApp();

    // Free policy check -> NOT_REQUIRED
    const effBefore = await request(app.getHttpServer())
      .get('/api/v1/verification-policies/effective?templeId=1&serviceId=1')
      .expect(200);
    expect(effBefore.body.requiresIdentityProof).toBe(false);

    // Admin sets policy requiring both identity and address proof for Temple 1
    await request(app.getHttpServer())
      .post('/api/v1/admin/verification-policies')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        templeId: 1,
        requiresIdentityProof: true,
        requiresAddressProof: true,
        purposeDescription: 'Special Seva identity & address verification',
      })
      .expect(201);

    // Save KYC details without consent -> 400
    await request(app.getHttpServer())
      .post('/api/v1/users/me/verification')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({ fullLegalName: 'Devotee One', consentAccepted: false })
      .expect(400);

    // Save KYC details with consent
    const draft = await request(app.getHttpServer())
      .post('/api/v1/users/me/verification')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        fullLegalName: 'Devotee One',
        city: 'Hyderabad',
        state: 'Telangana',
        pinCode: '500034',
        consentAccepted: true,
      })
      .expect(201);

    // Upload identity proof only -> submit fails because address proof is required
    await request(app.getHttpServer())
      .post('/api/v1/users/me/verification/documents')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        category: 'IDENTITY_PROOF',
        docType: 'DRIVING_LICENCE',
        maskedDocNumber: 'XXXX-9876',
        fileName: 'dl.png',
        base64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/users/me/verification/submit?templeId=1')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(400);

    // Upload address proof -> submit succeeds
    await request(app.getHttpServer())
      .post('/api/v1/users/me/verification/documents')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .send({
        category: 'ADDRESS_PROOF',
        docType: 'UTILITY_BILL',
        fileName: 'bill.png',
        base64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    const submitted = await request(app.getHttpServer())
      .post('/api/v1/users/me/verification/submit?templeId=1')
      .set('Authorization', `Bearer ${tokens.devotee1}`)
      .expect(201);
    expect(submitted.body.status).toBe('SUBMITTED');

    // Admin verifies KYC
    const reviewed = await request(app.getHttpServer())
      .post(`/api/v1/admin/identity-verifications/${draft.body.id}/review`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ decision: 'VERIFIED', reason: 'Documents validated', validityDays: 365 })
      .expect(201);
    expect(reviewed.body.status).toBe('VERIFIED');

    await app.close();
  });
});
