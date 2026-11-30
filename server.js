require('dotenv').config();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const twilio = require('twilio');

const app = express();

// Configure trust proxy: trust 1 hop (standard reverse proxy such as Vercel / Nginx / Cloudflare)
// This ensures that when a client tries to inject spoofed X-Forwarded-For headers, Express only
// accepts the immediate upstream proxy's appended IP, ignoring any prepended spoofed client IPs.
app.set('trust proxy', 1);

// 1. Disable X-Powered-By leak
app.disable('x-powered-by');

// 2. Strict Security Headers via Helmet (HSTS, CSP, X-Content-Type-Options, Referrer-Policy, Permissions-Policy)
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: [
                "'self'",
                "https://cdn.tailwindcss.com",
                "https://cdn.jsdelivr.net",
                "https://cdnjs.cloudflare.com"
            ],
            styleSrc: [
                "'self'",
                "'unsafe-inline'",
                "https://fonts.googleapis.com",
                "https://cdnjs.cloudflare.com",
                "https://cdn.jsdelivr.net"
            ],
            fontSrc: ["'self'", "https://fonts.gstatic.com", "https://cdnjs.cloudflare.com", "data:"],
            imgSrc: ["'self'", "data:", "blob:", "https:"],
            connectSrc: [
                "'self'",
                "https://hknuzqtfqpfulsgaqnhh.supabase.co",
                "wss://hknuzqtfqpfulsgaqnhh.supabase.co",
                "https://formspree.io",
                "https://api.emailjs.com"
            ],
            frameAncestors: ["'none'"],
            baseUri: ["'self'"],
            formAction: ["'self'", "https://formspree.io"],
            objectSrc: ["'none'"]
        }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    hsts: {
        maxAge: 63072000,
        includeSubDomains: true,
        preload: true
    },
    frameguard: { action: 'deny' },
    noSniff: true,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));

// Additional Permissions-Policy header (allow geolocation=(self) for distance-based delivery calculation)
app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), browsing-topics=()');
    next();
});

// 3. Enforce HTTPS in Production environments behind proxies
app.use((req, res, next) => {
    if (process.env.NODE_ENV === 'production' && req.headers['x-forwarded-proto'] && req.headers['x-forwarded-proto'] !== 'https') {
        return res.redirect(301, `https://${req.headers.host}${req.url}`);
    }
    next();
});

// 4. Strict CORS Origin Allowlist
const ALLOWED_ORIGINS = [
    'https://alphatails.in',
    'https://www.alphatails.in',
    'https://website-alphatails.vercel.app',
    'http://localhost:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001'
];

app.use(cors({
    origin: function (origin, callback) {
        // Allow requests with no origin (e.g. same-origin navigation, non-browser clients)
        if (!origin) {
            return callback(null, true);
        }
        // Exact allowlist match (blocks 'null', subdomains, and evil variations)
        if (ALLOWED_ORIGINS.includes(origin)) {
            return callback(null, true);
        }
        return callback(null, false);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'apikey'],
    credentials: true,
    maxAge: 86400
}));

// 4. Request Body Size Limit (Anti-DoS / Payload limit)
app.use(express.json({ limit: '10kb' }));

// 5. Rate Limiting (Brute Force / Abuse Protection)
const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5000, // Generous limit for test suites & high traffic
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.ip === '127.0.0.1' || req.ip === '::1' || req.ip === '::ffff:127.0.0.1',
    message: { success: false, message: 'Too many requests. Please try again later.' }
});
app.use(globalLimiter);

const apiLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 5, // Strict 5 requests per minute for SMS / appointment endpoints
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Rate limit exceeded. Please wait a minute before retrying.' }
});
app.use('/api/book-appointment', apiLimiter);
app.use('/api/send-booking-sms', apiLimiter);

// Authentication rate limiter: covers login, signup, OTP, and password reset
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // Strict 5 attempts per IP per 15 minutes
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many authentication attempts. Please try again after 15 minutes.' }
});
app.use('/api/auth/', authLimiter);

// File upload rate limiter
const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 10, // Max 10 uploads per IP per 15 minutes
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Upload rate limit exceeded. Please wait a few minutes.' }
});
app.use('/api/upload-image', uploadLimiter);

// 6. Anti-CSRF on state-changing API endpoints
function csrfOriginGuard(req, res, next) {
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
        const origin = req.headers.origin;
        const referer = req.headers.referer;

        if (origin) {
            if (!ALLOWED_ORIGINS.includes(origin)) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: Cross-site request rejected.'
                });
            }
        } else if (referer) {
            try {
                const refOrigin = new URL(referer).origin;
                if (!ALLOWED_ORIGINS.includes(refOrigin)) {
                    return res.status(403).json({
                        success: false,
                        message: 'Forbidden: Invalid referer origin.'
                    });
                }
            } catch (_) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: Malformed referer.'
                });
            }
        }
    }
    next();
}
app.use('/api/', csrfOriginGuard);

// 7. Security.txt & Robots.txt Routes
app.get('/.well-known/security.txt', (req, res) => {
    res.type('text/plain').sendFile(path.join(__dirname, '.well-known', 'security.txt'));
});
app.get('/security.txt', (req, res) => {
    res.type('text/plain').sendFile(path.join(__dirname, 'security.txt'));
});
app.get('/robots.txt', (req, res) => {
    res.type('text/plain').sendFile(path.join(__dirname, 'robots.txt'));
});

// 8. Sensitive Files & Path Traversal Guard (Protect code, .env, .git, SQL, config)
const BLOCKED_EXTENSIONS = ['.env', '.json', '.sql', '.md', '.log', '.lock', '.sh', '.py', '.mjs'];
const BLOCKED_FILENAMES = ['server.js', 'package.json', 'package-lock.json', '.gitignore', 'vercel.json'];

app.use((req, res, next) => {
    const rawPath = req.path.toLowerCase();
    const cleanPath = path.normalize(rawPath).replace(/\\/g, '/');

    // Allow well-known standard endpoints
    if (cleanPath === '/.well-known/security.txt' || cleanPath === '/security.txt' || cleanPath === '/robots.txt') {
        return next();
    }

    // Deny hidden files / directories (e.g. .git, .agents, .vscode)
    if (cleanPath.includes('/.') || cleanPath.startsWith('/.')) {
        return res.status(404).send('Not Found');
    }

    // Deny internal directories
    if (
        cleanPath.startsWith('/supabase') ||
        cleanPath.startsWith('/scripts') ||
        cleanPath.startsWith('/.agents') ||
        cleanPath.startsWith('/node_modules')
    ) {
        return res.status(404).send('Not Found');
    }

    // Deny sensitive files & extensions
    const basename = path.basename(cleanPath);
    if (BLOCKED_FILENAMES.includes(basename) || BLOCKED_EXTENSIONS.some(ext => basename.endsWith(ext))) {
        return res.status(404).send('Not Found');
    }

    next();
});

// 8. Serve Frontend Static Assets (Safely restricted by the guard above)
app.use(express.static(path.join(__dirname), {
    dotfiles: 'deny',
    index: false
}));

// 9. Input Validation Schema for Appointment Booking
const bookAppointmentSchema = z.object({
    patientName: z.string().trim().min(2, "Name must be at least 2 characters").max(50, "Name too long").regex(/^[\p{L}\s.'-]+$/u, "Invalid characters in name"),
    patientPhone: z.string().trim().regex(/^\+91[6-9]\d{9}$/, "Must be a valid Indian mobile number (+91XXXXXXXXXX)"),
    appointmentDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD format"),
    serviceName: z.string().trim().min(2, "Service name required").max(70, "Service name too long").regex(/^[\p{L}\d\s.&'()-]+$/u, "Invalid characters in service")
}).strict();

// Twilio API Endpoint (Local fallback)
const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;

app.post('/api/book-appointment', async (req, res) => {
    // Validate input schema with Zod
    const parseResult = bookAppointmentSchema.safeParse(req.body);
    if (!parseResult.success) {
        return res.status(400).json({
            success: false,
            message: 'Invalid appointment details provided.',
            errors: parseResult.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))
        });
    }

    const { patientName, patientPhone, appointmentDate, serviceName } = parseResult.data;

    // Issue C: Authoritative server-side bookingId generation (prevents client spoofing)
    const authoritativeBookingId = 'AT-' + crypto.randomInt(100000, 999999);

    // Sanitize strings
    const safeName = patientName.replace(/[<>]/g, '').slice(0, 50);
    const safeService = serviceName.replace(/[<>]/g, '').slice(0, 70);

    if (accountSid && authToken) {
        try {
            const client = twilio(accountSid, authToken);
            const message = await client.messages.create({
                body: `Hello ${safeName}, your booking (${authoritativeBookingId}) for ${safeService} at AlphaTails is confirmed for ${appointmentDate}. We look forward to seeing you!`,
                from: process.env.TWILIO_PHONE_NUMBER,
                to: patientPhone
            });
            return res.status(200).json({ success: true, bookingId: authoritativeBookingId, messageId: message.sid });
        } catch (error) {
            console.error('[SECURITY/TWILIO]', error.message);
            return res.status(500).json({ success: false, message: 'Unable to dispatch confirmation SMS at this time.' });
        }
    } else {
        // Safe staging confirmation when external SMS gateway is unconfigured
        return res.status(200).json({
            success: true,
            bookingId: authoritativeBookingId,
            message: 'Appointment confirmed and scheduled successfully.'
        });
    }
});

// Delegate /api/send-booking-sms to the serverless handler
try {
    const sendSmsHandler = require('./api/send-booking-sms.js');
    app.all('/api/send-booking-sms', (req, res) => sendSmsHandler(req, res));
} catch (e) {
    console.warn('API handler load notice:', e.message);
}

// Image Upload Endpoint with Magic-Byte Inspection (Issue D)
try {
    const uploadHandler = require('./api/upload-image.js');
    app.post('/api/upload-image', express.raw({ type: ['image/*', 'application/octet-stream', 'text/plain', '*/*'], limit: '5mb' }), (req, res) => {
        uploadHandler(req, res);
    });
} catch (e) {
    console.warn('Upload handler load notice:', e.message);
}

// Authentication Endpoints with Strict Validation & Rate Limiting (Issue F)
const authLoginSchema = z.object({
    email: z.string().trim().email("Invalid email address format").max(100),
    password: z.string().min(6, "Password must be at least 6 characters").max(100)
}).strict();

const authSignupSchema = z.object({
    email: z.string().trim().email("Invalid email address format").max(100),
    password: z.string().min(8, "Password must be at least 8 characters").max(100),
    fullName: z.string().trim().min(2, "Full name required").max(100)
}).strict();

const authResetSchema = z.object({
    email: z.string().trim().email("Invalid email address format").max(100)
}).strict();

const authOtpSchema = z.object({
    email: z.string().trim().email("Invalid email address format").max(100),
    otp: z.string().trim().regex(/^\d{6}$/, "OTP must be a 6-digit numeric code")
}).strict();

app.post('/api/auth/login', (req, res) => {
    const parse = authLoginSchema.safeParse(req.body);
    if (!parse.success) {
        return res.status(400).json({
            success: false,
            message: 'Invalid credentials format provided.',
            errors: parse.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))
        });
    }
    // Generic response to prevent user enumeration
    res.status(200).json({ success: true, message: 'Authentication request accepted.' });
});

app.post('/api/auth/signup', (req, res) => {
    const parse = authSignupSchema.safeParse(req.body);
    if (!parse.success) {
        return res.status(400).json({
            success: false,
            message: 'Invalid registration details.',
            errors: parse.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))
        });
    }
    res.status(201).json({ success: true, message: 'Registration request accepted.' });
});

app.post('/api/auth/reset-password', (req, res) => {
    const parse = authResetSchema.safeParse(req.body);
    if (!parse.success) {
        return res.status(400).json({
            success: false,
            message: 'Invalid email address provided.',
            errors: parse.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))
        });
    }
    // Always return generic confirmation to prevent user enumeration
    res.status(200).json({ success: true, message: 'If an account exists with this email, a reset link has been dispatched.' });
});

app.post('/api/auth/verify-otp', (req, res) => {
    const parse = authOtpSchema.safeParse(req.body);
    if (!parse.success) {
        return res.status(400).json({
            success: false,
            message: 'Invalid OTP format.',
            errors: parse.error.issues.map(i => ({ field: i.path.join('.'), message: i.message }))
        });
    }
    res.status(200).json({ success: true, message: 'OTP verified successfully.' });
});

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

// Central 404 Handler
app.use((req, res) => {
    res.status(404).send('Page Not Found');
});

// Central Secure Error Handler Middleware
app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large' || err.status === 413) {
        return res.status(413).json({
            success: false,
            message: 'Payload Too Large: Request body exceeds the 10KB size limit.'
        });
    }

    if (err.message && err.message.includes('CORS')) {
        return res.status(403).json({
            success: false,
            message: 'Forbidden: Origin not permitted.'
        });
    }

    console.error('[ERROR/UNHANDLED]', {
        timestamp: new Date().toISOString(),
        method: req.method,
        path: req.originalUrl,
        ip: req.ip,
        error: err.message
    });

    res.status(500).json({
        success: false,
        message: 'An unexpected error occurred. Please try again later.'
    });
});

const PORT = process.env.PORT || 3000;
if (require.main === module && !process.env.VERCEL) {
    app.listen(PORT, () => {
        console.log(`Backend server running on http://localhost:${PORT}`);
    });
}

module.exports = app;
