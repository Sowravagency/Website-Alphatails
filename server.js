require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const twilio = require('twilio');

const app = express();
app.use(express.json());
app.use(cors());

// Serve frontend static assets (CSS, JS, images, fonts)
app.use(express.static(path.join(__dirname)));

// Twilio API Endpoint (Local fallback)
const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;
if (accountSid && authToken) {
    const client = twilio(accountSid, authToken);
    app.post('/api/book-appointment', async (req, res) => {
        const { patientName, patientPhone, appointmentDate, serviceName } = req.body;
        try {
            const message = await client.messages.create({
                body: `Hello ${patientName}, your appointment for ${serviceName} at AlphaTails is confirmed for ${appointmentDate}. We look forward to seeing you!`,
                from: process.env.TWILIO_PHONE_NUMBER,
                to: patientPhone
            });
            res.status(200).json({ success: true, messageId: message.sid });
        } catch (error) {
            console.error('Twilio error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });
}

// Delegate /api/send-booking-sms to the serverless handler
try {
    const sendSmsHandler = require('./api/send-booking-sms.js');
    app.all('/api/send-booking-sms', (req, res) => sendSmsHandler(req, res));
} catch (e) {
    console.warn('API handler load notice:', e.message);
}

// Route HTML Pages cleanly
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/:page.html', (req, res, next) => {
    const targetFile = path.join(__dirname, `${req.params.page}.html`);
    if (fs.existsSync(targetFile)) {
        return res.sendFile(targetFile);
    }
    next();
});

app.get('/:page', (req, res, next) => {
    const targetFile = path.join(__dirname, `${req.params.page}.html`);
    if (fs.existsSync(targetFile)) {
        return res.sendFile(targetFile);
    }
    next();
});

const PORT = process.env.PORT || 3000;
if (require.main === module && !process.env.VERCEL) {
    app.listen(PORT, () => {
        console.log(`Backend server running on http://localhost:${PORT}`);
    });
}

module.exports = app;
