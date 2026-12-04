import 'reflect-metadata';
import * as request from 'supertest';
import { createM5TestApp, VALID_PNG_BASE64 } from './m5-prisma-mock';

describe('M5 Temple Payment Accounts, IFSC/UPI Validation, QR & Immutable Versioning', () => {
  it('validates IFSC/UPI/QR, enforces Admin approval, creates new pending versions on change, and preserves existing snapshots', async () => {
    const { app, tokens } = await createM5TestApp();

    // Invalid IFSC rejected
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-accounts')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        accountHolderName: 'Sabarimala Trust',
        accountNumber: '123456789012',
        confirmAccountNumber: '123456789012',
        ifscCode: 'BADIFSC',
      })
      .expect(400);

    // Invalid UPI rejected
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-accounts')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        accountHolderName: 'Sabarimala Trust',
        upiId: 'not-a-upi-id',
      })
      .expect(400);

    // QR mismatch rejected
    await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-accounts')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        accountHolderName: 'Sabarimala Trust',
        upiId: 'temple@sbi',
        uploadedQrPayload: 'upi://pay?pa=attacker@upi&pn=Fake',
      })
      .expect(400);

    // Valid draft created
    const created = await request(app.getHttpServer())
      .post('/api/v1/dharma-kartha/temples/1/payment-accounts')
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        primaryMethod: 'UPI',
        accountHolderName: 'Sabarimala Ayyappa Trust',
        legalEntityName: 'Sabarimala Ayyappa Trust',
        bankName: 'SBI',
        accountNumber: '123456789012',
        confirmAccountNumber: '123456789012',
        ifscCode: 'SBIN0001234',
        upiId: 'sabarimala@sbi',
        upiDisplayName: 'Sabarimala Trust',
      })
      .expect(201);

    const accountId = created.body.account.id;
    const v1Id = created.body.version.id;
    expect(created.body.version.accountNumberMasked).toBe('XXXX9012');

    // Submit without doc -> 400
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-accounts/${accountId}/submit`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ versionId: v1Id })
      .expect(400);

    // Upload supporting doc & submit
    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-accounts/${accountId}/documents`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        versionId: v1Id,
        docType: 'CANCELLED_CHEQUE',
        fileName: 'cheque.png',
        base64Data: VALID_PNG_BASE64,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-accounts/${accountId}/submit`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({ versionId: v1Id })
      .expect(201);

    // Admin approves v1
    await request(app.getHttpServer())
      .post(`/api/v1/admin/temple-payment-accounts/${accountId}/review`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({
        versionId: v1Id,
        decision: 'APPROVED',
        reason: 'Trust cheque and bank letter verified',
      })
      .expect(201);

    // Change request creates v2 SUBMITTED without overwriting active v1!
    const changeRes = await request(app.getHttpServer())
      .post(`/api/v1/dharma-kartha/temples/1/payment-accounts/${accountId}/change-request`)
      .set('Authorization', `Bearer ${tokens.dk1}`)
      .send({
        accountHolderName: 'Sabarimala Ayyappa Trust',
        upiId: 'sabarimala.new@sbi',
      })
      .expect(201);

    expect(changeRes.body.previousActiveVersionId).toBe(v1Id);
    expect(changeRes.body.pendingVersion.versionNumber).toBe(2);
    expect(changeRes.body.pendingVersion.status).toBe('SUBMITTED');

    await app.close();
  });
});
