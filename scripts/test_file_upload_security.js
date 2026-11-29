// Test File Upload Security Constraints
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB

function validateUpload(file) {
    if (!file || !file.size) return { valid: false, error: 'Empty file' };
    if (file.size > MAX_FILE_SIZE) return { valid: false, error: 'File size exceeds 5MB limit' };
    if (!file.type || !ALLOWED_TYPES.includes(file.type)) {
        return { valid: false, error: 'Invalid MIME type. Only JPG, PNG, WEBP allowed.' };
    }
    const randomId = (Math.random().toString(36).substring(2) + Date.now().toString(36));
    const safeExt = file.type === 'image/png' ? 'png' : (file.type === 'image/webp' ? 'webp' : 'jpg');
    const safePath = `prod_${randomId}.${safeExt}`;
    return { valid: true, safePath };
}

const tests = [
    { name: 'Oversized file (10MB)', file: { name: 'huge.jpg', size: 10 * 1024 * 1024, type: 'image/jpeg' } },
    { name: 'Malicious SVG script file', file: { name: 'exploit.svg', size: 1024, type: 'image/svg+xml' } },
    { name: 'Executable PHP masquerading as image', file: { name: 'shell.php.png', size: 2048, type: 'application/x-php' } },
    { name: 'HTML file', file: { name: 'xss.html', size: 512, type: 'text/html' } },
    { name: 'Valid Product JPEG', file: { name: 'dog-collar.jpg', size: 250 * 1024, type: 'image/jpeg' } },
    { name: 'Valid Product PNG', file: { name: 'cat-shampoo.png', size: 400 * 1024, type: 'image/png' } }
];

tests.forEach(t => {
    const res = validateUpload(t.file);
    console.log(`[${t.name}] Valid: ${res.valid} | ${res.error || res.safePath}`);
});
