const nodemailer = require('nodemailer');
const { isStrictMode } = require('./config');

function hasValidValue(val) {
  const s = String(val || '').trim();
  return Boolean(s && !s.startsWith('your_') && !s.includes('REPLACE_WITH'));
}

class EmailService {
  isLiveConfigured() {
    if (hasValidValue(process.env.SMTP_URL)) return true;
    return (
      hasValidValue(process.env.SMTP_HOST) &&
      hasValidValue(process.env.SMTP_USER) &&
      hasValidValue(process.env.SMTP_PASS)
    );
  }

  createTransporter() {
    if (hasValidValue(process.env.SMTP_URL)) {
      return nodemailer.createTransport(process.env.SMTP_URL.trim());
    }
    const port = parseInt(process.env.SMTP_PORT, 10) || 587;
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST.trim(),
      port,
      secure: process.env.SMTP_SECURE === 'true' || port === 465,
      auth: {
        user: process.env.SMTP_USER.trim(),
        pass: process.env.SMTP_PASS.trim()
      }
    });
  }

  async sendRecoveryOtpEmail(toEmail, otp) {
    if (!toEmail || !String(toEmail).includes('@')) {
      return { delivered: false, status: 'INVALID_RECIPIENT', reason: 'Valid recipient email required' };
    }

    if (!this.isLiveConfigured()) {
      if (isStrictMode()) {
        return {
          delivered: false,
          status: 'UNAVAILABLE',
          reason: 'SMTP credentials (SMTP_URL or SMTP_HOST/SMTP_USER/SMTP_PASS) not configured in pilot/production mode'
        };
      }
      console.log(`[EMAIL MOCK] Simulated OTP recovery email to ${toEmail}`);
      return { delivered: false, status: 'SIMULATED', recipient: toEmail };
    }

    const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || 'no-reply@rescuelink.in';
    const transporter = this.createTransporter();
    const info = await transporter.sendMail({
      from: fromAddress,
      to: toEmail,
      subject: 'RescueLink Password & 2FA Recovery Verification Code',
      text: `Your RescueLink verification code is ${otp}. This code expires in 10 minutes. If you did not request this, contact your administrator immediately.`,
      html: `<p>Your <strong>RescueLink</strong> verification code is:</p><h2 style="letter-spacing:4px;">${otp}</h2><p>Valid for <strong>10 minutes</strong>.</p>`
    });

    return {
      delivered: true,
      status: 'LIVE',
      messageId: info && info.messageId ? info.messageId : 'sent'
    };
  }
}

module.exports = new EmailService();
