function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const payloads = [
    "<script>alert(1)</script>",
    "<img src=x onerror=alert(document.cookie)>",
    "\" onmouseover=\"alert(1)",
    "' OR '1'='1",
    "<svg/onload=alert(1)>"
];

payloads.forEach(p => {
    const escaped = escapeHtml(p);
    const hasRawLt = escaped.includes("<");
    const hasRawGt = escaped.includes(">");
    const hasRawQuote = escaped.includes("\"") || escaped.includes("'");
    console.log(`Original: ${p}`);
    console.log(`Escaped:  ${escaped}`);
    console.log(`Safe: ${!hasRawLt && !hasRawGt && !hasRawQuote}`);
});
