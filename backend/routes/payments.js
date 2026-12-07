const express = require('express');
const router = express.Router();
const Razorpay = require('razorpay');
const crypto = require('crypto');
const { verifyToken } = require('../middleware/auth');
const { Incident, AuditLog } = require('../utils/db');
const config = require('../utils/config');

function getRazorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID || config.RAZORPAY_KEY_ID || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET || config.RAZORPAY_KEY_SECRET || '';
  const isMock =
    !keyId ||
    !keySecret ||
    keyId.startsWith('rzp_test_mock') ||
    keyId.includes('your_') ||
    keySecret.startsWith('mock');
  return { keyId, keySecret, isMock };
}

/**
 * @route POST /api/payments/create-order
 * @desc Create a Razorpay Order
 */
router.post('/create-order', verifyToken(), async (req, res) => {
  const { amount, currency } = req.body;
  if (!amount) {
    return res.status(400).json({ error: 'Amount is required' });
  }

  const { keyId, keySecret, isMock } = getRazorpayCredentials();
  if (isMock && config.isStrictMode()) {
    return res.status(503).json({
      status: 'UNAVAILABLE',
      error: 'Razorpay provider unavailable',
      reason: 'Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) unconfigured for pilot/production mode'
    });
  }

  const orderAmount = Math.round(amount * 100); // Razorpay expects amount in paise

  try {
    let order;
    if (isMock) {
      console.log(`[RAZORPAY MOCK] Creating Order for amount: ${orderAmount} ${currency || 'INR'}`);
      order = {
        id: `order_mock_${Date.now()}`,
        amount: orderAmount,
        currency: currency || 'INR',
        receipt: `receipt_${Date.now()}`,
        status: 'created'
      };
    } else {
      const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret });
      order = await rzp.orders.create({
        amount: orderAmount,
        currency: currency || 'INR',
        receipt: `receipt_${Date.now()}`
      });
    }

    return res.json({
      id: order.id,
      amount: order.amount,
      currency: order.currency,
      key: keyId,
      status: isMock ? 'SIMULATED' : 'LIVE'
    });
  } catch (err) {
    console.error('[PAYMENTS API] Error creating Razorpay order:', err.message);
    return res.status(500).json({ error: 'Failed to create payment order' });
  }
});

/**
 * @route POST /api/payments/verify
 * @desc Verify Razorpay Payment Signature
 */
router.post('/verify', verifyToken(), async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: 'Payment verification parameters are missing' });
  }

  const { keySecret, isMock } = getRazorpayCredentials();
  if (isMock && config.isStrictMode()) {
    return res.status(503).json({
      success: false,
      status: 'UNAVAILABLE',
      error: 'Razorpay provider unavailable',
      reason: 'Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) unconfigured for pilot/production mode'
    });
  }

  try {
    let isValid = false;

    if (isMock) {
      console.log(`[RAZORPAY MOCK] Verifying signature for order ${razorpay_order_id}`);
      isValid = true;
    } else {
      const hmac = crypto.createHmac('sha256', keySecret);
      hmac.update(razorpay_order_id + '|' + razorpay_payment_id);
      const generatedSignature = hmac.digest('hex');
      isValid = generatedSignature === razorpay_signature;
    }

    if (!isValid) {
      return res.status(400).json({ success: false, error: 'Signature verification failed' });
    }

    try {
      const incident = await Incident.findOne({
        where: {
          razorpay_order_id: razorpay_order_id
        }
      });

      if (incident) {
        incident.payment_status = 'paid';
        await incident.save();
      } else {
        await Incident.create({
          status: 'completed',
          payment_status: 'paid',
          razorpay_order_id,
          notes: `Marketplace booking payment success. Payment ID: ${razorpay_payment_id}`,
          pickup_address: 'Direct Booking'
        });
      }

      await AuditLog.create({
        user_id: req.user.id,
        action: 'PAYMENT_VERIFIED',
        resource: 'Incident',
        resource_id: razorpay_order_id,
        ip_address: req.ip || req.connection?.remoteAddress,
        details: { razorpay_payment_id, amount: req.body.amount }
      });
    } catch (dbErr) {
      console.warn('[PAYMENTS API] DB Log failed but payment is valid:', dbErr.message);
    }

    return res.json({
      success: true,
      message: 'Payment verified successfully',
      status: isMock ? 'SIMULATED' : 'LIVE'
    });
  } catch (err) {
    console.error('[PAYMENTS API] Error verifying payment:', err.message);
    return res.status(500).json({ error: 'Verification failed' });
  }
});

module.exports = router;
